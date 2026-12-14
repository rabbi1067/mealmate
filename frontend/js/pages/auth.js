// Login/register view + submit handlers + forgot/reset modals.
// No helper text by default; errors only after wrong input.
import { apiForgot, apiLogin, apiRegister, apiReset } from '../api/auth.js';
import { isBackendWarm } from '../api/client.js';
import { aerr, aclear } from '../components/auth-feedback.js';
import { setBtnLoading } from '../components/button.js';
import { toast } from '../components/toast.js';
import { ic } from '../components/icons.js';
import { tools } from '../components/layout.js';
import { logoImg } from '../components/logo.js';
import { pwOk } from '../core/password.js';
import { draw } from '../core/render.js';
import { emailOk, esc, g } from '../core/utils.js';
import { rl } from '../domain/activity.js';
import { checkP } from '../domain/user-validation.js';
import { t } from '../i18n/i18n.js';
import { S, authState } from '../state/store.js';

export function loginV() {
  const reg = S.am === 'reg',
    eye = (id) =>
      `<button type="button" class="eye" data-a="eye" data-t="${id}" aria-label="Show password">${ic('eye')}</button>`;
  return `<div class="auth"><div class="hr" style="justify-content:flex-end;margin-bottom:4px">${tools()}</div><div class="brand brandstack">${logoImg('stacked')}</div>
${
  S.apiErr
    ? `<div class="card apierr" role="alert" style="margin-bottom:16px"><h3>${t('loadfail')}</h3><p>${esc(S.apiErr)}</p><button type="button" class="btn" data-a="apiretry">${t('retry')}</button></div>`
    : `<form class="card"><h3 style="font-size:22px;margin-bottom:14px">${t(reg ? 'signup' : 'welcome1')}</h3>
${reg ? `<label class="fl">${t('name')}<input id="ln" class="in" autocomplete="name"></label>` : ''}<label class="fl">${t('email')}<input id="le" type="${reg ? 'email' : 'text'}" inputmode="email" class="in" autocomplete="email"></label>
${reg ? `<label class="fl">${t('phone')}<input id="lph" class="in" inputmode="tel" placeholder="01XXXXXXXXX"></label><label class="fl">${t('addr')}<input id="lad" class="in"></label>` : ''}
<label class="fl"><span>${t('pass')}${reg ? '' : `<a class="lk fgt" data-a="fgt">${t('fgt')}</a>`}</span><span class="pwf"><input id="lp" type="password" class="in" autocomplete="${reg ? 'new-password' : 'current-password'}">${eye('lp')}</span></label>
${reg ? `<div class="mt" id="mtw" hidden><i id="mti"></i></div><div class="sm mu" id="mtx" style="margin-top:6px" hidden></div><label class="fl">${t('cpw')}<span class="pwf"><input id="lp2" type="password" class="in" autocomplete="new-password">${eye('lp2')}</span></label>` : ''}
<div class="err" id="ae" role="alert" ${S.note ? '' : 'hidden'}>${S.note ? `<span style="color:var(--gt)">${esc(S.note)}</span>` : ''}</div><button type="submit" id="authbtn" class="btn" style="width:100%">${t(reg ? 'signup' : 'signin')}</button>
<p class="sm" style="text-align:center;margin:16px 0 0"><a class="lk" data-a="mode">${t(reg ? 'tolog' : 'toreg')}</a></p>
</form>`
}</div>`;
}

export function doLogin() {
  if (authState.busy) return;
  aclear();
  const e = g('le').value.trim().toLowerCase(),
    p = g('lp').value;
  if (!emailOk(e) || !p) {
    toast(t('badcred'), 'err', true);
    return;
  }
  authState.busy = true;
  const b = g('authbtn');
  setBtnLoading(b, true, t('signinBusy'));
  const wakeTimer = !isBackendWarm()
    ? setTimeout(() => {
        if (authState.busy && b && b.dataset.busy) {
          b.innerHTML = '<span class="spin" aria-hidden="true"></span>' + t('wakingServer');
        }
      }, 3500)
    : null;
  apiLogin(e, p).finally(() => {
    if (wakeTimer) clearTimeout(wakeTimer);
    authState.busy = false;
    setBtnLoading(b, false);
  });
}

export function doReg() {
  if (authState.busy) return;
  const v = {
      n: g('ln').value.trim(),
      e: g('le').value.trim().toLowerCase(),
      ph: g('lph').value.trim(),
      ad: g('lad').value.trim(),
    },
    p = g('lp').value;
  if (v.n.length < 2 || v.n.length > 40) return aerr(t('namebad'), 'ln');
  if (!emailOk(v.e)) return aerr(t('emailbad'), 'le');
  if (!/^01\d{9}$/.test(v.ph.replace(/[\s-]/g, '').replace(/^\+?88(?=01)/, '')))
    return aerr(t('phreq'), 'lph');
  if (v.ad.length < 5 || v.ad.length > 120) return aerr(t('adbad'), 'lad');
  const er = checkP(v, 0, true);
  if (er)
    return aerr(
      er,
      er === t('emailtaken')
        ? 'le'
        : er === t('phtaken')
          ? 'lph'
          : er === t('adtaken')
            ? 'lad'
            : undefined,
    );
  if (!pwOk(p)) return aerr(t('passbad'), 'lp');
  if (p !== g('lp2').value) return aerr(t('passmis'), 'lp2');
  authState.busy = true;
  const b = g('authbtn');
  setBtnLoading(b, true, t('signupBusy'));
  const wakeTimer = !isBackendWarm()
    ? setTimeout(() => {
        if (authState.busy && b && b.dataset.busy) {
          b.innerHTML = '<span class="spin" aria-hidden="true"></span>' + t('wakingServer');
        }
      }, 3500)
    : null;
  apiRegister(v, p).finally(() => {
    if (wakeTimer) clearTimeout(wakeTimer);
    authState.busy = false;
    setBtnLoading(b, false);
  });
}

export function openForgot() {
  const cur = g('le') ? g('le').value : '';
  S.modal = {
    title: t('fgtt'),
    ok: t('sendcode'),
    busy: t('sendBusy'),
    focus: 'e',
    f: [{ k: 'e', l: t('email'), t: 'email', v: cur }],
    fn: (v) => {
      const e = v.e.trim().toLowerCase();
      if (!emailOk(e)) return t('emailbad');
      if (!rl()) return t('rl');
      return apiForgot(e);
    },
  };
  draw();
}

export function openReset() {
  const r = S.rs;
  if (!r) return;
  S.modal = {
    title: t('fgtt'),
    msg: t('fgtsent'),
    ok: t('fgtt'),
    busy: t('resetBusy'),
    focus: 'c',
    f: [
      { k: 'c', l: t('code'), v: '' },
      { k: 'np', l: t('newpw'), t: 'password', v: '', eye: 1, meter: 1 },
      { k: 'np2', l: t('cpw'), t: 'password', v: '', eye: 1 },
    ],
    fn: (v) => {
      if (!v.c.trim()) return t('badcode');
      if (++r.n > 5) return t('tooman');
      if (!pwOk(v.np)) return t('passbad');
      if (v.np !== v.np2) return t('passmis');
      return apiReset(v);
    },
  };
  draw();
}

export function registerAuthValidation() {
  document.addEventListener('focusout', (e) => {
    const id = e.target.id;
    if (!id || S.user || S.modal) return;
    const v = e.target.value || '';
    if (!v.trim()) return;
    if (S.am !== 'reg') return;
    if (id === 'le' && !emailOk(v.trim())) aerr(t('emailbad'));
    else if (id === 'ln' && (v.trim().length < 2 || v.trim().length > 40))
      aerr(t('namebad'));
    else if (
      id === 'lph' &&
      !/^01\d{9}$/.test(v.replace(/[\s-]/g, '').replace(/^\+?88(?=01)/, ''))
    )
      aerr(t('phreq'));
    else if (id === 'lp' && !pwOk(v)) aerr(t('passbad'));
    else if (id === 'lp2' && g('lp') && v !== g('lp').value) aerr(t('passmis'));
  });
}
