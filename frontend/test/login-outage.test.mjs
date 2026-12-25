import assert from 'node:assert/strict';
import test from 'node:test';
import { apiLogin, apiLogout, loadSignedInWorkspace } from '../js/api/auth.js';
import { hasBootstrap } from '../js/api/bootstrap.js';
import { hasSession } from '../js/api/client.js';
import { CUR } from '../js/core/calendar.js';
import { S, U } from '../js/state/store.js';

const signedInBootstrap = () => ({
  month: CUR,
  currentUser: {
    id: 27,
    name: 'Member One',
    email: 'member@example.test',
    role: 'member',
    status: 'active',
    mealSheetEnabled: true,
  },
  users: [
    {
      id: 27,
      name: 'Member One',
      email: 'member@example.test',
      role: 'member',
      status: 'active',
      mealSheetEnabled: true,
      hasPhoto: true,
      photoVersion: 1700000000000,
    },
  ],
  meals: {},
  paid: {},
  payments: [],
  bazar: [],
  boroBazar: [],
  notifications: [],
  activityLogs: [],
  slips: [],
  bazarDates: [],
  wifi: [],
  settings: { closeDay: 1, budget: 0, emailReminders: false },
});

function mockToast() {
  const popup = [];
  const node = () => ({
    children: [], setAttribute(){}, remove(){}, addEventListener(){}, querySelector(){return {};},
    classList: { add(){}, remove(){} },
    appendChild(child){popup.push(child);}
  });
  const inline = {textContent:''};
  globalThis.document = {
    body: node(), createElement: node, getElementById: id => id === 'tstk' ? node() : inline,
  };
  return { popup, inline };
}

test('gateway errors appear only in a login toast with no inline error', async () => {
  const { popup, inline } = mockToast();
  const original = globalThis.setTimeout;
  const delays = [];
  globalThis.setTimeout = (fn, ms, ...rest) => {
    delays.push(ms);
    return original(fn, ms, ...rest).unref();
  };
  globalThis.fetch = async () => new Response('Bad Gateway', {status:502});
  try {
    await apiLogin('member@example.test', 'test-password');
    assert.equal(inline.textContent, '');
    assert.equal(popup.length, 1);
    assert.match(popup[0].innerHTML, /The server is unavailable/);
    // A cold Render instance must not be cut off by the old 15s client timeout.
    assert.ok(delays.includes(75000), 'cold login must allow a 75s cold start: ' + delays.join(','));
  } finally {
    globalThis.setTimeout = original;
  }
});

test('login retries one transient gateway failure, keeps the long timeout, and never retries a timeout', async () => {
  mockToast();
  const original = globalThis.setTimeout;
  const delays = [];
  globalThis.setTimeout = (fn, ms, ...rest) => {
    delays.push(ms);
    return original(fn, ms, ...rest).unref();
  };
  let loginCalls = 0;
  globalThis.fetch = async (url) => {
    const request = new URL(url, 'https://example.test');
    if (request.pathname === '/api/ping') return Response.json({ ok: true });
    if (request.pathname === '/api/auth/login') {
      loginCalls++;
      if (loginCalls === 1) return Response.json(
        { error: { code: 'SERVER_BUSY', message: 'The server is busy right now.' } },
        { status: 503 },
      );
      return Response.json({
        accessToken: 'test-access',
        refreshToken: 'test-refresh',
        user: signedInBootstrap().currentUser,
        bootstrap: signedInBootstrap(),
      });
    }
    return new Response('Not found', { status: 404 });
  };
  try {
    // Warm the backend first: login still gets the full 75s budget, not 20s.
    const { warmBackend } = await import('../js/api/client.js');
    await warmBackend();
    await apiLogin('member@example.test', 'test-password');
    assert.equal(loginCalls, 2, 'one retry after the transient 503');
    assert.equal(hasSession(), true);
    assert.equal(S.user, 27);
    assert.ok(delays.includes(75000), 'login keeps the long timeout even when warm: ' + delays.join(','));
    assert.ok(delays.includes(1200), 'retry waits briefly before the second attempt: ' + delays.join(','));

    apiLogout();
    // A timeout/abort must not be retried (the server may still be processing it).
    loginCalls = 0;
    globalThis.fetch = async (url) => {
      const request = new URL(url, 'https://example.test');
      if (request.pathname === '/api/auth/login') {
        loginCalls++;
        return new Promise((_, reject) => {
          const err = new Error('aborted');
          err.name = 'AbortError';
          reject(err);
        });
      }
      return new Response('Not found', { status: 404 });
    };
    await apiLogin('member@example.test', 'test-password');
    assert.equal(loginCalls, 1, 'timeouts are not retried');
    assert.equal(hasSession(), false);
  } finally {
    apiLogout();
    globalThis.setTimeout = original;
  }
});

test('sign-in completes before dashboard data and a failed dashboard load keeps the session', async () => {
  mockToast();
  const requests = [];
  const urls = [];
  let completeBootstrap;
  const pendingBootstrap = new Promise(resolve => { completeBootstrap = resolve; });
  const json = data => Response.json(data);
  globalThis.fetch = async (url, opts) => {
    const request = new URL(url, 'https://example.test');
    const path = request.pathname;
    requests.push(path);
    urls.push(request.pathname + request.search);
    if (path === '/api/auth/login') {
      assert.equal(request.searchParams.get('bootstrap'), '1');
      assert.equal(request.searchParams.get('month'), CUR);
      return json({accessToken: 'test-access', refreshToken: 'test-refresh'});
    }
    if (path === '/api/bootstrap') {
      assert.equal(opts.headers.Authorization, 'Bearer test-access');
      if (requests.filter(item => item === path).length === 1) return pendingBootstrap;
      return json({currentUser: {id: 27}, users: []});
    }
    return new Response('Not found', {status: 404});
  };
  const original = globalThis.setTimeout;
  const delays = [];
  globalThis.setTimeout = (fn, ms, ...rest) => {
    delays.push(ms);
    return original(fn, ms, ...rest).unref();
  };
  try {
    await apiLogin('member@example.test', 'test-password');
    assert.deepEqual(requests, ['/api/auth/login', '/api/bootstrap']);
    assert.equal(hasSession(), true);
    assert.equal(S.restoring, 'workspace');
    // First dashboard load requests only the light dashboard payload.
    const bootUrl = new URL(
      urls[1],
      'https://example.test',
    );
    assert.equal(bootUrl.searchParams.get('dashboardOnly'), 'true');
    completeBootstrap(new Response('Bad Gateway', {status: 502}));
    await new Promise(resolve => setImmediate(resolve));
    assert.match(S.apiErr, /The server is unavailable/);
    assert.equal(hasSession(), true);
    assert.ok(delays.includes(75000), 'cold login allows the Render cold start: ' + delays.join(','));
    assert.ok(delays.includes(20000), 'warm dashboard load uses the shorter timeout: ' + delays.join(','));

    await loadSignedInWorkspace();
    assert.equal(S.user, 27);
    assert.equal(S.restoring, false);
    assert.equal(S.apiErr, '');
    assert.equal(requests.filter(path => path === '/api/auth/login').length, 1);
    // Retry after the 502 must not leave the app stuck in the restoring state.
    assert.equal(S.restoring, false);
  } finally {
    apiLogout();
    globalThis.setTimeout = original;
  }
});

test('inline login bootstrap paints the workspace without a second request', async () => {
  mockToast();
  const urls = [];
  globalThis.fetch = async (url) => {
    const request = new URL(url, 'https://example.test');
    urls.push(request.pathname + request.search);
    if (request.pathname === '/api/auth/login') {
      assert.equal(request.searchParams.get('bootstrap'), '1');
      assert.equal(request.searchParams.get('month'), CUR);
      assert.equal(request.searchParams.get('dashboardOnly'), 'true');
      return Response.json({
        accessToken: 'test-access',
        refreshToken: 'test-refresh',
        user: signedInBootstrap().currentUser,
        bootstrap: signedInBootstrap(),
      });
    }
    return new Response('Not found', { status: 404 });
  };
  try {
    await apiLogin('member@example.test', 'test-password');
    assert.equal(urls.length, 1, 'first paint must not wait for a separate bootstrap: ' + urls.join(','));
    assert.match(urls[0], /^\/api\/auth\/login\?bootstrap=1&month=[^&]+&dashboardOnly=true$/);
    assert.equal(hasSession(), true);
    assert.equal(hasBootstrap(CUR), true);
    assert.equal(S.restoring, false);
    assert.equal(S.apiErr, '');
    assert.equal(S.user, 27);
    assert.equal(S.page, 'dash');
    const me = U.find((u) => u.id === 27);
    assert.equal(me.hp, true);
    assert.equal(me.pv, 1700000000000);
    assert.equal(me.pic, '');
  } finally {
    apiLogout();
  }
});

test('an invalid inline bootstrap falls back to loading the workspace', async () => {
  mockToast();
  const urls = [];
  let release;
  const gate = new Promise((resolve) => { release = resolve; });
  globalThis.fetch = async (url) => {
    const request = new URL(url, 'https://example.test');
    urls.push(request.pathname);
    if (request.pathname === '/api/auth/login')
      return Response.json({
        accessToken: 'test-access',
        refreshToken: 'test-refresh',
        user: signedInBootstrap().currentUser,
        bootstrap: {},
      });
    if (request.pathname === '/api/bootstrap') {
      await gate;
      return Response.json(signedInBootstrap());
    }
    return new Response('Not found', { status: 404 });
  };
  try {
    await apiLogin('member@example.test', 'test-password');
    assert.deepEqual(urls, ['/api/auth/login', '/api/bootstrap']);
    assert.equal(S.restoring, 'workspace');
    release();
    await loadSignedInWorkspace();
    assert.equal(S.restoring, false);
    assert.equal(S.apiErr, '');
    assert.equal(U.find((u) => u.id === 27).hp, true);
    assert.equal(S.user, 27);
  } finally {
    apiLogout();
  }
});
