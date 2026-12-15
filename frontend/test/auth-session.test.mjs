import assert from 'node:assert/strict';
import test from 'node:test';
import { apiFetch, hasSession, getRefreshToken, setTokens } from '../js/api/client.js';
import { apiLogout, IDLE_TIMEOUT_MS, isSessionIdle, touchSession } from '../js/api/auth.js';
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
