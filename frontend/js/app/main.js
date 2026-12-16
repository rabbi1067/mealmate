// App bootstrap: register renderer/events, first draw, session restore.
// Setup screen when no API base; developer footer only inside the app.
import { apiLogout, isSessionIdle, setResetOpener, touchSession } from '../api/auth.js';
import { clearApiData, clearSnapshots, refreshBootstrap, syncIfChanged } from '../api/bootstrap.js';
import { apiMode, hasSession, onSessionRejected, sessionVersion, warmBackend } from '../api/client.js';
import { registerEvents } from './events.js';
import { go } from './navigation.js';
import { page } from './router.js';
import { applyUrlToState, syncUrl } from './url.js';
import { apiErrV, shell, tools } from '../components/layout.js';
import { logoImg } from '../components/logo.js';
import { autoGrow, mailV } from '../components/mailer.js';
import { modalV } from '../components/modal.js';
import { loginToasts } from '../components/toast.js';
import { draw, setRenderer } from '../core/render.js';
import { g } from '../core/utils.js';
import { t } from '../i18n/i18n.js';
import { loginV, openReset, registerAuthValidation } from '../pages/auth.js';
import { lbV } from '../pages/slips.js';
import { S, cu, setMonth } from '../state/store.js';
import '../core/downloads.js';

export function setupV() {
  return `<div class="auth"><div class="hr" style="justify-content:flex-end;margin-bottom:4px">${tools()}</div><div class="brand brandstack">${logoImg('h', 'auth-wordmark')}</div><div class="card apierr" role="alert"><h3>${t('setupT')}</h3><p>${t('setupM')}</p><p><code>window.MEALMATE_API_BASE</code></p></div></div>`;
}

function restoringV() {
  if (S.apiErr) {
    return `<div class="auth"><div class="brand brandstack">${logoImg('h', 'auth-wordmark')}</div>${apiErrV()}<p class="sm" style="text-align:center;margin-top:16px"><a class="lk" data-a="out">${t('logout')}</a></p></div>`;
  }
  const message = S.restoring === 'workspace' ? 'loadingDashboard' : 'restoringSession';
  return `<div class="auth"><div class="brand brandstack">${logoImg('h', 'auth-wordmark')}</div><div class="card" style="text-align:center;padding:36px 24px"><span class="spin" aria-hidden="true" style="width:24px;height:24px;border-width:2.5px;display:inline-block;margin-bottom:14px"></span><p class="mu" role="status" style="margin:0;font-size:15px">${t(message)}</p><button class="btn g" data-a="out">${t('logout')}</button></div></div>`;
}

function renderApp() {
  if (S.theme !== 'auto') document.documentElement.dataset.theme = S.theme;
  else delete document.documentElement.dataset.theme;
  document.documentElement.lang = S.lang;
  if (!apiMode) {
    g('root').innerHTML = setupV();
    return;
  }
  const prevMc = document.querySelector('.mc');
  const prevScroll = prevMc ? prevMc.scrollTop : 0;
  g('root').innerHTML =
    (S.restoring
      ? restoringV()
      : S.user
      ? cu()
        ? shell(page())
        : `<div class="login">${apiErrV()}<p style="text-align:center;margin-top:14px"><a class="lk" data-a="out">${t('logout')}</a></p></div>`
      : loginV()) +
    modalV() +
    lbV() +
    mailV();
  const f = S.modal && S.modal.focus,
    e = f && document.querySelector(`.md [data-k="${f}"]`);
  if (e) {
    e.focus();
    if (e.select) e.select();
  }
  if (S.modal && S.modal.after) S.modal.after();
  autoGrow();
  syncUrl();
  if (prevScroll) {
    const nextMc = document.querySelector('.mc');
    if (nextMc) nextMc.scrollTop = prevScroll;
  }
}

setRenderer(renderApp);
setResetOpener(openReset);
registerEvents();
registerAuthValidation();
clearApiData();
clearSnapshots();
onSessionRejected(() => apiLogout(t('sessionEnded')));
const urlMatch = applyUrlToState();
const expireIfIdle = () => {
  if (!isSessionIdle()) return false;
  apiLogout(t('sessionIdle'));
  return true;
};
const restoring = apiMode && hasSession() && !expireIfIdle();
if (restoring) {
  try {
    const savedPage = sessionStorage.getItem('mealmate-page');
    sessionStorage.removeItem('mealmate-month');
    const validPages = ['dash', 'meals', 'bazar', 'charts', 'stmt', 'room', 'wifi', 'log', 'users'];
    if (!urlMatch.matchedAppPage && savedPage && validPages.includes(savedPage)) S.page = savedPage;
  } catch (e) {}
  S.restoring = true;
}
window.addEventListener('popstate', () => {
  applyUrlToState();
  if (S.user) go(undefined, { skipPush: true });
  else draw();
});
draw();
if (restoring) {
  const session = sessionVersion();
  refreshBootstrap(S.month, true).then(() => {
    if (session !== sessionVersion()) return;
    S.restoring = false;
    loginToasts(S.user);
    draw();
  }, (error) => {
    if (session !== sessionVersion()) return;
    if (error.status === 401 || error.status === 403) apiLogout(t('sessionEnded'));
    else {
      S.apiErr = error.message;
      draw();
    }
  });
} else if (apiMode) {
  warmBackend();
}
if (window.claude && window.claude.use)
  window.claude
    .use('downloads')
    .then((d) => {
      if (d && d.save) S.dl = d;
    })
    .catch(() => {});

/* Fast live-sync (every 2.5s) + keep-alive: new meals/bazar/room/wifi/logs
   appear on member panels within ~2.5s without manual refresh. */
if (apiMode) {
  for (const event of ['pointerdown', 'keydown', 'wheel', 'touchstart', 'scroll']) {
    window.addEventListener(event, (input) => {
      if (input.isTrusted && !expireIfIdle()) touchSession();
    }, { passive: true, capture: true });
  }
  document.addEventListener('visibilitychange', expireIfIdle);
  window.addEventListener('pageshow', expireIfIdle);
  setInterval(() => {
    if (expireIfIdle() || !S.user || document.visibilityState !== 'visible' || S.modal) return;
    const tag = document.activeElement && document.activeElement.tagName;
    if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
    syncIfChanged(S.month).then((changed) => {
      if (changed && S.user && !S.modal) draw();
    });
  }, 2500);
}
