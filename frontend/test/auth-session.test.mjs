import assert from 'node:assert/strict';
import test from 'node:test';
import { apiFetch, hasSession, getRefreshToken, setTokens } from '../js/api/client.js';
import {
  apiLogout,
  IDLE_TIMEOUT_MS,
  SESSION_MAX_MS,
  isSessionExpired,
  isSessionIdle,
  startSessionExpiry,
  touchSession,
} from '../js/api/auth.js';
import { hasBootstrap, refreshBootstrap } from '../js/api/bootstrap.js';
import { S } from '../js/state/store.js';

test('logout invalidates refresh and bootstrap responses already in flight', async () => {
  const values = new Map();
  globalThis.sessionStorage = { getItem: k => values.get(k), setItem: (k,v) => values.set(k,v), removeItem: k => values.delete(k) };
  const json = (data, status = 200) => new Response(JSON.stringify(data), { status });
  const revoked = [];
  let finishRefresh, finishBootstrap, signalRefresh;
  const refreshing = new Promise(resolve => { signalRefresh = resolve; });
  globalThis.fetch = async (url, opts) => {
    if (url.includes('/refresh')) {
      signalRefresh();
      return new Promise(resolve => { finishRefresh = resolve; });
    }
    if (url.includes('/logout')) {
      revoked.push(JSON.parse(opts.body).refreshToken);
      return json({ok: true});
    }
    if (url.includes('/bootstrap')) return new Promise(resolve => { finishBootstrap = resolve; });
    return json({}, 401);
  };

  setTokens('old-access', 'old-refresh');
  const month = S.month;
  const staleData = assert.rejects(refreshBootstrap(month, true), /Session changed/);
  const staleRefresh = assert.rejects(apiFetch('/api/dashboard'), /Session changed/);
  await refreshing;
  apiLogout();
  assert.equal(hasSession(), false);

  setTokens('new-access', 'new-refresh');
  finishBootstrap(json({currentUser: {id: 93}, users: []}));
  finishRefresh(json({accessToken: 'stale-access', refreshToken: 'stale-refresh'}));
  await Promise.all([staleData, staleRefresh]);
  assert.equal(S.user, 0);
  assert.equal(hasBootstrap(month), false);
  assert.equal(getRefreshToken(), 'new-refresh');
  assert.deepEqual(revoked, ['old-refresh', 'stale-refresh']);

  const now = 1_000_000;
  touchSession(now);
  assert.equal(isSessionIdle(now + IDLE_TIMEOUT_MS - 1), false);
  assert.equal(isSessionIdle(now + IDLE_TIMEOUT_MS), true);
  apiLogout();
  assert.equal(isSessionIdle(now + IDLE_TIMEOUT_MS), false);
});

function memoryStorage() {
  const values = new Map();
  return {
    getItem: (k) => (values.has(k) ? values.get(k) : null),
    setItem: (k, v) => values.set(k, String(v)),
    removeItem: (k) => values.delete(k),
    has: (k) => values.has(k),
  };
}

test('absolute session expiry is persisted per browser and cannot be extended by activity', () => {
  const local = memoryStorage();
  const session = memoryStorage();
  globalThis.localStorage = local;
  globalThis.sessionStorage = session;
  const now = 2_000_000;
  try {
    setTokens('valid-access', 'valid-refresh');
    const deadline = startSessionExpiry(now);
    assert.equal(deadline, now + SESSION_MAX_MS);
    assert.equal(local.getItem('mealmate-session-exp'), String(deadline));
    assert.equal(isSessionExpired(now + SESSION_MAX_MS - 1), false);
    assert.equal(isSessionExpired(now + SESSION_MAX_MS), true);
    // Activity keeps the idle timeout fresh but never extends the absolute cap.
    touchSession(now + SESSION_MAX_MS - 1);
    assert.equal(isSessionIdle(now + SESSION_MAX_MS), false);
    assert.equal(isSessionExpired(now + SESSION_MAX_MS), true);

    // A newer login in another tab (later shared deadline) cannot extend this tab's cap.
    local.setItem('mealmate-session-exp', String(now + SESSION_MAX_MS * 2));
    assert.equal(isSessionExpired(now + SESSION_MAX_MS - 1), false);
    assert.equal(isSessionExpired(now + SESSION_MAX_MS), true);
    // A logout in another tab clearing the shared key must not grant a fresh window either.
    local.removeItem('mealmate-session-exp');
    assert.equal(isSessionExpired(now + SESSION_MAX_MS - 1), false);
    assert.equal(isSessionExpired(now + SESSION_MAX_MS), true);

    apiLogout();
    assert.equal(local.has('mealmate-session-exp'), false);
    assert.equal(hasSession(), false);
    assert.equal(isSessionExpired(now + SESSION_MAX_MS + 10_000), false);
  } finally {
    delete globalThis.localStorage;
    delete globalThis.sessionStorage;
  }
});

test('stored expiry is enforced on restore and legacy sessions get one settled deadline', () => {
  const local = memoryStorage();
  const session = memoryStorage();
  globalThis.localStorage = local;
  globalThis.sessionStorage = session;
  const now = 5_000_000;
  try {
    setTokens('valid-access', 'valid-refresh');
    // A deadline persisted by an earlier page load expires even with valid tokens.
    local.setItem('mealmate-session-exp', String(now - 1));
    assert.equal(isSessionExpired(now), true);

    // Sessions created before expiry tracking were active: establish one deadline
    // and enforce the same deadline on later checks.
    local.removeItem('mealmate-session-exp');
    assert.equal(isSessionExpired(now), false);
    assert.equal(local.getItem('mealmate-session-exp'), String(now + SESSION_MAX_MS));
    assert.equal(isSessionExpired(now + SESSION_MAX_MS - 1), false);
    assert.equal(isSessionExpired(now + SESSION_MAX_MS), true);
  } finally {
    apiLogout();
    delete globalThis.localStorage;
    delete globalThis.sessionStorage;
  }
});
