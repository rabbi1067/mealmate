// Analytics charts page (member view hides admin sections).
import { COL, bar, donut, hb, line } from '../components/charts.js';
import { emptyState, kpis } from '../components/layout.js';
import { CUR, TODAY } from '../core/calendar.js';
import { fx, mf } from '../core/format.js';
import { esc, pad, sum } from '../core/utils.js';
import { calc } from '../domain/calc.js';
import { bn, t } from '../i18n/i18n.js';
import { MN } from '../i18n/months.js';
import { S, bz, cu, hasMonth, isAdm } from '../state/store.js';

export function chartsV(c) {
  if (!c.rows.length)
    return (
      kpis(c) +
      emptyState(
        'users',
        t('esMealT'),
        isAdm() ? t('esMealM') : t('esMealMember'),
        isAdm()
          ? `<button class="btn" data-a="nav" data-p="users">${t('esOpenUsers')}</button>`
          : '',
      )
    );
  if (!c.cost && !c.T)
    return (
      kpis(c) +
      emptyState(
        'chart',
        t('esAnaT'),
        t('esAnaM'),
        `<button class="btn" data-a="nav" data-p="bazar">${t('addb')}</button>`,
      )
    );
  const h = chartsV0(c);
  if (cu().r !== 'member') return h;
  const d = document.createElement('div');
  d.innerHTML = h;
  d.querySelectorAll('[data-sec]').forEach((e) => e.remove());
  return d.innerHTML;
}

export const hb2 = (it) => {
  const mx = Math.max(...it.flatMap((i) => [i.a, i.b]), 1);
  return it
    .map(
      (i) =>
        `<div class="hb2"><span>${esc(i.l)}</span><div><i style="width:${(i.a / mx) * 100}%;background:var(--gt)"></i><i style="width:${(i.b / mx) * 100}%;background:var(--pt)"></i></div><b>${fx(i.a, 0)} / ${fx(i.b, 0)}</b></div>`,
    )
    .join('');
};

export function chartsV0(c) {
  const m = S.month,
    isC = m === CUR,
    D = c.D,
    dl = Array.from({ length: D }, (_, i) => bn(i + 1)),
    sel = c.rows.find((r) => r.u.id == S.cm),
    dv = sel ? Array.from({ length: D }, (_, i) => sel.ml[i] || 0) : c.pd;
  let cm = 0,
    cc = 0;
  const tr = [],
    cum = [],
    db = [];
  c.pd.forEach((v, d) => {
    const day = sum(
      bz(m)
        .filter((x) => x.d === d + 1)
        .map((x) => x.a),
    );
    cm += v;
    cc += day + (d === 0 ? c.bg : 0);
    const fu = isC && d + 1 > TODAY;
    tr.push(fu || !cm ? null : cc / cm);
    cum.push(fu ? null : cc);
    db.push(day);
  });
  const sp = c.rows
      .map((r, i) => ({ l: r.u.n, v: r.sp, c: COL[i % 6] }))
      .concat([{ l: t('bigb'), v: c.bg, c: 'var(--mu)' }]),
    bal = c.rows.map((r) => ({
      l: r.u.n,
      v: Math.abs(r.due),
      c: r.due > 0 ? 'var(--pt)' : 'var(--gt)',
      t: (r.due > 0 ? t('owes') : t('gets')) + ' ' + fx(Math.abs(r.due), 0),
    }));
  const yk = Array.from({ length: 12 }, (_, i) => S.y + '-' + pad(i + 1)),
    yc = yk.map((k) => (hasMonth(k) ? calc(k).cost : 0)),
    yr = yk.map((k) => {
      if (!hasMonth(k)) return null;
      const q = calc(k);
      return q.T ? q.rate : null;
    }),
    ml = MN[S.lang === 'bn' ? 1 : 0],
    el = isC ? TODAY : D;
  const tb = c.rows
    .map(
      (r) =>
        `<tr><td data-l="${t('name')}">${esc(r.u.n)}</td><td data-l="${t('ml')}">${mf(r.tm)}</td><td data-l="${t('avgmd')}">${fx(r.tm / el)}</td><td data-l="${t('spent')}">${fx(r.sp, 0)}</td><td data-l="${t('cost')}">${fx(r.mc, 0)}</td><td data-l="${t('paid')}">${fx(r.paid, 0)}</td><td data-l="${t('bal')}" class="${r.due > 0 ? 'pw' : 'ok2'}">${fx(r.due, 0)}</td></tr>`,
    )
    .join('');
  const cd = (ti, body, extra) =>
    `<div class="card fl"><div class="ch2"><h3>${ti}</h3>${extra || ''}</div><div class="grow">${body}</div></div>`;
  return (
    kpis(c) +
    `<div class="g3e">${cd(t('daily'), bar(dv, dl, 230), `<select data-a="cm"><option value="all">${t('overall')}</option>${c.rows.map((r) => `<option value="${r.u.id}" ${S.cm == r.u.id ? 'selected' : ''}>${esc(r.u.n)}</option>`).join('')}</select>`)}${cd(t('trend'), line(tr, dl, 230))}${cd(t('cumc'), line(cum, dl, 230))}</div>
<div class="g3e">${cd(t('dailyb'), bar(db, dl, 230, 'var(--pt)'))}${cd(t('share'), `<div style="display:flex;align-items:center;height:100%">${donut(c.rows.map((r, i) => ({ l: r.u.n, v: r.tm, c: COL[i % 6] })))}</div>`)}${cd(t('spend'), hb(sp))}</div>
<div class="g2e">${cd(t('year') + ' · ' + bn(S.y), bar(yc, ml, 230, 'var(--gt)'))}${cd(t('ratem') + ' · ' + bn(S.y), line(yr, ml, 230))}</div>
<div class="g2e" data-sec>${cd(t('outst'), hb(bal))}${cd(t('pvc'), hb2(c.rows.map((r) => ({ l: r.u.n, a: r.paid, b: r.mc }))), `<span class="mu sm"><b style="color:var(--gt)">■</b> ${t('paid')} &nbsp;<b style="color:var(--pt)">■</b> ${t('cost')}</span>`)}</div>
<div class="card" data-sec><div class="ch2"><h3>${t('summ')}</h3></div><div class="tw"><table class="rt"><thead><tr><th>${t('name')}</th><th>${t('ml')}</th><th>${t('avgmd')}</th><th>${t('spent')}</th><th>${t('cost')}</th><th>${t('paid')}</th><th>${t('bal')}</th></tr></thead><tbody>${tb}</tbody></table></div></div>`
  );
}
