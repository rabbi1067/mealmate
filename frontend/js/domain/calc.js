// Meal money math for a month. Server dashboard/analytics/settlement
// values win when provided; otherwise computed from API collections.
// Only meal-sheet-enabled users are in the roster/calcs.
import { CUR, TODAY } from '../core/calendar.js';
import { dim, sum } from '../core/utils.js';
import { PAID, SRV, big, bz, mealsOf, roster } from '../state/store.js';

export function calc(m) {
  const D = dim(m),
    rows = roster(m).map((u) => ({
      u,
      ml: mealsOf(m, u.id),
      tm: sum(mealsOf(m, u.id)),
      sp: sum(
        bz(m)
          .filter((x) => x.u === u.id)
          .map((x) => x.a),
      ),
      paid: (PAID[m] || {})[u.id] || 0,
    }));
  let T_ = sum(rows.map((r) => r.tm)),
    bs = sum(bz(m).map((x) => x.a)),
    bg = sum(big(m).map((x) => x.a)),
    cost = bs + bg,
    rate = T_ ? cost / T_ : 0;
  rows.forEach((r) => {
    r.mc = r.tm * rate;
    r.due = r.mc - r.paid;
  });
  /* Server dashboard/analytics/settlement values win when provided.
   Accepted shapes (all optional): scalars totalCost|cost, mealRate|rate,
   totalMeals|meals, memberBazar|bazarTotal, boroBazar|boroBazarTotal,
   totalPaid|paid; rows|members|balances:[{userId|id,totalMeals|meals,
   spent|bazar,paid,mealCost|cost,due|balance}]. */
  if (SRV.month === m && (SRV.dashboard || SRV.analytics || SRV.settlement)) {
    const num = (o, ks) => {
      if (!o) return undefined;
      for (const k of ks) if (o[k] != null && isFinite(+o[k])) return +o[k];
      return undefined;
    };
    const src = [SRV.dashboard, SRV.analytics, SRV.settlement];
    const pick = (ks) => {
      let v;
      src.forEach((o) => {
        const x = num(o, ks);
        if (x !== undefined) v = x;
      });
      return v;
    };
    const sRows = [].concat(...src.map((o) => (o && (o.rows || o.members || o.balances)) || []));
    sRows.forEach((sr) => {
      const r = rows.find((x) => x.u.id == (sr.userId != null ? sr.userId : sr.id));
      if (!r) return;
      const tm = num(sr, ['totalMeals', 'meals', 'tm']);
      if (tm !== undefined) r.tm = tm;
      const sp = num(sr, ['bazarSpent', 'spent', 'bazar', 'sp']);
      if (sp !== undefined) r.sp = sp;
      const pd2 = num(sr, ['paid']);
      if (pd2 !== undefined) r.paid = pd2;
      const mc = num(sr, ['mealCost', 'cost', 'mc']);
      if (mc !== undefined) r.mc = mc;
      const due = num(sr, ['due', 'balance']);
      if (due !== undefined) r.due = due;
      else if (mc !== undefined) r.due = r.mc - r.paid;
    });
    const vCost = pick(['totalCost', 'cost']),
      vRate = pick(['mealRate', 'rate']),
      vT = pick(['totalMeals', 'meals', 'T']),
      vBs = pick(['memberBazar', 'bazarTotal', 'bs']),
      vBg = pick(['boroBazarTotal', 'boroBazar', 'bg']);
    if (vBs !== undefined) bs = vBs;
    if (vBg !== undefined) bg = vBg;
    if (vCost !== undefined) cost = vCost;
    else if (vBs !== undefined || vBg !== undefined) cost = bs + bg;
    if (vT !== undefined) T_ = vT;
    if (vRate !== undefined) rate = vRate;
    else if (vCost !== undefined && T_) rate = cost / T_;
    if (!sRows.length && vRate !== undefined)
      rows.forEach((r) => {
        r.mc = r.tm * rate;
        r.due = r.mc - r.paid;
      });
  }
  return {
    rows,
    T: T_,
    bs,
    bg,
    cost,
    rate,
    D,
    paid: sum(rows.map((r) => r.paid)),
    pd: Array.from({ length: D }, (_, d) => sum(rows.map((r) => r.ml[d] || 0))),
  };
}

export function balStatus(due, cost, paid) {
  if (due > 0.5) return { cls: 'w', kind: 'owes', amt: due };
  if (due < -0.5) return { cls: 'ok', kind: 'gets', amt: -due };
  if ((cost || 0) <= 0.005 && (paid || 0) <= 0.005) return { cls: 'l', kind: 'nodues', amt: 0 };
  return { cls: 'ok', kind: 'settled', amt: 0 };
}

export function fcast(c, m) {
  const D = c.D;
  let el = 0;
  c.pd.forEach((v, i) => {
    if (v > 0) el = i + 1;
  });
  bz(m).forEach((x) => {
    if (x.d > el) el = x.d;
  });
  el = m === CUR ? Math.min(Math.max(el, 1), TODAY) : D;
  el = Math.max(1, el);
  const md = sum(c.pd.slice(0, el)),
    bd = sum(
      bz(m)
        .filter((x) => x.d <= el)
        .map((x) => x.a),
    ),
    pM = (md / el) * D,
    pC = (bd / el) * D + c.bg,
    pR = pM ? pC / pM : 0;
  return { el, pM, pC, pR, cf: el < 5 ? 0 : el < 10 ? 1 : 2 };
}
