// App chrome: header, sidebar/mobile shell, KPI cards, search, tools.
// shell(pageHtml) receives the routed page from the router (no cycle).
import { bellH } from './bell.js';
import { devFoot } from './footer.js';
import { av, ic } from './icons.js';
import { logoImg } from './logo.js';
import { acMenu } from './profile.js';
import { CUR, RET_MIN, TODAY, YEARS } from '../core/calendar.js';
import { fx, mf } from '../core/format.js';
import { esc, pad, sum } from '../core/utils.js';
import { stChip } from '../domain/month-state.js';
import { bn, t } from '../i18n/i18n.js';
import { MN } from '../i18n/months.js';
import { S, big, bz, cu, live } from '../state/store.js';

export const kpi = (c, l, v, i, s) =>
  `<div class="c ${c}"><small>${l}</small>${ic(i)}<b>${v}</b><em>${s || '&nbsp;'}</em></div>`;

export const empty = () => `<div class="card es">${t('nodata')}</div>`;

/* Professional empty state: icon, title, one-line hint, optional next action. */
export const emptyState = (icon, title, msg, action = '') =>
  `<div class="card esx"><span class="esx-i">${ic(icon)}</span><h3>${title}</h3><p>${msg}</p>${action}</div>`;

export const tools = () =>
  `<button class="btn g ib" data-a="langt" title="Language"><span class="w">${S.lang === 'bn' ? 'English' : 'বাংলা'}</span><span class="n">${S.lang === 'bn' ? 'EN' : 'বাং'}</span></button><button class="btn g ib" data-a="theme"><span class="w">${S.theme === 'dark' ? '☀ ' + t('dayk') : '☾ ' + t('night')}</span><span class="n">${S.theme === 'dark' ? '☀' : '☾'}</span></button>`;

export const srch = () =>
  `<input class="in sr" data-a="q" placeholder="${t('search')}" value="${esc(S.q[S.page] || '')}">`;

export const skel = () =>
  '<div class="skel"></div><div class="skel"></div><div class="skel" style="height:240px"></div>';

export const kpis = (c) => {
  const el = S.month === CUR ? TODAY : c.D;
  return `<div class="kg kg6">${kpi('g', t('tcost'), fx(c.cost, 0), 'cart', `${t('bazar')} ${fx(c.bs, 0)} + ${t('bigb')} ${fx(c.bg, 0)}`)}${kpi('p', t('rate'), fx(c.rate), 'chart', t('perMeal'))}${kpi('l', t('tmeals'), mf(c.T), 'sheet', `${t('avgday')}: ${fx(c.cost / el, 0)}`)}${kpi('n', t('outst'), fx(sum(c.rows.map((r) => Math.max(r.due, 0))), 0), 'users', `${t('paid')} ${fx(c.paid, 0)}`)}${kpi('g', t('tusers'), bn(live().filter((u) => u.s === 'active').length), 'users', `${bn(c.rows.length)} ${t('members')}`)}${kpi('p', t('entries'), bn(bz(S.month).length + big(S.month).length), 'cart', `${t('bazar')} + ${t('bigb')}`)}</div>`;
};

export function head() {
  const me = cu(),
    sm = ['dash', 'meals', 'bazar', 'charts', 'stmt', 'room'].includes(S.page);
  const ys = `<select data-a="y">${YEARS.map((y) => `<option value="${y}" ${S.y === y ? 'selected' : ''}>${bn(y)}</option>`).join('')}</select>`,
    ms = `<select data-a="mo">${MN[S.lang === 'bn' ? 1 : 0]
      .map((m, i) => {
        const k = S.y + '-' + pad(i + 1);
        return `<option value="${i + 1}" ${S.mo === i + 1 ? 'selected' : ''} ${k > CUR || k < RET_MIN ? 'disabled' : ''}>${m}${k === CUR ? ' ★' : ''}</option>`;
      })
      .join('')}</select>`;
  return `<header class="hd">${logoImg('icon', 'mhicon')}<div class="ht"><div class="ht-top"><h1>${t(S.page === 'log' && me.r === 'member' ? 'logm' : S.page)}</h1>${sm ? `<span class="ht-st">${stChip(S.month)}</span>` : ''}</div><div class="mu sm">${esc(me.n)}</div></div><div class="hr">${tools()}${bellH()}<div class="acw">${av(me, '', 1)}${S.um ? acMenu() : ''}</div></div>${sm ? `<div class="hf">${ys}${ms}</div>` : ''}</header>`;
}

export const apiErrV = () =>
  `<div class="card apierr" role="alert"><h3>${t('loadfail')}</h3><p>${esc(S.apiErr || '')}</p><button class="btn" data-a="apiretry">${t('retry')}</button></div>`;

/** Shared pagination bar with page-size selector and smart page numbers. */
export function pagerH({ page, total, size, sizes, pAct, sAct }) {
  const pages = Math.max(1, Math.ceil(total / size)),
    cur = Math.min(Math.max(1, page), pages),
    a = total ? (cur - 1) * size + 1 : 0,
    b = Math.min(total, cur * size);
  const nums = [];
  for (let i = 1; i <= pages; i++) {
    if (i === 1 || i === pages || Math.abs(i - cur) <= 1) nums.push(i);
    else if (nums[nums.length - 1] !== '…') nums.push('…');
  }
  const info = t('showingOf').replace('{a}', bn(a)).replace('{b}', bn(b)).replace('{n}', bn(total));
  const nav =
    pages > 1
      ? `<div class="pager-b"><button type="button" class="btn g s" data-a="${pAct}" data-p="${cur - 1}" ${cur <= 1 ? 'disabled' : ''}>‹ ${t('prev')}</button>${nums.map((n) => (n === '…' ? '<span class="pager-dots">…</span>' : `<button type="button" class="btn ${n === cur ? '' : 'g'} s" data-a="${pAct}" data-p="${n}">${bn(n)}</button>`)).join('')}<button type="button" class="btn g s" data-a="${pAct}" data-p="${cur + 1}" ${cur >= pages ? 'disabled' : ''}>${t('next')} ›</button></div>`
      : '<div class="pager-b"></div>';
  return `<div class="pager"><span class="pager-count mu sm">${info}</span>${nav}<label class="pager-sz"><span class="mu sm">${t('perPage')}</span><select data-a="${sAct}">${sizes.map((n) => `<option value="${n}" ${n === size ? 'selected' : ''}>${bn(n)}</option>`).join('')}</select></label></div>`;
}

function navParts() {
  const me = cu(),
    M = me.r === 'member',
    G = [
      [
        ['dash', 'home'],
        ['meals', 'sheet'],
        ['bazar', 'cart'],
        ['charts', 'chart'],
        ['stmt', 'doc'],
      ],
      [
        ['room', 'room'],
        ['wifi', 'wifi'],
      ],
      [['log', 'log'], ...(me.r !== 'member' ? [['users', 'users']] : [])],
    ],
    flat = G.flat(),
    PR = ['dash', 'meals', 'bazar', 'stmt'],
    ex = flat.filter((n) => !PR.includes(n[0])),
    GL = [t('gMess'), t('gExtra'), M ? t('gAct') : t('gAdm')],
    lab = (n) => t(n[0] === 'log' && M ? 'logm' : n[0]),
    btn = (n) =>
      `<button class="nv ${PR.includes(n[0]) ? '' : 'mx'} ${S.page === n[0] ? 'on' : ''}" data-a="nav" data-p="${n[0]}" title="${esc(lab(n))}">${ic(n[1])}<span class="w">${lab(n)}</span><span class="n">${t('n_' + n[0])}</span></button>`;
  return { G, GL, ex, lab, btn };
}

/** Sidebar only; renderApp patches it in place when the page/sidebar state changes. */
export function sidebarV() {
  const { G, GL, ex, btn } = navParts();
  return `<aside class="${S.sbMin ? 'min' : ''}"><div class="sb-top"><div class="logo">${S.sbMin ? logoImg('icon') : logoImg('h')}</div><button type="button" class="sb-tog" data-a="sbtog" title="${esc(S.sbMin ? t('expand') : t('collapse'))}" aria-label="${esc(S.sbMin ? t('expand') : t('collapse'))}">${ic(S.sbMin ? 'chevR' : 'chevL')}</button></div>${G.map((g, i) => `<div class="ngl">${GL[i]}</div>${g.map(btn).join('')}`).join('')}<div class="spc"></div><button type="button" class="nv out" data-a="out" title="${esc(t('logout'))}">${ic('out')}<span class="w">${t('logout')}</span></button><button class="nv more ${ex.some((n) => S.page === n[0]) ? 'on' : ''}" data-a="more">${ic('grid')}<span class="n">${t('more')}</span></button></aside>`;
}

/** Mobile "more" sheet; empty string when closed. */
export function mobileNavV() {
  if (!S.mm) return '';
  const { ex, lab } = navParts();
  return `<div class="mm">${ex.map((n) => `<button class="mmi ${S.page === n[0] ? 'on' : ''}" data-a="nav" data-p="${n[0]}">${ic(n[1])}<span>${lab(n)}</span></button>`).join('')}</div>`;
}

/** Inner HTML of the scrollable content region (.mc). */
export const mcV = (pageHtml) => `${S.loading ? skel() : pageHtml}${devFoot()}`;

export function shell(pageHtml) {
  return `<div class="app ${S.sbMin ? 'sb-min' : ''}">${sidebarV()}${mobileNavV()}<main>${head()}<div class="mc">${mcV(pageHtml)}</div></main></div>`;
}
