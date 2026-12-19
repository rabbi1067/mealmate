import assert from 'node:assert/strict';
import test from 'node:test';
import { clearTokens, setTokens } from '../js/api/client.js';
import { CUR } from '../js/core/calendar.js';
import { fm } from '../js/core/format.js';
import { t } from '../js/i18n/i18n.js';
import { bazarList } from '../js/pages/bazar.js';
import { openBill, openBills } from '../js/pages/room-bills.js';
import { roomOv } from '../js/pages/room.js';
import { roomSt } from '../js/pages/room-statement.js';
import { rbal, rcalc } from '../js/domain/room.js';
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

test('room overview lists members with wrapped shares and no wide bill matrix', () => {
  reset();
  const html = roomOv();
  assert.doesNotMatch(html, /data-a="rbedit"/);
  assert.doesNotMatch(html, /data-a="rbdel"/);
  assert.doesNotMatch(html, /r-act/);
  assert.doesNotMatch(html, /room-shares-table|class="rdt |min-width:2240px/);
  assert.equal((html.match(/data-a="rmanage"/g) || []).length, 1);
  assert.equal((html.match(/data-a="rbadd"/g) || []).length, 1);
  assert.equal((html.match(/class="r-bill-chip"/g) || []).length, BILL_COUNT);
  assert.match(html, /class="r-bills-bar" role="list" aria-label="[^"]+"/);
  assert.doesNotMatch(html, /class="r-bills-bar"[^>]*tabindex/);
  assert.equal((html.match(/class="r-mem" role="listitem"/g) || []).length, 3);
  assert.equal((html.match(/class="r-share"/g) || []).length, 3 * BILL_COUNT);
  // Paid appears once per member row (no duplicated desktop/mobile table).
  assert.equal((html.match(/data-a="rpaid"/g) || []).length, 3);
  assert.match(html, /class="r-mem r-mem-head"/);

  S.user = 2;
  const member = roomOv();
  assert.doesNotMatch(member, /data-a="(?:rmanage|rbedit|rbdel|rbadd|rpaid)"/);
  assert.doesNotMatch(member, /r-ov-actions/);
});

test('room balance badges never label an overpaid or settled member as due', () => {
  reset();
  const total = rcalc(MONTH).rows[0].tot;
  const advance = rbal(-(50000 - total), total, 50000);
  assert.equal(advance.kind, 'advance');
  assert.equal(advance.cls, 'ok');
  assert.match(advance.text, /^Advance /);
  assert.doesNotMatch(advance.text, /Due/);
  const settled = rbal(0, total, total);
  assert.equal(settled.kind, 'settled');
  assert.match(settled.text, /^Settled$/);
  const due = rbal(525, total, total - 525);
  assert.equal(due.kind, 'due');
  assert.match(due.text, /^Due ৳525$/);

  RM.paid[MONTH] = { 1: 50000, 2: total, 3: total - 525 };
  const html = roomOv();
  assert.match(html, new RegExp(`class="ch ok">Advance ${fm(50000 - total).replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}<`));
  assert.match(html, /class="ch ok">Settled</);
  assert.match(html, /class="ch w">Due ৳525</);
  assert.doesNotMatch(html, /Due -|Due ৳-/);

  S.user = 1;
  assert.match(roomSt(), /data-a="mailrm"/);
  assert.doesNotMatch(roomSt(), /rmailrm/);
  S.user = 2;
  assert.doesNotMatch(roomSt(), /data-a="mailrm"/);
});

test('room roster includes every active meal-sheet member in every month', () => {
  reset();
  U.push(
    { id: 4, n: 'New Member', r: 'member', s: 'active', ms: true, e: 'new@example.test' },
    { id: 5, n: 'Blocked Member', r: 'member', s: 'blocked', ms: true, e: 'blocked@example.test' },
    { id: 6, n: 'Off Sheet Member', r: 'member', s: 'active', ms: false, e: 'off@example.test' },
  );
  const other = '2025-01';
  RM.paid[other] = { 4: 100 };
  const past = rcalc(other);
  assert.deepEqual(past.rows.map((r) => r.u.id), [1, 2, 3, 4]);
  const newbie = past.rows.find((r) => r.u.id === 4);
  assert.equal(newbie.tot, 0);
  assert.equal(newbie.paid, 100);
  assert.equal(rbal(newbie.due, newbie.tot, newbie.paid).kind, 'advance');

  const cur = rcalc(MONTH);
  const withNew = cur.rows.find((r) => r.u.id === 4);
  assert.equal(withNew.tot, 0);
  assert.equal(withNew.sh[501], 0);
  const html = roomOv();
  assert.match(html, /New Member/);
  assert.match(html, new RegExp(t('rnoshare')));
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
