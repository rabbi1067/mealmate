// Clean URL routing (History API) + document title sync for Vercel SPA.
import { t } from '../i18n/i18n.js';
import { S, cu } from '../state/store.js';

const PAGE_TO_PATH = {
  dash: '/dashboard',
  meals: '/mealsheet',
  bazar: '/bazar',
  charts: '/analytics',
  stmt: '/settlement',
  room: '/room',
  wifi: '/wifi',
  log: '/activity-log',
  users: '/users',
};

const PATH_ALIASES = {
  '': { page: 'dash', matched: false },
  '/': { page: 'dash', matched: false },
  '/dashboard': { page: 'dash', matched: true },
  '/dash': { page: 'dash', matched: true },
  '/mealsheet': { page: 'meals', matched: true },
  '/meal-sheet': { page: 'meals', matched: true },
  '/meals': { page: 'meals', matched: true },
  '/bazar': { page: 'bazar', btab: 'list', matched: true },
  '/bazaar': { page: 'bazar', btab: 'list', matched: true },
  '/bazar/list': { page: 'bazar', btab: 'list', matched: true },
  '/bazar/slips': { page: 'bazar', btab: 'slips', matched: true },
  '/bazaar/slips': { page: 'bazar', btab: 'slips', matched: true },
  '/bazar/dates': { page: 'bazar', btab: 'dates', matched: true },
  '/bazar/date': { page: 'bazar', btab: 'dates', matched: true },
  '/bazaar/dates': { page: 'bazar', btab: 'dates', matched: true },
  '/analytics': { page: 'charts', matched: true },
  '/charts': { page: 'charts', matched: true },
  '/settlement': { page: 'stmt', matched: true },
  '/stmt': { page: 'stmt', matched: true },
  '/room': { page: 'room', rtab: 'ov', matched: true },
  '/room/overview': { page: 'room', rtab: 'ov', matched: true },
  '/room/statement': { page: 'room', rtab: 'st', matched: true },
  '/room/mars-statement': { page: 'room', rtab: 'mars', matched: true },
  '/room/stmt': { page: 'room', rtab: 'st', matched: true },
  '/wifi': { page: 'wifi', matched: true },
  '/activity-log': { page: 'log', matched: true },
  '/activity': { page: 'log', matched: true },
  '/log': { page: 'log', matched: true },
  '/users': { page: 'users', matched: true },
  '/login': { authMode: 'login', matched: false },
  '/register': { authMode: 'reg', matched: false },
};

function normPath(pathname) {
  const p = String(pathname || '/').replace(/\/+$/, '').toLowerCase();
  return p || '/';
}

export function parsePath(pathname) {
  const p = normPath(pathname);
  return PATH_ALIASES[p] || { page: 'dash', matched: false };
}

export function applyUrlToState(pathname = window.location.pathname) {
  const r = parsePath(pathname);
  if (r.authMode) {
    S.am = r.authMode;
    return { matchedAppPage: false };
  }
  if (r.page) {
    S.page = r.page;
    if (r.btab) S.btab = r.btab;
    if (r.rtab) S.rtab = r.rtab;
  }
  return { matchedAppPage: !!r.matched };
}

export function buildPath() {
  if (!S.user && !S.restoring) {
    return S.am === 'reg' ? '/register' : '/login';
  }
  const p = S.page || 'dash';
  if (p === 'bazar') {
    if (S.btab === 'slips') return '/bazar/slips';
    if (S.btab === 'dates') return '/bazar/dates';
    return '/bazar';
  }
  if (p === 'room') {
    const me = cu();
    return S.rtab === 'mars' ? '/room/mars-statement' : me && me.r === 'member' ? '/room' : S.rtab === 'st' ? '/room/statement' : '/room';
  }
  return PAGE_TO_PATH[p] || '/dashboard';
}

function updateTitle() {
  if (!S.user && !S.restoring) {
    document.title = `${S.am === 'reg' ? t('reg') : t('login')} · MealMate`;
    return;
  }
  const me = cu();
  const key = S.page === 'log' && me && me.r === 'member' ? 'logm' : S.page || 'dash';
  document.title = `${t(key)} · MealMate`;
}

export function syncUrl({ push = false } = {}) {
  updateTitle();
  if (location.protocol !== 'http:' && location.protocol !== 'https:') return;
  const next = buildPath();
  const cur = normPath(location.pathname);
  if (cur === next) return;
  try {
    const fn = push ? history.pushState : history.replaceState;
    fn.call(history, { page: S.page, btab: S.btab, rtab: S.rtab, am: S.am }, '', next);
  } catch (e) {}
}
