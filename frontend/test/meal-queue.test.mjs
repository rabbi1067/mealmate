import assert from 'node:assert/strict';
import test from 'node:test';
import { isMutating, syncIfChanged } from '../js/api/bootstrap.js';
import { clearTokens, setTokens } from '../js/api/client.js';
import { CUR, TODAY } from '../js/core/calendar.js';
import { stepMeal } from '../js/pages/meal-sheet.js';
import { MEALS, S, U } from '../js/state/store.js';

const notices = [];
function stubDom() {
  const list = { innerHTML: '' };
  const stack = { appendChild: (node) => notices.push(node.innerHTML), children: [] };
  const toastNode = () => ({
    setAttribute() {},
    querySelector: () => ({}),
    addEventListener() {},
    classList: { add() {} },
    remove() {},
  });
  globalThis.document = {
    getElementById: (id) => (id === 'tstk' ? stack : id === 'lv' ? list : null),
    querySelectorAll: () => [],
    createElement: toastNode,
  };
  return list;
}

const tick = () => new Promise((resolve) => setImmediate(resolve));
async function until(cond, tries = 100) {
  for (let i = 0; i < tries && !cond(); i++) await tick();
  assert.equal(cond(), true, 'condition was not reached');
}

function setup(writes) {
  S.user = 1;
  S.page = 'meals';
  S.month = CUR;
  S.modal = null;
  S.restoring = false;
  S.msd = 0;
  S.q = {};
  U.length = 0;
  U.push({ id: 1, n: 'Admin', r: 'super', s: 'active', ms: true, e: 'a@x' });
  U.push({ id: 2, n: 'Member', r: 'member', s: 'active', ms: true, e: 'b@x' });
  MEALS[CUR] = { 1: [], 2: [] };
  globalThis.fetch = async (url, init) => {
    const path = String(url);
    if (path.startsWith('/api/bootstrap')) return Response.json({ unchanged: true });
    if (path === '/api/meals/day') {
      const body = JSON.parse(init.body);
      writes.push(body);
      return new Promise((resolve) => pendingResolvers.push(resolve));
    }
    throw new Error('unexpected request ' + path);
  };
}

const pendingResolvers = [];
const dayIndex = TODAY - 1;

test('rapid meal +/- clicks update once and coalesce into sequential PUTs', async () => {
  const setTimer = globalThis.setTimeout;
  globalThis.setTimeout = (...args) => setTimer(...args).unref();
  const list = stubDom();
  setTokens('access', 'refresh');
  const writes = [];
  setup(writes);
  pendingResolvers.length = 0;
  try {
    stepMeal(2, 1);
    stepMeal(2, 1);
    stepMeal(2, 1);
    // Each click renders the new value immediately; the pending value is 1.25.
    assert.equal(MEALS[CUR][2][dayIndex], 1.25);
    assert.match(list.innerHTML, /1\.25/);
    // Only the first PUT is in flight; the rest are coalesced behind it.
    assert.equal(writes.length, 1);
    assert.equal(writes[0].entries[0].value, 0.5);
    assert.equal(isMutating(), true);
    // Live sync must not run a stale bootstrap over the in-flight queue.
    assert.equal(await syncIfChanged(CUR), false);
    assert.equal(notices.length, 1);
    assert.doesNotMatch(notices[0], /Waiting for the server/);

    pendingResolvers.shift()(Response.json({ ok: true }));
    await until(() => writes.length === 2);
    assert.equal(writes[1].entries[0].value, 1.25);

    pendingResolvers.shift()(Response.json({ ok: true }));
    await until(() => !isMutating());
    await tick();
    assert.equal(writes.length, 2);
    assert.equal(MEALS[CUR][2][dayIndex], 1.25);
  } finally {
    while (pendingResolvers.length) pendingResolvers.shift()(Response.json({ ok: true }));
    clearTokens();
    globalThis.setTimeout = setTimer;
  }
});

test('a rejected meal PUT restores the confirmed value only when no newer edit exists', async () => {
  const setTimer = globalThis.setTimeout;
  globalThis.setTimeout = (...args) => setTimer(...args).unref();
  stubDom();
  setTokens('access', 'refresh');
  const writes = [];
  setup(writes);
  pendingResolvers.length = 0;
  notices.length = 0;
  try {
    stepMeal(2, 1);
    assert.equal(MEALS[CUR][2][dayIndex], 0.5);
    pendingResolvers.shift()(Response.json({ message: 'Conflict' }, { status: 409 }));
    await until(() => !isMutating());
    await tick();
    assert.equal(writes.length, 1);
    assert.equal(MEALS[CUR][2][dayIndex], 0);
    assert.equal(notices.length, 1);
    assert.match(notices[0], /Conflict/);
    assert.doesNotMatch(notices[0], /Waiting for the server/);
  } finally {
    while (pendingResolvers.length) pendingResolvers.shift()(Response.json({ ok: true }));
    clearTokens();
    globalThis.setTimeout = setTimer;
  }
});

test('a rejected meal PUT never clobbers a newer edit on the same cell', async () => {
  const setTimer = globalThis.setTimeout;
  globalThis.setTimeout = (...args) => setTimer(...args).unref();
  stubDom();
  setTokens('access', 'refresh');
  const writes = [];
  setup(writes);
  pendingResolvers.length = 0;
  notices.length = 0;
  try {
    stepMeal(2, 1);
    // A newer edit lands while the first PUT is still waiting on the server.
    MEALS[CUR][2][dayIndex] = 3;
    pendingResolvers.shift()(Response.json({ message: 'Conflict' }, { status: 409 }));
    await until(() => !isMutating());
    await tick();
    assert.equal(writes.length, 1);
    assert.equal(MEALS[CUR][2][dayIndex], 3);
    assert.match(notices[0], /Conflict/);
  } finally {
    while (pendingResolvers.length) pendingResolvers.shift()(Response.json({ ok: true }));
    clearTokens();
    globalThis.setTimeout = setTimer;
  }
});
