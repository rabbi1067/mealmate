import { calc } from './calc.js';
import { rcalc, ramt, rname } from './room.js';
import { sum } from '../core/utils.js';
import { SRV, uf } from '../state/store.js';
import { t } from '../i18n/i18n.js';

const cents = (amount) => Math.round(amount * 100);

export function marsCalc(month) {
  const meal = calc(month);
  const room = rcalc(month);
  if (SRV.month === month && Array.isArray(SRV.settlement?.rows)) {
    meal.rows = SRV.settlement.rows.flatMap((row) => {
      const u = uf(row.userId);
      return u ? [{ u, tm: row.meals, mc: row.mealCost, sp: row.bazarSpent, paid: row.paid,
        due: (cents(row.mealCost) - cents(row.bazarSpent) - cents(row.paid)) / 100 }] : [];
    });
    meal.paid = SRV.settlement.totalPaid ?? meal.paid;
  }
  if (SRV.month === month && SRV.room) {
    room.rows = SRV.room.rows.flatMap((row) => {
      const u = uf(row.userId);
      return u ? [{ u, sh: row.shares, tot: row.total, paid: row.paid, due: row.due }] : [];
    });
    room.total = SRV.room.total ?? room.total;
    room.paid = SRV.room.collected ?? room.paid;
  }
  const members = new Map([...meal.rows, ...room.rows].map((row) => [row.u.id, { u: row.u }]));
  for (const row of meal.rows) members.get(row.u.id).meal = row;
  for (const row of room.rows) members.get(row.u.id).room = row;

  const rows = [...members.values()].map((row) => ({
    ...row,
    due: (cents(row.meal?.due ?? 0) + cents(row.room?.due ?? 0)) / 100,
  }));
  return { meal, room, rows };
}

export function marsLines(report, row) {
  const { meal, room } = report;
  const roomTotal = row ? row.room?.tot ?? 0 : room.total;
  const mealCost = row ? row.meal?.mc ?? 0 : meal.cost;
  return [
    ...room.items.flatMap((bill) => {
      const share = row ? row.room?.sh[bill.id] ?? 0 : ramt(bill);
      return !row || share ? [[rname(bill), share]] : [];
    }),
    [t('marsRoomTotal'), roomTotal],
    [t('mealCharge'), mealCost],
    [t('marsTotalCharges'), (cents(roomTotal) + cents(mealCost)) / 100],
    [t('receiptBazarPaid'), row ? row.meal?.sp ?? 0 : meal.bs],
    [t('marsMealPaid'), row ? row.meal?.paid ?? 0 : meal.paid],
    [t('marsRoomPaid'), row ? row.room?.paid ?? 0 : room.paid],
  ];
}

export function marsBalances(report, row) {
  if (row) {
    const label = row.due > 0 ? 'receiptDue' : row.due < 0 ? 'receiptRefund' : 'receiptSettled';
    return [[t(label), Math.abs(row.due)]];
  }
  return [
    [t('receiptDue'), sum(report.rows.map((member) => Math.max(member.due, 0)))],
    [t('receiptRefund'), sum(report.rows.map((member) => Math.max(-member.due, 0)))],
  ];
}
