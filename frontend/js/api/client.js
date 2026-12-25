// API client: config.js sets window.MEALMATE_API_BASE to the Render
// backend origin (no /api suffix). The API base is REQUIRED: empty shows
// only a setup screen. JWT access token in memory + sessionStorage,
// refresh token in sessionStorage, rotated via POST /api/auth/refresh;
// a 401 triggers one refresh + one retry. Posture: sessionStorage only
// (tab-scoped, cleared on tab close; never localStorage/cookies), tokens
// never logged or put in URLs, logout/refresh-failure clears both. XSS
// is the residual risk, mitigated by esc() on every render + CSP
// (vercel.json, script-src without unsafe-inline).
import { S } from '../state/store.js';

export const DEPLOY = {
  apiBase: ((typeof window !== 'undefined' && window.MEALMATE_API_BASE) || '')
    .replace(/\/+$/, '')
    .replace(/\/api$/, ''),
};

export const apiMode = !!DEPLOY.apiBase;

if (apiMode) {
  try {
    const _o = new URL(DEPLOY.apiBase).origin;
    ['preconnect', 'dns-prefetch'].forEach((r) => {
      const l = document.createElement('link');
      l.rel = r;
      l.href = _o;
      if (r === 'preconnect') l.crossOrigin = 'anonymous';
      document.head.appendChild(l);
    });
  } catch (e) {}
}

let _access = '';
try {
  _access = sessionStorage.getItem('mealmate-access') || '';
} catch (e) {}
const _refreshTok = () => {
  try {
    return sessionStorage.getItem('mealmate-refresh') || '';
  } catch (e) {
    return '';
  }
};
function _tok(a, r) {
  _access = a || '';
  try {
    if (a) sessionStorage.setItem('mealmate-access', a);
    else sessionStorage.removeItem('mealmate-access');
    if (r) sessionStorage.setItem('mealmate-refresh', r);
    else if (r === '') sessionStorage.removeItem('mealmate-refresh');
  } catch (e) {}
}
async function _raw(path, opts, auth) {
  opts = opts || {};
  let res, txt;
  const ctl = typeof AbortController !== 'undefined' ? new AbortController() : null;
  const isColdStartPath = path.indexOf('/api/auth/') === 0 || path.indexOf('/api/bootstrap') === 0;
  const timeoutMs = opts.timeoutMs || (isColdStartPath ? 90000 : 30000);
  const timer = ctl ? setTimeout(() => ctl.abort(), timeoutMs) : null;
  try {
    res = await fetch(DEPLOY.apiBase + path, {
      signal: ctl ? ctl.signal : undefined,
      method: opts.method || 'GET',
      cache: 'no-store',
      headers: Object.assign(
        opts.body !== undefined ? { 'Content-Type': 'application/json' } : {},
        auth !== false && _access ? { Authorization: 'Bearer ' + _access } : {},
      ),
      body: opts.body !== undefined ? JSON.stringify(opts.body) : undefined,
    });
    txt = await res.text();
  } catch (e) {
    const timedOut = e && e.name === 'AbortError';
    const error = new Error(
      timedOut
        ? typeof S !== 'undefined' && S.lang === 'bn'
          ? 'সার্ভার বেশি সময় নিচ্ছে। আবার চেষ্টা করুন।'
          : 'Server is taking too long. Please try again.'
        : typeof S !== 'undefined' && S.lang === 'bn'
          ? 'সার্ভারে সংযোগ করা যাচ্ছে না'
          : 'Cannot reach the server',
    );
    // A network failure never reached a response; safe for the login flow to
    // retry once. A timeout may still be processing server-side, so never retry.
    error.retryable = !timedOut;
    throw error;
  } finally {
    if (timer) clearTimeout(timer);
  }
  const isJson = res.headers.get('Content-Type')?.includes('application/json');
  if (res.status >= 500) _backendWarm = false;
  if ([502, 504].includes(res.status) || (res.status === 503 && !isJson)) {
    const error = new Error(S.lang === 'bn'
      ? 'সার্ভার এখন সাড়া দিচ্ছে না। একটু পর আবার চেষ্টা করুন।'
      : 'The server is unavailable. Please try again shortly.');
    error.status = res.status;
    error.retryable = true;
    throw error;
  }
  if (res.status < 500 && isJson) {
    _backendWarm = true;
    _warmAt = Date.now();
  }
  let data = null;
  try {
    data = txt ? JSON.parse(txt) : null;
  } catch (e) {
    data = txt;
  }
  if (!res.ok) {
    const bn = typeof S !== 'undefined' && S.lang === 'bn';
    const errCode = (data && (data.code || data.errorCode || (data.error && data.error.code))) || '';
    const codeMsg = {
      INVALID_CREDENTIALS: bn ? 'ইমেইল বা পাসওয়ার্ড ভুল।' : 'Invalid email or password.',
      ACCOUNT_PENDING: bn
        ? 'আপনার অ্যাকাউন্ট সুপার অ্যাডমিনের অনুমোদনের অপেক্ষায় আছে।'
        : 'Your account is waiting for Super Admin approval.',
      ACCOUNT_BLOCKED: bn
        ? 'আপনার অ্যাকাউন্ট ব্লক করা হয়েছে। অ্যাডমিনের সাথে যোগাযোগ করুন।'
        : 'Your account is blocked. Contact the admin.',
      EMAIL_TAKEN: bn ? 'এই ইমেইল আগে থেকেই ব্যবহৃত।' : 'Email already registered.',
      EMAIL_NOT_FOUND: bn ? 'এই ইমেইলে কোনো অ্যাকাউন্ট নেই।' : 'No account found with this email.',
      VALIDATION_ERROR: bn ? 'অনুগ্রহ করে সঠিক তথ্য দিন।' : 'Please check your input.',
      RATE_LIMITED: bn ? 'অনেকবার চেষ্টা হয়েছে, কিছুক্ষণ পর আবার চেষ্টা করুন।' : 'Too many attempts. Try again later.',
      FORBIDDEN: bn ? 'এই কাজের অনুমতি আপনার নেই।' : 'You do not have permission for this.',
      UNAUTHORIZED: bn ? 'আবার সাইন ইন করুন।' : 'Sign in required.',
      NOT_FOUND: bn ? 'তথ্যটি পাওয়া যায়নি।' : 'Not found.',
      SERVER_BUSY: bn
        ? 'সার্ভার এখন ব্যস্ত। একটু পর আবার চেষ্টা করুন।'
        : 'The server is busy right now. Please try again shortly.',
      MAIL_NOT_CONFIGURED: bn
        ? 'সার্ভারে ইমেইল এখনো কনফিগার করা হয়নি।'
        : 'Email is not configured on the server yet.',
      MAIL_TRANSPORT_UNREACHABLE: bn
        ? 'এই সার্ভার থেকে SMTP পোর্ট ব্লকড। Render-এ RESEND_API_KEY ও MAIL_FROM সেট করুন।'
        : 'SMTP is blocked on this server. Set RESEND_API_KEY and MAIL_FROM for HTTPS email.',
    }[errCode];
    let _m =
      codeMsg ||
      (data && (data.message || (data.error && data.error.message) || (typeof data.error === 'string' ? data.error : ''))) ||
      '';
    if (
      _m.length > 90 ||
      /exception|stack|sql|traceback|internal|java\.|org\.spring|at com\./i.test(_m)
    )
      _m = '';
    if (bn && _m && !/[\u0980-\u09FF]/.test(_m) && !codeMsg) _m = '';
    if (!bn && _m && /[\u0980-\u09FF]/.test(_m)) _m = '';
    const err = new Error(
      _m || (bn ? 'কিছু ভুল হয়েছে। আবার চেষ্টা করুন।' : 'Something went wrong. Please try again.'),
    );
    const retryAfter = Number(res.headers.get('Retry-After'));
    if (res.status === 429 && retryAfter > 0) {
      err.message = bn ? `${retryAfter} সেকেন্ড পরে আবার চেষ্টা করুন।` : `Too many attempts. Try again in ${retryAfter}s.`;
    }
    err.status = res.status;
    err.code = errCode;
    err.retryable = res.status === 503 && (errCode === 'SERVER_BUSY' || !errCode);
    throw err;
  }
  return data;
}
let generation = 0;
let refreshRequest = null;
let sessionRejected = () => {};
export const onSessionRejected = (callback) => { sessionRejected = callback; };
export const sessionVersion = () => generation;
export const hasSession = () => !!(_access || _refreshTok());
export const getRefreshToken = _refreshTok;

export function setTokens(access, refresh) {
  generation++;
  refreshRequest = null;
  _tok(access, refresh);
}

export const clearTokens = () => setTokens('', '');

export function revokeRefresh(token) {
  if (!token) return Promise.resolve();
  return _raw('/api/auth/logout', { method: 'POST', body: { refreshToken: token } }, false)
    .catch(() => {});
}

function assertCurrentSession(version) {
  if (version !== generation) throw new Error('Session changed.');
}

function refreshSession(version) {
  if (refreshRequest) return refreshRequest;
  const token = _refreshTok();
  const request = _raw('/api/auth/refresh', { method: 'POST', body: { refreshToken: token } }, false)
    .then((data) => {
      if (version !== generation) {
        revokeRefresh(data.refreshToken);
        assertCurrentSession(version);
      }
      _tok(data.accessToken, data.refreshToken || token);
    })
    .finally(() => {
      if (refreshRequest === request) refreshRequest = null;
    });
  refreshRequest = request;
  return request;
}

export async function apiFetch(path, opts) {
  const version = generation;
  const access = _access;
  let data;
  try {
    data = await _raw(path, opts);
  } catch (error) {
    assertCurrentSession(version);
    if (error.status !== 401 || path.startsWith('/api/auth/') || !_refreshTok()) throw error;
    // A parallel request may already have rotated the expired token.
    if (_access === access) {
      try {
        await refreshSession(version);
      } catch (refreshError) {
        if (version === generation && [401, 403].includes(refreshError.status)) sessionRejected();
        throw refreshError;
      }
    }
    assertCurrentSession(version);
    data = await _raw(path, opts);
  }
  if (version !== generation && data?.refreshToken) revokeRefresh(data.refreshToken);
  assertCurrentSession(version);
  return data;
}

let _backendWarm = false;
let _warmAt = 0;
let _warmPromise = null;
export const isBackendWarm = () => _backendWarm && Date.now() - _warmAt < 600000;

/**
 * Pre-warms the Render backend on login-screen load so cold starts begin
 * while the user is typing rather than after they click Sign in.
 */
export function warmBackend() {
  if (!apiMode || isBackendWarm()) return Promise.resolve(true);
  if (_warmPromise) return _warmPromise;
  const ctl = typeof AbortController !== 'undefined' ? new AbortController() : null;
  const timer = ctl ? setTimeout(() => ctl.abort(), 90000) : null;
  _warmPromise = fetch(DEPLOY.apiBase + '/api/ping', {
    method: 'GET',
    mode: 'cors',
    cache: 'no-store',
    signal: ctl ? ctl.signal : undefined,
  })
    .then((res) => {
      if (res.ok && res.headers.get('Content-Type')?.includes('application/json')) {
        _backendWarm = true;
        _warmAt = Date.now();
      }
      return res.ok;
    })
    .catch(() => false)
    .finally(() => {
      if (timer) clearTimeout(timer);
      _warmPromise = null;
    });
  return _warmPromise;
}
