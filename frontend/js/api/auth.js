// Backend JWT auth calls. The password-reset opener is registered by
// the auth page (setResetOpener) so this layer never imports a page.
import { applySignedInUser, clearApiData, clearSnapshots, refreshBootstrap, seedBootstrap } from './bootstrap.js';
import { apiFetch, clearTokens, getRefreshToken, hasSession, isBackendWarm, revokeRefresh, sessionVersion, setTokens } from './client.js';
import { aerr } from '../components/auth-feedback.js';
import { loginToasts, toast } from '../components/toast.js';
import { CUR } from '../core/calendar.js';
import { draw } from '../core/render.js';
import { t } from '../i18n/i18n.js';
import { S, setMonth } from '../state/store.js';

let resetOpener = null;
export function setResetOpener(fn) {
  resetOpener = fn;
}
const openReset = () => {
  if (resetOpener) resetOpener();
};

const LOGIN_TIMEOUT_MS = 75000;
const LOGIN_RETRY_DELAY_MS = 1200;

/**
 * Sign-in runs password hashing (BCrypt) plus the inline bootstrap on a small
 * Render instance, so a warm login can still take several seconds and longer
 * under concurrent use. Never abort it at the old 20s warm threshold: an
 * aborted login keeps running server-side while the user retries, piling up
 * work and producing the "server busy" failure loop. Gateway/network blips
 * (502/503/504 or a connection that never got a response) are retried once.
 */
async function loginWithRetry(path, body, session) {
  for (let attempt = 0; ; attempt++) {
    try {
      return await apiFetch(path, { method: 'POST', body, timeoutMs: LOGIN_TIMEOUT_MS });
    } catch (err) {
      if (attempt > 0 || !err.retryable || session !== sessionVersion()) throw err;
      await new Promise((resolve) => setTimeout(resolve, LOGIN_RETRY_DELAY_MS));
      if (session !== sessionVersion()) throw err;
    }
  }
}

export async function apiLogin(e, p) {
  const session = sessionVersion();
  let credentials;
  try {
    // Ask for the current month's dashboard-only bootstrap inline so the
    // first signed-in paint needs one network round-trip instead of login +
    // bootstrap and only waits for the light eight-read dashboard payload.
    // Slips, bazar dates, WiFi and room data hydrate in the background (or on
    // the first visit to those pages) exactly like the fallback path below.
    const q = new URLSearchParams({ bootstrap: '1', month: CUR, dashboardOnly: 'true' });
    credentials = await loginWithRetry('/api/auth/login?' + q, { email: e, password: p }, session);
    if (!credentials?.accessToken || !credentials.refreshToken) throw new Error(t('signInUnavailable'));
  } catch (err) {
    if (session !== sessionVersion()) return;
    const m =
      err.code === 'ACCOUNT_PENDING'
        ? t('pendmsg')
        : err.code === 'ACCOUNT_BLOCKED'
          ? t('blockedmsg')
          : err.code === 'INVALID_CREDENTIALS' || err.status === 401
            ? t('badcred')
            : err.message || t('badcred');
    toast(m, 'err', true);
    return;
  }
  if (session !== sessionVersion()) return;
  clearApiData();
  setTokens(credentials.accessToken, credentials.refreshToken);
  startSessionExpiry();
  applySignedInUser(credentials.user);
  touchSession();
  S.page = 'dash';
  setMonth(CUR);
  S.note = '';
  S.restoring = 'workspace';
  toast(t('loginOk'), 'ok', true);
  if (seedBootstrap(credentials.bootstrap)) {
    // Inline bootstrap arrived with the login response: render the signed-in
    // app immediately (still fall back to a fetch if it was missing/invalid).
    S.loading = false;
    S.restoring = false;
    draw();
    loginToasts(S.user);
  } else {
    void loadSignedInWorkspace();
  }
}

export async function loadSignedInWorkspace() {
  if (!S.restoring) return;
  const session = sessionVersion();
  S.apiErr = '';
  draw();
  try {
    await refreshBootstrap(S.month, true, {
      timeoutMs: isBackendWarm() ? 20000 : 75000,
      fetchSummaries: false,
      dashboardOnly: S.page === 'dash',
    });
  } catch (error) {
    if (session !== sessionVersion()) return;
    if (error.status === 401 || error.status === 403) return apiLogout(t('sessionEnded'));
    S.apiErr = error.message || t('loadfail');
    draw();
    return;
  }
  if (session !== sessionVersion()) return;
  S.restoring = false;
  draw();
  loginToasts(S.user);
}
export async function apiRegister(v, p) {
  try {
    const d = await apiFetch('/api/auth/register', {
      method: 'POST',
      body: { name: v.n, email: v.e, phone: v.ph, address: v.ad, password: p },
    });
    if (d && d.accessToken) {
      setTokens(d.accessToken, d.refreshToken);
      startSessionExpiry();
      if (d.user) S.user = d.user.id;
      S.page = S.page || 'dash';
      setMonth(CUR);
      await refreshBootstrap(S.month, true);
      toast(t('loginOk'), 'ok', true);
      draw();
    } else {
      S.am = 'login';
      S.note = t('regok');
      draw();
      toast(t('regok'), 'ok', true);
    }
  } catch (err) {
    const m = err.code === 'EMAIL_TAKEN' ? t('emailtaken') : err.message || t('bad');
    aerr(m, err.code === 'EMAIL_TAKEN' ? 'le' : undefined);
    toast(m, 'err', true);
  }
}
export async function apiForgot(e) {
  try {
    await apiFetch('/api/auth/password/forgot', { method: 'POST', body: { email: e } });
    S.rs = { e, exp: Date.now() + 15 * 60_000 };
    openReset();
    toast(t('codesent'), 'ok', true);
  } catch (err) {
    const m =
      err.code === 'EMAIL_NOT_FOUND' || err.status === 404
        ? t('emailnotfound')
        : err.message || 'Error';
    toast(m, 'err', true);
    err._ui = err.message;
    throw err;
  }
}
export async function apiReset(v) {
  try {
    await apiFetch('/api/auth/password/reset', {
      method: 'POST',
      body: { email: S.rs.e, code: v.c.trim(), newPassword: v.np },
    });
    S.rs = null;
    S.note = t('pwdone');
    toast(t('pwdone'), 'ok', true);
    draw();
  } catch (err) {
    toast(err.message || 'Error', 'err', true);
    err._ui = err.message;
    throw err;
  }
}
export async function apiChangePw(v) {
  try {
    await apiFetch('/api/auth/password/change', {
      method: 'POST',
      body: { currentPassword: v.cur, newPassword: v.np },
    });
    toast(t('pwdone'), 'ok', true);
  } catch (err) {
    toast(err.message || 'Error', 'err', true);
    err._ui = err.message;
    throw err;
  }
}
export const IDLE_TIMEOUT_MS = 30 * 60_000;
/* Absolute session lifetime persisted per browser (localStorage), so a still
   valid access/refresh token cannot keep a session alive indefinitely. */
export const SESSION_MAX_MS = 12 * 60 * 60_000;
const expiryKey = 'mealmate-session-exp';
const activityKey = 'mealmate-last-active';
let lastActive = 0;
let lastRecorded = 0;
let memoryExpiry = 0;

export function startSessionExpiry(now = Date.now()) {
  memoryExpiry = now + SESSION_MAX_MS;
  try {
    globalThis.localStorage.setItem(expiryKey, String(memoryExpiry));
  } catch (e) {}
  return memoryExpiry;
}

export function isSessionExpired(now = Date.now()) {
  if (!hasSession()) return false;
  let deadline = 0;
  try {
    const stored = Number(globalThis.localStorage.getItem(expiryKey));
    if (Number.isFinite(stored) && stored > 0) deadline = stored;
  } catch (e) {}
  /* The tab that started this session keeps its own deadline too, so a later
     login in another tab cannot extend it (and another tab's logout cannot
     silently drop it and grant a fresh window). */
  if (memoryExpiry > 0) deadline = deadline ? Math.min(deadline, memoryExpiry) : memoryExpiry;
  if (!deadline) {
    // Existing session from before expiry tracking: start its absolute clock now.
    return now >= startSessionExpiry(now);
  }
  return now >= deadline;
}

export function touchSession(now = Date.now()) {
  if (!hasSession()) return;
  lastActive = now;
  if (now - lastRecorded < 1000 && lastRecorded) return;
  lastRecorded = now;
  try { sessionStorage.setItem(activityKey, String(now)); } catch (e) {}
}

export function isSessionIdle(now = Date.now()) {
  if (!hasSession()) return false;
  if (!lastActive) {
    try { lastActive = Number(sessionStorage.getItem(activityKey)) || 0; } catch (e) {}
    if (!lastActive) touchSession(now);
  }
  return now - lastActive >= IDLE_TIMEOUT_MS;
}

export function apiLogout(message = '') {
  const token = getRefreshToken();
  clearTokens();
  revokeRefresh(token);
  lastActive = 0;
  lastRecorded = 0;
  memoryExpiry = 0;
  try {
    for (const key of [activityKey, 'mealmate-page', 'mealmate-month']) sessionStorage.removeItem(key);
  } catch (e) {}
  try {
    globalThis.localStorage.removeItem(expiryKey);
  } catch (e) {}
  clearApiData();
  clearSnapshots();
  Object.assign(S, {
    user: 0, page: 'dash', am: 'login', note: message, loading: false, restoring: false,
    apiErr: '', modal: null, rs: null, ml: null, lb: 0, bell: false, um: false, mm: false, wsh: {},
  });
  draw();
}
