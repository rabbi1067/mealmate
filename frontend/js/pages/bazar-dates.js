// Bazar Date duty schedule: Super Admin/Manager edit, Member view-only.
// Unchanged duty ranges carry forward month to month (backend).
import { apiMutate, rollbackEntry } from '../api/bootstrap.js';
import { av, ico } from '../components/icons.js';
import { ask } from '../components/modal.js';
import { toast } from '../components/toast.js';
import { CUR, DN, TODAY } from '../core/calendar.js';
import { MEN, fdl } from '../core/format.js';
import { draw } from '../core/render.js';
import { dim, esc, pad } from '../core/utils.js';
import { log, rl } from '../domain/activity.js';
import { notify } from '../domain/notifications.js';
import { bn, t } from '../i18n/i18n.js';
import { MN } from '../i18n/months.js';
import { BDATE, CFG, S, cu, ids, isAdm, roster, uf } from '../state/store.js';

export const bdRange = (m, x) => `${x.from}–${x.to} ${MEN[+m.slice(5) - 1]} ${m.slice(0, 4)}`;

export const bdLabel = (x) =>
  `${uf(x.u) ? uf(x.u).n : '—'} · ${bdRange(x.m, x)}${x.note ? ' · ' + x.note : ''}`;

export function bdateList() {
  const m = S.month,
    q = (S.q.bazar || '').toLowerCase(),
    adm = isAdm(),
    L = BDATE.filter((x) => x.m === m && !x.del).sort((a, b) => a.from - b.from || a.to - b.to),
    F = L.filter(
      (x) =>
        !q ||
        `${uf(x.u) ? uf(x.u).n : ''} ${x.note || ''} ${bdRange(m, x)}`.toLowerCase().includes(q),
    );
  const st = (x) =>
    m !== CUR
      ? ''
      : TODAY < x.from
        ? `<span class="ch l">${t('bdup')}</span>`
        : TODAY > x.to
          ? `<span class="ch w">${t('bddone')}</span>`
          : `<span class="ch ok">${t('bdcur')}</span>`;
  const rows = F.map((x) => {
    const u = uf(x.u) || { n: '—' },
      cur = m === CUR && TODAY >= x.from && TODAY <= x.to;
    return `<div class="pyr"${cur ? ' style="background:var(--g);border-radius:12px;padding-left:10px;padding-right:10px"' : ''}>${av(u)}<div class="gr"><b>${esc(u.n)}</b> ${st(x)}${x.m + '-' + pad(x.from) === bdTomorrow() ? ` <span class="ch w">🔔 ${t('bdRemT')}</span>` : ''}<div class="mu sm">${fdl(m, x.from)} → ${fdl(m, x.to)} · ${t('bddays').replace('{n}', bn(x.to - x.from + 1))}${x.note ? ' · ' + esc(x.note) : ''}</div></div>${adm ? ico('bdedit', x.id, t('edit'), '✎') + ico('bddel', x.id, t('delete'), '✕') : ''}</div>`;
  }).join('');
  return `<div class="card"><div class="bh"><div class="gr"><b class="serif" style="font-size:18px">${t('tbdate')}</b><div class="mu sm">${t('bdhint')}</div></div></div><div style="margin-top:10px"><span class="ch l">🔔 ${t('bdAuto')}</span></div>${cu().r === 'super' ? bdMailPanel() : ''}${adm ? '' : `<div class="mu sm" style="margin-top:10px">👁 ${t('bdview')}</div>`}${rows ? `<div class="pyl" style="margin-top:14px">${rows}</div>` : `<div class="es">${t('bdnone')}</div>`}</div>`;
}

export function openBdate(id) {
  if (!isAdm()) return toast(t('bddeny'));
  const m = S.month,
    x = id ? BDATE.find((z) => z.id === id && z.m === m && !z.del) : null;
  if (id && !x) return;
  const D = dim(m),
    mem = roster(m).filter((u) => u.s === 'active');
  S.modal = {
    dm: 1,
    title: x ? `${t('edit')} · ${t('tbdate')}` : t('addbdate').slice(2),
    msg: `${MN[S.lang === 'bn' ? 1 : 0][+m.slice(5) - 1]} ${bn(m.slice(0, 4))} · ${t('bdhint')}`,
    f: [
      {
        k: 'u',
        l: t('mem'),
        t: 'select',
        v: x ? x.u : mem[0] && mem[0].id,
        o: mem.map((r) => [r.id, r.n]),
      },
      {
        k: 'from',
        l: t('from'),
        t: 'select',
        v: x ? x.from : 1,
        o: Array.from({ length: D }, (_, i) => [i + 1, bn(pad(i + 1))]),
      },
      {
        k: 'to',
        l: t('to'),
        t: 'select',
        v: x ? x.to : Math.min(7, D),
        o: Array.from({ length: D }, (_, i) => [i + 1, bn(pad(i + 1))]),
      },
      { k: 'n', l: t('bdnote'), v: x ? x.note || '' : '' },
    ],
    focus: 'from',
    fn: (v) => {
      if (!isAdm()) return t('bddeny');
      const uid = +v.u,
        from = +v.from,
        to = +v.to,
        nt = (v.n || '').trim();
      if (!uf(uid)) return t('bddeny');
      if (!Number.isInteger(from) || !Number.isInteger(to) || from < 1 || to > D || from > to)
        return t('bdbad');
      if (nt.length > 60 || /[<>]/.test(nt)) return t('badch');
      const ov = BDATE.find(
        (z) => z.m === m && !z.del && z.id !== (x ? x.id : 0) && from <= z.to && to >= z.from,
      );
      if (ov)
        return t('bdover')
          .replace('{n}', uf(ov.u) ? uf(ov.u).n : '—')
          .replace('{r}', bdRange(m, ov));
      if (!rl()) return t('rl');
      const previous = x && { ...x };
      let created;
      if (x) {
        const bf = bdLabel(x),
          ou = x.u;
        Object.assign(x, { u: uid, from, to, note: nt, ut: Date.now() });
        log('Bazar date update', `${uf(uid).n} · ${m}`, null, bf, bdLabel(x));
        if (uid !== S.user)
          notify(uid, 'info', 'nBDate', 'nBDateM', { r: bdRange(m, x), w: cu().n }, 'bazar', m);
        if (ou !== uid && ou !== S.user)
          notify(ou, 'info', 'nBDateD', 'nBDateM', { r: bf, w: cu().n }, 'bazar', m);
      } else {
        created = { id: ++ids.bdate, u: uid, m, from, to, note: nt, ts: Date.now() };
        BDATE.push(created);
        log('Bazar date add', `${uf(uid).n} · ${m}`, null, '—', bdLabel(created));
        if (uid !== S.user)
          notify(uid, 'info', 'nBDate', 'nBDateM', { r: bdRange(m, created), w: cu().n }, 'bazar', m);
      }
      const optimistic = x ? { ...x } : undefined;
      apiMutate(x ? '/api/bazar-dates/' + x.id : '/api/bazar-dates', {
        method: x ? 'PUT' : 'POST',
        created,
        rollback: () => rollbackEntry(BDATE, x || created, previous, optimistic),
        body: { userId: uid, month: m, fromDay: from, toDay: to, note: nt },
      });
      /* bazar-duty reminders are created by the backend cron */
      toast(t('saved'));
    },
  };
  draw();
}

export function delBdate(id) {
  if (!isAdm()) return toast(t('bddeny'));
  const x = BDATE.find((z) => z.id === id && z.m === S.month && !z.del);
  if (!x) return;
  ask(
    t('delete'),
    t('delconf'),
    () => {
      if (!isAdm()) return t('bddeny');
      if (!rl()) return t('rl');
      const bf = bdLabel(x),
        prevUt = x.ut;
      x.del = true;
      x.ut = Date.now();
      const stamp = x.ut;
      apiMutate('/api/bazar-dates/' + id + '?month=' + encodeURIComponent(x.m), {
        method: 'DELETE',
        rollback: () => {
          if (x.ut === stamp) {
            x.del = false;
            x.ut = prevUt;
          }
        },
      });
      log('Bazar date delete', `${uf(x.u) ? uf(x.u).n : '—'} · ${x.m}`, null, bf, 'Deleted');
      if (x.u !== S.user)
        notify(x.u, 'info', 'nBDateD', 'nBDateM', { r: bdRange(x.m, x), w: cu().n }, 'bazar', x.m);
      toast(t('saved'));
    },
    t('delete'),
    1,
  );
  S.modal.dm = 1;
  draw();
}

export function bdTomorrow() {
  const d = new Date(DN + 'T00:00:00Z');
  d.setUTCDate(d.getUTCDate() + 1);
  return d.toISOString().slice(0, 10);
}

export function bdMailPanel() {
  const on = !!CFG.bazarMail;
  return `<div class="bdmail"><div class="gr"><b>✉ ${t('bdMailT')}</b> <span class="ch ${on ? 'ok' : 'l'}">${t(on ? 'bdOn' : 'bdOff')}</span><div class="mu sm" style="margin-top:2px">${t('bdMailH')}</div></div><button type="button" class="sw ${on ? 'on' : ''}" data-a="bdmail" role="switch" aria-checked="${on}" aria-label="${t('bdMailT')}"><i></i></button></div>`;
}

export function toggleBdMail() {
  if (!cu() || cu().r !== 'super') return toast(t('perm'));
  if (!rl()) return toast(t('rl'));
  const o = !!CFG.bazarMail;
  CFG.bazarMail = !o;
  apiMutate('/api/settings/email-reminders', {
    method: 'PUT',
    body: { enabled: CFG.bazarMail },
    rollback: () => {
      if (!!CFG.bazarMail === !o) CFG.bazarMail = o;
    },
  });
  log(
    'Bazar email reminders',
    'Email reminders (Bazar Date)',
    null,
    o ? 'ON' : 'OFF',
    CFG.bazarMail ? 'ON' : 'OFF',
  );
  toast(t('saved'));
  draw();
}
