import assert from 'node:assert/strict';
import test from 'node:test';
import { apiLogin, apiLogout, loadSignedInWorkspace } from '../js/api/auth.js';
import { hasSession } from '../js/api/client.js';
import { S } from '../js/state/store.js';

function mockToast() {
  const popup = [];
  const node = () => ({
    children: [], setAttribute(){}, remove(){}, addEventListener(){}, querySelector(){return {};},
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
      assert.equal(request.search, '');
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
