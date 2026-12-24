// Account menu, profile modal extras, photo picker, change password.
import { apiChangePw } from '../api/auth.js';
import { av, ic } from './icons.js';
import { pwOk } from '../core/password.js';
import { draw } from '../core/render.js';
import { esc, g } from '../core/utils.js';
import { t } from '../i18n/i18n.js';
import { S, cu, uf } from '../state/store.js';

export const avBig = (target) => {
  const m = S.modal,
    u = target || (m && m.uid ? uf(m.uid) : null) || cu();
  if (!u) return '';
  // An unsaved picker preview/removal overrides the stored photo.
  if (m && m.pic !== undefined) return av({ n: u.n, pic: m.pic }, 'xl');
  return av(u, 'xl');
};

export function setPic(f) {
  const pe = (m) => {
    g('me').textContent = m;
  };
  if (!f) return;
  if (!/^image\/(png|jpe?g|webp)$/.test(f.type)) return pe(t('picbad'));
  if (f.size > 10485760) return pe(t('picbig'));
  const r = new FileReader();
  r.onload = () => {
    const im = new Image();
    im.onload = () => {
      const c = document.createElement('canvas');
      c.width = c.height = 256;
      const s = Math.min(im.width, im.height);
      c.getContext('2d').drawImage(
        im,
        (im.width - s) / 2,
        (im.height - s) / 2,
        s,
        s,
        0,
        0,
        256,
        256,
      );
      S.modal.pic = c.toDataURL('image/jpeg', 0.85);
      g('ppv').innerHTML = avBig();
      if (g('premb')) g('premb').disabled = false;
      pe('');
    };
    im.onerror = () => pe(t('picbad'));
    im.src = r.result;
  };
  r.readAsDataURL(f);
}

export function profPre(target) {
  const u = target || cu(),
    self = u.id === S.user,
    hasPic = !!(S.modal && S.modal.pic !== undefined ? S.modal.pic : u.pic || u.hp);
  return `<div class="pfh"><div id="ppv">${avBig(u)}</div><div class="pfi"><div class="pfi-top"><span class="serif" style="font-size:20px;line-height:1.2;font-weight:600">${esc(u.n)}</span><span class="ch l">${t(u.r)}</span></div><div class="mu sm" style="word-break:break-all;margin-top:3px">${esc(u.e)}</div><div class="pa" style="margin-top:10px;display:flex;flex-wrap:wrap;align-items:center;gap:8px">${self ? `<button type="button" class="btn g s" data-a="pick">${t('uphoto')}</button>` : ''}<button type="button" id="premb" class="btn g s" style="color:var(--bd)" data-a="prem" ${hasPic ? '' : 'disabled'}>${t('rphoto')}</button></div><div class="mu sm" style="margin-top:6px">${self ? t('phint') : ''}</div><input id="pf" type="file" accept="image/png,image/jpeg,image/webp" hidden></div></div>`;
}

export const acMenu = () => {
  const me = cu();
  return `<div class="am"><div class="amh">${av(me, 'xl2')}<div class="gr"><b>${esc(me.n)}</b><div class="mu sm" style="word-break:break-all">${esc(me.e)}</div><span class="ch l" style="margin-top:6px">${t(me.r)}</span></div></div><button class="ami" data-a="prof">${ic('user')}<span>${t('profile')}</span></button><button class="ami" data-a="cpass">${ic('key')}<span>${t('cpw2')}</span></button><div class="amd"></div><button class="ami dng" data-a="out">${ic('out')}<span>${t('logout')}</span></button></div>`;
};

export function openCpass() {
  S.modal = {
    title: t('cpw2'),
    busy: t('saveBusy'),
    focus: 'cur',
    f: [
      { k: 'cur', l: t('curpw'), t: 'password', v: '', eye: 1 },
      { k: 'np', l: t('newpw'), t: 'password', v: '', eye: 1, meter: 1 },
      { k: 'np2', l: t('cpw'), t: 'password', v: '', eye: 1 },
    ],
    fn: (v) => {
      if (!pwOk(v.np)) return t('passbad');
      if (v.np !== v.np2 || v.np === v.cur) return t('passmis');
      return apiChangePw(v);
    },
  };
  draw();
}
