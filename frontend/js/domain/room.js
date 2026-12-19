// Room bills domain: participants, shares, totals (independent of meals).
import { CUR } from '../core/calendar.js';
import { fm } from '../core/format.js';
import { sum } from '../core/utils.js';
import { balStatus } from './calc.js';
import { notify } from './notifications.js';
import { t } from '../i18n/i18n.js';
import { RM, S, U, uf } from '../state/store.js';

export const RT = { rent: 'rt_rent', elec: 'rt_elec', net: 'rt_net', other: 'rt_other' };
export const RTI = { rent: 'room', elec: 'bolt', net: 'wifi', other: 'doc' };

export const rmem = () => U.filter((u) => !u.del && u.s === 'active' && u.ms === true);

export const rpart = (x) =>
    x.m === CUR && x.auto
      ? rmem().map((u) => u.id)
      : x.ids.filter((id) => {
          const u = uf(id);
          return u && (!u.del || x.m !== CUR);
        }),
  rname = (x) => (x.type === 'other' ? x.name : t(RT[x.type]));

export const rshare = (x, id) => {
    if (x.split === 'custom') return rpart(x).includes(id) ? x.cu[id] || 0 : 0;
    const p = rpart(x);
    return p.includes(id) && p.length ? x.amt / p.length : 0;
  },
  ramt = (x) => (x.split === 'custom' ? sum(rpart(x).map((id) => x.cu[id] || 0)) : x.amt);

export const rdesc = (x) =>
  `${fm(ramt(x))} · ${x.split === 'equal' ? 'Equal (' + rpart(x).length + ')' : 'Custom (' + rpart(x).length + ')'}`;

/* Dynamic room balance badge: Due when positive, Advance when overpaid,
   Settled when zero. Never show a negative balance under a "Due" label. */
export function rbal(due, tot, paid) {
  const bs = balStatus(due, tot, paid);
  if (bs.kind === 'owes') return { cls: bs.cls, kind: 'due', amt: bs.amt, text: `${t('due')} ${fm(bs.amt)}` };
  if (bs.kind === 'gets') return { cls: bs.cls, kind: 'advance', amt: bs.amt, text: `${t('advance')} ${fm(bs.amt)}` };
  return { cls: bs.cls, kind: 'settled', amt: 0, text: t('settled') };
}

export function rcalc(m) {
  const OR = { rent: 0, elec: 1, net: 2, other: 3 },
    items = RM.items
      .filter((x) => x.m === m && !x.del)
      .sort((a, b) => OR[a.type] - OR[b.type] || a.ts - b.ts),
    ids = new Set();
  /* Every active meal-sheet member belongs in the room roster in every
     month, even before they are added to a bill or make a payment. */
  rmem().forEach((u) => ids.add(u.id));
  items.forEach((x) => rpart(x).forEach((i) => ids.add(i)));
  Object.keys(RM.paid[m] || {}).forEach((k) => {
    const u = uf(+k);
    if (u && (!u.del || m !== CUR)) ids.add(+k);
  });
  const rows = [...ids]
    .map(uf)
    .filter(Boolean)
    .sort((a, b) => U.indexOf(a) - U.indexOf(b))
    .map((u) => {
      const sh = {};
      let tot = 0;
      items.forEach((x) => {
        const s = rshare(x, u.id);
        sh[x.id] = s;
        tot += s;
      });
      const paid = (RM.paid[m] || {})[u.id] || 0;
      return { u, sh, tot, paid, due: tot - paid };
    });
  const total = sum(items.map(ramt));
  return {
    items,
    rows,
    total,
    paid: sum(rows.map((r) => r.paid)),
    out: sum(rows.map((r) => Math.max(r.due, 0))),
    avg: rows.length ? total / rows.length : 0,
  };
}

export const notifyRoom = (x) =>
  rpart(x).forEach((id) => {
    const u = uf(id);
    if (id !== S.user && u && u.s === 'active')
      notify(
        id,
        'info',
        'nRoom',
        'nRoomM',
        { n: rname(x), a: Math.round(rshare(x, id)) },
        'room',
        x.m,
      );
  });
