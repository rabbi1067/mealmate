// Single shared state: UI state S, server collections, settings, id counters.
// Collections are mutated in place by the API bootstrap; never reassigned.
import { CUR, CURMO, CURY, clampMonth } from '../core/calendar.js';
import { sum } from '../core/utils.js';

export const setMonth = (k) => {
  S.month = clampMonth(k);
  S.y = +S.month.slice(0, 4);
  S.mo = +S.month.slice(5);
  try {
    if (S.user) sessionStorage.setItem('mealmate-month', S.month);
  } catch (e) {}
  return S.month;
};

const _pref = (k, allowed, fb) => {
  try {
    const v = localStorage.getItem(k);
    return allowed.includes(v) ? v : fb;
  } catch (e) {
    return fb;
  }
};

export const S = {
  lang: _pref('mealmate-lang', ['en', 'bn'], 'en'),
  theme: _pref('mealmate-theme', ['light', 'dark'], 'light'),
  sbMin: _pref('mealmate-sb-min', ['1', '0'], '0') === '1',
  user: 0,
  page: 'dash',
  y: CURY,
  mo: CURMO,
  month: CUR,
  loading: false,
  modal: null,
  bf: 'all',
  cm: 'all',
  lu: 'all',
  la: 'all',
  am: 'login',
  note: '',
  ed: [],
  q: {},
  ec: null,
  sv: 'all',
  rs: null,
  rsn: '',
  bell: false,
  btab: 'list',
  lb: 0,
  um: false,
  lp: 'all',
  lt: 'all',
  ly: CUR.slice(0, 4),
  lm: CUR.slice(5, 7),
  lgp: 1,
  lgps: 10,
  uf: 'all',
  up: 1,
  ups: 10,
  msd: 0,
  msw: 0,
  wsh: {},
  mm: false,
  rtab: 'ov',
  rsv: 'all',
  ml: null,
  apiErr: '',
  restoring: false,
};

export const U = [];
export const MEALS = {};
export const PAID = {};
export const BZ = [];
export const BIG = [];
export const LOG = [];
export const BDATE = [];
export const PAYS = [];
export const SLIPS = [];
export const WIFI = [];
export const NOTE = [];
export const RM = { items: [], paid: {} };
export const CFG = { closeDay: 1, budget: 0, bazarMail: false };
/* Server-provided summaries (optional): bootstrap may carry dashboard/
   analytics/settlement objects, or the backend may expose
   GET /api/dashboard|analytics|settlement?month=YYYY-MM. When present
   they win over client-side math; otherwise calc() computes from
   API-fetched collections only. */
export const SRV = {
  month: '',
  dashboard: null,
  analytics: null,
  settlement: null,
  probed: false,
  hasEndpoints: false,
};
/* Monotonic id counters for optimistic local rows (server ids win on
   re-bootstrap). One object so modules can advance them explicitly. */
export const ids = { uid: 0, bdate: 0, pay: 0, slip: 0, wifi: 0, room: 0, note: 0, log: 0 };
export const authState = { busy: false };

export const cu = () => U.find((u) => u.id === S.user),
  uf = (id) => U.find((u) => u.id === id),
  live = () => U.filter((u) => !u.del);

export const bz = (m) => BZ.filter((x) => x.m === m && !x.del),
  big = (m) => BIG.filter((x) => x.m === m && !x.del),
  mealsOf = (m, u) => (MEALS[m] && MEALS[m][u]) || [];

export const hasData = (m, u) =>
  sum(mealsOf(m, u)) > 0 || bz(m).some((x) => x.u === u) || ((PAID[m] || {})[u] || 0) > 0;

export const hasMonth = (m) => !!MEALS[m] || bz(m).length > 0 || big(m).length > 0;

/* Meal Sheet roster/calcs: ONLY users toggled ON (ms===true).
   Default is OFF for every new user, including the bootstrap admin. */
export const roster = () => U.filter((u) => !u.del && u.s === 'active' && u.ms === true);

export const isAdm = () => !!cu() && cu().r !== 'member';
/* Display name for a possibly-deleted/orphaned user id — never throws. */
export const uname = (id) => {
  const u = uf(id);
  return u ? u.n : '—';
};
