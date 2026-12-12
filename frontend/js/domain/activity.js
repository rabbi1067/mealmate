// Activity log: append entries, rate limit, visibility rules.
// Visibility (security): Super Admin sees everything. Super-only settings
// (budget, close-day, bazar email toggle) are hidden from Manager and
// Member. Manager: operational modules + own actions. Member: meal +
// bazar transparency and own sign-in/out only — never Room, WiFi, users,
// settlement/payment or settings entries, even their own.
import { notify } from './notifications.js';
import { LOG, S, U, cu, ids } from '../state/store.js';

export const devInfo = () => {
  const s = navigator.userAgent,
    b = /Edg/.test(s)
      ? 'Edge'
      : /Firefox/.test(s)
        ? 'Firefox'
        : /Chrome/.test(s)
          ? 'Chrome'
          : /Safari/.test(s)
            ? 'Safari'
            : 'Browser',
    o = /Android/.test(s)
      ? 'Android'
      : /iPhone|iPad/.test(s)
        ? 'iOS'
        : /Windows/.test(s)
          ? 'Windows'
          : /Mac/.test(s)
            ? 'macOS'
            : /Linux/.test(s)
              ? 'Linux'
              : '';
  return b + (o ? ' · ' + o : '');
};

export const modOf = (a) =>
  /^Meal sheet/.test(a)
    ? 'aUser'
    : /^(Month closed|Budget|Close|Bazar email|Bazar reminder email)/.test(a)
      ? 'aSys'
      : /^WiFi/.test(a)
        ? 'aWifi'
        : /^Room/.test(a)
          ? 'aRoom'
          : /^(Login|Logout|Register)/.test(a)
            ? 'aLog'
            : /^Meal/.test(a)
              ? 'aMeal'
              : /Bazar|^Slip/.test(a)
                ? 'aBaz'
                : /^(Payment|Statement)/.test(a)
                  ? 'aPay'
                  : 'aUser';

export function rl() {
  const n = Date.now();
  S.ed = S.ed.filter((x) => n - x < 15e3);
  if (S.ed.length >= 8) return false;
  S.ed.push(n);
  return true;
}

export function log(a, c, w, b, af) {
  const n = w || (cu() ? cu().n : '—'),
    x = U.find((z) => z.n === n);
  LOG.unshift({
    id: ++ids.log,
    t: new Date(),
    w: n,
    r: x ? x.r : '—',
    ip: '—',
    dev: devInfo(),
    m: modOf(a),
    pg: /^Statement/.test(a)
      ? 'stmt'
      : /^(Budget|Close)/.test(a)
        ? 'dash'
        : {
            aLog: 'dash',
            aMeal: 'meals',
            aBaz: 'bazar',
            aPay: 'meals',
            aUser: 'users',
            aWifi: 'wifi',
            aRoom: 'room',
          }[modOf(a)],
    mk: S.month,
    rs: S.rsn || '',
    a,
    tg: c == null || c === '' ? '—' : c,
    b: b == null ? '—' : String(b),
    af: af == null ? '—' : String(af),
  });
  if (S.rsn && cu() && cu().r !== 'super')
    U.filter((u) => u.r === 'super' && !u.del).forEach((u) =>
      notify(u.id, 'warn', 'nCE', 'nCEM', { w: n, t: a, m: S.month, r: S.rsn }, 'log', S.month),
    );
}

export const OPS = ['aMeal', 'aBaz', 'aPay', 'aSys', 'aRoom'];

export const visLog = (l) => {
  const me = cu();
  if (!me) return false;
  if (me.r === 'super') return true;
  if (/^(Budget|Close|Bazar email reminders|Bazar reminder email)/.test(l.a)) return false;
  const own = l.w === me.n;
  if (me.r === 'manager') return own || (OPS.includes(l.m) && !/^Month closed/.test(l.a));
  /* Member: meal + bazar transparency and own sign-in/out ONLY. Room, WiFi,
   users, settlement/payments and settings entries are never shown — not in
   the list, search, filters, counts or dashboard recent — even their own,
   and even if a backend module label misclassifies the action. */
  if (
    /^(Room|WiFi|User|Meal sheet|Payment|Statement|Budget|Close|Password|Log export|Bazar email|Bazar reminder email)/.test(
      l.a,
    )
  )
    return false;
  if (['aMeal', 'aBaz'].includes(l.m)) return true;
  if (l.m === 'aLog' && own) return true;
  return false;
};
export const showIp = (l) => !!cu() && (cu().r === 'super' || l.w === cu().n);
