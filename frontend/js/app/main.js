// App bootstrap: register renderer/events, first draw, session restore.
// Setup screen when no API base; developer footer only inside the app.
import { setResetOpener } from '../api/auth.js';
import { clearApiData, refreshBootstrap } from '../api/bootstrap.js';
import { apiMode, clearTokens, hasSession, warmBackend } from '../api/client.js';
import { registerEvents } from './events.js';
import { page } from './router.js';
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
import { S, cu } from '../state/store.js';
import '../core/downloads.js';

export function setupV() {
  return `<div class="auth"><div class="hr" style="justify-content:flex-end;margin-bottom:4px">${tools()}</div><div class="brand brandstack">${logoImg('stacked')}</div><div class="card apierr" role="alert"><h3>${t('setupT')}</h3><p>${t('setupM')}</p><p><code>window.MEALMATE_API_BASE</code></p></div></div>`;
}

function renderApp() {
  if (S.theme !== 'auto') document.documentElement.dataset.theme = S.theme;
  else delete document.documentElement.dataset.theme;
  document.documentElement.lang = S.lang;
  if (!apiMode) {
    g('root').innerHTML = setupV();
    return;
  }
  g('root').innerHTML =
    (S.user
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
}

setRenderer(renderApp);
setResetOpener(openReset);
registerEvents();
registerAuthValidation();
clearApiData();
draw();
if (apiMode && hasSession()) {
  (async () => {
    try {
      await refreshBootstrap(S.month);
      loginToasts(S.user);
    } catch (e) {
      if (e.status === 401) {
        clearTokens();
        S.user = 0;
        S.apiErr = '';
      } else S.apiErr = e.message || 'Error';
    }
    draw();
  })();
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
