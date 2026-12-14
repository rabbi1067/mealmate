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
  let res;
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
    _backendWarm = true;
    _warmAt = Date.now();
  } catch (e) {
    const timedOut = e && e.name === 'AbortError';
    throw new Error(
      timedOut
        ? typeof S !== 'undefined' && S.lang === 'bn'
          ? 'সার্ভার বেশি সময় নিচ্ছে। আবার চেষ্টা করুন।'
          : 'Server is taking too long. Please try again.'
        : typeof S !== 'undefined' && S.lang === 'bn'
          ? 'সার্ভারে সংযোগ করা যাচ্ছে না'
          : 'Cannot reach the server',
    );
  } finally {
    if (timer) clearTimeout(timer);
  }
  const txt = await res.text();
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
    err.status = res.status;
    err.code = errCode;
    throw err;
  }
  return data;
}
let _refreshPromise = null;
async function _refreshSession() {
  if (_refreshPromise) return _refreshPromise;
  const rt = _refreshTok();
  if (!rt) throw new Error('No refresh token');
  _refreshPromise = _raw(
    '/api/auth/refresh',
    { method: 'POST', body: { refreshToken: rt } },
    false,
  )
    .then((d) => {
      _tok(d.accessToken, d.refreshToken || rt);
      return d;
    })
    .finally(() => {
      _refreshPromise = null;
    });
  return _refreshPromise;
}

export async function apiFetch(path, opts) {
  try {
    return await _raw(path, opts);
  } catch (e) {
    if (e.status !== 401 || path.indexOf('/api/auth/') === 0) throw e;
    const rt = _refreshTok();
    if (!rt) throw e;
    try {
      await _refreshSession();
    } catch (e2) {
      // Only wipe tokens when the refresh token itself was rejected (401/403),
      // never on transient network/timeout errors during a hard refresh.
      if (!e2.status || e2.status === 401 || e2.status === 403) {
        if (e2.status === 401 || e2.status === 403) {
          _tok('', '');
          if (typeof S !== 'undefined') S.user = 0;
        }
      }
      throw e2.status ? e2 : e;
    }
    return _raw(path, opts);
  }
}

export const getRefreshToken = _refreshTok;

export const hasSession = () => !!(_access || _refreshTok());
export const setTokens = _tok;
export const clearTokens = () => _tok('', '');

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
  _warmPromise = fetch(DEPLOY.apiBase + '/api/health', {
    method: 'GET',
    mode: 'cors',
    cache: 'no-store',
    signal: ctl ? ctl.signal : undefined,
  })
    .then((res) => {
      if (res.ok) {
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
