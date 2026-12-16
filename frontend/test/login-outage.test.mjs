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
  globalThis.setTimeout = (...args) => original(...args).unref();
  globalThis.fetch = async () => new Response('Bad Gateway', {status:502});
  try {
    await apiLogin('member@example.test', 'test-password');
    assert.equal(inline.textContent, '');
    assert.equal(popup.length, 1);
    assert.match(popup[0].innerHTML, /The server is unavailable/);
  } finally {
    globalThis.setTimeout = original;
  }
});

test('sign-in completes before dashboard data and a failed dashboard load keeps the session', async () => {
  mockToast();
  const requests = [];
  let completeBootstrap;
  const pendingBootstrap = new Promise(resolve => { completeBootstrap = resolve; });
  const json = data => Response.json(data);
  globalThis.fetch = async (url, opts) => {
    const request = new URL(url, 'https://example.test');
    const path = request.pathname;
    requests.push(path);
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
  globalThis.setTimeout = (...args) => original(...args).unref();
  try {
    await apiLogin('member@example.test', 'test-password');
    assert.deepEqual(requests, ['/api/auth/login', '/api/bootstrap']);
    assert.equal(hasSession(), true);
    assert.equal(S.restoring, 'workspace');
    completeBootstrap(new Response('Bad Gateway', {status: 502}));
    await new Promise(resolve => setImmediate(resolve));
    assert.match(S.apiErr, /The server is unavailable/);
    assert.equal(hasSession(), true);

    await loadSignedInWorkspace();
    assert.equal(S.user, 27);
    assert.equal(S.restoring, false);
    assert.equal(S.apiErr, '');
    assert.equal(requests.filter(path => path === '/api/auth/login').length, 1);
  } finally {
    apiLogout();
    globalThis.setTimeout = original;
  }
});
