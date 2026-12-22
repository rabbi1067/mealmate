// Bazar slip uploads, lazy images, lightbox and download.
import { apiMutate } from '../api/bootstrap.js';
import {
  getCachedSlipImage,
  invalidateSlipImage,
  loadSlipImage,
} from '../api/slip-images.js';
import { av, ico } from '../components/icons.js';
import { toast } from '../components/toast.js';
import { CUR, TODAY } from '../core/calendar.js';
import { dOnly, fd, fdl, fmtTm } from '../core/format.js';
import { draw } from '../core/render.js';
import { esc, g, safeImg } from '../core/utils.js';
import { log, rl } from '../domain/activity.js';
import { locked } from '../domain/month-state.js';
import { bn, t } from '../i18n/i18n.js';
import { S, SLIPS, cu, ids, isAdm, uf, uname } from '../state/store.js';

export const sd = (ts) =>
  +new Date(ts).toLocaleDateString('en-CA', { timeZone: 'Asia/Dhaka' }).slice(8);

/* Cache key for an image request: changes whenever the slip is edited. */
const slipVer = (x) => String((x && (x.ut || x.ts)) || '');

/* Direct data URL (legacy/includeImage payload) or cached lazy image. */
const slipSrc = (x) => {
  const direct = safeImg(x.img);
  if (direct) return direct;
  if (x.hasImg === false) return '';
  return safeImg(getCachedSlipImage(x.id, slipVer(x)));
};

let _slipImgsQueued = false;
function observeSlipImages() {
  if (typeof document === 'undefined') return;
  const nodes = [...document.querySelectorAll('[data-slip-img]')];
  if (!nodes.length) return;
  const load = (el) => {
    const id = +el.getAttribute('data-slip-img'),
      v = el.getAttribute('data-slip-ver') || '';
    if (!id) return;
    loadSlipImage(id, v).then((src) => {
      if (!src) return;
      el.removeAttribute('data-slip-img');
      el.removeAttribute('data-slip-ver');
      el.innerHTML = `<img src="${esc(src)}" alt="">`;
      if (S.lb === id) draw();
    });
  };
  if (typeof IntersectionObserver === 'function') {
    const io = new IntersectionObserver(
      (entries) => {
        entries.forEach((en) => {
          if (!en.isIntersecting) return;
          io.unobserve(en.target);
          load(en.target);
        });
      },
      { rootMargin: '200px' },
    );
    nodes.forEach((n) => io.observe(n));
  } else {
    nodes.forEach(load);
  }
}
function scheduleSlipImages() {
  if (_slipImgsQueued) return;
  _slipImgsQueued = true;
  const run = () => {
    _slipImgsQueued = false;
    observeSlipImages();
  };
  if (typeof queueMicrotask === 'function') queueMicrotask(run);
  else setTimeout(run, 0);
}

export function slipsList() {
  const m = S.month,
    q = (S.q.bazar || '').toLowerCase(),
    me = cu(),
    L = SLIPS.filter(
      (x) => x.m === m && !x.del && (!q || `${x.title} ${uname(x.u)}`.toLowerCase().includes(q)),
    ).sort((a, b) => b.ts - a.ts);
  if (!L.length) return `<div class="card es">${t('noslips')}</div>`;
  const html = `<div class="slg">${L.map((x) => {
    const ok = (isAdm() || x.u === me.id) && !locked(m);
    const src = slipSrc(x);
    const waiting = !src && x.hasImg === true;
    const media = src
      ? `<img src="${esc(src)}" alt="${esc(x.title || t('slip'))}" loading="lazy">`
      : waiting
        ? `<span class="spin" aria-hidden="true" style="width:22px;height:22px;border-width:2.5px"></span>`
        : `<span class="mu sm">${t('slipph')}</span>`;
    return `<div class="card slc"><div class="slimg" data-a="lbo" data-id="${x.id}" ${waiting ? `data-slip-img="${x.id}" data-slip-ver="${esc(slipVer(x))}"` : ''}>${media}</div><div class="slb"><div class="slt">${x.title ? esc(x.title) : `<span class="mu">${t('untitled')}</span>`}</div><div class="slm">${av(uf(x.u))}<div><div>${esc(uname(x.u))}</div><div class="mu sm">${bn(dOnly(x.ts))} · ${fmtTm(x.ts)}${x.ut ? ' · ' + t('edited') : ''}</div></div></div>${ok ? `<div class="sla">${ico('sledit', x.id, t('edit'), '\u270e')}${ico('sldel', x.id, t('delete'), '\u2715')}</div>` : ''}</div></div>`;
  }).join('')}</div>`;
  scheduleSlipImages();
  return html;
}

export function slipPre() {
  return `<div class="slp"><div id="slpv" class="slpv">${S.modal.img ? `<img src="${esc(safeImg(S.modal.img))}" alt="">` : `<span class="mu">${t('slipph')}</span>`}</div><button type="button" class="btn g s" data-a="pick2">${t('uphoto')}</button><input id="sf" type="file" accept="image/png,image/jpeg,image/webp" hidden><div class="mu sm">${t('phint5')}</div></div>`;
}

/* Edit preview: S.modal.img is undefined (keep existing), '' (clear) or a new data URL. */
function slipEditPre(x) {
  const chosen = S.modal ? S.modal.img : undefined;
  const cleared = chosen === '';
  const src = cleared
    ? ''
    : safeImg(typeof chosen === 'string' ? chosen : '') ||
      safeImg(x.img) ||
      safeImg(getCachedSlipImage(x.id, slipVer(x)));
  if (!cleared && !src && x.hasImg !== false) {
    loadSlipImage(x.id, slipVer(x)).then((d) => {
      if (!d || !S.modal || S.modal.slipId !== x.id || S.modal.img !== undefined) return;
      const pv = g('slpv');
      if (pv) pv.innerHTML = `<img src="${esc(d)}" alt="">`;
      const rb = g('slipclear');
      if (rb) rb.disabled = false;
    });
  }
  const has = !cleared && (!!src || x.hasImg === true);
  return `<div class="slp"><div id="slpv" class="slpv">${
    src ? `<img src="${esc(src)}" alt="">` : `<span class="mu">${t('slipph')}</span>`
  }</div><div class="slpact"><button type="button" class="btn g s" data-a="pick2">${t('uphoto')}</button><button type="button" id="slipclear" class="btn g s" style="color:var(--bd)" data-a="slipclear" ${has ? '' : 'disabled'}>${t('rphoto')}</button></div><input id="sf" type="file" accept="image/png,image/jpeg,image/webp" hidden><div class="mu sm">${t('phint5')}</div></div>`;
}

export function openSlip(id) {
  const m = S.month,
    x = id ? SLIPS.find((z) => z.id === id) : null;
  if (!x && m !== CUR) return toast(t('onlycur'));
  if (locked(m)) return toast(t('closedmsg'));
  if (x && !isAdm() && x.u !== S.user) return toast(t('deny'));
  S.modal = {
    dm: 1,
    slipId: x ? x.id : 0,
    title: x ? t('edit') : t('slipup'),
    msg: x
      ? `${t('dt')}: ${bn(dOnly(x.ts))} · ${fmtTm(x.ts)}`
      : `${t('dtauto')}: ${fdl(CUR, TODAY)} · ${fmtTm(Date.now())}`,
    pre: x ? () => slipEditPre(x) : slipPre,
    f: [{ k: 'ti', l: t('stitle'), v: x ? x.title : '', full: 1 }],
    focus: 'ti',
    fn: (v) => {
      const ti = v.ti.trim();
      if (ti.length > 60 || /[<>]/.test(ti)) return t('badch');
      if (!x && !S.modal.img) return t('slipneed');
      if (!rl()) return t('rl');
      let created,
        snapshot,
        stamp;
      if (x) {
        snapshot = { title: x.title, ut: x.ut, img: x.img, hasImg: x.hasImg };
        const bf = x.title || '-';
        const imgChange = S.modal.img !== undefined;
        x.title = ti;
        x.ut = stamp = Date.now();
        if (imgChange) {
          x.img = S.modal.img;
          x.hasImg = !!S.modal.img;
          invalidateSlipImage(x.id);
        }
        log(
          'Slip edit',
          `${ti || 'Untitled'} · ${uname(x.u)}`,
          null,
          `Title: ${bf}${imgChange ? (S.modal.img ? ' · Photo: replaced' : ' · Photo: removed') : ''}`,
          `Title: ${ti || '-'}${imgChange ? (S.modal.img ? ' · Photo: set' : ' · Photo: removed') : ''}`,
        );
      } else {
        created = {
          id: ++ids.slip,
          m,
          u: S.user,
          title: ti,
          img: S.modal.img,
          hasImg: true,
          ts: Date.now(),
        };
        SLIPS.push(created);
        log(
          'Slip upload',
          `${ti || 'Untitled'} · ${uname(S.user)} · ${fd(m, TODAY)}`,
          null,
          '-',
          'Image attached',
        );
      }
      const body = { month: m, userId: x ? x.u : S.user, day: TODAY, title: ti };
      if (!x) body.imageData = S.modal.img;
      else if (S.modal.img !== undefined) body.imageData = S.modal.img;
      apiMutate(x ? '/api/slips/' + x.id : '/api/slips', {
        method: x ? 'PUT' : 'POST',
        created,
        rollback: () => {
          if (x) {
            if (x.ut !== stamp) return;
            Object.assign(x, snapshot);
            invalidateSlipImage(x.id);
          } else {
            const i = SLIPS.indexOf(created);
            if (i >= 0) SLIPS.splice(i, 1);
            invalidateSlipImage(created.id);
          }
        },
        body,
      });
      toast(t('saved'));
    },
  };
  draw();
}

export function setSlip(f) {
  const pe = (m) => {
    const e = g('me');
    if (e) e.textContent = m;
    toast(m, 'err');
  };
  if (!f) return;
  if (!/^image\/(png|jpe?g|webp)$/.test(f.type)) return pe(t('picbad'));
  if (f.size > 8388608) return pe(t('slipbig'));
  const r = new FileReader();
  r.onload = () => {
    const im = new Image();
    im.onload = () => {
      const k = Math.min(1, 1400 / Math.max(im.width, im.height)),
        c = document.createElement('canvas');
      c.width = Math.round(im.width * k);
      c.height = Math.round(im.height * k);
      const x = c.getContext('2d');
      x.fillStyle = '#fff';
      x.fillRect(0, 0, c.width, c.height);
      x.drawImage(im, 0, 0, c.width, c.height);
      S.modal.img = c.toDataURL('image/jpeg', 0.82);
      const pv = g('slpv');
      if (pv) pv.innerHTML = `<img src="${esc(safeImg(S.modal.img))}" alt="">`;
      const rb = g('slipclear');
      if (rb) rb.disabled = false;
      const me = g('me');
      if (me) me.textContent = '';
    };
    im.onerror = () => pe(t('picbad'));
    im.src = r.result;
  };
  r.readAsDataURL(f);
}

export function lbV() {
  if (!S.lb) return '';
  const x = SLIPS.find((z) => z.id === S.lb);
  if (!x) return '';
  const src = slipSrc(x);
  if (!src && x.hasImg === true) {
    loadSlipImage(x.id, slipVer(x)).then((d) => {
      if (d && S.lb === x.id) draw();
    });
  }
  return `<div class="lbo" data-a="lbx"><div class="lbw"><div class="lbh"><div><b>${x.title ? esc(x.title) : t('slip')}</b><div class="mu sm">${esc(uname(x.u))} · ${bn(dOnly(x.ts))} · ${fmtTm(x.ts)}</div></div><span class="hr"><button class="btn g s" data-a="lbd" data-id="${x.id}">\u2b07 ${t('dl').replace('PDF', '').trim() || 'Download'}</button><button class="btn g s" data-a="lbx2" aria-label="Close">\u2715</button></span></div><div class="lbi">${src ? `<img src="${esc(src)}" alt="">` : `<span class="mu sm">${t('slipph')}</span>`}</div></div></div>`;
}

export async function dlSlip(id) {
  const x = SLIPS.find((z) => z.id === id);
  if (!x) return;
  try {
    let img = slipSrc(x);
    if (!img && x.hasImg !== false) img = safeImg(await loadSlipImage(x.id, slipVer(x)));
    const m = /^data:image\/(png|jpeg|jpg|webp);base64,(.+)$/i.exec(img || '');
    if (!m) {
      toast(t('pdfno'));
      return;
    }
    const fmt = m[1].toLowerCase() === 'jpg' ? 'jpeg' : m[1].toLowerCase();
    const ext = fmt === 'jpeg' ? 'jpg' : fmt;
    const raw = atob(m[2]);
    const arr = Uint8Array.from(raw, (c) => c.charCodeAt(0));
    await S.dl.save({
      filename: `MealMate-slip-${x.id}.${ext}`,
      data: new Blob([arr], { type: 'image/' + fmt }),
    });
    log(
      'Slip download',
      `${x.title || 'Untitled'} · ${uname(x.u)}`,
      null,
      '-',
      'Downloaded',
    );
    toast(t('pdfok'));
  } catch (e) {
    if (!e || e.code !== 'declined') toast(t('pdfno'));
  }
}
