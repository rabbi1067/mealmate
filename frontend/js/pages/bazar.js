// Bazar page: member bazar + boro bazar lists and editors.
import { apiMutate } from '../api/bootstrap.js';
import { av, ico } from '../components/icons.js';
import { emptyState, kpi, srch } from '../components/layout.js';
import { toast } from '../components/toast.js';
import { CUR, RET_MIN, TODAY, shiftDate } from '../core/calendar.js';
import { fd, fdl, fmtTm, fx, mf } from '../core/format.js';
import { draw } from '../core/render.js';
import { dim, esc, sum } from '../core/utils.js';
import { log, rl } from '../domain/activity.js';
import { calc } from '../domain/calc.js';
import { lockBanner, locked } from '../domain/month-state.js';
import { notify } from '../domain/notifications.js';
import { bn, t } from '../i18n/i18n.js';
import { bdateList } from './bazar-dates.js';
import { slipsList } from './slips.js';
import { BDATE, BIG, BZ, S, SLIPS, big, bz, cu, ids, isAdm, roster, uf, uname } from '../state/store.js';

export const dateField = (x, mx) => ({ k: 'd', t: 'dmy', v: x ? x.d : mx, mx }),
  pdate = (v, mx) => {
    const d = +v;
    return Number.isInteger(d) && d >= 1 && d <= mx ? d : 0;
  };

export function bazarV() {
  const m = S.month,
    c = calc(m);
  return `${lockBanner(m)}<div class="kg">${kpi('g', t('mbazar'), fx(c.bs, 0), 'cart', `${bn(bz(m).length)} ${t('entries')}`)}${kpi('p', t('bigb'), fx(c.bg, 0), 'cart', `${t('pp')}: ${fx(c.rows.length ? c.bg / c.rows.length : 0, 0)}`)}${kpi('l', t('tcost'), fx(c.cost, 0), 'chart')}</div><div class="tb2">${srch()}</div><div class="tabs"><button class="tab ${S.btab === 'list' ? 'on' : ''}" data-a="btab" data-v="list">${t('tbazar')}</button><button class="tab ${S.btab === 'slips' ? 'on' : ''}" data-a="btab" data-v="slips">${t('slips')} <span class="tn">${bn(SLIPS.filter((x) => x.m === m && !x.del).length)}</span></button><button class="tab ${S.btab === 'dates' ? 'on' : ''}" data-a="btab" data-v="dates">${t('tbdate')} <span class="tn">${bn(BDATE.filter((x) => x.m === m && !x.del).length)}</span></button><span class="spc2"></span>${S.btab === 'dates' ? (isAdm() ? `<button class="btn s" data-a="bdadd">${t('addbdate')}</button>` : `<span class="ch l">${t('rview')}</span>`) : S.btab === 'slips' ? (m === CUR ? `<button class="btn s" data-a="slipadd">+ ${t('slipup')}</button>` : '') : m === CUR && roster(m).length ? `<button class="btn s" data-a="badd" data-u="${S.user}">${t('addb')}</button>` : ''}</div><div id="lv">${bazarBody()}</div>`;
}

export const bazarBody = () =>
  S.btab === 'slips' ? slipsList() : S.btab === 'dates' ? bdateList() : bazarList();

export const curBzDay = (m, D) =>
  S.bzd === 'all' ? 'all' : S.bzd >= 1 && S.bzd <= D ? S.bzd : m === CUR ? TODAY : 1;

export function bzPillsHtml(m, anchorDay, activeDay) {
  const B = S.lang === 'bn',
    wd = B
      ? ['শনি', 'রবি', 'সোম', 'মঙ্গল', 'বুধ', 'বৃহ', 'শুক্র']
      : ['Sat', 'Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri'];
  return [-3, -2, -1, 0, 1, 2, 3]
    .map((off) => {
      const p = shiftDate(m, anchorDay, off),
        ok = p.ym >= RET_MIN && p.ym <= CUR,
        on = activeDay !== 'all' && off === 0;
      return `<button type="button" class="dpill ${on ? 'on' : ''}" data-a="bzday" data-ym="${p.ym}" data-d="${p.day}" aria-label="${fdl(p.ym, p.day)}" aria-pressed="${on}" ${ok ? '' : 'disabled'}><small>${wd[p.wd]}</small><b>${bn(p.day)}</b></button>`;
    })
    .join('');
}

export function bzTitleHtml(m, day) {
  const isC = m === CUR,
    lbl = day === 'all' ? `${t('all')} · ${fdl(m, isC ? TODAY : 1).replace(/^\d+\s+/, '')}` : fdl(m, day);
  return `<b>${lbl}</b><div class="bz-tacts">${isC ? `<button type="button" class="daytoday" data-a="bztoday">${t('todayTag')}</button>` : ''}<button type="button" class="daytoday bz-allbtn ${day === 'all' ? 'on' : ''}" data-a="bzall">${t('all')}</button></div>`;
}

export function bzCardsHtml(m, day, q) {
  const me = cu(),
    run = m === CUR,
    byDate = (x) => day === 'all' || !!q || x.d === day,
    dtc = (x) =>
      `<td data-l="${t('dt')}" style="white-space:nowrap">${fdl(m, x.d)}<div class="mu sm">${fmtTm(x.ts)}${x.ut ? ' · ' + t('edited') : ''}</div></td>`;
  const boxes = roster(m)
    .map((u) => {
      const E = bz(m)
          .filter((x) => x.u === u.id && byDate(x))
          .sort((a, b) => b.d - a.d || b.ts - a.ts),
        F = E.filter(
          (x) => !q || `${u.n} ${x.note} ${x.a} ${fd(m, x.d)}`.toLowerCase().includes(q),
        );
      if (q && !F.length) return '';
      const can = run && (isAdm() || u.id === me.id) && u.s === 'active';
      const rows =
        F.map((x) => {
          const ok = (isAdm() || x.u === me.id) && !locked(m);
          return `<tr>${dtc(x)}<td style="text-align:left;white-space:normal">${esc(x.note || '—')}</td><td>${fx(x.a, 0)}</td><td style="white-space:nowrap">${ok ? ico('bedit', x.id, t('edit'), '✎') + ' ' + ico('bdel', x.id, t('delete'), '✕') : ''}</td></tr>`;
        }).join('') || `<tr><td colspan="4" class="es">${t('noentries')}</td></tr>`;
      return `<div class="card"><div class="bh">${av(u)}<div class="gr"><b class="serif" style="font-size:18px">${esc(u.n)}</b><div class="mu sm">${bn(E.length)} ${t('entries')} · ${t('tot')} ${fx(sum(E.map((x) => x.a)), 0)}</div></div>${can ? `<button class="btn s" data-a="badd" data-u="${u.id}">${t('addb')}</button>` : ''}</div><div class="tw cp bzt" style="margin-top:14px"><table><thead><tr><th style="text-align:left">${t('dt')}</th><th style="text-align:left">${t('note')}</th><th>${t('amount')}</th><th></th></tr></thead><tbody>${rows}</tbody></table></div></div>`;
    })
    .join('');
  const B = big(m)
    .filter((x) => byDate(x) && (!q || `${x.p} ${x.a}`.toLowerCase().includes(q)))
    .sort((a, b) => b.d - a.d || b.ts - a.ts);
  const br =
    B.map(
      (x) =>
        `<tr>${dtc(x)}<td data-l="${t('product')}" style="text-align:left">${esc(x.p)}</td><td data-l="${t('qty')}">${x.q ? mf(x.q) : '—'}</td><td data-l="${t('cost')}">${fx(x.a, 0)}</td><td style="white-space:nowrap">${isAdm() && !locked(m) ? ico('gedit', x.id, t('edit'), '✎') + ' ' + ico('gdel', x.id, t('delete'), '✕') : ''}</td></tr>`,
    ).join('') || `<tr><td colspan="5" class="es">${t('noentries')}</td></tr>`;
  const boro = `<div class="card sp2"><div class="bh"><span class="av" style="background:var(--l);color:var(--lt)">B</span><div class="gr"><b class="serif" style="font-size:18px">${t('bigb')}</b><div class="mu sm">${bn(B.length)} ${t('entries')} · ${t('tot')} ${fx(sum(B.map((x) => x.a)), 0)}</div></div>${run && isAdm() ? `<button class="btn s" data-a="gadd">${t('addbig')}</button>` : ''}</div><div class="tw cp bzt" style="margin-top:14px"><table class="rt"><thead><tr><th style="text-align:left">${t('dt')}</th><th style="text-align:left">${t('product')}</th><th>${t('qty')}</th><th>${t('cost')}</th><th></th></tr></thead><tbody>${br}</tbody></table></div></div>`;
  return `${boro}<div class="mas mas2">${boxes}</div>`;
}

export function bazarList() {
  const m = S.month,
    D = dim(m),
    q = (S.q.bazar || '').toLowerCase();
  if (!q && !roster(m).length && !bz(m).length && !big(m).length && !isAdm())
    return emptyState(
      'cart',
      t('esBazarT'),
      t('esMealMember'),
      '',
    );
  const day = curBzDay(m, D),
    anchor = day === 'all' ? (m === CUR ? TODAY : 1) : day,
    prevD = shiftDate(m, anchor, -1),
    nextD = shiftDate(m, anchor, 1),
    canPrev = prevD.ym >= RET_MIN && prevD.ym <= CUR,
    canNext = nextD.ym >= RET_MIN && nextD.ym <= CUR;
  const scrubber = `<div class="daybar bz-bar" role="region" aria-label="Bazar date scrubber"><div class="daynav"><button type="button" class="daybtn" data-a="bzwk" data-dir="-1" aria-label="Previous day" ${canPrev ? '' : 'disabled'}>‹</button><div class="daytitle" id="bz-dtitle">${bzTitleHtml(m, day)}</div><button type="button" class="daybtn" data-a="bzwk" data-dir="1" aria-label="Next day" ${canNext ? '' : 'disabled'}>›</button></div><div class="daystrip bz-strip" tabindex="0">${bzPillsHtml(m, anchor, day)}</div></div>`;
  return `${scrubber}<div id="bz-cards">${bzCardsHtml(m, day, q)}</div>`;
}

export function openBz(id, uid) {
  const m = S.month,
    x = id ? BZ.find((b) => b.id === id) : null,
    mx = m === CUR ? TODAY : dim(m),
    defDay = typeof S.bzd === 'number' && S.bzd >= 1 && S.bzd <= mx ? S.bzd : mx;
  if (x && !isAdm() && x.u !== S.user) return toast(t('deny'));
  if (!x && m !== CUR) return toast(t('onlycur'));
  if (locked(m)) return toast(t('closedmsg'));
  S.modal = {
    dm: 1,
    title: x ? t('edit') : t('addb').slice(2),
    msg: x
      ? `${t('dt')}: ${fdl(m, x.d)} · ${fmtTm(x.ts)}`
      : `${t('dtauto')}: ${fdl(CUR, defDay)} · ${fmtTm(Date.now())}`,
    f: [
      {
        k: 'u',
        l: t('mem'),
        t: 'select',
        v: x ? x.u : uid,
        ro: !x || !isAdm(),
        o: roster(m)
          .filter((r) => r.s === 'active')
          .map((r) => [r.id, r.n]),
      },
      { k: 'd', t: 'dmy', v: x ? x.d : defDay, mx },
      { k: 'a', l: t('amount'), t: 'number', v: x ? x.a : '' },
      { k: 'n', l: t('note'), v: x ? x.note : '' },
    ],
    focus: 'a',
    fn: (v) => {
      const a = +v.a,
        dd = pdate(v.d, mx),
        nt = v.n.trim(),
        sm = (d2, aa, nn) => `${fd(m, d2)} · ${aa} · ${nn || '—'}`;
      if (x && !isAdm() && x.u !== S.user) return t('deny');
      const ou = isAdm() ? +v.u : x ? x.u : S.user;
      if (!uf(ou)) return t('deny');
      if (!dd) return t('baddate');
      if (!(a >= 1 && a <= 1e5)) return t('badamt');
      if (nt.length > 60 || /[<>]/.test(nt)) return t('badch');
      if (!rl()) return t('rl');
      if (x) {
        const bf = sm(x.d, x.a, x.note);
        Object.assign(x, { u: ou, d: dd, a, note: nt, ut: Date.now() });
        log('Bazar edit', `${uname(x.u)} · ${fd(m, dd)}`, null, bf, sm(dd, a, nt));
        if (x.u !== S.user)
          notify(x.u, 'info', 'nBaz', 'nBazEM', { d: [m, dd], a, w: cu().n }, 'bazar', m);
      } else {
        BZ.push({ id: ++ids.uid, u: ou, m, d: dd, a, note: nt, ts: Date.now() });
        log('Bazar add', `${uname(ou)} · ${fd(m, dd)}`, null, '—', sm(dd, a, nt));
      }
      apiMutate(x ? '/api/bazar/' + x.id : '/api/bazar', {
        method: x ? 'PUT' : 'POST',
        body: { userId: ou, month: m, day: dd, amount: a, note: nt },
      });
      toast(t('saved'));
    },
  };
  draw();
}

export function openBig(id) {
  if (!isAdm()) return toast(t('deny'));
  const m = S.month,
    x = id ? BIG.find((b) => b.id === id) : null,
    mx = m === CUR ? TODAY : dim(m),
    defDay = typeof S.bzd === 'number' && S.bzd >= 1 && S.bzd <= mx ? S.bzd : mx;
  if (!x && m !== CUR) return toast(t('onlycur'));
  if (locked(m)) return toast(t('closedmsg'));
  S.modal = {
    dm: 1,
    title: x ? t('edit') : t('addbig').slice(2),
    msg: x
      ? `${t('dt')}: ${fdl(m, x.d)} · ${fmtTm(x.ts)}`
      : `${t('dtauto')}: ${fdl(CUR, defDay)} · ${fmtTm(Date.now())}`,
    f: [
      { k: 'd', t: 'dmy', v: x ? x.d : defDay, mx },
      { k: 'p', l: t('product'), v: x ? x.p : '' },
      { k: 'q', l: t('qty'), t: 'number', v: x ? x.q : '', s: '.5' },
      { k: 'a', l: t('amount'), t: 'number', v: x ? x.a : '' },
    ],
    focus: 'p',
    fn: (v) => {
      if (!isAdm()) return t('deny');
      const a = +v.a,
        dd = pdate(v.d, mx),
        q = v.q === '' ? 0 : +v.q,
        p = v.p.trim(),
        sm = (d2, pp, qq, aa) => `${fd(m, d2)} · ${pp} · ${qq} kg · ${aa}`;
      if (!dd) return t('baddate');
      if (p.length < 2 || /[<>]/.test(p)) return t('badch');
      if (!(a >= 1 && a <= 1e6) || q < 0 || q > 1000) return t('badamt');
      if (!rl()) return t('rl');
      if (x) {
        const bf = sm(x.d, x.p, x.q, x.a);
        Object.assign(x, { d: dd, p, q, a, ut: Date.now() });
        log('Boro Bazar edit', `${p} · ${fd(m, dd)}`, null, bf, sm(dd, p, q, a));
      } else {
        BIG.push({ id: ++ids.uid, m, p, q, a, d: dd, ts: Date.now() });
        log('Boro Bazar add', `${p} · ${fd(m, dd)}`, null, '—', sm(dd, p, q, a));
      }
      apiMutate(x ? '/api/boro-bazar/' + x.id : '/api/boro-bazar', {
        method: x ? 'PUT' : 'POST',
        body: { month: m, product: p, quantity: q, amount: a, day: dd },
      });
      toast(t('saved'));
    },
  };
  draw();
}
