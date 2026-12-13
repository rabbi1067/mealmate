// Professional toasts: success/error/warning/info (aliases ok/err/warn
// kept for existing call sites). Accent bar + icon, close button,
// auto-dismiss (pauses on hover), stacking (max 4), mobile safe-area.
import { esc, g } from '../core/utils.js';
import { NICO, addNote, nTxt } from '../domain/notifications.js';
import { bn, t } from '../i18n/i18n.js';
import { NOTE, S } from '../state/store.js';

export function toast(m, ty, noRec) {
  const OK = [t('saved'), t('pdfok'), t('pwdone'), t('loginOk'), t('codesent'), t('regok')],
    IN = [t('pdfbusy')];
  ty = ty || (OK.includes(m) ? 'ok' : IN.includes(m) ? 'info' : 'err');
  ty = { success: 'ok', error: 'err', warning: 'warn' }[ty] || ty;
  if (!['ok', 'err', 'warn', 'info'].includes(ty)) ty = 'info';
  const full = { ok: 'success', err: 'error', warn: 'warning', info: 'info' }[ty];
  if (S.lang !== 'bn' && /[\u0980-\u09FF]/.test(String(m || ''))) {
    m = ty === 'ok' ? 'Done.' : 'Something went wrong. Please try again.';
  }
  let c = g('tstk');
  if (!c) {
    c = document.createElement('div');
    c.id = 'tstk';
    c.className = 'tstk';
    c.setAttribute('aria-live', 'polite');
    document.body.appendChild(c);
  }
  const e = document.createElement('div');
  e.className = 'tt toast toast-' + full + ' ' + ty;
  e.setAttribute('role', ty === 'err' ? 'alert' : 'status');
  e.innerHTML = `<span class="ndot ${full}" aria-hidden="true">${NICO[full]}</span><div class="tmsg">${esc(m)}</div><button type="button" class="tx" aria-label="Close">✕</button>`;
  let timer = null;
  const dismiss = () => {
    clearTimeout(timer);
    e.classList.add('out');
    setTimeout(() => e.remove(), 230);
  };
  const arm = () => {
    clearTimeout(timer);
    timer = setTimeout(dismiss, ty === 'err' || ty === 'warn' ? 6500 : 4200);
  };
  e.querySelector('.tx').onclick = dismiss;
  e.addEventListener('mouseenter', () => clearTimeout(timer));
  e.addEventListener('mouseleave', arm);
  c.appendChild(e);
  while (c.children.length > 4) c.firstChild.remove();
  arm();
  if (
    ty === 'err' &&
    !noRec &&
    S.user &&
    !NOTE.some(
      (n) => n.uid === S.user && n.type === 'error' && n.raw === m && Date.now() - n.ts < 10000,
    )
  )
    addNote(S.user, 'error', 'nErr', '', {}, null, null, null, m);
}
export function loginToasts(uid) {
  const L = NOTE.filter((n) => n.uid === uid && !n.read).sort((a, b) => b.ts - a.ts);
  if (!L.length) return;
  const hot = L.filter((n) => n.type === 'error' || n.type === 'warn').slice(0, 3);
  hot.forEach((n, i) =>
    setTimeout(
      () => toast(`${t(n.tk)}: ${nTxt(n)}`, n.type === 'error' ? 'err' : 'warn', true),
      700 + i * 450,
    ),
  );
  if (L.length > hot.length)
    setTimeout(
      () => toast(t('nNew').replace('{n}', bn(L.length - hot.length)), 'info', true),
      700 + hot.length * 450,
    );
}
