import assert from 'node:assert/strict';
import test from 'node:test';
import { clearTokens, setTokens } from '../js/api/client.js';
import { CUR } from '../js/core/calendar.js';
import { t } from '../js/i18n/i18n.js';
import { bazarList } from '../js/pages/bazar.js';
import { openBill, openBills } from '../js/pages/room-bills.js';
import { roomOv } from '../js/pages/room.js';
import { BIG, BZ, MEALS, PAID, RM, S, SRV, U } from '../js/state/store.js';

const MONTH = CUR;
const BILL_COUNT = 12;
let seq = 1;

function reset() {
  S.lang = 'en';
  S.month = MONTH;
  S.user = 1;
  S.modal = null;
  S.q = {};
  SRV.settlement = null;
  SRV.room = null;
  U.splice(
    0,
    U.length,
    { id: 1, n: 'Admin Member', r: 'super', s: 'active', ms: true, e: 'admin@example.test' },
    { id: 2, n: 'Second Member', r: 'member', s: 'active', ms: true, e: 'second@example.test' },
    { id: 3, n: 'Third Member', r: 'member', s: 'active', ms: true, e: 'third@example.test' },
  );
  MEALS[MONTH] = {};
  PAID[MONTH] = {};
  RM.paid[MONTH] = { 1: 3500, 2: 2500, 3: 0 };
  RM.items.splice(
    0,
    RM.items.length,
    { id: 501, m: MONTH, type: 'rent', name: '', split: 'equal', amt: 18000, ids: [1, 2, 3], cu: {}, auto: false, note: 'House rent', ts: 1 },
    { id: 502, m: MONTH, type: 'elec', name: '', split: 'equal', amt: 3200, ids: [1, 2, 3], cu: {}, auto: false, note: 'Electricity bill', ts: 2 },
    ...Array.from({ length: BILL_COUNT - 2 }, (_, i) => ({
      id: 503 + i,
      m: MONTH,
      type: 'other',
      name: `Utility & maintenance charge ${i + 1}`,
      split: 'equal',
      amt: 400 + i * 75,
      ids: [1, 2, 3],
      cu: {},
      auto: false,
      note: i % 2 ? `Longer note for item ${i + 1}` : '',
      ts: 3 + i,
    })),
  );
  const bazar = [];
  const big = [];
  for (const u of U) {
    for (let i = 0; i < 20; i++) {
      bazar.push({
        id: seq++,
        u: u.id,
        m: MONTH,
        d: 1 + (i % 28),
        a: 250 + ((i * 137) % 900),
        note: ['Rice, oil, spices and vegetables', 'Fish and chicken', 'Daily bazar', 'Gas cylinder'][i % 4],
        ts: 1_000_000 - i,
      });
    }
  }
  for (let i = 0; i < 15; i++) {
    big.push({
      id: seq++,
      m: MONTH,
      d: 1 + (i % 28),
      p: `Bulk item ${i + 1}`,
      q: 5 + i,
      a: 1000 + i * 125,
      ts: 1_000_000 - i,
    });
  }
  BZ.splice(0, BZ.length, ...bazar);
  BIG.splice(0, BIG.length, ...big);
}

test('room overview keeps one bill action entry point and scales its bill columns', () => {
  reset();
  const html = roomOv();
  assert.doesNotMatch(html, /data-a="rbedit"/);
  assert.doesNotMatch(html, /data-a="rbdel"/);
  assert.doesNotMatch(html, /r-act/);
  assert.equal((html.match(/data-a="rmanage"/g) || []).length, 1);
  assert.equal((html.match(/class="r-bill-chip"/g) || []).length, BILL_COUNT);
  assert.match(html, /class="r-bills-bar" role="list" aria-label="[^"]+" tabindex="0"/);
  assert.match(html, /class="rdt tw room-table-wrap"/);
  assert.match(html, /class="rtb room-shares-table" style="min-width:2240px"/);
  // Paid control appears once in the desktop table and once in mobile cards.
  assert.equal((html.match(/data-a="rpaid"/g) || []).length, 6);

  S.user = 2;
  const member = roomOv();
  assert.doesNotMatch(member, /data-a="(?:rmanage|rbedit|rbdel)"/);
  assert.doesNotMatch(member, /class="r-bill-chip"/);
});

test('manage bills list scrolls many bills and is the only edit/delete surface', () => {
  reset();
  openBills();
  assert.equal(S.modal.manage, true);
  assert.equal(S.modal.wide, true);
  const html = S.modal.pre();
  assert.equal((html.match(/data-a="rbadd"/g) || []).length, 1);
  assert.equal((html.match(/data-a="rbedit"/g) || []).length, BILL_COUNT);
  assert.equal((html.match(/data-a="rbdel"/g) || []).length, BILL_COUNT);
  assert.equal((html.match(/class="bml-row"/g) || []).length, BILL_COUNT);
  assert.match(html, /class="bml-list" role="list" aria-label="[^"]+" tabindex="0"/);
  assert.match(html, /aria-label="[^"]+" tabindex="0">/);

  RM.items.splice(0, RM.items.length);
  const empty = S.modal.pre();
  assert.match(empty, /class="bml-empty"/);
  assert.doesNotMatch(empty, /data-a="(?:rbedit|rbdel)"/);
  assert.equal((empty.match(/data-a="rbadd"/g) || []).length, 1);
  S.modal = null;
});

test('bazar lists bound many entries and keep edit/delete paired per row', () => {
  reset();
  const html = bazarList();
  assert.equal((html.match(/class="card bzc"/g) || []).length, 3);
  assert.equal((html.match(/class="card sp2"/g) || []).length, 1);
  assert.equal((html.match(/class="tw cp boro-bzt bzt-scroll"/g) || []).length, 1);
  assert.equal((html.match(/class="tw cp bzt bzt-scroll bzt-member"/g) || []).length, 3);
  assert.equal((html.match(/<table class="rt">/g) || []).length, 4);
  assert.equal((html.match(new RegExp(`data-l="${t('note')}"`, 'g')) || []).length, 60);
  assert.equal((html.match(new RegExp(`data-l="${t('actions')}"`, 'g')) || []).length, 75);
  assert.equal((html.match(/data-a="bedit"/g) || []).length, 60);
  assert.equal((html.match(/data-a="bdel"/g) || []).length, 60);
  assert.equal((html.match(/data-a="gedit"/g) || []).length, 15);
  assert.equal((html.match(/data-a="gdel"/g) || []).length, 15);
  assert.equal((html.match(/<span class="ac2">/g) || []).length, 60 + 15);
  assert.match(html, /20 Entries/);
});

test('saving an edit opened from manage bills returns to the manage list', async () => {
  reset();
  const toastNode = () => ({
    setAttribute() {},
    querySelector: () => ({}),
    addEventListener() {},
    appendChild() {},
    children: [],
    firstChild: { remove() {} },
  });
  const hadDocument = Object.prototype.hasOwnProperty.call(globalThis, 'document');
  const previousDocument = globalThis.document;
  const notices = [];
  globalThis.document = {
    getElementById: (id) =>
      id === 'tstk'
        ? { ...toastNode(), appendChild: (node) => notices.push(node.innerHTML) }
        : null,
    querySelectorAll: () => [],
    createElement: toastNode,
  };
  setTokens('access-token', 'refresh-token');
  const calls = [];
  globalThis.fetch = async (url, opts) => {
    calls.push([String(url), opts?.method || 'GET']);
    if (String(url).includes('/api/bootstrap')) {
      return Response.json({
        month: MONTH,
        revision: 'test-revision',
        currentUser: { id: 1, n: 'Admin Member', r: 'super', s: 'active', ms: true },
        users: [{ id: 1, n: 'Admin Member', r: 'super', s: 'active', ms: true }],
      });
    }
    return Response.json({ entry: { id: 501 } });
  };
  const timers = [];
  const realSetTimeout = globalThis.setTimeout;
  globalThis.setTimeout = (fn, ms, ...args) => {
    const t = realSetTimeout(fn, ms, ...args);
    timers.push(t);
    return t;
  };
  try {
    const target = RM.items[0];
    openBill(target.id, undefined, true);
    const form = S.modal;
    assert.equal(form.dm, 1);
    form._busy = true;
    form.fn({
      type: 'rent',
      split: 'equal',
      name: '',
      amt: '18500',
      note: 'Updated house rent',
      p1: '1',
      p2: '1',
      p3: '1',
    });
    assert.equal(target.amt, 18500);
    assert.equal(calls[0][0], '/api/room/bills/501');
    assert.equal(calls[0][1], 'PUT');
    S.modal = null; // background-save path closes the editor before mok redraws
    for (let i = 0; i < 40 && !S.modal; i++) await new Promise((r) => realSetTimeout(r, 5));
    assert.equal(S.modal?.manage, true);
    assert.match(S.modal.pre(), /Updated house rent/);
    S.modal = null;
  } finally {
    globalThis.setTimeout = realSetTimeout;
    timers.forEach((t) => clearTimeout(t));
    clearTokens();
    S.modal = null;
    globalThis.fetch = undefined;
    if (hadDocument) globalThis.document = previousDocument;
    else delete globalThis.document;
  }
});
