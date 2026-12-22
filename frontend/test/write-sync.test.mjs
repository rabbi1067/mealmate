import assert from 'node:assert/strict';
import test from 'node:test';
import { apiMutate, isMutating, refreshBootstrap, syncIfChanged } from '../js/api/bootstrap.js';
import { clearTokens, setTokens } from '../js/api/client.js';
import { mok } from '../js/components/modal.js';
import { toast } from '../js/components/toast.js';
import { S } from '../js/state/store.js';

test('write acknowledgement supplies the real ID without waiting for the month reload', async () => {
  const json = (body) => new Response(JSON.stringify(body));
  const month = S.month;
  let refreshStarted = false;
  let finishReload;
  globalThis.fetch = async (url) => {
    if (url === '/api/bazar') return json({ entry: { id: 97 } });
    refreshStarted = true;
    return new Promise((resolve) => { finishReload = () => resolve(json({ month, users: [] })); });
  };
  setTokens('access', 'refresh');
  S.modal = { dm: 1, _busy: true };
  const entry = { id: -1 };
  await apiMutate('/api/bazar', { method: 'POST', body: { month }, created: entry });
  assert.equal(entry.id, 97);
  assert.equal(isMutating(), false);
  assert.equal(refreshStarted, false);
  await new Promise((resolve) => setTimeout(resolve, 140));
  assert.equal(refreshStarted, true);
  finishReload();
  clearTokens();
  S.modal = null;
});

test('live sync sends its revision and keeps data when the server returns unchanged', async () => {
  const month = S.month;
  globalThis.fetch = async () => Response.json({ month, currentUser: { id: 2 }, users: [], revision: 'initial' });
  await refreshBootstrap(month, true, { fetchSummaries: false });
  globalThis.fetch = async (url) => {
    assert.equal(new URL(url, 'http://localhost').searchParams.get('revision'), 'initial');
    return new Response(JSON.stringify({ unchanged: true, revision: 'initial' }));
  };
  assert.equal(await syncIfChanged(month), false);
  assert.equal(S.user, 2);
});

test('an optimistic edit closes immediately, toasts once, and rolls back non-destructively when rejected', async () => {
  const notices = [];
  const toastNode = () => ({ setAttribute() {}, querySelector: () => ({}), addEventListener() {} });
  globalThis.document = {
    getElementById: id => id === 'tstk' ? { appendChild: node => notices.push(node.innerHTML), children: [] } : null,
    querySelectorAll: () => [],
    createElement: toastNode,
  };
  const setTimer = globalThis.setTimeout;
  globalThis.setTimeout = (...args) => setTimer(...args).unref();
  setTokens('access', 'refresh');
  let releaseWrite;
  let writes = 0;
  let amount = 100;
  globalThis.fetch = async (url) => {
    assert.equal(url, '/api/bazar/1');
    writes++;
    return new Promise(resolve => { releaseWrite = resolve; });
  };
  try {
    let write;
    S.modal = { dm: 1, fn: () => {
      amount = 200;
      write = apiMutate('/api/bazar/1', { method: 'PUT', rollback: () => { amount = 100; } });
      toast('Saved');
    } };
    mok();
    assert.equal(S.modal, null);
    assert.equal(amount, 200);
    assert.equal(writes, 1);
    assert.match(notices[0], /Saved/);
    assert.doesNotMatch(notices[0], /Waiting for the server/);

    releaseWrite(Response.json({ message: 'Conflict' }, { status: 409 }));
    await write;
    assert.equal(amount, 100);
    assert.match(notices[1], /Conflict/);
    assert.equal(notices.length, 2);
    assert.equal(isMutating(), false);
  } finally {
    clearTokens();
    globalThis.setTimeout = setTimer;
  }
});
