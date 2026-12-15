import assert from 'node:assert/strict';
import test from 'node:test';
import { compactMoney } from '../js/core/format.js';
import { calc } from '../js/domain/calc.js';
import { indInner, stmtV } from '../js/pages/settlement.js';
import { BZ, MEALS, PAID, S, SRV, U } from '../js/state/store.js';

test('member market payments offset meal costs in the statement', () => {
  const month = S.month;
  U.push(...[1, 2].map(id => ({ id, ms: true, s: 'active', n: 'Member ' + id, e: '' })));
  MEALS[month] = { 1: [40], 2: [60] };
  BZ.push({ m: month, u: 1, a: 3000, d: 1, ts: 1 }, { m: month, u: 2, a: 2000, d: 1, ts: 1 });

  const statement = calc(month);
  assert.equal(statement.rate, 50);
  assert.deepEqual(statement.rows.map(r => r.due), [-1000, 1000]);
  assert.match(indInner(statement, 1), /Amount to receive/);
  assert.match(indInner(statement, 2), /Amount due/);

  const receipt = indInner(statement, 1);
  assert.ok(receipt.indexOf('receipt-bazar-total') < receipt.indexOf('receipt-cost'));
  assert.doesNotMatch(receipt, /receipt-summary/);
  const cards = receipt.slice(receipt.indexOf('receipt-kpis'), receipt.indexOf('<h4>'));
  for (const label of ['Meals', 'Meal rate', 'Meal cost', 'Bazar paid by member', 'Paid', 'Final balance']) {
    assert.ok(cards.includes(label), label);
  }
  assert.match(receipt, /Less total bazar/);
  S.lang = 'bn';
  assert.match(indInner(statement, 1), /পাবেন/);
  assert.match(indInner(statement, 2), /বাকি আছে/);
  S.lang = 'en';

  PAID[month] = { 2: 1000 };
  assert.match(indInner(calc(month), 2), /Settled/);

  // Older servers sent the full meal charge as due even when bazar was paid.
  SRV.month = month;
  SRV.settlement = { rows: [{ userId: 1, meals: 12.25, mealCost: 1831.85, bazarSpent: 222, due: 1831.85 }] };
  assert.equal(calc(month).rows[0].due, 1609.85);
  assert.match(indInner(calc(month), 1), /1,609.85/);

  SRV.settlement = null;
  U.push({ id: 3, ms: true, s: 'active', n: 'Third member' });
  MEALS[month] = { 1: [1], 2: [1], 3: [1] };
  BZ.splice(0, BZ.length, { m: month, u: 1, a: 1, d: 1, ts: 1 });
  PAID[month] = {};
  const fractional = calc(month);
  assert.equal(fractional.rows.reduce((sum, r) => sum + Math.round(r.due * 100), 0), 0);
  assert.match(indInner(fractional, 2), /Amount due/);
});

test('settlement picker keeps names and large balances in separate elements', () => {
  S.lang = 'en';
  assert.equal(compactMoney(9999.99), '৳9,999.99');
  assert.equal(compactMoney(10000), '৳10,000.00');
  assert.equal(compactMoney(19999.99), '৳19,999.99');
  assert.equal(compactMoney(20000), '৳20K');
  assert.equal(compactMoney(20500), '৳20.5K');
  assert.equal(compactMoney(1000000), '৳1M');
  U[0].r = 'super';
  U[0].n = 'Fazley Rabbi with a very long member name';
  S.user = U[0].id;
  S.sv = U[0].id;
  PAID[S.month] = { [U[0].id]: 20500 };
  const html = stmtV();
  assert.match(html, /settlement-name/);
  assert.match(html, /settlement-selected-balance/);
  assert.match(html, /aria-label="Fazley Rabbi with a very long member name/);
  // Mobile options contain the member name, with the balance shown below.
  const option = html.match(/<option value="1"[^>]*>(.*?)<\/option>/)[1];
  assert.equal(option, U[0].n);
  S.lang = 'bn';
  assert.equal(compactMoney(20500), '৳২০.৫K');
  S.lang = 'en';
});
