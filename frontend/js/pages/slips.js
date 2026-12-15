// Bazar slip uploads, lightbox and download.
import { apiMutate } from '../api/bootstrap.js';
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

export function slipsList() {
  const m = S.month,
    q = (S.q.bazar || '').toLowerCase(),
    me = cu(),
    L = SLIPS.filter(
      (x) => x.m === m && !x.del && (!q || `${x.title} ${uname(x.u)}`.toLowerCase().includes(q)),
    ).sort((a, b) => b.ts - a.ts);
  if (!L.length) return `<div class="card es">${t('noslips')}</div>`;
  return `<div class="slg">${L.map((x) => {
    const ok = (isAdm() || x.u === me.id) && !locked(m);
    return `<div class="card slc"><div class="slimg" data-a="lbo" data-id="${x.id}"><img src="${esc(safeImg(x.img))}" alt="${esc(x.title || t('slip'))}" loading="lazy"></div><div class="slb"><div class="slt">${x.title ? esc(x.title) : `<span class="mu">${t('untitled')}</span>`}</div><div class="slm">${av(uf(x.u))}<div><div>${esc(uname(x.u))}</div><div class="mu sm">${bn(dOnly(x.ts))} · ${fmtTm(x.ts)}${x.ut ? ' · ' + t('edited') : ''}</div></div></div>${ok ? `<div class="sla">${ico('sledit', x.id, t('edit'), '✎')}${ico('sldel', x.id, t('delete'), '✕')}</div>` : ''}</div></div>`;
  }).join('')}</div>`;
}

export function slipPre() {
  return `<div class="slp"><div id="slpv" class="slpv">${S.modal.img ? `<img src="${esc(safeImg(S.modal.img))}" alt="">` : `<span class="mu">${t('slipph')}</span>`}</div><button type="button" class="btn g s" data-a="pick2">${t('uphoto')}</button><input id="sf" type="file" accept="image/png,image/jpeg,image/webp" hidden><div class="mu sm">${t('phint5')}</div></div>`;
}

export function openSlip(id) {
  const m = S.month,
    x = id ? SLIPS.find((z) => z.id === id) : null;
  if (!x && m !== CUR) return toast(t('onlycur'));
  if (locked(m)) return toast(t('closedmsg'));
  if (x && !isAdm() && x.u !== S.user) return toast(t('deny'));
  S.modal = {
    dm: 1,
    title: x ? t('edit') : t('slipup'),
    msg: x
      ? `${t('dt')}: ${bn(dOnly(x.ts))} · ${fmtTm(x.ts)}`
      : `${t('dtauto')}: ${fdl(CUR, TODAY)} · ${fmtTm(Date.now())}`,
    pre: x ? null : slipPre,
    f: [{ k: 'ti', l: t('stitle'), v: x ? x.title : '', full: 1 }],
    focus: 'ti',
    fn: (v) => {
      const ti = v.ti.trim();
      if (ti.length > 60 || /[<>]/.test(ti)) return t('badch');
      if (!x && !S.modal.img) return t('slipneed');
      if (!rl()) return t('rl');
      let created;
      if (x) {
        const bf = x.title || '—';
        x.title = ti;
        x.ut = Date.now();
        log(
          'Slip edit',
          `${ti || 'Untitled'} · ${uname(x.u)}`,
          null,
          `Title: ${bf}`,
          `Title: ${ti || '—'}`,
        );
      } else {
        created = { id: ++ids.slip, m, u: S.user, title: ti, img: S.modal.img, ts: Date.now() };
        SLIPS.push(created);
        log(
          'Slip upload',
          `${ti || 'Untitled'} · ${uname(S.user)} · ${fd(m, TODAY)}`,
          null,
          '—',
          'Image attached',
        );
      }
      apiMutate(x ? '/api/slips/' + x.id : '/api/slips', {
        method: x ? 'PUT' : 'POST',
        created,
        body: Object.assign(
          { month: m, userId: x ? x.u : S.user, day: TODAY, title: ti },
          x ? {} : { imageData: S.modal.img },
        ),
      });
      if (!S.modal?._pendingWrites?.length) toast(t('saved'));
    },
  };
  draw();
}

export function setSlip(f) {
  const pe = (m) => {
    g('me').textContent = m;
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
      g('slpv').innerHTML = `<img src="${esc(safeImg(S.modal.img))}" alt="">`;
      g('me').textContent = '';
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
  return `<div class="lbo" data-a="lbx"><div class="lbw"><div class="lbh"><div><b>${x.title ? esc(x.title) : t('slip')}</b><div class="mu sm">${esc(uname(x.u))} · ${bn(dOnly(x.ts))} · ${fmtTm(x.ts)}</div></div><span class="hr"><button class="btn g s" data-a="lbd" data-id="${x.id}">⬇ ${t('dl').replace('PDF', '').trim() || 'Download'}</button><button class="btn g s" data-a="lbx2" aria-label="Close">✕</button></span></div><div class="lbi"><img src="${esc(safeImg(x.img))}" alt=""></div></div></div>`;
}

export async function dlSlip(id) {
  const x = SLIPS.find((z) => z.id === id);
  if (!x) return;
  try {
    const [hd, b] = x.img.split(','),
      svg = hd.includes('svg'),
      raw = svg ? decodeURIComponent(b) : atob(b),
      arr = svg ? new TextEncoder().encode(raw) : Uint8Array.from(raw, (c) => c.charCodeAt(0));
    await S.dl.save({
      filename: `MealMate-slip-${x.id}.${svg ? 'svg' : 'jpg'}`,
      data: new Blob([arr], { type: svg ? 'image/svg+xml' : 'image/jpeg' }),
    });
    log('Slip download', `${x.title || 'Untitled'} · ${uname(x.u)}`, null, '—', 'Downloaded');
    toast(t('pdfok'));
  } catch (e) {
    if (!e || e.code !== 'declined') toast(t('pdfno'));
  }
}
