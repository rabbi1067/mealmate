import { calc } from './calc.js';
import { rcalc, ramt, rname } from './room.js';
import { fdl } from '../core/format.js';
import { SRV, bz, uf } from '../state/store.js';
import { t } from '../i18n/i18n.js';

const cents = (amount) => Math.round(amount * 100);

export function marsCalc(month) {
  const meal = calc(month);
  const room = rcalc(month);
  if (SRV.month === month && Array.isArray(SRV.settlement?.rows)) {
    meal.rows = SRV.settlement.rows.flatMap((row) => {
      const u = uf(row.userId);
      return u ? [{ u, tm: row.meals, mc: row.mealCost, sp: row.bazarSpent, paid: row.paid }] : [];
    });
    meal.paid = SRV.settlement.totalPaid ?? meal.paid;
  }
  if (SRV.month === month && SRV.room) {
    room.rows = SRV.room.rows.flatMap((row) => {
      const u = uf(row.userId);
      return u ? [{ u, sh: row.shares, tot: row.total, paid: row.paid }] : [];
    });
    room.total = SRV.room.total ?? room.total;
    room.paid = SRV.room.collected ?? room.paid;
  }
  const members = new Map([...meal.rows, ...room.rows].map((row) => [row.u.id, { u: row.u }]));
  for (const row of meal.rows) members.get(row.u.id).meal = row;
  for (const row of room.rows) members.get(row.u.id).room = row;

  const rows = [...members.values()].map((row) => ({
    ...row,
    due: marsAmounts({ meal, room }, row).due,
  }));
  return { meal, room, rows, month };
}

function marsAmounts({ meal, room }, row) {
  const roomTotal = row ? row.room?.tot ?? 0 : room.total;
  const mealCost = row ? row.meal?.mc ?? 0 : meal.cost;
  const bazar = row ? row.meal?.sp ?? 0 : meal.bs;
  const mealPaid = row ? row.meal?.paid ?? 0 : meal.paid;
  const roomPaid = row ? row.room?.paid ?? 0 : room.paid;
  const gross = cents(roomTotal) + cents(mealCost);
  const due = (gross - cents(bazar) - cents(mealPaid) - cents(roomPaid)) / 100;
  return { roomTotal, mealCost, bazar, mealPaid, roomPaid, gross: gross / 100, due };
}

export function marsSections(report, row) {
  const { room, meal, month } = report;
  const { roomTotal, mealCost, bazar, mealPaid, roomPaid, gross } = marsAmounts(report, row);
  const roomBills = room.items.map((bill) => [rname(bill), row ? row.room?.sh[bill.id] ?? 0 : ramt(bill)]);
  const bazarEntries = row
    ? bz(month).filter((entry) => entry.u === row.u.id)
        .sort((a, b) => a.d - b.d || a.ts - b.ts)
        .map((entry) => [[fdl(month, entry.d), entry.note].filter(Boolean).join(' · '), entry.a])
    : [[t('receiptBazarPaid'), bazar], [t('marsSharedBazar'), meal.bg]];
  const nonzero = (lines) => lines.filter(([, amount]) => cents(amount));
  return [
    [t('marsRoomBills'), nonzero([...roomBills, [t('marsRoomTotal'), roomTotal]])],
    [t('marsMealBazar'), nonzero([
      [t('mealCharge'), mealCost], ...bazarEntries,
      ...(row ? [[t('receiptBazarTotal'), bazar]] : []),
    ])],
    [t('marsSummary'), nonzero([
      [t('marsTotalCharges'), gross],
      [t('receiptLessBazar'), -bazar],
      [t('marsMealPaid'), -mealPaid],
      [t('marsRoomPaid'), -roomPaid],
    ])],
  ].filter(([, lines]) => lines.length);
}

export function marsBalance(report, row) {
  const due = row ? row.due : marsAmounts(report, null).due;
  const label = due > 0 ? 'receiptDue' : due < 0 ? 'receiptRefund' : 'receiptSettled';
  return [t(label), Math.abs(due)];
}
