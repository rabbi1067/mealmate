// Bootstrap: GET /api/bootstrap?month=YYYY-MM mapped to internal shapes.
// Server-truth only — an empty/absent collection means EMPTY, never a
// local fallback. Every mutation re-bootstraps so the UI shows server truth.
import { apiFetch, sessionVersion } from './client.js';
import { clearPhotos, invalidatePhoto } from './photo-cache.js';
import { clearSlipImages, invalidateSlipImage } from './slip-images.js';
import { toast } from '../components/toast.js';
import { draw } from '../core/render.js';
import { t } from '../i18n/i18n.js';
import {
  BDATE,
  BIG,
  BZ,
  CFG,
  LOG,
  MEALS,
  NOTE,
  PAID,
  PAYS,
  RM,
  S,
  SLIPS,
  SRV,
  U,
  WIFI,
  ids,
} from '../state/store.js';

/* Notifications cleared in the bell stay cleared for the session even
   though the server payload still carries them (no clear endpoint). */
const _clearedNotes = new Set();

/* Wipe every collection so the UI can never show stale data.
   Collections are declared further down; this only runs after they exist. */
export function clearApiData() {
  clearBootstrapCache();
  clearSlipImages();
  clearPhotos();
  _clearedNotes.clear();
  U.length = 0;
  Object.keys(MEALS).forEach((k) => delete MEALS[k]);
  Object.keys(PAID).forEach((k) => delete PAID[k]);
  PAYS.length = 0;
  BZ.length = 0;
  BIG.length = 0;
  LOG.length = 0;
  BDATE.length = 0;
  SLIPS.length = 0;
  WIFI.length = 0;
  RM.items.length = 0;
  RM.paid = {};
  NOTE.length = 0;
  CFG.budget = 0;
  CFG.bazarMail = false;
  CFG.closeDay = 1;
  Object.assign(SRV, {
    month: '',
    dashboard: null,
    analytics: null,
    settlement: null,
    room: null,
    probed: SRV.probed,
    hasEndpoints: SRV.hasEndpoints,
  });
}

/* ---- backend shape -> internal UI shape mapping ---- */
const _ts = (v) =>
  v == null ? Date.now() : typeof v === 'number' ? v : Date.parse(v) || Date.now();
const _role = (r) =>
  /super/i.test(r || '') ? 'super' : /manager/i.test(r || '') ? 'manager' : 'member';
/* Malformed-payload guards: a bad row/field from the API must degrade to
   empty/zero, never crash a render (blank page). */
const _obj = (v) => !!v && typeof v === 'object' && !Array.isArray(v);
const _arr = (v) => (Array.isArray(v) ? v.filter(_obj) : []);
const _str = (v) => (v == null ? '' : String(v));
const _day = (v) => Math.min(31, Math.max(1, Math.round(+v) || 1));
const _numMap = (v) => {
  const o = {};
  if (_obj(v))
    Object.keys(v).forEach((k) => {
      const n = +v[k];
      if (isFinite(n)) o[k] = n;
    });
  return o;
};
const _meals = (v) => {
  const o = {};
  if (_obj(v))
    Object.keys(v).forEach((k) => {
      if (Array.isArray(v[k])) o[k] = v[k].map((x) => (isFinite(+x) ? +x : 0));
    });
  return o;
};
const _mapUser = (u) => ({
  id: u.id,
  n: _str(u.name || u.n),
  e: _str(u.email || u.e),
  ph: _str(u.phone || u.ph),
  ad: _str(u.address || u.ad),
  r: _role(u.role || u.r),
  s: String(u.status || u.s || 'active').toLowerCase(),
  ms: u.mealSheetEnabled !== undefined ? !!u.mealSheetEnabled : u.ms !== undefined ? !!u.ms : false,
  pic: _str(u.pic || u.photo),
  // Server user shape carries only hasPhoto + photoVersion; the data URL is
  // loaded lazily by photo-cache.js (legacy payloads with an inline pic still work).
  hp: u.hasPhoto !== undefined ? !!u.hasPhoto : !!(u.pic || u.photo),
  pv: u.photoVersion != null ? u.photoVersion : 0,
  pw: '',
});
export function applySignedInUser(user) {
  if (!user?.id) return;
  const profile = _mapUser(user);
  const index = U.findIndex((u) => u.id === profile.id);
  if (index >= 0) U[index] = profile;
  else U.push(profile);
  S.user = profile.id;
}
const _mod = (m) => {
  m = String(m || '').toLowerCase();
  return m.includes('meal sheet') || m.includes('user')
    ? 'aUser'
    : m.includes('email reminder') ||
        m.includes('budget') ||
        m.includes('close') ||
        m.includes('setting')
      ? 'aSys'
      : m.includes('meal')
        ? 'aMeal'
        : m.includes('bazar') || m.includes('slip')
          ? 'aBaz'
          : m.includes('room')
            ? 'aRoom'
            : m.includes('wifi')
              ? 'aWifi'
              : m.includes('pay') || m.includes('settle') || m.includes('statement')
                ? 'aPay'
                : m.includes('login') ||
                    m.includes('logout') ||
                    m.includes('register') ||
                    m.includes('auth')
                  ? 'aLog'
                  : m.includes('sys') || m.includes('close') || m.includes('budget')
                    ? 'aSys'
                    : 'aUser';
};
function _roomItem(x, m) {
  let ids = [],
    cu = {},
    split = String(x.splitMode || x.split || 'equal').toLowerCase();
  const P = x.participantIds != null ? x.participantIds : x.participants;
  if (Array.isArray(P))
    P.forEach((p) => {
      if (p && typeof p === 'object') {
        const id = p.userId != null ? p.userId : p.id;
        ids.push(+id);
        const amt = p.amount != null ? p.amount : p.share;
        if (amt != null) {
          cu[id] = +amt || 0;
          split = 'custom';
        }
      } else ids.push(+p);
    });
  else if (P && typeof P === 'object') {
    Object.keys(P).forEach((k) => {
      ids.push(+k);
      cu[k] = +P[k] || 0;
    });
    if (Object.keys(P).length) split = 'custom';
  }
  const S_ = x.customShares && typeof x.customShares === 'object' ? x.customShares : x.shares;
  if (S_ && typeof S_ === 'object' && Object.keys(S_).length) {
    cu = {};
    Object.keys(S_).forEach((k) => (cu[k] = +S_[k] || 0));
    split = 'custom';
    if (!ids.length) ids = Object.keys(cu).map(Number);
  }
  return {
    id: x.id,
    m: x.month || m,
    type: String(x.type || 'other').toLowerCase(),
    name: _str(x.name),
    amt: +x.amount || 0,
    split,
    ids,
    cu,
    auto: !!(x.autoSplit != null ? x.autoSplit : x.auto),
    note: _str(x.note),
    ts: _ts(x.ts),
    u: x.userId || x.u || 0,
  };
}
export function applyBootstrap(d) {
  if (!_obj(d)) return;
  const m = /^\d{4}-\d{2}$/.test(d.month || '') ? d.month : S.month;
  const slice = (arr, items) => {
    for (let i = arr.length - 1; i >= 0; i--) if (arr[i].m === m) arr.splice(i, 1);
    arr.push(...items);
  };
  /* Server-truth only: an empty or absent collection means EMPTY.
   Nothing here falls back to local or sample data. */
  U.length = 0;
  U.push(..._arr(d.users).map(_mapUser));
  if (_obj(d.currentUser)) {
    const c = _mapUser(d.currentUser);
    if (!U.some((u) => u.id === c.id)) U.push(c);
    S.user = c.id;
  }
  // A user whose photo was removed must drop any cached image immediately.
  for (const u of U) if (!u.hp) invalidatePhoto(u.id);
  const _mm = _meals(d.meals);
  if (Object.keys(_mm).length) MEALS[m] = _mm;
  else delete MEALS[m];
  PAID[m] = _numMap(d.paid);
  slice(
    PAYS,
    _arr(d.payments).map((p) => ({
      id: p.id,
      m: p.month || m,
      u: p.userId,
      amt: +p.amount || 0,
      note: _str(p.note),
      ts: _ts(p.ts),
      by: p.by,
    })),
  );
  slice(
    BZ,
    _arr(d.bazar).map((x) => ({
      id: x.id,
      u: x.userId,
      m: x.month || m,
      d: _day(x.day),
      a: +x.amount || 0,
      note: _str(x.note),
      ts: _ts(x.ts),
    })),
  );
  slice(
    BIG,
    _arr(d.boroBazar).map((x) => ({
      id: x.id,
      m: x.month || m,
      p: _str(x.product),
      q: +(x.qty != null ? x.qty : x.quantity) || 0,
      a: +x.amount || 0,
      d: _day(x.day),
      ts: _ts(x.ts),
    })),
  );
  SRV.month = m;
  SRV.dashboard = _obj(d.dashboard) ? d.dashboard : null;
  SRV.analytics = _obj(d.analytics) ? d.analytics : null;
  SRV.settlement = _obj(d.settlement) ? d.settlement : null;
  /* A dashboard-only payload omits slips, bazar dates, WiFi and room data.
     Leave those collections untouched instead of wiping them; navigating to
     one of those pages fetches the full payload before it renders. */
  if (!d.dashboardOnly) {
    slice(
      BDATE,
      _arr(d.bazarDates).map((x) => ({
        id: x.id,
        u: x.userId,
        m: x.month || m,
        from: _day(x.from != null ? x.from : x.fromDay),
        to: _day(x.to != null ? x.to : x.toDay),
        note: _str(x.note),
        ts: _ts(x.ts),
      })),
    );
    slice(
      SLIPS,
      _arr(d.slips).map((x) => {
        const direct = _str(x.img || x.imageData);
        const hasImage =
          x.hasImage !== undefined ? !!x.hasImage : !!direct;
        if (x.id != null && x.hasImage === false) invalidateSlipImage(x.id);
        return {
          id: x.id,
          u: x.userId,
          m: x.month || m,
          d: x.day != null ? _day(x.day) : undefined,
          title: _str(x.title),
          amt: +x.amount || 0,
          note: _str(x.note),
          img: direct,
          hasImg: hasImage || !!direct,
          ts: _ts(x.ts || x.createdAt),
          ut: x.updatedAt ? _ts(x.updatedAt) : 0,
        };
      }),
    );
    SRV.room = _obj(d.room) && Array.isArray(d.room.rows) ? d.room : null;
    WIFI.length = 0;
    WIFI.push(
      ..._arr(d.wifi).map((w) => ({
        id: w.id,
        ssid: _str(w.ssid),
        sec: /nopass|open/i.test(w.sec || w.security || '')
          ? 'nopass'
          : /wep/i.test(w.sec || w.security || '')
            ? 'WEP'
            : 'WPA',
        pw: _str(w.pw || w.password),
        hidden: !!w.hidden,
        qr: _str(w.qrPayload),
        u: w.userId || w.u || 0,
        ts: _ts(w.ts),
      })),
    );
    slice(
      RM.items,
      _arr(_obj(d.room) ? d.room.items : []).map((x) => _roomItem(x, m)),
    );
    RM.paid[m] = _numMap(_obj(d.room) ? d.room.paid : null);
  }
  {
    NOTE.length = 0;
    NOTE.push(
      ..._arr(d.notifications)
        .filter((n) => !_clearedNotes.has(n.id))
        .map((n) => {
        const ty =
          { success: 'ok', ok: 'ok', error: 'error', warning: 'warn', warn: 'warn', info: 'info' }[
            String(n.type || '').toLowerCase()
          ] || 'info';
        const ttl = _str(n.title || n.tk) || 'notif',
          body = _str(n.body || n.message || n.text);
        const pgMap = {
          dashboard: 'dash',
          dash: 'dash',
          meals: 'meals',
          meal: 'meals',
          'meal-sheet': 'meals',
          bazar: 'bazar',
          users: 'users',
          user: 'users',
          log: 'log',
          activity: 'log',
          wifi: 'wifi',
          room: 'room',
          settlement: 'stmt',
          stmt: 'stmt',
          analytics: 'charts',
          charts: 'charts',
        };
        let pg = pgMap[String(n.page || n.pg || '').toLowerCase()] || null;
        if (!pg) {
          const hay = (ttl + ' ' + body + ' ' + (n.kind || n.category || '')).toLowerCase();
          pg = /regist|approval|pending|new user/.test(hay)
            ? 'users'
            : /bazar/.test(hay)
              ? 'bazar'
              : /meal/.test(hay)
                ? 'meals'
                : /wifi/.test(hay)
                  ? 'wifi'
                  : /room/.test(hay)
                    ? 'room'
                    : null;
        }
        return {
          id: n.id,
          server: true,
          uid: S.user,
          type: ty,
          tk: ttl,
          mk: '',
          p: {},
          pg,
          mkey: n.month || n.mkey || null,
          raw: body,
          ts: _ts(n.ts || n.createdAt),
          read: !!(n.read != null ? n.read : n.isRead),
        };
      }),
    );
  }
  {
    LOG.length = 0;
    LOG.push(
      ..._arr(d.activityLogs).map((l) => {
        const md = _mod(l.module || l.action);
        const dt = new Date(_ts(l.ts || l.createdAt));
        const mk = /^\d{4}-\d{2}$/.test(l.month || '')
          ? l.month
          : isNaN(dt.getTime())
            ? m
            : dt.toLocaleDateString('en-CA', { timeZone: 'Asia/Dhaka' }).slice(0, 7);
        return {
          id: l.id,
          t: dt,
          w: _str(l.actor || l.actorName) || '—',
          r: l.role || l.actorRole ? _role(l.role || l.actorRole) : '—',
          ip: _str(l.ip) || '—',
          dev: _str(l.device) || '—',
          m: md,
          pg: {
            aLog: 'dash',
            aMeal: 'meals',
            aBaz: 'bazar',
            aPay: 'meals',
            aUser: 'users',
            aWifi: 'wifi',
            aRoom: 'room',
            aSys: 'dash',
          }[md],
          mk,
          rs: _str(l.reason),
          a: _str(l.action),
          tg: _str(l.target) || '—',
          b: l.before == null ? '—' : String(l.before),
          af: l.after == null ? '—' : String(l.after),
        };
      }),
    );
  }
  const _set = _obj(d.settings) ? d.settings : {};
  CFG.bazarMail = !!_set.emailReminders;
  CFG.budget = isFinite(+_set.budget) ? +_set.budget : 0;
  CFG.closeDay = Math.min(28, Math.max(1, Math.round(+_set.closeDay) || 1));
  ids.uid = Math.max(
    ids.uid,
    0,
    ...U.map((u) => +u.id || 0),
    ...BZ.map((x) => +x.id || 0),
    ...BIG.map((x) => +x.id || 0),
  );
  ids.pay = Math.max(ids.pay, 0, ...PAYS.map((x) => +x.id || 0));
  ids.slip = Math.max(ids.slip, 0, ...SLIPS.map((x) => +x.id || 0));
  ids.wifi = Math.max(ids.wifi, 0, ...WIFI.map((x) => +x.id || 0));
  ids.room = Math.max(ids.room, 0, ...RM.items.map((x) => +x.id || 0));
  ids.bdate = Math.max(ids.bdate, 0, ...BDATE.map((x) => +x.id || 0));
  ids.note = Math.max(ids.note, 0, ...NOTE.map((x) => +x.id || 0));
  ids.log = Math.max(ids.log, 0, ...LOG.map((x) => +x.id || 0));
}

const _bootP = {};
/* Monotonic request stamp so a slow response can never overwrite a newer
   snapshot that landed while it was in flight. */
let _reqSeq = 0;
/* In-memory bootstrap cache per month: page navigation reuses it (no
   refetch, no skeleton); only a month change to an uncached month or a
   mutation (force) hits the network. Entries are timestamped so
   navigation can stale-while-revalidate (see app/navigation.js), and a
   mutation prunes every OTHER month: users/wifi/settings/logs are
   global, so another month's cached payload would otherwise go stale. */
const _bootCache = new Map(); // month -> { d, t, seq }
/**
 * Adopt a bootstrap payload that arrived inline with the login response
 * (POST /api/auth/login?bootstrap=1&month=...). Stores it as the cached
 * snapshot for that month and applies it, skipping the separate
 * /api/bootstrap round-trip on first sign-in.
 */
export function seedBootstrap(d) {
  if (!_obj(d) || (!_obj(d.currentUser) && !Array.isArray(d.users))) return false;
  const m = /^\d{4}-\d{2}$/.test(d.month || '') ? d.month : S.month;
  _mutSeq++;
  try {
    applyBootstrap(d);
  } catch (e) {
    // Malformed inline payload: leave no half-applied snapshot behind and
    // let the caller fall back to the normal bootstrap fetch.
    _bootCache.delete(m);
    return false;
  }
  _bootCache.set(m, { d, t: Date.now(), seq: ++_reqSeq });
  S.apiErr = '';
  return true;
}
export const hasBootstrap = (month) => !!_bootCache.get(month || S.month);
export const isDashboardOnlyBootstrap = (month) => !!_bootCache.get(month || S.month)?.d?.dashboardOnly;
export const bootstrapAge = (month) => {
  const e = _bootCache.get(month || S.month);
  return e ? Date.now() - e.t : Infinity;
};
export function clearBootstrapCache() {
  _bootCache.clear();
  Object.keys(_bootP).forEach((key) => delete _bootP[key]);
  _mutSeq++;
}
export function clearSnapshots() {
  for (const name of ['sessionStorage', 'localStorage']) {
    try {
      const st = globalThis[name];
      for (let i = st.length - 1; i >= 0; i--) {
        const k = st.key(i);
        if (k && k.startsWith('mealmate-boot:')) st.removeItem(k);
      }
    } catch (e) {}
  }
}
export function suppressNotifications(ids) {
  ids.forEach((id) => _clearedNotes.add(id));
}
export function refreshBootstrap(month, force, opts = {}) {
  const m = month || S.month;
  const cachedEntry = _bootCache.get(m);
  /* Reuse an in-memory snapshot unless it is dashboard-only and the current
     page needs the data-heavy collections (then fetch a full snapshot). */
  if (!force && cachedEntry && (!cachedEntry.d.dashboardOnly || S.page === 'dash')) {
    if (opts.apply !== false) {
      applyBootstrap(cachedEntry.d);
      S.apiErr = '';
    }
    return Promise.resolve(cachedEntry.d);
  }
  const pKey = m + (opts.dashboardOnly ? ':dash' : '');
  if (!force && _bootP[pKey]) return _bootP[pKey];
  const session = sessionVersion();
  const reqId = ++_reqSeq;
  const p = (async () => {
    let d;
    try {
      const query = new URLSearchParams({ month: m });
      if (opts.dashboardOnly) query.set('dashboardOnly', 'true');
      d = await apiFetch('/api/bootstrap?' + query, { timeoutMs: opts.timeoutMs });
      if (!_obj(d) || (!_obj(d.currentUser) && !Array.isArray(d.users)))
        throw new Error(
          S.lang === 'bn' ? 'সার্ভার থেকে ভুল তথ্য এসেছে। আবার চেষ্টা করুন।' : 'Invalid server response. Please try again.',
        );
    } catch (e) {
      /* Drop any stale entry so Retry/navigation really refetches
         instead of re-applying old data and hiding the error. */
      if (session !== sessionVersion() || (opts.accept && !opts.accept())) throw e;
      _bootCache.delete(m);
      if (S.month === m && opts.apply !== false && !opts.silent) S.apiErr = e.message || 'Error';
      throw e;
    }
    if (session !== sessionVersion()) throw new Error('Session changed.');
    if (opts.accept && !opts.accept()) return d;
    const cached = _bootCache.get(m);
    /* Drop stale responses: a newer snapshot already cached, a newer full
       request still in flight, or a dashboard-only payload that landed after
       the user navigated to a data-heavy page. None of these may replace
       what the current page needs or overwrite fresher data. */
    if (cached && cached.seq > reqId) return d;
    if (opts.dashboardOnly && (S.page !== 'dash' || _bootP[m])) return d;
    _bootCache.set(m, { d, t: Date.now(), seq: reqId });
    if (opts.apply !== false && S.month === m) {
      applyBootstrap(d);
      S.apiErr = '';
    }
    /* Optional server summaries: probe in the background, never blocking
       login/navigation (404s ignored). Redraw once if values arrive. */
    if (opts.apply !== false && opts.fetchSummaries !== false && S.month === m &&
        !SRV.dashboard && !SRV.analytics && !SRV.settlement && (SRV.hasEndpoints || !SRV.probed)) {
      SRV.probed = true;
      const q = '?month=' + encodeURIComponent(m),
        keys = ['dashboard', 'analytics', 'settlement'];
      Promise.allSettled(keys.map((k) => apiFetch('/api/' + k + q))).then((rs) => {
        if (session !== sessionVersion() || S.month !== m) return;
        let any = false;
        rs.forEach((r, i) => {
          if (r.status === 'fulfilled' && r.value && typeof r.value === 'object') {
            SRV[keys[i]] = r.value[keys[i]] || r.value;
            any = true;
          }
        });
        if (any) {
          SRV.hasEndpoints = true;
          SRV.month = m;
          if (S.user && S.month === m) draw();
        }
      });
    }
    return d;
  })();
  _bootP[pKey] = p;
  const _clr = () => {
    if (_bootP[pKey] === p) delete _bootP[pKey];
  };
  p.then(_clr, _clr);
  return p;
}

/* Fire a mutation, then force re-bootstrap of the current month so the
   UI immediately shows server truth (never stale); on error show the
   server message and re-bootstrap to revert the optimistic change.
   Other cached months are pruned: global data (users, wifi, settings,
   notifications, logs) changed too. */
let _mutating = 0;
let _mutSeq = 0;
/* Coalesced writes (meal +/- queue) hold live sync so a stale bootstrap
   response can never overwrite an optimistic value while the PUT is in flight. */
let _writeHold = 0;
export const holdWrite = () => { _writeHold++; };
export const releaseWrite = () => { _writeHold = Math.max(0, _writeHold - 1); };
export const isMutating = () => _mutating > 0 || _writeHold > 0;

let _syncBusy = false;
export async function syncIfChanged(month) {
  const m = month || S.month;
  if (_syncBusy || isMutating() || _bootP[m] || _bootP[m + ':dash'] || S.restoring || !S.user) return false;
  const seq = _mutSeq;
  const reqId = ++_reqSeq;
  _syncBusy = true;
  try {
    const prev = _bootCache.get(m);
    const revision = prev?.d.revision;
    const query = new URLSearchParams({ month: m });
    const dashboardOnly = prev?.d.dashboardOnly && S.page === 'dash';
    if (dashboardOnly) query.set('dashboardOnly', 'true');
    if (revision) query.set('revision', revision);
    const d = await apiFetch('/api/bootstrap?' + query);
    if (seq !== _mutSeq || isMutating() || _bootP[m] || _bootP[m + ':dash'] || _bootCache.get(m) !== prev ||
        (dashboardOnly && S.page !== 'dash')) return false;
    const cur = _bootCache.get(m);
    if (cur && cur !== prev && cur.seq > reqId) return false;
    if (d?.unchanged === true) {
      if (prev) prev.t = Date.now();
      return false;
    }
    if (!_obj(d) || (!_obj(d.currentUser) && !Array.isArray(d.users))) return false;
    if (prev && JSON.stringify({ ...d, revision: undefined }) === JSON.stringify({ ...prev.d, revision: undefined })) {
      prev.d.revision = d.revision;
      prev.t = Date.now();
      return false;
    }
    _bootCache.set(m, { d, t: Date.now(), seq: reqId });
    if (S.month === m && !isMutating() && seq === _mutSeq) {
      applyBootstrap(d);
      S.apiErr = '';
      return true;
    }
    return false;
  } catch (e) {
    return false;
  } finally {
    _syncBusy = false;
  }
}

export function touchMutation() {
  _mutSeq++;
}

export function patchMealCache(month, uid, dayIdx, value) {
  _mutSeq++;
  const m = month || S.month;
  if (SRV.month === m) {
    SRV.dashboard = null;
    SRV.analytics = null;
    SRV.settlement = null;
    SRV.room = null;
  }
  const e = _bootCache.get(m);
  if (e && _obj(e.d)) {
    const meals = (e.d.meals = e.d.meals || {});
    const k = String(uid);
    const arr = (meals[k] = Array.isArray(meals[k]) ? meals[k] : []);
    while (arr.length <= dayIdx) arr.push(0);
    arr[dayIdx] = value;
    e.d.dashboard = null;
    e.d.analytics = null;
    e.d.settlement = null;
    e.t = Date.now();
  }
}

export function patchWifiCache() {
  _mutSeq++;
  const mapped = WIFI.map((w) => ({
    id: w.id,
    ssid: w.ssid,
    security: w.sec,
    password: w.pw,
    hidden: !!w.hidden,
    qrPayload: w.qr || '',
    createdBy: w.u,
    createdAt: w.ts,
    updatedAt: w.ut || w.ts,
  }));
  const e = _bootCache.get(S.month);
  if (e && _obj(e.d)) {
    e.d.wifi = mapped;
    e.t = Date.now();
  }
}

export function invalidateMonthSummary(month) {
  _mutSeq++;
  const m = month || S.month;
  if (SRV.month === m) {
    SRV.dashboard = null;
    SRV.analytics = null;
    SRV.settlement = null;
  }
  const e = _bootCache.get(m);
  if (e && _obj(e.d)) {
    e.d.dashboard = null;
    e.d.analytics = null;
    e.d.settlement = null;
    e.t = Date.now();
  }
}

export function rollbackEntry(items, entry, previous, optimistic) {
  const index = items.indexOf(entry);
  if (index < 0) return;
  if (!previous) {
    items.splice(index, 1);
    return;
  }
  /* Non-clobbering: a newer optimistic edit already changed this row, so a
     failed earlier write must not revert it to an older snapshot. */
  if (optimistic && JSON.stringify(entry) !== JSON.stringify(optimistic)) return;
  for (const k of Object.keys(entry)) if (!(k in previous)) delete entry[k];
  Object.assign(entry, previous);
}

export function apiMutate(path, opts = {}) {
  // Capture the reason before modal submission clears its temporary state.
  const session = sessionVersion();
  const month = opts.body?.month || S.month;
  const reason = S.rsn;
  if (reason && /^\/api\/(meals|bazar|boro-bazar|bazar-dates|payments|room|slips)(\/|\?|$)/.test(path)) {
    if (opts.method === 'DELETE') {
      path += (path.includes('?') ? '&' : '?') + 'reason=' + encodeURIComponent(reason);
    } else {
      opts = { ...opts, body: { ...opts.body, reason } };
    }
  }
  _mutating++;
  invalidateMonthSummary(month);
  return (async () => {
    try {
      const result = await apiFetch(path, opts);
      if (session !== sessionVersion()) return;
      if (opts.created && result?.entry?.id != null) opts.created.id = result.entry.id;
      if (typeof opts.onSuccess === 'function') {
        try {
          opts.onSuccess(result);
        } catch (e) {}
      }
      _bootCache.delete(month);
    } catch (error) {
      if (session !== sessionVersion()) return;
      if (typeof opts.rollback === 'function') {
        try {
          opts.rollback();
        } catch (e) {}
      }
      toast(error.message || 'Error', 'err', true);
    } finally {
      _mutating = Math.max(0, _mutating - 1);
      if (session === sessionVersion()) reconcileMutation(session);
    }
    if (S.user && !S.modal) draw();
  })();
}

let reconcileTimer;
function reconcileMutation(session) {
  clearTimeout(reconcileTimer);
  reconcileTimer = setTimeout(async () => {
    if (session !== sessionVersion() || isMutating()) return;
    const month = S.month;
    const seq = _mutSeq;
    const dash = S.page === 'dash';
    const accept = () =>
      session === sessionVersion() && S.month === month && _mutSeq === seq && !isMutating() &&
      (S.page === 'dash') === dash;
    try {
      await refreshBootstrap(month, true, {
        accept,
        silent: true,
        dashboardOnly: dash,
      });
      if (accept() && S.user && !S.modal) draw();
    } catch {
      // Live sync will reconcile again after a transient read failure.
    }
  }, 80);
}
