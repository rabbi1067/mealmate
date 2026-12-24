// App bootstrap: register renderer/events, first draw, session restore.
// Setup screen when no API base; developer footer only inside the app.
import {
  apiLogout,
  isSessionExpired,
  isSessionIdle,
  loadSignedInWorkspace,
  setResetOpener,
  touchSession,
} from '../api/auth.js';
import { clearApiData, clearSnapshots, syncIfChanged } from '../api/bootstrap.js';
import { apiMode, hasSession, onSessionRejected, warmBackend } from '../api/client.js';
import { hydratePhotos } from '../api/photo-cache.js';
import { registerEvents } from './events.js';
import { go } from './navigation.js';
import { page } from './router.js';
import { applyUrlToState, syncUrl } from './url.js';
import { apiErrV, head, mcV, mobileNavV, sidebarV, tools } from '../components/layout.js';
import { logoImg } from '../components/logo.js';
import { autoGrow, mailV } from '../components/mailer.js';
import { modalV } from '../components/modal.js';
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
  const message = S.restoring === 'workspace' ? 'loadingDashboard' : 'loadingPage';
  return `<div class="auth"><div class="brand brandstack">${logoImg('h', 'auth-wordmark')}</div><div class="card" style="text-align:center;padding:36px 24px"><p class="mu" role="status" style="margin:0;font-size:15px">${t(message)}</p><button class="btn g" data-a="out">${t('logout')}</button></div></div>`;
}

/* ---- Region-based rendering ------------------------------------------
   Rebuilding the whole #root on every draw recreated the sidebar, header,
   page and overlays (and re-parsed the biggest page HTML) even when only
   a modal, menu or photo changed. Signed-in draws now patch just the
   region whose generated HTML actually changed; its DOM node (and scroll
   position) is kept when the markup is identical. */
let _ovHtml = null;

const _el = (html) => {
  const tpl = document.createElement('template');
  tpl.innerHTML = html;
  return tpl.content.firstElementChild;
};

const _overlayHtml = () => modalV() + lbV() + mailV();

function _patchOverlays(root, html) {
  if (html === _ovHtml) return false;
  for (const el of Array.from(root.children || [])) {
    if (el.classList && (el.classList.contains('ov') || el.classList.contains('lbo') || el.classList.contains('mlo')))
      el.remove();
  }
  if (html) {
    const tpl = document.createElement('template');
    tpl.innerHTML = html;
    root.appendChild(tpl.content);
  }
  _ovHtml = html;
  return true;
}

function _fullSignedIn(root) {
  const side = sidebarV(),
    mm = mobileNavV(),
    hd = head(),
    mc = mcV(page()),
    ov = _overlayHtml();
  root.innerHTML = `<div class="app${S.sbMin ? ' sb-min' : ''}">${side}${mm}<main>${hd}<div class="mc">${mc}</div></main></div>${ov}`;
  const app = root.querySelector(':scope > .app');
  if (app) {
    const a = app.querySelector(':scope > aside'),
      m = app.querySelector(':scope > .mm'),
      h = app.querySelector(':scope > main > .hd'),
      c = app.querySelector(':scope > main > .mc');
    if (a) a._html = side;
    if (m) m._html = mm;
    if (h) h._html = hd;
    if (c) c._html = mc;
  }
  _ovHtml = ov;
  return true;
}

function _patchSignedIn(root, app) {
  const cls = 'app' + (S.sbMin ? ' sb-min' : '');
  if (app.className !== cls) app.className = cls;

  const sideHtml = sidebarV(),
    side = app.querySelector(':scope > aside');
  if (side) {
    if (side._html !== sideHtml) {
      const n = _el(sideHtml);
      n._html = sideHtml;
      side.replaceWith(n);
    }
  } else {
    const n = _el(sideHtml);
    n._html = sideHtml;
    app.prepend(n);
  }

  const main = app.querySelector(':scope > main');
  const mmHtml = mobileNavV(),
    mm = app.querySelector(':scope > .mm');
  if (mm) {
    if (!mmHtml) mm.remove();
    else if (mm._html !== mmHtml) {
      const n = _el(mmHtml);
      n._html = mmHtml;
      mm.replaceWith(n);
    }
  } else if (mmHtml) {
    const n = _el(mmHtml);
    n._html = mmHtml;
    main.before(n);
  }

  const hdHtml = head(),
    hd = main.querySelector(':scope > .hd');
  if (hd) {
    if (hd._html !== hdHtml) {
      const n = _el(hdHtml);
      n._html = hdHtml;
      hd.replaceWith(n);
    }
  } else {
    const n = _el(hdHtml);
    n._html = hdHtml;
    main.prepend(n);
  }

  const mcHtml = mcV(page()),
    mc = main.querySelector(':scope > .mc');
  if (mc) {
    if (mc._html !== mcHtml) {
      const top = mc.scrollTop;
      mc.innerHTML = mcHtml;
      mc._html = mcHtml;
      if (top) mc.scrollTop = top;
    }
  } else {
    const n = document.createElement('div');
    n.className = 'mc';
    n.innerHTML = mcHtml;
    n._html = mcHtml;
    main.appendChild(n);
  }

  return _patchOverlays(root, _overlayHtml());
}

function renderApp() {
  if (S.theme !== 'auto') document.documentElement.dataset.theme = S.theme;
  else delete document.documentElement.dataset.theme;
  document.documentElement.lang = S.lang;
  const root = g('root');
  if (!apiMode) {
    _ovHtml = null;
    root.innerHTML = setupV();
    return;
  }
  let ovChanged = false;
  const me = cu();
  const app = me
    ? Array.from(root.children || []).find((el) => el.classList && el.classList.contains('app'))
    : null;
  if (me && app) {
    ovChanged = _patchSignedIn(root, app);
  } else if (me) {
    ovChanged = _fullSignedIn(root);
  } else {
    const ov = _overlayHtml();
    root.innerHTML =
      (S.restoring
        ? restoringV()
        : S.user
          ? `<div class="login">${apiErrV()}<p style="text-align:center;margin-top:14px"><a class="lk" data-a="out">${t('logout')}</a></p></div>`
          : loginV()) + ov;
    _ovHtml = ov;
  }
  hydratePhotos(root);
  if (ovChanged) {
    const f = S.modal && S.modal.focus,
      e = f && document.querySelector(`.md [data-k="${f}"]`);
    if (e) {
      e.focus();
      if (e.select) e.select();
    }
    if (S.modal && S.modal.after) S.modal.after();
  }
  autoGrow();
  syncUrl();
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
  if (isSessionExpired()) {
    apiLogout(t('sessionExpired'));
    return true;
  }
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
  if (S.restoring) {
    syncUrl();
    return;
  }
  applyUrlToState();
  if (S.user) go(undefined, { skipPush: true });
  else draw();
});
if (restoring) {
  void loadSignedInWorkspace();
} else {
  draw();
  if (apiMode) warmBackend();
}
if (window.claude && window.claude.use)
  window.claude
    .use('downloads')
    .then((d) => {
      if (d && d.save) S.dl = d;
    })
    .catch(() => {});

/* Visible tabs check for changes while the user is idle. Local writes reconcile immediately. */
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
  }, 8000);
}
