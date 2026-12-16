import assert from 'node:assert/strict';
import test from 'node:test';
import { apiMutate, isMutating, refreshBootstrap, syncIfChanged } from '../js/api/bootstrap.js';
import { clearTokens, setTokens } from '../js/api/client.js';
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
