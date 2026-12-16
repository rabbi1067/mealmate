import assert from 'node:assert/strict';
import test from 'node:test';
import { apiLogin } from '../js/api/auth.js';

test('gateway errors appear only in a login toast with no inline error', async () => {
  const popup = [];
  const node = () => ({
    children: [], setAttribute(){}, remove(){}, addEventListener(){}, querySelector(){return {};},
    appendChild(child){popup.push(child);}
  });
  const inline = {textContent:''};
  globalThis.document = {
    body: node(), createElement: node, getElementById: id => id === 'tstk' ? node() : inline,
  };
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
