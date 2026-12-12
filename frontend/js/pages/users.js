// Users panel: list, add/edit, block, delete, meal-sheet toggle.
// Meal-sheet toggle default OFF for every new user.
import { apiMutate } from '../api/bootstrap.js';
import { av } from '../components/icons.js';
import { srch } from '../components/layout.js';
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
    sup = me.r === 'super';
  if (!sup && id !== me.id) return;
  const u = id ? uf(id) : {},
    self = id === me.id;
  S.modal = {
    pre: self ? profPre : null,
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
      if (self && S.modal.pic !== undefined) {
        const had = !!u.pic;
        log(
          S.modal.pic ? 'Profile photo update' : 'Profile photo remove',
          u.n,
          null,
          had ? 'Photo: set' : 'Photo: none',
          S.modal.pic ? 'Photo: set' : 'Photo: removed',
        );
        u.pic = S.modal.pic;
      }
      if (!id) {
        U.push({
          id: ++ids.uid,
          n: v.n,
          e: v.e,
          ph: v.ph,
          ad: v.ad,
          r: v.r,
          s: 'active',
          pw: v.pw,
          ms: false,
        });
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
      apiMutate(id ? '/api/users/' + id : '/api/users', {
        method: id ? 'PUT' : 'POST',
        body: Object.assign(
          { name: v.n, email: v.e, phone: v.ph, address: v.ad },
          sup && !self ? { role: v.r } : {},
          !id ? { mealSheetEnabled: false, password: v.pw } : {},
          self && S.modal.pic !== undefined ? { pic: S.modal.pic } : {},
        ),
      });
      toast(t('saved'));
    },
  };
  draw();
}

export function blockUser(id) {
  if (!cu() || cu().r !== 'super') return toast(t('perm'));
  const u = uf(id);
  if (!u) return;
  const b = u.s === 'blocked';
  if (id === S.user) return toast(t('cantself'));
  ask(
    t(b ? 'unblock' : 'block'),
    t(b ? 'unblockc' : 'blockc').replace('{n}', u.n),
    () => {
      u.s = b ? 'active' : 'blocked';
      apiMutate('/api/users/' + id + '/' + (b ? 'unblock' : 'block'), { method: 'POST', body: {} });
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
  x.ms = !o;
  log(
    'Meal sheet ' + (x.ms ? 'on' : 'off'),
    x.n,
    null,
    'Meal sheet: ' + (o ? 'ON' : 'OFF'),
    'Meal sheet: ' + (x.ms ? 'ON' : 'OFF'),
  );
  apiMutate('/api/users/' + id + '/meal-sheet', { method: 'PUT', body: { enabled: x.ms } });
  toast(t('saved'));
  draw();
}

export function usersV() {
  const L = live(),
    n = (s) => bn(L.filter((u) => u.s === s).length);
  return `<div class="tb2">${srch()}<span class="mu sm" style="align-self:center">${t('tot')} ${bn(L.length)} · ${t('active')} ${n('active')} · ${t('pending')} ${n('pending')} · ${t('blocked')} ${n('blocked')}</span><span style="flex:1"></span>${cu().r === 'super' ? `<button class="btn" data-a="uadd">${t('adduser')}</button>` : ''}</div><div id="lv">${usersList()}</div>`;
}

export function delUser(id) {
  if (!cu() || cu().r !== 'super') return toast(t('perm'));
  const u = uf(id);
  if (!u) return;
  if (id === S.user) return toast(t('cantself'));
  if (u.s !== 'pending' && hasData(CUR, id)) return toast(t('cantdel'));
  const pend = u.s === 'pending';
  S.modal = {
    title: t(pend ? 'reject' : 'delete'),
    msg: t('delu').replace('{n}', u.n),
    danger: 1,
    gate: !pend,
    ok: t(pend ? 'reject' : 'delete'),
    focus: pend ? '' : 'c',
    f: pend ? [] : [{ k: 'c', l: t('typedel'), v: '', gate: 1 }],
    fn: (v) => {
      if (!pend && !['delete', 'ডিলিট'].includes((v.c || '').trim().toLowerCase()))
        return t('typedel');
      if (!rl()) return t('rl');
      u.del = true;
      apiMutate('/api/users/' + id, { method: 'DELETE' });
      log(pend ? 'User reject' : 'User delete', u.n, null, `Status: ${u.s}`, 'Deleted');
      toast(t('saved'));
    },
  };
  draw();
}

export function usersList() {
  const q = (S.q.users || '').toLowerCase(),
    sup = cu().r === 'super',
    adm = isAdm(),
    L = live().filter(
      (u) => !q || `${u.n} ${u.e} ${u.ph} ${u.ad} ${t(u.r)} ${t(u.s)}`.toLowerCase().includes(q),
    );
  const msTog = (u) =>
    adm
      ? `<span class="hr" style="gap:6px"><span class="mu sm">${S.lang === 'bn' ? 'মিল শিট' : 'Meal sheet'}</span><button type="button" class="sw ${u.ms === true ? 'on' : ''}" data-a="mstog" data-u="${u.id}" role="switch" aria-checked="${u.ms === true}" aria-label="${S.lang === 'bn' ? 'মিল শিট' : 'Meal sheet'} · ${esc(u.n)}"><i></i></button></span>`
      : '';
  return `<div class="card ul" style="padding:0">${L.map((u) => `<div class="ur"><div class="uid">${av(u)}<div class="gr"><b>${esc(u.n)}</b><div class="uch"><span class="ch l">${t(u.r)}</span><span class="ch ${u.s === 'active' ? 'ok' : 'w'}">${t(u.s)}</span></div></div></div><div class="uct"><div>${esc(u.e)}</div><div class="mu sm">${esc(u.ph)} · ${esc(u.ad || '—')}</div></div><div class="uac">${msTog(u)}${!sup ? '' : u.s === 'pending' ? `<button class="btn s" data-a="uappr" data-u="${u.id}">${t('approve')}</button><button class="btn g s" data-a="udel" data-u="${u.id}">${t('reject')}</button>` : `<button class="btn g s" data-a="uedit" data-u="${u.id}">${t('edit')}</button><button class="btn g s" data-a="ublock" data-u="${u.id}">${t(u.s === 'blocked' ? 'unblock' : 'block')}</button><button class="btn g s" style="color:var(--bd)" data-a="udel" data-u="${u.id}">${t('delete')}</button>`}</div></div>`).join('') || `<div class="es">${t('nodata')}</div>`}</div>`;
}
