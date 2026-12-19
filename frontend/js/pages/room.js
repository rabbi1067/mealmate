// Room page shell + overview (admin member list / member own view).
import { av, ic } from '../components/icons.js';
import { emptyState, kpi } from '../components/layout.js';
import { fm } from '../core/format.js';
import { esc } from '../core/utils.js';
import { RTI, rbal, rcalc, rname, ramt } from '../domain/room.js';
import { bn, t } from '../i18n/i18n.js';
import { marsV } from './mars-statement.js';
import { roomSt } from './room-statement.js';
import { S, cu, isAdm, uf } from '../state/store.js';

export const stk = (ids) =>
  `<span class="stk">${ids
    .slice(0, 4)
    .map((id) => av(uf(id), 'sx'))
    .join('')}${ids.length > 4 ? `<span class="sxm">+${bn(ids.length - 4)}</span>` : ''}</span>`;

export function roomV() {
  const admin = isAdm();
  const tab = S.rtab === 'mars' ? 'mars' : S.rtab === 'st' || !admin ? 'st' : 'ov';
  const tabs = [...(admin ? [['ov', 'rovw']] : []), ['st', 'rstmt'], ['mars', 'marsTitle']];
  const add = admin && tab === 'ov';
  return `<div class="tabs seg">${tabs.map(([id, label]) => `<button class="tab ${tab === id ? 'on' : ''}" data-a="rtab" data-v="${id}" aria-pressed="${tab === id}">${t(label)}</button>`).join('')}<span class="spc2"></span>${add ? `<button class="btn s rba" data-a="rbadd" data-k="rent">+ ${t('radd')}</button>` : ''}</div>${add ? `<button class="fab" data-a="rbadd" data-k="rent" aria-label="${t('radd')}">+</button>` : ''}${tab === 'mars' ? marsV() : tab === 'st' ? roomSt() : roomOv()}`;
}

export function roomOvM() {
  const m = S.month,
    R = rcalc(m),
    me = cu(),
    r = R.rows.find((x) => x.u.id === me.id);
  if (!r) return emptyState('room', t('esRoomT'), t('rnone2'));
  const mine = R.items.filter((x) => r.sh[x.id] > 0),
    bal = rbal(r.due, r.tot, r.paid);
  return `<div class="mu sm" style="margin:-4px 0 18px">ⓘ ${t('rnote')} · ${t('rview')}</div><div class="kg">${kpi('g', t('rmytot'), fm(r.tot), 'room')}${kpi('l', t('mypaid'), fm(r.paid), 'cart')}${kpi('n', t('mybal'), fm(Math.abs(r.due)), 'users', bal.text)}</div>
<div class="card"><div class="ch2"><h3>${t('rbills')}</h3></div><div class="rbl">${mine.map((x) => `<div class="rbc"><span class="rbi">${ic(RTI[x.type])}</span><div class="gr"><div>${esc(rname(x))}</div>${x.note ? `<div class="mu sm">${esc(x.note)}</div>` : ''}</div><b class="rba2">${fm(r.sh[x.id])}</b></div>`).join('') || `<div class="es">${t('rnone2')}</div>`}<div class="rbc rbt"><div class="gr"><b>${t('tot')}</b></div><b class="rba2">${fm(r.tot)}</b></div><div class="rbc"><div class="gr"><b>${t('paid')}</b></div><b class="rba2">${fm(r.paid)}</b></div><div class="rbc"><div class="gr"><b>${t('bal')}</b></div><span class="ch ${bal.cls}">${bal.text}</span></div></div></div>`;
}

export function roomOv() {
  const m = S.month,
    R = rcalc(m),
    cols = R.items,
    adm = isAdm(),
    addBtn = adm ? `<button class="btn g s" data-a="rbadd" data-k="rent">+ ${t('radd')}</button>` : '';
  if (!cols.length && !R.rows.length)
    return `<div class="mu sm" style="margin:-4px 0 18px">ⓘ ${t('rnote')}</div><div class="kg">${kpi('g', t('rtot'), fm(R.total), 'room')}${kpi('l', t('rcoll'), fm(R.paid), 'cart')}${kpi('n', t('rout'), fm(R.out), 'chart')}</div>${emptyState('room', t('esRoomT'), t('esRoomM'), addBtn)}`;

  const manage = adm ? `<button class="btn s" data-a="rmanage">${t('rmanage')}</button>` : '';
  const billChips = cols.length
    ? `<div class="r-bills-bar" role="list" aria-label="${esc(t('rbills'))}">${cols
        .map(
          (x) =>
            `<div class="r-bill-chip" role="listitem"><span class="rbi">${ic(RTI[x.type])}</span><span class="r-bill-name" title="${esc(rname(x))}">${esc(rname(x))}</span><b class="r-bill-amt">${fm(ramt(x))}</b></div>`,
        )
        .join('')}</div>`
    : `<div class="r-bills-empty mu sm">${t('rnobill')}</div>`;
  const rows = R.rows
    .map((r) => {
      const bal = rbal(r.due, r.tot, r.paid),
        shares =
          cols
            .filter((x) => r.sh[x.id] > 0)
            .map(
              (x) =>
                `<span class="r-share"><span class="r-share-i">${ic(RTI[x.type])}</span><span class="r-share-n">${esc(rname(x))}</span><b>${fm(r.sh[x.id])}</b></span>`,
            )
            .join('') || `<span class="mu sm">${t('rnoshare')}</span>`;
      return `<div class="r-mem" role="listitem">
<div class="r-mem-id">${av(r.u)}<div class="gr"><b>${esc(r.u.n)}</b></div></div>
<div class="r-mem-shares">${shares}</div>
<div class="r-mem-nums">
<div class="r-mem-stat"><small>${t('tot')}</small><b>${fm(r.tot)}</b></div>
<div class="r-mem-stat"><small>${t('paid')}</small><b>${adm ? `<a class="lk" data-a="rpaid" data-u="${r.u.id}" title="${esc(t('setpaid'))}">${fm(r.paid)}</a>` : fm(r.paid)}</b></div>
<div class="r-mem-stat"><small>${t('bal')}</small><span class="ch ${bal.cls}">${bal.text}</span></div>
</div>
</div>`;
    })
    .join('');
  const head = `<div class="r-mem r-mem-head" aria-hidden="true"><div>${t('name')}</div><div>${t('rshares')}</div><div class="r-mem-nums"><div>${t('tot')}</div><div>${t('paid')}</div><div>${t('bal')}</div></div></div>`;
  const billCount = t('rbcount').replace('{n}', bn(cols.length));
  return `<div class="mu sm" style="margin:-4px 0 18px">ⓘ ${t('rnote')}</div><div class="kg">${kpi('g', t('rtot'), fm(R.total), 'room')}${kpi('l', t('rcoll'), fm(R.paid), 'cart')}${kpi('n', t('rout'), fm(R.out), 'chart')}</div>
<div class="card r-ov-card"><div class="ch2 r-ov-head"><div class="gr"><h3>${t('rshares')}</h3><div class="mu sm">${billCount} · ${bn(R.rows.length)} ${t('members')}</div></div>${adm ? `<div class="r-ov-actions">${manage}${addBtn}</div>` : ''}</div>${billChips}<div class="r-members" role="list" aria-label="${esc(t('rshares'))}">${head}${rows}</div></div>`;
}
