// Settlement statement (all members / individual) + PDF/PNG export.
import { setBtnLoading } from '../components/button.js';
import { emptyState, kpis } from '../components/layout.js';
import { av } from '../components/icons.js';
import { paperLogo } from '../components/logo.js';
import { toast } from '../components/toast.js';
import { fdl, fmtD, fmtTm, fx, mf, mfull } from '../core/format.js';
import { ensureLibs } from '../core/libs.js';
import { esc, sum } from '../core/utils.js';
import { log } from '../domain/activity.js';
import { balStatus, calc } from '../domain/calc.js';
import { bn, t } from '../i18n/i18n.js';
import { S, bz, cu, isAdm, uname } from '../state/store.js';

export function stmtInner(c) {
  const m = S.month,
    net = sum(c.rows.map((r) => r.due));
  const bzr = c.rows
    .map(
      (r) =>
        `<tr><td>${esc(r.u.n)}</td><td>${bn(bz(m).filter((x) => x.u === r.u.id).length)}</td><td>${fx(r.sp, 0)}</td></tr>`,
    )
    .join('');
  const st = c.rows
    .map((r) => {
      const bs = balStatus(r.due, r.mc, r.paid),
        sc = bs.kind === 'owes' ? 'po' : bs.kind === 'nodues' ? 'pm' : 'pg';
      return `<tr><td>${esc(r.u.n)}</td><td>${mf(r.tm)}</td><td>${fx(r.mc)}</td><td>${fx(r.sp, 0)}</td><td>${fx(r.paid, 0)}</td><td class="${sc}">${fx(Math.abs(r.due))}</td><td>${t(bs.kind)}</td></tr>`;
    })
    .join('');
  return `<div class="ph"><div>${paperLogo()}<div class="pm">${t('stmt')}</div></div><div style="text-align:right"><b style="font-size:18px">${mfull(m)}</b><div class="pm">${t('gen')} ${fmtD(Date.now())} · ${esc(cu().n)}</div></div></div>
<div class="pk"><div><small>${t('mbtot')}</small><b>${fx(c.bs, 0)}</b></div><div><small>${t('bigtot')}</small><b>${fx(c.bg, 0)}</b></div><div><small>${t('gtot')}</small><b>${fx(c.cost, 0)}</b></div><div><small>${t('tmeals')}</small><b>${mf(c.T)}</b></div><div><small>${t('rate')}</small><b>${fx(c.rate)}</b></div><div><small>${t('coll')}</small><b>${fx(c.paid, 0)}</b></div></div>
<h4>${t('bazp')}</h4><div class="po2"><table class="pt"><thead><tr><th>${t('mem')}</th><th>${t('entries')}</th><th>${t('amount')}</th></tr></thead><tbody>${bzr}</tbody><tfoot><tr><td colspan="2">${t('mbtot')}</td><td>${fx(c.bs, 0)}</td></tr><tr><td colspan="2">${t('bigtot')}</td><td>${fx(c.bg, 0)}</td></tr><tr><td colspan="2">${t('gtot')}</td><td>${fx(c.cost, 0)}</td></tr></tfoot></table></div>
<h4>${t('setp')}</h4><div class="po2 mxt"><table class="pt dense"><thead><tr><th>${t('mem')}</th><th>${t('ml')}</th><th>${t('cost')}</th><th>${t('spent')}</th><th>${t('paid')}</th><th>${t('bal')}</th><th>${t('status')}</th></tr></thead><tbody>${st}</tbody><tfoot><tr><td>${t('tot')}</td><td>${mf(c.T)}</td><td>${fx(c.cost)}</td><td>${fx(c.bs, 0)}</td><td>${fx(c.paid, 0)}</td><td>${fx(Math.abs(net))}</td><td>${t(balStatus(net, c.cost, c.paid).kind)}</td></tr></tfoot></table></div><div class="mxm">${c.rows.map((r) => { const bs = balStatus(r.due, r.mc, r.paid), sc = bs.kind === 'owes' ? 'po' : bs.kind === 'nodues' ? 'pm' : 'pg', lbl = bs.amt ? `${t(bs.kind)} ${fx(bs.amt)}` : t(bs.kind); return `<div class="mxr"><div class="mxh"><b>${esc(r.u.n)}</b><span><span class="pm">${t('cost')}</span> <b>${fx(r.mc)}</b></span></div><div class="pm">${t('ml')} ${mf(r.tm)} · ${t('spent')} ${fx(r.sp, 0)}</div><div class="mxf"><span>${t('paid')} ${fx(r.paid, 0)}</span><span class="${sc}">${lbl}</span></div></div>`; }).join('')}</div>`;
}

export function indInner(c, uid) {
  const r = c.rows.find((x) => x.u.id === uid);
  if (!r) return '';
  const m = S.month,
    u = r.u,
    es = bz(m)
      .filter((x) => x.u === uid)
      .sort((a, b) => a.d - b.d || a.ts - b.ts),
    bal = r.due,
    bs = balStatus(bal, r.mc, r.paid),
    cls = bs.kind === 'owes' ? 'po' : bs.kind === 'gets' || bs.kind === 'settled' ? 'pg' : '',
    txt = bs.amt ? `${t(bs.kind)} ${fx(bs.amt)}` : t(bs.kind);
  const rows =
    es
      .map(
        (x) =>
          `<tr><td><div>${fdl(m, x.d)}</div><div class="pm" style="font-size:12px">${fmtTm(x.ts)}</div></td><td style="text-align:left">${esc(x.note || '—')}</td><td>${fx(x.a, 0)}</td></tr>`,
      )
      .join('') ||
    `<tr><td colspan="3" class="pm" style="text-align:center">${t('noentries')}</td></tr>`;
  return `<div class="ph"><div>${paperLogo()}<div class="pm">${t('stmt')}</div></div><div style="text-align:right"><b style="font-size:18px">${esc(u.n)}</b><div class="pm">${esc(u.e)}</div><div class="pm">${mfull(m)}</div></div></div>
<div class="pk"><div><small>${t('ml')}</small><b>${mf(r.tm)}</b></div><div><small>${t('rate')}</small><b>${fx(c.rate)}</b></div><div><small>${t('cost')}</small><b>${fx(r.mc)}</b></div><div><small>${t('spent')}</small><b>${fx(r.sp, 0)}</b></div><div><small>${t('paid')}</small><b>${fx(r.paid, 0)}</b></div><div class="fin ${cls}"><small>${t('final')}</small><b>${txt}</b></div></div>
<h4>${t('yb')}</h4><div class="po2"><table class="pt"><thead><tr><th>${t('dt')}</th><th style="text-align:left">${t('note')}</th><th>${t('amount')}</th></tr></thead><tbody>${rows}</tbody><tfoot><tr><td colspan="2">${t('tot')}</td><td>${fx(r.sp, 0)}</td></tr></tfoot></table></div>
<h4>${t('daily')}</h4><div class="dg">${Array.from({ length: c.D }, (_, i) => `<div><small>${bn(i + 1)}</small>${mf(r.ml[i] || 0)}</div>`).join('')}</div>
<p class="pm" style="margin:18px 0 0">${t('gen')} ${fmtD(Date.now())}</p>`;
}

export const stDoc = (c, sv) => {
  if (cu().r === 'member') sv = cu().id;
  return sv === 'all' ? stmtInner(c) : indInner(c, +sv);
};

let _stmtBusy = false;
export async function dlStmt(kind) {
  if (_stmtBusy) return;
  _stmtBusy = true;
  const bs = document.querySelectorAll('[data-a=pdf],[data-a=png]');
  bs.forEach((b) => setBtnLoading(b, true, t('pdfbusy')));
  let el;
  try {
    toast(t('pdfbusy'));
    await ensureLibs(kind);
    const sv = cu().r === 'member' ? cu().id : S.sv;
    el = document.createElement('div');
    el.className = 'paper pdf';
    el.style.cssText = 'position:fixed;left:-10000px;top:0;width:820px';
    el.innerHTML = stDoc(calc(S.month), sv);
    document.body.appendChild(el);
    if (document.fonts && document.fonts.ready) await document.fonts.ready;
    await Promise.all(
      [...el.querySelectorAll('img')].map((i) =>
        i.complete ? 0 : i.decode ? i.decode().catch(() => {}) : 0,
      ),
    );
    const cv = await html2canvas(el, { scale: 2, backgroundColor: '#ffffff', windowWidth: 900 }),
      who = sv === 'all' ? 'All' : uname(+sv),
      nm =
        sv === 'all' ? 'All' : who.replace(/[^\w]+/g, '_').replace(/^_|_$/g, '') || 'member' + sv;
    let data;
    if (kind === 'png') data = await new Promise((r) => cv.toBlob(r, 'image/png'));
    else {
      const pdf = new window.jspdf.jsPDF('p', 'pt', 'a4'),
        pw = pdf.internal.pageSize.getWidth(),
        ph = pdf.internal.pageSize.getHeight(),
        k = pw / cv.width,
        sh = Math.floor(ph / k);
      let y = 0;
      while (y < cv.height) {
        const hh = Math.min(sh, cv.height - y),
          c2 = document.createElement('canvas');
        c2.width = cv.width;
        c2.height = hh;
        c2.getContext('2d').drawImage(cv, 0, y, cv.width, hh, 0, 0, cv.width, hh);
        if (y) pdf.addPage();
        pdf.addImage(c2.toDataURL('image/jpeg', 0.92), 'JPEG', 0, 0, pw, hh * k);
        y += hh;
      }
      data = pdf.output('blob');
    }
    await S.dl.save({ filename: `MealMate-${S.month}-${nm}.${kind}`, data });
    log('Statement export', `${who} · ${S.month}`, null, '—', kind.toUpperCase());
    toast(t('pdfok'));
  } catch (e) {
    if (!e || e.code !== 'declined') toast(t('pdfno'));
  } finally {
    _stmtBusy = false;
    if (el) el.remove();
    document.querySelectorAll('[data-a=pdf],[data-a=png]').forEach((b) => setBtnLoading(b, false));
  }
}

export function stmtV() {
  const m = S.month,
    c = calc(m),
    me = cu(),
    M = me.r === 'member';
  if (!c.rows.length || (M && !c.rows.some((r) => r.u.id === me.id)))
    return (
      kpis(c) +
      emptyState(
        'doc',
        t('esStmtT'),
        isAdm() ? t('esStmtM') : t('esMealMember'),
        isAdm()
          ? `<button class="btn" data-a="nav" data-p="users">${t('esOpenUsers')}</button>`
          : '',
      )
    );
  if (M) S.sv = me.id;
  else if (S.sv !== 'all' && !c.rows.some((r) => r.u.id == S.sv)) S.sv = 'all';
  const mn = mfull(m),
    row = (v, name, ava, chip) =>
      `<button class="sl-i ${S.sv == v ? 'on' : ''}" data-a="sv" data-v="${v}">${ava}<span class="gr"><b style="font-weight:500">${esc(name)}</b></span>${chip}</button>`,
    chip = (r) => {
      const bs = balStatus(r.due, r.mc, r.paid);
      return `<span class="ch ${bs.cls}">${bs.amt ? t(bs.kind) + ' ' + fx(bs.amt, 0) : t(bs.kind)}</span>`;
    },
    list =
      row(
        'all',
        t('allm'),
        '<span class="av">∑</span>',
        `<span class="ch l">${fx(c.cost, 0)}</span>`,
      ) + c.rows.map((r) => row(r.u.id, r.u.n, av(r.u), chip(r))).join(''),
    pick = M
      ? ''
      : `<div class="sl">${list}</div><label class="slsw"><span>${t('stfor')}</span><select class="slsel" data-a="svs">${[['all', t('allm')], ...c.rows.map((r) => { const bs = balStatus(r.due, r.mc, r.paid); return [r.u.id, r.u.n + ' · ' + (bs.amt ? t(bs.kind) + ' ' + fx(bs.amt, 0) : t(bs.kind))]; })].map((o) => `<option value="${o[0]}" ${S.sv == o[0] ? 'selected' : ''}>${esc(o[1])}</option>`).join('')}</select></label>`;
  return `<div class="stl"><div class="paper">${stDoc(c, S.sv)}</div><div class="card stp"><h3>${t(M ? 'rmyst' : 'stmt')}</h3><div class="mu sm" style="margin:2px 0 14px">${mn}</div>${pick}<div class="sa"><button class="btn" data-a="pdf">⬇ PDF</button><button class="btn g" data-a="png">⬇ PNG</button>${isAdm() ? `<button class="btn g" style="grid-column:1/-1" data-a="mailst">✉ ${t(S.sv === 'all' ? 'sendall' : 'sendm')}</button>` : ''}</div></div></div>`;
}
