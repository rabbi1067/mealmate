// Inline SVG icon set, avatar and small icon-button renderers.
import { esc, safeImg } from '../core/utils.js';
import { t } from '../i18n/i18n.js';

export const IC = {
  room: 'M3 21V7a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2v14M3 21h18M9 21v-6h6v6M8 9h.01M12 9h.01M16 9h.01',
  bolt: 'M13 2L3 14h8l-1 8 10-12h-8z',
  grid: 'M4 4h6v6H4zM14 4h6v6h-6zM4 14h6v6H4zM14 14h6v6h-6z',
  wifi: 'M5 12.55a11 11 0 0 1 14.08 0M1.42 9a16 16 0 0 1 21.16 0M8.53 16.11a6 6 0 0 1 6.95 0M12 20h.01',
  copy: 'M9 9h11v11H9zM5 15H4V4h11v1',
  user: 'M20 21a8 8 0 0 0-16 0M12 12a4 4 0 1 0 .01 0',
  key: 'M21 2l-2 2m-7.6 7.6a5.5 5.5 0 1 1-7.8 7.8 5.5 5.5 0 0 1 7.8-7.8zm0 0L15.5 7.5m0 0l3 3L22 7l-3-3m-3.5 3.5L19 4',
  pen: 'M12 20h9M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4z',
  trash: 'M3 6h18M8 6V4h8v2M19 6l-1 14H6L5 6M10 11v6M14 11v6',
  bell: 'M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9M10.3 21a1.9 1.9 0 0 0 3.4 0',
  eye: '',
  eyeoff: '',
  out: 'M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4M16 17l5-5-5-5M21 12H9',
  doc: 'M6 3h9l4 4v14H6zM14 3v5h5M9 13h6M9 17h6',
  home: 'M3 11l9-8 9 8v10a1 1 0 0 1-1 1h-5v-7H9v7H4a1 1 0 0 1-1-1z',
  sheet: 'M4 4h16v16H4zM4 10h16M10 4v16',
  cart: 'M3 4h2l2.5 11h10L20 7H6M9 20h.01M17 20h.01',
  chart: 'M3 3v18h18M18 17V9M13 17V5M8 17v-3',
  log: 'M5 3h14v18H5zM9 8h6M9 12h6M9 16h4',
  users: '',
  chevL: 'M15 18l-6-6 6-6',
  chevR: 'M9 18l6-6-6-6',
  check: 'M20 6L9 17l-5-5',
  ban: '',
};

const IC_RAW = {
  eye: '<path d="M2.062 12.348a1 1 0 0 1 0-.696 10.75 10.75 0 0 1 19.876 0 1 1 0 0 1 0 .696 10.75 10.75 0 0 1-19.876 0"/><circle cx="12" cy="12" r="3"/>',
  eyeoff:
    '<path d="M10.733 5.076a10.744 10.744 0 0 1 11.205 6.575 1 1 0 0 1 0 .696 10.747 10.747 0 0 1-1.444 2.49"/><path d="M14.084 14.158a3 3 0 0 1-4.242-4.242"/><path d="M17.479 17.499a10.75 10.75 0 0 1-15.417-5.151 1 1 0 0 1 0-.696 10.75 10.75 0 0 1 4.446-5.143"/><path d="m2 2 20 20"/>',
  ban: '<circle cx="12" cy="12" r="9"/><path d="m4.93 4.93 14.14 14.14"/>',
  users:
    '<path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M22 21v-2a4 4 0 0 0-3-3.87"/><path d="M16 3.13a4 4 0 0 1 0 7.75"/>',
};

export const ic = (n) =>
  `<svg class="i" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">${IC_RAW[n] || `<path d="${IC[n] || ''}"/>`}</svg>`;

export const av = (u, c = '', b) => {
  u = u || { n: '?' };
  // Inline only an explicit/uploaded data URL (legacy pic or optimistic picker
  // preview). Server photos carry just hasPhoto + photoVersion: tag the
  // placeholder so hydratePhotos() fills it from the lazy cache/endpoint in
  // the same render tick, keeping generated markup independent of photo load.
  const pic = safeImg(u.pic),
    s = pic ? ` style="background-image:url(&quot;${esc(pic)}&quot;)"` : '',
    lazy = !pic && u.hp && u.id ? ` data-photo="${esc(u.id)}" data-pv="${esc(u.pv == null ? 0 : u.pv)}"` : '',
    tx = pic ? '' : esc((u.n || '?')[0]);
  return b
    ? `<button class="av ${c}" data-a="um" title="${t('account')}"${s}${lazy}>${tx}</button>`
    : `<span class="av ${c}"${s}${lazy}>${tx}</span>`;
};

export const ico = (a, id, ti, s) =>
  `<button type="button" class="ib2 ${s === '✕' ? 'del' : ''}" data-a="${a}" data-id="${id}" title="${esc(ti)}" aria-label="${esc(ti)}">${ic(s === '✕' ? 'trash' : 'pen')}</button>`;
