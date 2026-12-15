import assert from 'node:assert/strict';
import test from 'node:test';
import { marsCalc } from '../js/domain/mars.js';
import { marsInner, marsSelection, marsV } from '../js/pages/mars-statement.js';
import { openMailer } from '../js/components/mailer.js';
import { RM, S, SRV, U } from '../js/state/store.js';

test('Mars reports combine server balances and keep member views private', () => {
  const month = S.month;
  U.push(
    {id: 1, n: 'Meal Member', e: 'meal@example.test', s: 'active', r: 'member'},
    {id: 2, n: 'Room Member', e: 'room@example.test', s: 'active', r: 'super'},
  );
  RM.items.push({m: month, id: 4, type: 'rent', amt: 2000, split: 'equal', ids: [1, 2]});
  Object.assign(SRV, {
    month,
    settlement: {totalCost: 2000, totalMeals: 20, mealRate: 100, memberBazarTotal: 2000, totalPaid: 100,
      rows: [{userId: 1, meals: 20, mealCost: 2000, bazarSpent: 2000, paid: 100}]},
    room: {total: 2000, collected: 0, rows: [
      {userId: 1, shares: {4: 1000}, total: 1000, paid: 0, due: 1000},
      {userId: 2, shares: {4: 1000}, total: 1000, paid: 0, due: 1000},
    ]},
  });
  const report = marsCalc(month);
  assert.deepEqual(report.rows.map((row) => row.due), [900, 1000]);
  assert.match(marsInner(report, null, month), /৳1,900.00/);

  S.user = 1;
  S.msv = 'all';
  assert.equal(marsSelection(report).u.id, 1);
  assert.doesNotMatch(marsV(), /Room Member|mailmars/);
  assert.match(marsV(), /marspdf[\s\S]*marspng/);

  S.user = 2;
  openMailer('mars');
  assert.deepEqual(S.ml.sel, [1, 2]);
  S.msv = '2';
  openMailer('mars');
  assert.deepEqual(S.ml.sel, [2]);
});

test('receipt follows room, meal and bazar, then deductions and live balance', () => {
  const month = S.month;
  SRV.settlement.rows[0] = {userId: 1, meals: 12.25, mealCost: 4234.73, bazarSpent: 5322, paid: 0};
  SRV.room.rows[0] = {userId: 1, shares: {4: 3888.50}, total: 3888.50, paid: 0};
  let report = marsCalc(month);
  let html = marsInner(report, report.rows[0], month);
  assert.ok(html.indexOf('Room bills') < html.indexOf('Meals and bazar'));
  assert.ok(html.indexOf('Meals and bazar') < html.indexOf('Balance calculation'));
  assert.match(html, /− ৳5,322.00/);
  assert.match(html, /Amount due<\/th>[\s\S]*৳2,801.23/);
  assert.doesNotMatch(html, /Meal payments|Room payments|৳0.00/);
  SRV.room.rows[0].paid = 3000;
  report = marsCalc(month);
  html = marsInner(report, report.rows[0], month);
  assert.match(html, /Room payments[\s\S]*− ৳3,000.00/);
  assert.match(html, /Amount to receive<\/th>[\s\S]*\+ ৳198.77/);
  SRV.room.rows[0].paid = 2801.23;
  report = marsCalc(month);
  assert.equal(report.rows[0].due, 0);
});
