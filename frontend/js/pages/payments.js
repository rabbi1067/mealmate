// Meal-money payments ledger modals.
import { apiMutate, rollbackEntry } from '../api/bootstrap.js';
import { ico } from '../components/icons.js';
import { ask } from '../components/modal.js';
import { toast } from '../components/toast.js';
import { dOnly, fm, fmtTm, mfull, mlabelEn } from '../core/format.js';
import { draw } from '../core/render.js';
import { esc, sum } from '../core/utils.js';
import { log, rl } from '../domain/activity.js';
import { locked } from '../domain/month-state.js';
import { notify } from '../domain/notifications.js';
import { bn, t } from '../i18n/i18n.js';
import { PAID, PAYS, S, U, cu, ids, isAdm, uf } from '../state/store.js';

export const syncPaid = (m, u) => {
    (PAID[m] = PAID[m] || {})[u] = sum(
      PAYS.filter((p) => p.m === m && p.u === u && !p.del).map((p) => p.amt),
    );
  },
  paysOf = (m, u) =>
    PAYS.filter((p) => p.m === m && p.u === u && !p.del).sort((a, b) => b.ts - a.ts);

export const paysPre = () => {
  const uid = S.modal.puid,
    L = paysOf(S.month, uid),
    adm = isAdm();
  return `<div class="pyl">${L.length ? L.map((p) => `<div class="pyr"><div class="gr"><b>${fm(p.amt)}</b><div class="mu sm">${bn(dOnly(p.ts))} · ${fmtTm(p.ts)}${p.note ? ' · ' + esc(p.note) : ''}${p.by !== p.u && uf(p.by) ? ' · ' + esc(uf(p.by).n) : ''}</div></div>${adm ? `<span class="ac2">${ico('payedit', p.id, t('edit'), '✎')}${ico('paydel', p.id, t('delete'), '✕')}</span>` : ''}</div>`).join('') : `<div class="mu sm" style="padding:6px 0 12px">${t('nopay')}</div>`}<div class="pyt"><span>${t('paid')}</span><b>${fm(sum(L.map((p) => p.amt)))}</b></div></div>`;
};

export function openPays(uid) {
  const m = S.month,
    me = cu(),
    u = uf(uid);
  if (!u) return;
  if (locked(m)) return toast(t('closedmsg'));
  if (!isAdm() && uid !== me.id) return toast(t('deny'));
  S.modal = {
    dm: 1,
    puid: uid,
    title: `${t('payl')} · ${u.n}`,
    msg: mfull(m),
    pre: paysPre,
    ok: t('payadd'),
    focus: 'a',
    f: [
      { k: 'a', l: t('amount'), t: 'number', v: '' },
      { k: 'n', l: t('paynote'), v: '' },
    ],
    fn: (v) => {
      if (!isAdm() && uid !== S.user) return t('deny');
      const a = parseFloat(v.a),
        nt = v.n.trim();
      if (v.a === '' || !(a > 0 && a <= 1e6)) return t('badamt');
      if (/[<>]/.test(nt) || nt.length > 60) return t('badch');
      if (!rl()) return t('rl');
      const old = (PAID[m] || {})[uid] || 0;
      const created = { id: ++ids.pay, m, u: uid, amt: a, note: nt, ts: Date.now(), by: me.id };
      PAYS.push(created);
      syncPaid(m, uid);
      log(
        'Payment add',
        `${u.n} · ${mlabelEn(m)}`,
        null,
        `Paid: ${fm(old)}`,
        `Paid: ${fm(old + a)} (+${fm(a)})`,
      );
      U.filter((x) => !x.del && x.s === 'active' && x.r !== 'member' && x.id !== me.id).forEach(
        (x) =>
          notify(x.id, 'info', 'nPayRec', 'nPayRecM', { w: me.n, a: Math.round(a), m }, 'meals', m),
      );
      if (uid !== me.id)
        notify(uid, 'info', 'nPaid', 'nPaidM', { b: old, a: old + a, w: me.n }, 'meals', m);
      apiMutate('/api/payments', {
        method: 'POST',
        created,
        rollback: () => {
          rollbackEntry(PAYS, created);
          syncPaid(m, uid);
        },
        body: { month: m, userId: uid, amount: a, note: nt },
      });
      toast(t('saved'));
    },
  };
  draw();
}

export function openPayEdit(id) {
  const p = PAYS.find((z) => z.id === id);
  if (!p || !isAdm()) return;
  const u = uf(p.u),
    m = p.m;
  S.modal = {
    dm: 1,
    title: `${t('edit')} · ${u ? u.n : '—'}`,
    msg: `${bn(dOnly(p.ts))} · ${fmtTm(p.ts)}`,
    focus: 'a',
    f: [
      { k: 'a', l: t('amount'), t: 'number', v: p.amt },
      { k: 'n', l: t('paynote'), v: p.note || '' },
    ],
    fn: (v) => {
      if (!isAdm()) return t('deny');
      const a = parseFloat(v.a),
        nt = v.n.trim();
      if (v.a === '' || !(a > 0 && a <= 1e6)) return t('badamt');
      if (/[<>]/.test(nt) || nt.length > 60) return t('badch');
      if (!rl()) return t('rl');
      const previous = { ...p };
      const oa = p.amt;
      p.amt = a;
      p.note = nt;
      p.ut = Date.now();
      syncPaid(m, p.u);
      log(
        'Payment edit',
        `${u.n} · ${mlabelEn(m)}`,
        null,
        `Payment: ${fm(oa)}`,
        `Payment: ${fm(a)}`,
      );
      if (p.u !== S.user)
        notify(p.u, 'info', 'nPaid', 'nPaidM', { b: oa, a, w: cu().n }, 'meals', m);
      apiMutate('/api/payments/' + p.id, {
        method: 'PUT',
        rollback: () => {
          if (JSON.stringify(p) !== JSON.stringify({ ...previous, amt: a, note: nt, ut: p.ut })) return;
          Object.assign(p, previous);
          syncPaid(m, p.u);
          if (S.modal?.puid === p.u) draw();
        },
        body: { month: m, userId: p.u, amount: a, note: nt },
      });
      toast(t('saved'));
      openPays(p.u);
    },
  };
  draw();
}

export function payDel(id) {
  const p = PAYS.find((z) => z.id === id);
  if (!p || !isAdm()) return;
  const u = uf(p.u);
  ask(
    t('delete'),
    t('delconf'),
    () => {
      if (!isAdm()) return toast(t('deny'));
      if (!rl()) return t('rl');
      p.del = true;
      syncPaid(p.m, p.u);
      log('Payment delete', `${u ? u.n : '—'} · ${mlabelEn(p.m)}`, null, `Payment: ${fm(p.amt)}`, 'Deleted');
      if (p.u !== S.user)
        notify(p.u, 'info', 'nPaid', 'nPaidM', { b: p.amt, a: 0, w: cu().n }, 'meals', p.m);
      apiMutate('/api/payments/' + p.id, {
        method: 'DELETE',
        rollback: () => {
          if (!p.del) return;
          p.del = false;
          syncPaid(p.m, p.u);
          if (S.modal?.puid === p.u) draw();
        },
      });
      toast(t('saved'));
      openPays(p.u);
    },
    t('delete'),
    1,
  );
  S.modal.dm = 1;
  draw();
}
