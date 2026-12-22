import { showPreviousReasons } from '../components/modal.js';
// Meal Sheet page: grid/calendar, day editor, range fill.
import { apiMutate, holdWrite, patchMealCache, releaseWrite, syncIfChanged } from '../api/bootstrap.js';
import { apiFetch, sessionVersion } from '../api/client.js';
import { av } from '../components/icons.js';
import { emptyState, kpi, srch } from '../components/layout.js';
import { toast } from '../components/toast.js';
import { CUR, RET_MIN, TODAY, YEARS, shiftDate } from '../core/calendar.js';
import { fd, fdl, fx, mf, mfull } from '../core/format.js';
import { draw } from '../core/render.js';
import { dim, esc, g } from '../core/utils.js';
import { log, rl } from '../domain/activity.js';
import { balStatus, calc } from '../domain/calc.js';
import { lockBanner, locked, needR } from '../domain/month-state.js';
import { notify } from '../domain/notifications.js';
import { bn, t } from '../i18n/i18n.js';
import { MEALS, S, cu, isAdm, roster } from '../state/store.js';

export function mealsV() {
  if (!roster(S.month).length)
    return (
      lockBanner(S.month) +
      emptyState(
        'users',
        t('esMealT'),
        isAdm() ? t('esMealM') : t('esMealMember'),
        isAdm()
          ? `<button class="btn" data-a="nav" data-p="users">${t('esOpenUsers')}</button>`
          : '',
      )
    );
  return `${lockBanner(S.month)}<div class="tb2">${srch()}${locked(S.month) ? '' : `<button class="btn" data-a="fillm">+ ${t('addmeals')}</button>`}<span class="mu sm ms-hint" style="align-self:center">${t('mealhint')}</span><span class="lgd"><i></i>${t('owlg')}</span></div><div id="lv">${mealsList()}</div>`;
}

export function refreshMeals() {
  const o = document.querySelector('.ms'),
    l = o ? o.scrollLeft : 0,
    tp = o ? o.scrollTop : 0;
  g('lv').innerHTML = mealsList();
  const n = document.querySelector('.ms');
  if (n) {
    n.scrollLeft = l;
    n.scrollTop = tp;
  }
}

export function openDay(d, fu, value) {
  const m = S.month,
    c = calc(m);
  if (locked(m)) return toast(t('closedmsg'));
  S.modal = {
    dm: 1,
    reasonHistory: isAdm(),
    title: fdl(m, d + 1),
    msg: t('mealpop'),
    focus: fu ? 'u' + fu : '',
    grid: true,
    wide: true,
    qf: true,
    f: c.rows.map((r) => ({ k: 'u' + r.u.id, l: r.u.n, t: 'number', v: r.u.id === fu && value !== undefined ? value : r.ml[d] || 0, s: '.25' })),
    fn: (v) => {
      const ch = [];
      for (const r of c.rows) {
        const old = r.ml[d] || 0,
          s = v['u' + r.u.id],
          x = parseFloat(s);
        if (s === '' || isNaN(x) || x < 0 || x > 5 || (x * 4) % 1) return t('badmeal');
        if (x !== old) ch.push([r.u, old, x]);
      }
      if (!ch.length) return;
      if (!rl()) return t('rl');
      const o = (MEALS[m] = MEALS[m] || {});
      ch.forEach(([u, old, x]) => {
        const a = (o[u.id] = o[u.id] || []);
        while (a.length <= d) a.push(0);
        a[d] = x;
        patchMealCache(m, u.id, d, x);
        log('Meal edit', `${u.n} · ${fd(m, d + 1)}`, null, `Meals: ${old}`, `Meals: ${x}`);
        if (u.id !== S.user)
          notify(
            u.id,
            'info',
            'nMeal',
            'nMealM',
            { d: [m, d + 1], b: old, a: x, w: cu().n },
            'meals',
            m,
          );
      });
      apiMutate('/api/meals/day', {
        method: 'PUT',
        rollback: () => ch.forEach(([u, previous, x]) => {
          if (o[u.id]?.[d] !== x) return;
          o[u.id][d] = previous;
          patchMealCache(m, u.id, d, previous);
        }),
        body: {
          month: m,
          day: d + 1,
          entries: ch.map(([u, , value]) => ({ userId: u.id, value })),
        },
      });
      toast(t('saved'));
    },
  };
  draw();
  if (isAdm()) showPreviousReasons(async () => {
    const { reasons } = await apiFetch(`/api/meals/reasons?month=${encodeURIComponent(m)}&day=${d + 1}`);
    return c.rows.filter((row) => reasons[row.u.id])
      .map((row) => [`${t('previousReason')} · ${row.u.n}`, reasons[row.u.id]]);
  });
}

const _msSteps = [0, 0.5, 1, 1.25, 1.5, 2, 2.25, 2.5, 3, 4, 5];
/* Per-cell latest-value-wins queue: rapid +/- clicks update the sheet at
   once and send one PUT per cell at a time, coalescing queued intermediates. */
const _mealWrites = new Map();
export const shiftMsDate = shiftDate;

export const curMsDay = (m, D) =>
  S.msd >= 1 && S.msd <= D ? S.msd : m === CUR ? TODAY : 1;

export function curMsWin(m, D, day) {
  if (D <= 7) return 1;
  return Math.max(1, Math.min(D - 6, day - 3));
}

export function msTitleHtml(m, day) {
  return `<b>${fdl(m, day)}</b>${m === CUR ? `<button type="button" class="daytoday" data-a="mstoday">${t('todayTag')}</button>` : ''}`;
}

export function msPillsHtml(m, day) {
  const B = S.lang === 'bn',
    wd = B
      ? ['শনি', 'রবি', 'সোম', 'মঙ্গল', 'বুধ', 'বৃহ', 'শুক্র']
      : ['Sat', 'Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri'];
  return [-3, -2, -1, 0, 1, 2, 3]
    .map((off) => {
      const p = shiftDate(m, day, off),
        ok = p.ym >= RET_MIN && p.ym <= CUR;
      return `<button type="button" class="dpill ${off === 0 ? 'on' : ''}" data-a="msday" data-ym="${p.ym}" data-d="${p.day}" aria-label="${fdl(p.ym, p.day)}" aria-pressed="${off === 0}" ${ok ? '' : 'disabled'}><small>${wd[p.wd]}</small><b>${bn(p.day)}</b></button>`;
    })
    .join('');
}

export function msDayBodyHtml(m, day, c, rows, lkd) {
  const dIdx = day - 1,
    chip = (r) => {
      const bs = balStatus(r.due, r.mc, r.paid);
      const label = t(bs.kind === 'owes' ? 'due' : bs.kind);
      return `<span class="ch ${bs.cls}">${bs.amt ? label + ' ' + fx(bs.amt, 0) : label}</span>`;
    };
  return `<div class="sumstrip"><div class="sbox"><small>${t('dayMeals')}</small><b>${mf(c.pd[dIdx] || 0)}</b></div><div class="sbox"><small>${t('monthTot')}</small><b>${mf(c.T)}</b></div><div class="sbox"><small>${t('rate')}</small><b>${fx(c.rate)}</b></div></div>
<div class="mlist">${rows.map((r) => {
    const dv = r.ml[dIdx] || 0;
    return `<div class="mrow"><div class="mleft" data-a="cell" data-u="${r.u.id}" data-d="${dIdx}">${av(r.u)}<div style="min-width:0"><div class="mname">${esc(r.u.n)}</div><div class="mmeta"><span>${t('ml')}: <b>${mf(r.tm)}</b></span>${chip(r)}</div></div></div>${!lkd ? `<div class="step"><button type="button" class="sbtn" data-a="mstep" data-u="${r.u.id}" data-dir="-1">−</button><span class="sval">${mf(dv)}</span><button type="button" class="sbtn plus" data-a="mstep" data-u="${r.u.id}" data-dir="1">+</button></div>` : `<span class="sval">${mf(dv)}</span>`}</div>`;
  }).join('') || `<div class="es">${t('nodata')}</div>`}</div>`;
}

let _lastSaveToast = 0;
function maybeMealSync() {
  if (_mealWrites.size || !S.user) return;
  const m = S.month;
  syncIfChanged(m).then((changed) => {
    if (changed && S.user && S.page === 'meals' && S.month === m && !S.modal) draw();
  });
}
function queueMealWrite(m, uid, day, d, old, value) {
  const key = `${m}:${day}:${uid}`;
  const session = sessionVersion();
  let st = _mealWrites.get(key);
  if (!st || st.session !== session) {
    st = { m, uid, day, d, confirmed: old, latest: value, pending: undefined, busy: false, session };
    _mealWrites.set(key, st);
  }
  st.latest = value;
  st.pending = value;
  if (!st.busy) void flushMealWrite(key, st);
}
async function flushMealWrite(key, st) {
  st.busy = true;
  holdWrite();
  try {
    while (st.pending !== undefined) {
      const value = st.pending;
      st.pending = undefined;
      try {
        await apiFetch('/api/meals/day', {
          method: 'PUT',
          body: { month: st.m, day: st.day, entries: [{ userId: st.uid, value }] },
        });
      } catch (e) {
        if (st.session === sessionVersion()) {
          const cur = MEALS[st.m]?.[st.uid]?.[st.d];
          /* Roll back only when the cell still shows this queue's optimistic
             value; a newer edit from another editor is never clobbered. */
          if (cur === value || cur === st.latest) {
            const arr = MEALS[st.m]?.[st.uid];
            if (arr) arr[st.d] = st.confirmed;
            patchMealCache(st.m, st.uid, st.d, st.confirmed);
            const lv = g('lv');
            if (lv && S.page === 'meals' && S.month === st.m) lv.innerHTML = mealsList();
          }
          toast(e.message || 'Error', 'err', true);
        }
        break;
      }
      if (st.session !== sessionVersion()) break;
      st.confirmed = value;
      if (MEALS[st.m]?.[st.uid]?.[st.d] === value) patchMealCache(st.m, st.uid, st.d, value);
    }
  } finally {
    releaseWrite();
  }
  _mealWrites.delete(key);
  maybeMealSync();
}
export function stepMeal(uid, dir) {
  const m = S.month,
    c = calc(m);
  if (locked(m)) return toast(t('closedmsg'));
  const day = curMsDay(m, c.D),
    d = day - 1,
    o = (MEALS[m] = MEALS[m] || {}),
    a = (o[uid] = o[uid] || []);
  while (a.length <= d) a.push(0);
  const old = a[d] || 0,
    idx = _msSteps.indexOf(old);
  let next = old;
  if (dir > 0)
    next = idx >= 0 && idx < _msSteps.length - 1 ? _msSteps[idx + 1] : Math.min(5, +(old + 0.5).toFixed(2));
  else
    next = idx > 0 ? _msSteps[idx - 1] : Math.max(0, +(old - 0.5).toFixed(2));
  if (next === old) return;
  if (needR(m)) return openDay(d, uid, next);
  a[d] = next;
  patchMealCache(m, uid, d, next);
  const lv = g('lv');
  if (lv) lv.innerHTML = mealsList();
  const now = Date.now();
  if (now - _lastSaveToast > 1500) {
    _lastSaveToast = now;
    toast(t('saved'), 'ok', true);
  }
  queueMealWrite(m, uid, day, d, old, next);
}

export function mealsList() {
  const c = calc(S.month),
    m = S.month,
    isC = m === CUR,
    D = c.D,
    q = (S.q.meals || '').toLowerCase(),
    days = [...Array(D).keys()],
    rows = c.rows.filter((r) => r.u.n.toLowerCase().includes(q)),
    me = cu(),
    lkd = locked(m),
    adm = isAdm() && !lkd,
    B = S.lang === 'bn',
    wd = B
      ? ['শনি', 'রবি', 'সোম', 'মঙ্গল', 'বুধ', 'বৃহ', 'শুক্র']
      : ['Sat', 'Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri'],
    off = (new Date(+m.slice(0, 4), +m.slice(5) - 1, 1).getDay() + 1) % 7;
  const chip = (r) => {
    const bs = balStatus(r.due, r.mc, r.paid);
    const label = t(bs.kind === 'owes' ? 'due' : bs.kind);
    return `<span class="ch ${bs.cls}">${bs.amt ? label + ' ' + fx(bs.amt, 0) : label}</span>`;
  };
  const th = days
    .map(
      (d) =>
        `<th class="hc ${isC && d + 1 === TODAY ? 't' : ''}" data-a="dayh" data-d="${d}" title="${fdl(m, d + 1)}">${bn(d + 1)}</th>`,
    )
    .join('');
  const body =
    rows
      .map(
        (r) =>
          `<tr class="${r.due > 0.5 ? 'ow' : ''}"><td><div class="nm">${esc(r.u.n)}</div>${r.due > 0.5 ? `<div class="ns">${t('due')} ${fx(r.due, 0)}</div>` : ''}</td>${days
            .map((d) => {
              const v = r.ml[d] || 0;
              return `<td class="mc ${v ? '' : 'z'} ${isC && d + 1 === TODAY ? 't' : ''} ${lkd ? 'lk' : ''}" data-a="cell" data-u="${r.u.id}" data-d="${d}">${mf(v)}</td>`;
            })
            .join('')}</tr>`,
      )
      .join('') || `<tr><td colspan="${D + 1}" class="es">${t('nodata')}</td></tr>`;
  const day = curMsDay(m, D),
    prevD = shiftDate(m, day, -1),
    nextD = shiftDate(m, day, 1),
    canPrev = prevD.ym >= RET_MIN && prevD.ym <= CUR,
    canNext = nextD.ym >= RET_MIN && nextD.ym <= CUR;
  const cals = `<div class="daybar" role="region" aria-label="Meal date scrubber"><div class="daynav"><button type="button" class="daybtn" data-a="mswk" data-dir="-1" aria-label="Previous day" ${canPrev ? '' : 'disabled'}>‹</button><div class="daytitle" id="ms-dtitle">${msTitleHtml(m, day)}</div><button type="button" class="daybtn" data-a="mswk" data-dir="1" aria-label="Next day" ${canNext ? '' : 'disabled'}>›</button></div><div class="daystrip" tabindex="0">${msPillsHtml(m, day)}</div></div>
<div id="ms-daybody">${msDayBodyHtml(m, day, c, rows, lkd)}</div>`;
  const boxes = rows
    .map((r) => {
      const pc = r.mc > 0 ? Math.min(100, (r.paid / r.mc) * 100) : r.paid > 0 ? 100 : 0;
      return `<div class="card"><div class="bh">${av(r.u)}<div class="gr"><b class="serif" style="font-size:18px">${esc(r.u.n)}</b>${cu().r === 'super' ? `<div class="mu sm">${t(r.u.r)}</div>` : ''}</div>${!lkd ? `<button class="btn g s" data-a="fill" data-u="${r.u.id}">${t('fill')}</button>` : ''}${chip(r)}</div>
<div class="st"><div><small>${t('paid')}</small>${adm || (!lkd && r.u.id === me.id) ? `<a class="lk" data-a="paid" data-u="${r.u.id}">${fx(r.paid, 0)} <b class="pl">＋</b></a>` : fx(r.paid, 0)}</div><div><small>${t('due')}</small><span class="${r.due > 0 ? 'pw' : 'ok2'}">${fx(r.due)}</span></div><div><small>${t('ml')}</small>${mf(r.tm)}</div><div><small>${t('cost')}</small>${fx(r.mc)}</div></div><div class="pb"><i style="width:${pc}%"></i></div></div>`;
    })
    .join('');
  return `<div class="card msw" style="padding:0;margin-bottom:20px"><div class="tw ms" style="border:0"><table><thead><tr><th>${t('name')}</th>${th}</tr></thead><tbody>${body}</tbody><tfoot><tr><td>${t('pdm')}</td>${c.pd.map((v) => `<td>${mf(v)}</td>`).join('')}</tr></tfoot></table></div></div><div class="mcal">${cals}</div>
<div class="kg">${kpi('g', t('tcost'), fx(c.cost, 0), 'cart')}${kpi('l', t('tmeals'), mf(c.T), 'sheet')}${kpi('p', t('rate'), fx(c.rate), 'chart', t('formula'))}</div><div class="cg">${boxes}</div>`;
}

/* ===== add meals: one person or everyone, any range ===== */
export function openRange(uid0) {
  const m = S.month,
    D = dim(m),
    me = cu(),
    isC = m === CUR;
  if (locked(m)) return toast(t('closedmsg'));
  const mem = roster(m).filter((u) => u.s === 'active'),
    who = uid0 || 'all',
    st = isC ? TODAY : 1;
  S.modal = {
    dm: 1,
    wide: true,
    grid: true,
    title: t('addmeals'),
    msg: mfull(m),
    f: [
      {
        k: 'who',
        l: t('mem'),
        t: 'select',
        v: who,
        o: [['all', t('allm')], ...mem.map((u) => [u.id, u.n])],
        full: 1,
      },
      {
        k: 'c1',
        t: 'chips',
        items: [
          { l: t('wholem'), k: 'a', v: 1, k2: 'b', v2: D },
          { l: t('fromtoday'), k: 'a', v: st, k2: 'b', v2: D },
          { l: t('next7'), k: 'a', v: st, k2: 'b', v2: Math.min(D, st + 6) },
        ],
      },
      { k: 'a', l: `${t('from')} (1–${D})`, t: 'number', v: 1 },
      { k: 'b', l: `${t('to')} (1–${D})`, t: 'number', v: D },
      { k: 'x', l: t('mealsday'), t: 'number', v: '', s: '.25', full: 1 },
      { k: 'c2', t: 'chips', items: [0, 1, 1.25, 2, 2.25].map((v) => ({ l: mf(v), k: 'x', v })) },
    ],
    fn: (v) => {
      const a = +v.a,
        b = +v.b,
        x = parseFloat(v.x);
      if (!Number.isInteger(a) || !Number.isInteger(b) || a < 1 || b > D || a > b)
        return t('baddate');
      if (v.x === '' || isNaN(x) || x < 0 || x > 5 || (x * 4) % 1) return t('badmeal');
      const tg = v.who === 'all' ? mem : mem.filter((u) => String(u.id) === String(v.who));
      if (!tg.length) return t('bad');
      if (!rl()) return t('rl');
      const o = (MEALS[m] = MEALS[m] || {});
      const previous = new Map();
      let ch = 0;
      tg.forEach((u) => {
        const arr = (o[u.id] = o[u.id] || []),
          old = [];
        for (let d = a - 1; d < b; d++) old.push(arr[d] || 0);
        while (arr.length < b) arr.push(0);
        let c1 = 0;
        for (let d = a - 1; d < b; d++) {
          if (arr[d] !== x) c1++;
          arr[d] = x;
          patchMealCache(m, u.id, d, x);
        }
        if (!c1) return;
        previous.set(u.id, old);
        ch++;
        log(
          'Meal fill',
          `${u.n} · ${fd(m, a)} → ${fd(m, b)}`,
          null,
          `Meals: ${old.join(', ')}`,
          `Meals: ${x} each day × ${b - a + 1} days`,
        );
        if (u.id !== me.id)
          notify(u.id, 'info', 'nMeal', 'nFillM', { f: a, e: b, a: x, w: me.n }, 'meals', m);
      });
      if (ch)
        apiMutate('/api/meals/range', {
          method: 'POST',
          rollback: () => previous.forEach((values, uid) => values.forEach((value, index) => {
            const day = a - 1 + index;
            if (o[uid]?.[day] !== x) return;
            o[uid][day] = value;
            patchMealCache(m, uid, day, value);
          })),
          body: {
            month: m,
            fromDay: a,
            toDay: b,
            value: x,
            userIds: tg.map((u) => u.id),
            all: v.who === 'all',
          },
        });
      if (ch) toast(t('saved'));
    },
  };
  draw();
}
