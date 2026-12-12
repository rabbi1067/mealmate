// Account menu, profile modal extras, photo picker, change password.
import { apiChangePw } from '../api/auth.js';
import { av, ic } from './icons.js';
import { pwOk } from '../core/password.js';
import { draw } from '../core/render.js';
import { esc, g } from '../core/utils.js';
import { t } from '../i18n/i18n.js';
import { S, cu } from '../state/store.js';

export const avBig = () => {
  const u = cu(),
    m = S.modal,
    pic = m && m.pic !== undefined ? m.pic : u.pic;
  return av({ n: u.n, pic }, 'xl');
};

export function setPic(f) {
  const pe = (m) => {
    g('me').textContent = m;
  };
  if (!f) return;
  if (!/^image\/(png|jpe?g|webp)$/.test(f.type)) return pe(t('picbad'));
  if (f.size > 2097152) return pe(t('picbig'));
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
      pe('');
    };
    im.onerror = () => pe(t('picbad'));
    im.src = r.result;
  };
  r.readAsDataURL(f);
}

export function profPre() {
  const u = cu();
  return `<div class="pfh"><div id="ppv">${avBig()}</div><div class="pfi"><div class="serif" style="font-size:21px;line-height:1.2">${esc(u.n)}</div><div style="margin:6px 0"><span class="ch l">${t(u.r)}</span></div><div class="mu sm" style="word-break:break-all">${esc(u.e)}</div><div class="pa" style="margin-top:12px"><button type="button" class="btn g s" data-a="pick">${t('uphoto')}</button><button type="button" class="btn g s" data-a="prem">${t('rphoto')}</button></div><div class="mu sm" style="margin-top:8px">${t('phint')}</div><input id="pf" type="file" accept="image/png,image/jpeg,image/webp" hidden></div></div>`;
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
