// Room statement paper + export.
import { exportDoc } from '../components/export-doc.js';
import { av } from '../components/icons.js';
import { paperLogo } from '../components/logo.js';
import { fm, fmtD, mfull, mlabelEn } from '../core/format.js';
import { esc } from '../core/utils.js';
import { rbal, rcalc, rname } from '../domain/room.js';
import { t } from '../i18n/i18n.js';
import { S, cu, isAdm, uname } from '../state/store.js';

export function roomSt() {
  const m = S.month,
    R = rcalc(m),
    me = cu(),
    M = me.r === 'member';
  if (M ? !R.rows.some((r) => r.u.id === me.id) : !R.rows.length)
    return `<div class="card es">${t(M ? 'rnone2' : 'rnobill')}</div>`;
  if (!M && S.rsv !== 'all' && !R.rows.some((r) => r.u.id == S.rsv)) S.rsv = 'all';
  const sv = M ? me.id : S.rsv,
    mn = mfull(m),
    stText = (r) => rbal(r.due, r.tot, r.paid).text,
    chip = (r) => {
      const bal = rbal(r.due, r.tot, r.paid);
      return `<span class="ch ${bal.cls}">${bal.text}</span>`;
    },
    row = (v, name, ava, ch) =>
      `<button class="sl-i ${S.rsv == v ? 'on' : ''}" data-a="rsv" data-v="${v}">${ava}<span class="gr"><b style="font-weight:500">${esc(name)}</b></span>${ch}</button>`,
    list =
      row(
        'all',
        t('allm'),
        '<span class="av">∑</span>',
        `<span class="ch l">${fm(R.total)}</span>`,
      ) + R.rows.map((r) => row(r.u.id, r.u.n, av(r.u), chip(r))).join('');
  const pick = M
    ? ''
    : `<div class="sl">${list}</div><label class="slsw"><span>${t('stfor')}</span><select class="slsel" data-a="rsvs">${[['all', t('allm')], ...R.rows.map((r) => [r.u.id, r.u.n + ' · ' + stText(r)])].map((o) => `<option value="${o[0]}" ${S.rsv == o[0] ? 'selected' : ''}>${esc(o[1])}</option>`).join('')}</select></label>`;
  return `<div class="stl"><div class="paper">${roomInner(m, sv)}</div><div class="card stp"><h3>${t(M ? 'rmyst' : 'rstmtT')}</h3><div class="mu sm" style="margin:2px 0 14px">${mn}</div>${pick}<div class="sa"><button class="btn" data-a="rpdf">⬇ PDF</button><button class="btn g" data-a="rpng">⬇ PNG</button>${isAdm() ? `<button class="btn g" style="grid-column:1/-1" data-a="mailrm">✉ ${t(S.rsv === 'all' ? 'sendall' : 'sendm')}</button>` : ''}</div></div></div>`;
}

export function roomInner(m, sv) {
  if (cu().r === 'member') sv = cu().id;
  const R = rcalc(m),
    r = sv === 'all' ? null : R.rows.find((x) => x.u.id == sv);
  if (r) {
    const bal = rbal(r.due, r.tot, r.paid),
      cls = bal.kind === 'due' ? 'po' : 'pg',
      rows =
        R.items
          .filter((x) => r.sh[x.id] > 0)
          .map(
            (x) =>
              `<tr><td style="text-align:left">${esc(rname(x))}</td><td>${fm(r.sh[x.id])}</td></tr>`,
          )
          .join('') ||
        `<tr><td colspan="2" class="pm" style="text-align:center">${t('rnone2')}</td></tr>`;
    return `<div class="ph"><div>${paperLogo()}<div class="pm">${t('rstmtT')}</div></div><div style="text-align:right"><b style="font-size:18px">${esc(r.u.n)}</b><div class="pm">${esc(r.u.e)}</div><div class="pm">${mfull(m)}</div></div></div><div class="pk"><div><small>${t('tot')}</small><b>${fm(r.tot)}</b></div><div><small>${t('paid')}</small><b>${fm(r.paid)}</b></div><div class="fin ${cls}"><small>${t('final')}</small><b>${bal.text}</b></div></div>
<h4>${t('rbills')}</h4><div class="po2"><table class="pt"><thead><tr><th style="text-align:left">${t('rbill')}</th><th>${t('amount')}</th></tr></thead><tbody>${rows}</tbody><tfoot><tr><td style="text-align:left">${t('tot')}</td><td>${fm(r.tot)}</td></tr></tfoot></table></div><p class="pm" style="margin:18px 0 0">${t('gen')} ${fmtD(Date.now())}</p>`;
  }
  const mx = R.rows
    .map((q) => {
      const bal = rbal(q.due, q.tot, q.paid),
        shares =
          R.items
            .filter((x) => q.sh[x.id] > 0)
            .map(
              (x) =>
                `<span class="rst-share"><span>${esc(rname(x))}</span><b>${fm(q.sh[x.id])}</b></span>`,
            )
            .join('') || `<span class="pm">${t('rnoshare')}</span>`;
      return `<div class="rst-row"><div class="rst-top"><b>${esc(q.u.n)}</b><span class="ch ${bal.cls}">${bal.text}</span></div><div class="rst-shares">${shares}</div><div class="rst-meta"><span>${t('tot')} <b>${fm(q.tot)}</b></span><span>${t('paid')} <b>${fm(q.paid)}</b></span></div></div>`;
    })
    .join('');
  return `<div class="ph"><div>${paperLogo()}<div class="pm">${t('rstmtT')}</div></div><div style="text-align:right"><b style="font-size:18px">${mfull(m)}</b><div class="pm">${t('gen')} ${fmtD(Date.now())} · ${esc(cu().n)}</div></div></div>
<div class="pk"><div><small>${t('rtot')}</small><b>${fm(R.total)}</b></div><div><small>${t('rcoll')}</small><b>${fm(R.paid)}</b></div><div><small>${t('rout')}</small><b>${fm(R.out)}</b></div></div>
<h4>${t('rshares')}</h4><div class="rst-list">${mx}</div>`;
}

export function dlRoom(kind) {
  const me = cu(),
    sv = me.r === 'member' ? me.id : S.rsv,
    who = sv === 'all' ? 'All' : uname(+sv),
    nm = sv === 'all' ? 'All' : who.replace(/[^\w]+/g, '_').replace(/^_|_$/g, '') || 'member' + sv;
  return exportDoc(
    kind,
    roomInner(S.month, sv),
    `MealMate-Room-${S.month}-${nm}`,
    'Room statement export',
    `${who} · ${mlabelEn(S.month)}`,
  );
}
