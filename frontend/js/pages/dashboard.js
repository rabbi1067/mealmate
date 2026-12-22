// Dashboard: admin/manager overview and member balance runway.
import { apiMutate } from '../api/bootstrap.js';
import { COL, bar, donut, hb } from '../components/charts.js';
import { av } from '../components/icons.js';
import { kpi, kpis } from '../components/layout.js';
import { toast } from '../components/toast.js';
import { CUR, RET_MIN, TODAY, nx, pm } from '../core/calendar.js';
import { fdl, fmtT, fmtTm, fx, mf } from '../core/format.js';
import { draw } from '../core/render.js';
import { esc, pad, sum } from '../core/utils.js';
import { log, rl, visLog } from '../domain/activity.js';
import { balStatus, calc, fcast } from '../domain/calc.js';
import { locked, mState, stS } from '../domain/month-state.js';
import { bn, t } from '../i18n/i18n.js';
import { MN } from '../i18n/months.js';
import { CFG, LOG, S, U, bz, cu, hasMonth, uname } from '../state/store.js';

export const erow0 = (x) =>
  `<div class="rw"><div class="dt"><b>${bn(pad(x.d))}</b><span>${MN[S.lang === 'bn' ? 1 : 0][+x.m.slice(5) - 1]} ${bn(x.m.slice(0, 4))}</span></div><div class="gr"><div>${esc(uname(x.u))}${x.note ? ' · ' + esc(x.note) : ''}</div><div class="mu sm">${fmtTm(x.ts)}</div></div><b style="font-weight:500">${fx(x.a, 0)}</b></div>`;

export function openBudget() {
  if (!cu() || cu().r !== 'super') return toast(t('perm'));
  S.modal = {
    title: t('budset'),
    f: [{ k: 'b', l: t('bud'), t: 'number', v: CFG.budget, s: '500' }],
    focus: 'b',
    fn: (v) => {
      const x = +v.b;
      if (v.b === '' || !(x >= 0 && x <= 1e7)) return t('badamt');
      if (!rl()) return t('rl');
      const o = CFG.budget;
      CFG.budget = x;
      apiMutate('/api/settings', {
        method: 'PUT',
        body: { budget: x },
        rollback: () => {
          if (CFG.budget === x) CFG.budget = o;
        },
      });
      log('Budget set', 'Monthly budget', null, `Budget: ${o}`, `Budget: ${x}`);
      toast(t('saved'));
    },
  };
  draw();
}

export function openCfg() {
  if (!cu() || cu().r !== 'super') return toast(t('perm'));
  S.modal = {
    title: t('cday'),
    msg: t('cdayh'),
    f: [
      {
        k: 'd',
        l: t('cday'),
        t: 'select',
        v: CFG.closeDay,
        o: [
          [1, t('d1')],
          [2, t('d2')],
        ],
      },
    ],
    fn: (v) => {
      const x = +v.d;
      if (x !== 1 && x !== 2) return t('bad');
      if (!rl()) return t('rl');
      const o = CFG.closeDay;
      CFG.closeDay = x;
      apiMutate('/api/settings', {
        method: 'PUT',
        body: { closeDay: x },
        rollback: () => {
          if (CFG.closeDay === x) CFG.closeDay = o;
        },
      });
      log('Close day set', 'Auto-close day', null, `Day: ${o}`, `Day: ${x}`);
      toast(t('saved'));
    },
  };
  draw();
}

export function dashV(c) {
  return cu().r === 'member' ? dashM(c) : dashA(c);
}

/* admin / manager dashboard: equal-height grid */
export function dashA(c) {
  const m = S.month,
    isC = m === CUR,
    f = fcast(c, m),
    B = CFG.budget,
    pct = B ? (c.cost / B) * 100 : 0,
    D = c.D,
    pace = isC ? (TODAY / D) * 100 : 100,
    pr = hasMonth(pm(m)) ? calc(pm(m)).rate : 0,
    dl = pr ? ((f.pR - pr) / pr) * 100 : null,
    me = cu();
  const sp = c.rows
    .map((r, i) => ({ l: r.u.n, v: r.sp, c: COL[i % 6] }))
    .concat([{ l: t('bigb'), v: c.bg, c: 'var(--mu)' }]);
  let bm = ['ok', t('balOk')];
  if (B && isC && f.pC > B)
    bm = [
      'd',
      t('balRed')
        .replace('{a}', fx(f.pC, 0))
        .replace('{b}', bn(Math.round((f.pC / B - 1) * 100))),
    ];
  else if (B && isC && pct >= 80) bm = ['w', t('balAmb').replace('{p}', bn(Math.round(pct)))];
  else if (B && !isC && c.cost > B)
    bm = ['d', t('balOv').replace('{b}', bn(Math.round((c.cost / B - 1) * 100)))];
  const al = [];
  if (bm[0] !== 'ok') al.push([bm[0], bm[1]]);
  const pend = U.filter((u) => !u.del && u.s === 'pending').length;
  if (me.r === 'super' && pend) al.push(['w', t('pendal').replace('{n}', bn(pend)), 'users']);
  const lab = MN[S.lang === 'bn' ? 1 : 0][+m.slice(5) - 1] + ' ' + bn(m.slice(0, 4));
  if (mState(m).s === 'grace')
    al.push([
      'w',
      t('grB')
        .replace('{m}', lab)
        .replace('{d}', fdl(nx(m), CFG.closeDay)),
    ]);
  const alr = al.length
    ? `<div class="alr">${al.map((a) => `<div class="al ${a[0]}" ${a[2] ? `data-a="nav" data-p="${a[2]}"` : ''}>${a[0] === 'd' ? '⚠' : '●'} <span>${a[1]}</span></div>`).join('')}</div>`
    : '';
  const fcC = `<div class="card fl"><div class="ch2"><h3>${t(isC ? 'fc' : 'mres')}</h3>${isC ? `<span class="ch l">${t('fday').replace('{a}', bn(f.el)).replace('{b}', bn(D))}</span>` : ''}</div><div class="big">${fx(f.pR)}</div><div class="mu sm">${t(isC ? 'fcr' : 'rate')}${dl != null ? ` · <span class="${dl > 0 ? 'pw' : 'ok2'}">${dl > 0 ? '▲' : '▼'} ${bn(Math.abs(dl).toFixed(1))}% ${t('vslast')}</span>` : ''}</div>
<div class="st" style="margin-top:18px"><div><small>${t(isC ? 'fcc' : 'tcost')}</small>${fx(f.pC, 0)}</div><div><small>${t(isC ? 'fcm' : 'tmeals')}</small>${mf(f.pM)}</div></div>${isC ? `<div class="mu sm" style="margin-top:auto;padding-top:16px">${t('conf' + f.cf)}</div>` : ''}</div>`;
  const bC = `<div class="card fl"><div class="ch2"><h3>${t('bud')}</h3>${me.r === 'super' ? `<button class="btn g s" data-a="budset">${t('budset')}</button>` : ''}</div><div class="big">${fx(B, 0)}</div><div class="mu sm">${t('spent')}: ${fx(c.cost, 0)} · ${bn(Math.round(pct))}%</div>
<div class="bgt"><i style="width:${Math.min(100, pct)}%;background:${pct > 100 ? 'var(--bd)' : pct >= 80 ? '#c49a1c' : 'var(--gt)'}"></i>${isC ? `<u style="left:${pace}%" title="${t('bpace')}"></u>` : ''}</div><div class="bm ${bm[0]}" style="margin-top:auto;padding-top:16px">${bm[1]}</div></div>`;
  const lC = `<div class="card fl"><div class="ch2"><h3>${t('lockc')}</h3>${me.r === 'super' ? `<button class="btn g s" data-a="cdset">${t('cfgset')}</button>` : ''}</div><div class="big" style="font-size:34px">${stS(m)}</div><div class="mu sm">${mState(m).s === 'open' ? '' : fdl(nx(m), CFG.closeDay)}</div><div class="st" style="margin-top:18px"><div><small>${t('cday')}</small>${t(CFG.closeDay === 1 ? 'd1' : 'd2')}</div><div><small>${t('status')}</small>${stS(m)}</div></div><div class="mu sm" style="margin-top:auto;padding-top:16px">${t('cdayh')}</div></div>`;
  const R = c.rows
    .map((r) => {
      const pc = r.mc > 0 ? Math.min(100, (r.paid / r.mc) * 100) : r.paid > 0 ? 100 : 0,
        bs = balStatus(r.due, r.mc, r.paid);
      return `<div class="rw"><span class="av-w">${av(r.u)}</span><div class="gr"><div>${esc(r.u.n)}${r.u.s === 'blocked' ? ` <span class="ch w">${t('blocked')}</span>` : ''}</div><div class="mu sm">${t('ml')} ${mf(r.tm)} · ${t('cost')} ${fx(r.mc, 0)} · ${t('paid')} ${fx(r.paid, 0)}</div><div class="pb"><i style="width:${pc}%"></i></div></div><span class="ch ${bs.cls}">${bs.amt ? t(bs.kind) + ' ' + fx(bs.amt, 0) : t(bs.kind)}</span></div>`;
    })
    .join('');
  const RB =
      bz(m)
        .sort((a, b) => b.ts - a.ts)
        .slice(0, 5)
        .map(erow0)
        .join('') || `<div class="es">${t('nodata')}</div>`,
    RA = LOG.filter(visLog)
      .slice(0, 5)
      .map(
        (l) =>
          `<div class="rw lr" data-a="lrow" data-id="${l.id}"><div class="gr"><div>${esc(l.a)}</div><div class="mu sm">${esc(l.w)} · ${fmtT(l.t)}</div>${['aMeal', 'aBaz'].includes(l.m) ? `<div class="mu sm">${esc(l.b || '—')} → ${esc(l.af || '—')}</div>` : ''}</div><span class="ch ok">${t(l.m)}</span></div>`,
      )
      .join('');
  const hist = Array.from({ length: 5 }, (_, i) => {
    let k = CUR;
    for (let z = 0; z < i; z++) k = pm(k);
    return k;
  })
    .filter((k) => k >= RET_MIN && hasMonth(k))
    .map((k) => {
      const q = calc(k);
      return `<div class="rw lr ${k === m ? 'cur' : ''}" data-a="gomonth" data-k="${k}"><div class="gr"><div>${MN[S.lang === 'bn' ? 1 : 0][+k.slice(5) - 1]} ${bn(k.slice(0, 4))}</div><div class="mu sm">${t('tcost')} ${fx(q.cost, 0)} · ${t('rate')} ${fx(q.rate)}</div></div>${stS(k)}</div>`;
    })
    .join('');
  const card = (ti, body) =>
    `<div class="card fl"><div class="ch2"><h3>${ti}</h3></div><div class="grow">${body}</div></div>`;
  return (
    alr +
    kpis(c) +
    `<div class="g3e">${fcC}${bC}${lC}</div><div class="g2e">${card(t('balances'), R)}<div class="card fl"><div class="ch2"><h3>${t('daily')}</h3></div>${bar(
      c.pd,
      c.pd.map((_, i) => bn(i + 1)),
      210,
    )}<div class="ch2" style="margin:22px 0 8px;padding-top:18px;border-top:1px solid var(--ln)"><h3 style="font-size:15px">${t('share')}</h3></div><div class="grow" style="display:flex;align-items:center">${donut(c.rows.map((r, i) => ({ l: r.u.n, v: r.tm, c: COL[i % 6] })))}</div></div></div>
<div class="g2e">${card(t('recentb'), RB)}${card(t('recenta'), RA)}</div><div class="g2e">${card(t('spend'), hb(sp))}${card(t('hist'), hist)}</div>`
  );
}

/* member dashboard: balance runway */
export function dashM(c) {
  const m = S.month,
    isC = m === CUR,
    me = cu(),
    r = c.rows.find((x) => x.u.id === me.id) || {
      u: me,
      ml: [],
      tm: 0,
      sp: 0,
      paid: 0,
      mc: 0,
      due: 0,
    },
    D = c.D;
  const f = fcast(c, m),
    el = f.el,
    myAvg = sum(r.ml.slice(0, el)) / el,
    rate = c.rate || (hasMonth(pm(m)) ? calc(pm(m)).rate : 0),
    daily = myAvg * rate,
    due = r.due,
    credit = Math.max(0, -due),
    proj = myAvg * D * f.pR,
    top = Math.max(0, proj - r.paid),
    refund = Math.max(0, r.paid - proj),
    left = D - TODAY,
    owe = due > 0.5,
    pc = r.mc > 0 ? Math.min(100, (r.paid / r.mc) * 100) : r.paid > 0 ? 100 : 0;
  let big,
    sub,
    rows,
    bar2 = '';
  if (!isC) {
    big = `<div class="big ${owe ? 'pw' : 'ok2'}">${fx(Math.abs(due), 0)}</div>`;
    sub = t(balStatus(due, r.mc, r.paid).kind);
    rows = [
      [t('ml'), mf(r.tm)],
      [t('cost'), fx(r.mc, 0)],
    ];
  } else {
    rows = [
      [t('tileDaily'), fx(daily, 0)],
      top > 0 || owe
        ? [t('sgTop2'), fx(Math.max(top, owe ? due : 0), 0)]
        : [t('sgRef2'), fx(refund, 0)],
    ];
    if (owe) {
      big = `<div class="big pw">${fx(due, 0)}</div>`;
      sub = t('sgOweS');
    } else {
      const days = daily > 0 ? credit / daily : 999,
        n = Math.floor(Math.min(days, left));
      if (days >= left) {
        big = `<div class="big ok2">${t('sgCov')}</div>`;
        sub = t('sgFullS');
      } else {
        big = `<div class="big">${bn(n)} <span class="bu">${t('rwDays')}</span></div>`;
        sub = t('sgUntilS').replace('{d}', fdl(CUR, Math.min(D, TODAY + n)));
      }
      const p = (TODAY / D) * 100,
        cv = (Math.min(n, left) / D) * 100;
      bar2 = `<div class="rwy"><i class="ra" style="width:${p}%"></i><i class="rb" style="width:${cv}%"></i><i class="rc" style="width:${Math.max(0, 100 - p - cv)}%"></i></div><div class="rwl"><span>${bn(1)}</span><span>${bn(Math.ceil(D / 2))}</span><span>${bn(D)}</span></div><div class="rwk"><span><i class="ra"></i>${t('rwP')}</span><span><i class="rb"></i>${t('rwC')}</span><span><i class="rc"></i>${t('rwU')}</span></div>`;
    }
  }
  if (isC && !owe && daily <= 0 && credit <= 0) {
    big = `<div class="big">—</div>`;
    sub = t('sgNone');
    bar2 = '';
  }
  const al =
    owe && isC
      ? `<div class="alr"><div class="al w">● <span>${t('nDueM')
          .replace('{a}', fx(due, 0))
          .replace(
            '{m}',
            MN[S.lang === 'bn' ? 1 : 0][+m.slice(5) - 1] + ' ' + bn(m.slice(0, 4)),
          )}</span></div></div>`
      : '';
  const my = Array.from({ length: D }, (_, i) => r.ml[i] || 0),
    best = Math.max(...my),
    mdays = my.filter((v) => v > 0).length,
    mine = bz(m)
      .filter((x) => x.u === me.id)
      .sort((a, b) => b.ts - a.ts),
    RB = mine.slice(0, 5).map(erow0).join('') || `<div class="es">${t('noentries')}</div>`,
    RA =
      LOG.filter(visLog)
        .slice(0, 5)
        .map(
          (l) =>
            `<div class="rw lr" data-a="lrow" data-id="${l.id}"><div class="gr"><div>${esc(l.a)}</div><div class="mu sm">${esc(l.w)} · ${fmtT(l.t)}</div>${['aMeal', 'aBaz'].includes(l.m) ? `<div class="mu sm">${esc(l.b || '—')} → ${esc(l.af || '—')}</div>` : ''}</div><span class="ch ok">${t(l.m)}</span></div>`,
        )
        .join('') || `<div class="es">${t('nnone')}</div>`;
  return (
    al +
    `<div class="kg">${kpi('g', t('myml'), mf(r.tm), 'sheet', t('rate') + ': ' + fx(c.rate))}${kpi('p', t('mycost'), fx(r.mc, 0), 'chart')}${kpi('l', t('mypaid'), fx(r.paid, 0), 'cart')}${kpi('n', t('mybal'), fx(Math.abs(due), 0), 'users', t(balStatus(due, r.mc, r.paid).kind))}</div>
<div class="g2e"><div class="card fl"><div class="ch2"><h3>${t('runway')}</h3>${isC ? `<span class="ch l">${t('fday').replace('{a}', bn(f.el)).replace('{b}', bn(D))}</span>` : ''}</div>${big}<div class="mu" style="margin:2px 0 16px">${sub}</div>${bar2}<div class="kv" style="margin-top:auto">${rows.map((x) => `<div><span>${x[0]}</span><b>${x[1]}</b></div>`).join('')}</div></div>
<div class="card fl"><div class="ch2"><h3>${t('mypay')}</h3>${locked(S.month) ? '' : `<button class="btn s" data-a="paid" data-u="${me.id}">+ ${t('payadd')}</button>`}</div><div class="st"><div><small>${t('paid')}</small>${fx(r.paid, 0)}</div><div><small>${t('cost')}</small>${fx(r.mc, 0)}</div><div><small>${t('projc')}</small>${fx(proj, 0)}</div><div><small>${t('due')}</small><span class="${owe ? 'pw' : 'ok2'}">${fx(due, 0)}</span></div></div><div class="pb"><i style="width:${pc}%"></i></div>
<div class="kv" style="margin-top:auto;padding-top:18px"><div><span>${t('tmeals')}</span><b>${mf(c.T)}</b></div><div><span>${t('rate')}</span><b>${fx(c.rate)}</b></div><div><span>${t('tcost')}</span><b>${fx(c.cost, 0)}</b></div></div></div></div>
<div class="g3e"><div class="card fl"><div class="ch2"><h3>${t('mymeals')}</h3></div><div class="grow">${bar(
      my,
      my.map((_, i) => bn(i + 1)),
      220,
    )}</div><div class="kv" style="padding-top:12px"><div><span>${t('avgd')}</span><b>${fx(sum(my) / D)}</b></div><div><span>${t('bestd')}</span><b>${mf(best)}</b></div><div><span>${t('mdays')}</span><b>${bn(mdays)}</b></div></div></div>
<div class="card fl"><div class="ch2"><h3>${t('mybz')}</h3><span class="ch l">${t('tot')} ${fx(sum(mine.map((x) => x.a)), 0)}</span></div><div class="grow">${RB}</div></div><div class="card fl"><div class="ch2"><h3>${t('myact')}</h3></div><div class="grow">${RA}</div></div></div>`
  );
}
