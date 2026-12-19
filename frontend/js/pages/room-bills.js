// Room bill editors: manage list, add/edit bill, set paid.
import { apiMutate, rollbackEntry } from '../api/bootstrap.js';
import { ic, ico } from '../components/icons.js';
import { syncBill } from '../components/room-bill-field.js';
import { toast } from '../components/toast.js';
import { CUR } from '../core/calendar.js';
import { fm, mfull, mlabelEn } from '../core/format.js';
import { draw } from '../core/render.js';
import { esc, sum } from '../core/utils.js';
import { log, rl } from '../domain/activity.js';
import { notify } from '../domain/notifications.js';
import { RT, RTI, notifyRoom, ramt, rcalc, rdesc, rmem, rname, rpart } from '../domain/room.js';
import { bn, t } from '../i18n/i18n.js';
import { RM, S, cu, ids, isAdm, uf } from '../state/store.js';

export function openRoomPaid(uid) {
  if (!isAdm()) return;
  const u = uf(uid),
    m = S.month,
    old = (RM.paid[m] || {})[uid] || 0;
  if (!u) return;
  S.modal = {
    dm: 1,
    title: `${t('setpaid')} · ${u.n}`,
    msg: t('rpaidh'),
    f: [{ k: 'v', l: t('amount'), t: 'number', v: old }],
    focus: 'v',
    fn: (v) => {
      if (!isAdm()) return t('deny');
      const x = parseFloat(v.v);
      if (v.v === '' || isNaN(x) || x < 0 || x > 1e7) return t('badamt');
      if (!rl()) return t('rl');
      (RM.paid[m] = RM.paid[m] || {})[uid] = x;
      log('Room payment set', `${u.n} · ${mlabelEn(m)}`, null, `Paid: ${old}`, `Paid: ${x}`);
      if (uid !== S.user)
        notify(uid, 'info', 'nPaid', 'nPaidM', { b: old, a: x, w: cu().n }, 'room', m);
      apiMutate('/api/room/payments', {
        method: 'PUT',
        rollback: () => { (RM.paid[m] ||= {})[uid] = old; },
        body: { month: m, userId: uid, amount: x },
      });
      if (!S.modal?._pendingWrites?.length) toast(t('saved'));
    },
  };
  draw();
}

export function openBills() {
  if (!isAdm()) return;
  S.modal = {
    manage: true,
    wide: true,
    title: t('rmanage'),
    msg: mfull(S.month),
    ok: t('done'),
    f: [],
    fn: () => {},
    pre: () => {
      const items = rcalc(S.month).items,
        total = sum(items.map(ramt));
      return `<div class="bml"><div class="bml-h"><div class="gr"><b>${t('rbills')}</b><div class="mu sm">${t('rbcount').replace('{n}', bn(items.length))} · ${t('tot')} ${fm(total)}</div></div><button type="button" class="btn g s bml-add" data-a="rbadd">+ ${t('radd')}</button></div><div class="bml-list" role="list" aria-label="${esc(t('rbills'))}" tabindex="0">${items.map((x) => `<div class="bml-row" role="listitem"><span class="rbi">${ic(RTI[x.type])}</span><div class="gr"><b title="${esc(rname(x))}">${esc(rname(x))}</b><div class="mu sm">${bn(rpart(x).length)} ${t('members')}${x.note ? ' · ' + esc(x.note) : ''}</div></div><b class="bml-amt">${fm(ramt(x))}</b><span class="bml-act">${ico('rbedit', x.id, t('edit'), '✎')}${ico('rbdel', x.id, t('delete'), '✕')}</span></div>`).join('') || `<div class="bml-empty">${t('rnobill')}</div>`}</div></div>`;
    },
  };
  draw();
}

export function openBill(id, type, back = false) {
  if (!isAdm()) return;
  const m = S.month,
    x = id ? RM.items.find((z) => z.id === id) : null,
    mem = rmem(),
    taken = (k) => RM.items.some((z) => z.m === m && !z.del && z.type === k && z.id !== id),
    tp = x ? x.type : type && !taken(type) ? type : ['rent', 'elec', 'net'].find((k) => !taken(k)) || 'other',
    spl = x ? x.split : 'custom',
    sel = x ? rpart(x) : mem.map((u) => u.id);
  S.modal = {
    dm: 1,
    title: x ? t('edit') : t('radd'),
    wide: true,
    grid: true,
    focus: 'amt',
    after: syncBill,
    f: [
      {
        k: 'type',
        l: t('rtype'),
        t: 'select',
        v: tp,
        o: Object.keys(RT).map((k) => [
          k,
          t(RT[k]) + (k !== 'other' && taken(k) ? ' ✓' : ''),
          k !== 'other' && taken(k),
        ]),
      },
      {
        k: 'split',
        l: t('rsplit'),
        t: 'select',
        v: spl,
        o: [
          ['custom', t('rcustom')],
          ['equal', t('requal')],
        ],
      },
      { k: 'name', l: t('rbname'), v: x && x.type === 'other' ? x.name : '', full: 1 },
      { k: 'amt', l: t('amount'), t: 'number', v: x && x.split === 'equal' ? x.amt : '', full: 1 },
      { k: 'note', l: t('note'), v: x ? x.note || '' : '', full: 1 },
      {
        k: 'mem',
        t: 'rmem',
        sel,
        cur: m === CUR,
        auto: x ? x.auto : m === CUR,
        cu: x && x.split === 'custom' ? x.cu : {},
      },
    ],
    fn: (v) => {
      if (!isAdm()) return t('deny');
      const type = v.type,
        spl = v.split,
        note = v.note.trim(),
        name = v.name.trim();
      if (type === 'other' && (name.length < 2 || name.length > 40)) return t('rbnbad');
      if (/[<>]/.test(name + note)) return t('badch');
      if (note.length > 80) return t('bad');
      if (
        RM.items.some(
          (z) =>
            z.m === m &&
            !z.del &&
            z.id !== id &&
            z.type === type &&
            (type !== 'other' || z.name.trim().toLowerCase() === name.toLowerCase()),
        )
      )
        return t('rdup');
      let amt = 0,
        pids = [],
        cu = {};
      if (spl === 'equal') {
        amt = +v.amt;
        if (v.amt === '' || !(amt > 0 && amt <= 1e7)) return t('badamt');
        pids = mem.filter((u) => v['p' + u.id] === '1').map((u) => u.id);
        if (!pids.length) return t('rnopart');
      } else {
        mem.forEach((u) => {
          const a = +v['c' + u.id];
          if (a > 0) {
            cu[u.id] = a;
            pids.push(u.id);
          }
        });
        if (!pids.length) return t('rnopart');
        amt = sum(Object.values(cu));
        if (amt > 1e7) return t('badamt');
      }
      if (!rl()) return t('rl');
      const auto = spl === 'equal' && m === CUR && v.auto === '1' && pids.length === mem.length,
        rec = { type, name: type === 'other' ? name : '', split: spl, amt, ids: pids, cu, auto, note };
      const previous = x && { ...x };
      let created;
      if (x) {
        const bf = rdesc(x);
        Object.assign(x, rec, { ut: Date.now(), u: S.user });
        log('Room bill edit', `${rname(x)} · ${mlabelEn(m)}`, null, bf, rdesc(x));
        notifyRoom(x);
      } else {
        const n = Object.assign({ id: ++ids.room, m, ts: Date.now(), u: S.user }, rec);
        created = n;
        RM.items.push(n);
        log('Room bill add', `${rname(n)} · ${mlabelEn(m)}`, null, '—', rdesc(n));
        notifyRoom(n);
      }
      apiMutate(x ? '/api/room/bills/' + x.id : '/api/room/bills', {
        method: x ? 'PUT' : 'POST',
        created,
        rollback: () => rollbackEntry(RM.items, x || created, previous),
        body: {
          month: m,
          type,
          name: rec.name,
          amount: amt,
          participantIds: pids,
          splitMode: spl,
          customShares: cu,
          autoSplit: auto,
          note,
        },
      });
      if (!S.modal?._pendingWrites?.length) toast(t('saved'));
      if (back) Promise.all(S.modal?._pendingWrites || []).then(() => { if (!S.modal) openBills(); }, () => {});
    },
  };
  draw();
}
