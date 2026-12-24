// Users panel: list, add/edit, block, delete, meal-sheet toggle.
// Meal-sheet toggle default OFF for every new user.
import { apiMutate, rollbackEntry } from '../api/bootstrap.js';
import { invalidatePhoto, putPhoto } from '../api/photo-cache.js';
import { av, ic } from '../components/icons.js';
import { pagerH, srch } from '../components/layout.js';
import { ask } from '../components/modal.js';
import { profPre } from '../components/profile.js';
import { toast } from '../components/toast.js';
import { CUR } from '../core/calendar.js';
import { pwOk } from '../core/password.js';
import { draw } from '../core/render.js';
import { esc } from '../core/utils.js';
import { log, rl } from '../domain/activity.js';
import { checkP } from '../domain/user-validation.js';
import { bn, t } from '../i18n/i18n.js';
import { S, U, cu, hasData, ids, isAdm, live, uf } from '../state/store.js';

export function openUser(id) {
  const me = cu(),
    sup = me.r === 'super',
    mgr = me.r === 'manager',
    u = id ? uf(id) : {},
    self = id === me.id;
  if (!sup && !self && !(mgr && id && u.r === 'member')) return toast(t('perm'));
  S.modal = {
    uid: id || 0,
    pre: self || (id && (sup || (mgr && u.r === 'member'))) ? () => profPre(u) : null,
    title: id ? (self ? t('profile') : t('edit')) : t('adduser').slice(2),
    wide: true,
    grid: true,
    alt: null,
    f: [
      { k: 'n', l: t('name'), v: u.n || '' },
      { k: 'ph', l: t('phone'), v: u.ph || '' },
      { k: 'e', l: t('email') + (sup ? '' : ' 🔒'), t: 'email', v: u.e || '', ro: !sup, full: 1 },
      { k: 'ad', l: t('addr'), v: u.ad || '', full: 1 },
      ...(sup && !self
        ? [
            {
              k: 'r',
              l: t('role'),
              t: 'select',
              v: u.r || 'member',
              o: ['super', 'manager', 'member'].map((r) => [r, t(r)]),
            },
          ]
        : []),
      ...(!id ? [{ k: 'pw', l: t('pass'), t: 'password', v: '', eye: 1, full: 1 }] : []),
    ],
    fn: (v) => {
      v.n = v.n.trim();
      v.e = v.e.trim().toLowerCase();
      v.ph = v.ph.trim();
      v.ad = v.ad.trim();
      const er = checkP(v, id, sup);
      if (er) return er;
      if (!id && !pwOk(v.pw || '')) return t('passbad');
      if (!rl()) return t('rl');
      const prevUser = id ? { ...u } : undefined;
      let created;
      // Capture the picker override before the modal closes (mok clears S.modal).
      const picEdited = !!id && S.modal.pic !== undefined;
      const newPic = picEdited ? S.modal.pic : undefined;
      if (picEdited) {
        const had = !!(u.pic || u.hp);
        log(
          newPic ? 'Profile photo update' : 'Profile photo remove',
          u.n,
          null,
          had ? 'Photo: set' : 'Photo: none',
          newPic ? 'Photo: set' : 'Photo: removed',
        );
        u.pic = newPic;
        u.hp = !!newPic;
      }
      if (!id) {
        created = {
          id: ++ids.uid,
          n: v.n,
          e: v.e,
          ph: v.ph,
          ad: v.ad,
          r: v.r,
          s: 'active',
          pw: v.pw,
          ms: false,
        };
        U.push(created);
        log('User add', v.n, null, '—', `${v.e} · ${v.ph} · ${v.r}`);
      } else {
        const bf2 = [],
          af2 = [];
        (sup ? ['n', 'e', 'ph', 'ad', ...(self ? [] : ['r'])] : ['n', 'ph', 'ad']).forEach((k) => {
          if (v[k] !== (u[k] || '')) {
            bf2.push(`${k}: ${u[k] || '—'}`);
            af2.push(`${k}: ${v[k] || '—'}`);
            u[k] = v[k];
          }
        });
        log('User edit', u.n, null, bf2.join(' · ') || '—', af2.join(' · ') || 'no change');
      }
      const optimistic = id ? { ...u } : undefined;
      apiMutate(id ? '/api/users/' + id : '/api/users', {
        method: id ? 'PUT' : 'POST',
        created,
        rollback: () => rollbackEntry(U, id ? u : created, prevUser, optimistic),
        body: Object.assign(
          { name: v.n, phone: v.ph, address: v.ad },
          sup || !id ? { email: v.e } : {},
          sup && !self ? { role: v.r } : {},
          !id ? { mealSheetEnabled: false, password: v.pw } : {},
          picEdited ? { pic: newPic } : {},
        ),
        onSuccess: (res) => {
          // Seed the lazy photo cache under the server's new photoVersion so the
          // reconcile render shows the uploaded photo without another fetch.
          const su = res && res.user;
          if (!picEdited || !su || su.id == null) return;
          if (newPic) putPhoto(su.id, su.photoVersion, newPic);
          else invalidatePhoto(su.id);
        },
      });
      toast(t('saved'));
    },
  };
  draw();
}

export function blockUser(id) {
  const me = cu(),
    u = uf(id);
  if (!me || !u) return;
  if (me.r !== 'super' && !(me.r === 'manager' && u.r === 'member')) return toast(t('perm'));
  const b = u.s === 'blocked';
  if (id === S.user) return toast(t('cantself'));
  ask(
    t(b ? 'unblock' : 'block'),
    t(b ? 'unblockc' : 'blockc').replace('{n}', u.n),
    () => {
      const prev = u.s,
        next = b ? 'active' : 'blocked';
      u.s = next;
      apiMutate('/api/users/' + id + '/' + (b ? 'unblock' : 'block'), {
        method: 'POST',
        body: {},
        rollback: () => {
          if (u.s === next) u.s = prev;
        },
      });
      log(
        `User ${b ? 'unblock' : 'block'}`,
        u.n,
        null,
        `Status: ${b ? 'blocked' : 'active'}`,
        `Status: ${b ? 'active' : 'blocked'}`,
      );
      toast(t('saved'));
    },
    t(b ? 'unblock' : 'block'),
    !b,
  );
}

export function toggleMealSheet(id) {
  if (!isAdm()) return toast(t('perm'));
  const x = uf(id);
  if (!x) return;
  if (!rl()) return toast(t('rl'));
  const o = x.ms === true;
  const next = !o;
  x.ms = next;
  log(
    'Meal sheet ' + (x.ms ? 'on' : 'off'),
    x.n,
    null,
    'Meal sheet: ' + (o ? 'ON' : 'OFF'),
    'Meal sheet: ' + (x.ms ? 'ON' : 'OFF'),
  );
  apiMutate('/api/users/' + id + '/meal-sheet', {
    method: 'PUT',
    body: { enabled: next },
    rollback: () => {
      if (x.ms === next) x.ms = o;
    },
  });
  toast(t('saved'));
  draw();
}

export function usersV() {
  const L = live(),
    n = (s) => bn(L.filter((u) => u.s === s).length),
    tags = [
      ['all', 'allUsers', L.length],
      ['super', 'superAdmins', L.filter((u) => u.r === 'super').length],
      ['manager', 'admins', L.filter((u) => u.r === 'manager').length],
      ['member', 'membersTag', L.filter((u) => u.r === 'member').length],
      ['pending', 'pendingUsers', L.filter((u) => u.s === 'pending').length],
      ['blocked', 'blockedUsers', L.filter((u) => u.s === 'blocked').length],
    ];
  return `<div class="tb2">${srch()}<span class="mu sm" style="align-self:center">${t('tot')} ${bn(L.length)} · ${t('active')} ${n('active')} · ${t('pending')} ${n('pending')} · ${t('blocked')} ${n('blocked')}</span><span style="flex:1"></span>${cu().r === 'super' ? `<button class="btn" data-a="uadd">${t('adduser')}</button>` : ''}</div><div class="chips">${tags.map(([k, lb, c]) => `<button type="button" class="fc chip ${S.uf === k ? 'on' : ''}" data-a="uf" data-v="${k}">${t(lb)} <span class="cnt">${bn(c)}</span></button>`).join('')}</div><div id="lv">${usersList()}</div>`;
}

export function delUser(id) {
  const me = cu(),
    u = uf(id);
  if (!me || !u) return;
  if (me.r !== 'super' && !(me.r === 'manager' && u.r === 'member')) return toast(t('perm'));
  if (id === S.user) return toast(t('cantself'));
  if (u.s !== 'pending' && hasData(CUR, id)) return toast(t('cantdel'));
  const pend = u.s === 'pending';
  S.modal = {
    title: t(pend ? 'reject' : 'delete'),
    msg: t('delu').replace('{n}', u.n),
    danger: 1,
    gate: 1,
    ok: t(pend ? 'reject' : 'delete'),
    focus: 'c',
    f: [{ k: 'c', l: t('typedel'), v: '', gate: 1 }],
    fn: (v) => {
      if (!['delete', 'ডিলিট'].includes((v.c || '').trim().toLowerCase()))
        return t('typedel');
      if (!rl()) return t('rl');
      u.del = true;
      apiMutate('/api/users/' + id, {
        method: 'DELETE',
        rollback: () => {
          u.del = false;
        },
      });
      log(pend ? 'User reject' : 'User delete', u.n, null, `Status: ${u.s}`, 'Deleted');
      toast(t('saved'));
    },
  };
  draw();
}

export function usersList() {
  const q = (S.q.users || '').toLowerCase(),
    me = cu(),
    sup = me.r === 'super',
    mgr = me.r === 'manager',
    adm = isAdm(),
    canAct = (u) => u.id !== me.id && (sup || (mgr && u.r === 'member')),
    matchTag = (u) =>
      S.uf === 'all' ||
      (S.uf === 'super' || S.uf === 'manager' || S.uf === 'member'
        ? u.r === S.uf
        : u.s === S.uf),
    L = live()
      .filter(
        (u) =>
          matchTag(u) &&
          (!q || `${u.n} ${u.e} ${u.ph} ${u.ad} ${t(u.r)} ${t(u.s)}`.toLowerCase().includes(q)),
      )
      .sort((a, b) => (b.id || 0) - (a.id || 0));
  const pages = Math.max(1, Math.ceil(L.length / S.ups));
  if (S.up > pages) S.up = pages;
  const cur = Math.max(1, S.up),
    slice = L.slice((cur - 1) * S.ups, cur * S.ups);
  const msTog = (u) =>
    adm
      ? `<button type="button" class="sw ${u.ms === true ? 'on' : ''}" data-a="mstog" data-u="${u.id}" role="switch" aria-checked="${u.ms === true}" aria-label="${t('colMeal')} · ${esc(u.n)}"><i></i></button>`
      : '';
  const actBtns = (u) => {
    if (!canAct(u)) return '<span class="mu sm">—</span>';
    if (u.s === 'pending') {
      return `<div class="utbl-act"><button class="btn s" data-a="uappr" data-u="${u.id}">${t('approve')}</button><button class="btn g s" style="color:var(--bd)" data-a="udel" data-u="${u.id}">${t('reject')}</button></div>`;
    }
    return `<div class="utbl-act"><button type="button" class="ib2 act-edit" data-a="uedit" data-u="${u.id}" title="${esc(t('edit'))}" aria-label="${esc(t('edit'))}">${ic('pen')}</button><button type="button" class="ib2 ${u.s === 'blocked' ? 'act-ok' : 'act-warn'}" data-a="ublock" data-u="${u.id}" title="${esc(t(u.s === 'blocked' ? 'unblock' : 'block'))}" aria-label="${esc(t(u.s === 'blocked' ? 'unblock' : 'block'))}">${ic(u.s === 'blocked' ? 'check' : 'ban')}</button><button type="button" class="ib2 act-del" data-a="udel" data-u="${u.id}" title="${esc(t('delete'))}" aria-label="${esc(t('delete'))}">${ic('trash')}</button></div>`;
  };
  const mobCards = slice.map((u) => {
    const contactLine = [u.ph ? `📞 ${esc(u.ph)}` : '', u.ad ? `📍 ${esc(u.ad)}` : ''].filter(Boolean).join(' · ');
    const mAct = !canAct(u)
      ? ''
      : u.s === 'pending'
        ? `<div class="u-foot"><button class="btn s" data-a="uappr" data-u="${u.id}">${t('approve')}</button><button class="btn g s" style="color:var(--bd)" data-a="udel" data-u="${u.id}">${t('reject')}</button></div>`
        : `<div class="u-foot"><button type="button" class="apill edt" data-a="uedit" data-u="${u.id}">${ic('pen')} ${t('edit')}</button><button type="button" class="apill ${u.s === 'blocked' ? 'unb' : 'blk'}" data-a="ublock" data-u="${u.id}">${ic(u.s === 'blocked' ? 'check' : 'ban')} ${t(u.s === 'blocked' ? 'unblock' : 'block')}</button><button type="button" class="apill del" data-a="udel" data-u="${u.id}">${ic('trash')} ${t('delete')}</button></div>`;
    return `<div class="ucard"><div class="u-top"><div class="u-id">${av(u)}<div style="min-width:0"><div class="uname">${esc(u.n)}</div><div class="ubadges"><span class="ch l">${t(u.r)}</span><span class="ch ${u.s === 'active' ? 'ok' : 'w'}">● ${t(u.s)}</span></div></div></div>${adm ? `<div class="sw-wrap"><span class="sw-lbl">${t('colMeal')}</span>${msTog(u)}</div>` : ''}</div><div class="u-meta"><div>✉ <b>${esc(u.e)}</b></div>${contactLine ? `<div>${contactLine}</div>` : ''}</div>${mAct}</div>`;
  }).join('') || `<div class="card es">${t('nodata')}</div>`;
  return `<div class="tw udt"><table class="rt utbl"><thead><tr><th>${t('colUser')}</th><th>${t('colContact')}</th><th>${t('colAddr')}</th><th>${t('colRole')}</th><th>${t('colStatus')}</th>${adm ? `<th>${t('colMeal')}</th>` : ''}<th class="op">${t('colAct')}</th></tr></thead><tbody>${slice.map((u) => `<tr class="lr"><td data-l="${t('colUser')}"><div class="uc">${av(u)}<b>${esc(u.n)}</b></div></td><td data-l="${t('colContact')}"><div class="cv2"><span class="nowrap">${esc(u.e)}</span>${u.ph ? `<div class="mu sm nowrap">${esc(u.ph)}</div>` : ''}</div></td><td data-l="${t('colAddr')}"><span class="utbl-addr" title="${esc(u.ad || '')}">${u.ad ? esc(u.ad) : '<span class="mu">—</span>'}</span></td><td data-l="${t('colRole')}"><span class="ch l">${t(u.r)}</span></td><td data-l="${t('colStatus')}"><span class="ch ${u.s === 'active' ? 'ok' : 'w'}">● ${t(u.s)}</span></td>${adm ? `<td data-l="${t('colMeal')}">${msTog(u)}</td>` : ''}<td data-l="${t('colAct')}" class="op">${actBtns(u)}</td></tr>`).join('') || `<tr><td colspan="${adm ? 7 : 6}" class="es">${t('nodata')}</td></tr>`}</tbody></table></div><div class="umob">${mobCards}</div>${pagerH({ page: cur, total: L.length, size: S.ups, sizes: [10, 20, 50], pAct: 'up', sAct: 'ups' })}`;
}
