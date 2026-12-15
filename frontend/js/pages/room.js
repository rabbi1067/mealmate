// Room page shell + overview (admin table / member own view).
import { av, ic, ico } from '../components/icons.js';
import { emptyState, kpi } from '../components/layout.js';
import { fm } from '../core/format.js';
import { esc } from '../core/utils.js';
import { balStatus } from '../domain/calc.js';
import { RTI, ramt, rcalc, rname } from '../domain/room.js';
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
    bs = balStatus(r.due, r.tot, r.paid);
  return `<div class="mu sm" style="margin:-4px 0 18px">ⓘ ${t('rnote')} · ${t('rview')}</div><div class="kg">${kpi('g', t('rmytot'), fm(r.tot), 'room')}${kpi('l', t('mypaid'), fm(r.paid), 'cart')}${kpi('n', t('mybal'), fm(Math.abs(r.due)), 'users', t(bs.kind))}</div>
<div class="card"><div class="ch2"><h3>${t('rbills')}</h3></div><div class="rbl">${mine.map((x) => `<div class="rbc"><span class="rbi">${ic(RTI[x.type])}</span><div class="gr"><div>${esc(rname(x))}</div>${x.note ? `<div class="mu sm">${esc(x.note)}</div>` : ''}</div><b class="rba2">${fm(r.sh[x.id])}</b></div>`).join('') || `<div class="es">${t('rnone2')}</div>`}<div class="rbc rbt"><div class="gr"><b>${t('tot')}</b></div><b class="rba2">${fm(r.tot)}</b></div></div></div>`;
}

export function roomOv() {
  const m = S.month,
    R = rcalc(m),
    cols = R.items,
    adm = isAdm();
  const hd = (x) => `<th>${esc(rname(x))}</th>`;
  const head = `<th style="text-align:left">${t('name')}</th>${cols.map(hd).join('')}<th>${t('tot')}</th><th>${t('paid')}</th><th>${t('due')}</th>${adm ? `<th class="r-act-th">${t('actions')}</th>` : ''}`;
  const rowAct = (r) => {
    if (!adm) return '';
    const billBtns =
      cols.length === 1
        ? `${ico('rbedit', cols[0].id, t('edit'), '✎')}${ico('rbdel', cols[0].id, t('delete'), '✕')}`
        : ico('rmanage', 0, t('rmanage'), '✎');
    return `<td class="r-act-td"><div class="r-act">${billBtns}</div></td>`;
  };
  const body =
    R.rows
      .map(
        (r) =>
          `<tr><td style="text-align:left"><div class="rbn">${av(r.u)}<span>${esc(r.u.n)}</span></div></td>${cols.map((x) => `<td>${r.sh[x.id] ? fm(r.sh[x.id]) : '<span class="mu">—</span>'}</td>`).join('')}<td><b>${fm(r.tot)}</b></td><td><a class="lk" data-a="rpaid" data-u="${r.u.id}">${fm(r.paid)}</a></td><td class="${r.due > 0.5 ? 'pw' : 'ok2'}">${fm(r.due)}</td>${rowAct(r)}</tr>`,
      )
      .join('') || `<tr><td colspan="${cols.length + (adm ? 5 : 4)}" class="es">${t('rnobill')}</td></tr>`;
  const cards = R.rows
    .map((r) => {
      const bs = balStatus(r.due, r.tot, r.paid);
      return `<div class="card"><div class="bh">${av(r.u)}<div class="gr"><b class="serif" style="font-size:18px">${esc(r.u.n)}</b><div class="mu sm">${t('tot')} ${fm(r.tot)}</div></div><span class="ch ${bs.cls}">${bs.amt ? t(bs.kind) + ' ' + fm(bs.amt) : t(bs.kind)}</span></div><div class="kv" style="margin-top:12px">${cols
        .filter((x) => r.sh[x.id] > 0)
        .map((x) => `<div><span>${esc(rname(x))}</span><b>${fm(r.sh[x.id])}</b></div>`)
        .join(
          '',
        )}<div><span>${t('paid')}</span><b><a class="lk" data-a="rpaid" data-u="${r.u.id}">${fm(r.paid)}</a></b></div></div></div>`;
    })
    .join('');
  if (!cols.length)
    return `<div class="kg">${kpi('g', t('rtot'), fm(R.total), 'room')}${kpi('l', t('rcoll'), fm(R.paid), 'cart')}${kpi('n', t('rout'), fm(R.out), 'chart')}</div>${emptyState('room', t('esRoomT'), t('esRoomM'), adm ? `<button class="btn" data-a="rbadd" data-k="rent">+ ${t('radd')}</button>` : '')}`;
  const billChips =
    adm && cols.length
      ? `<div class="r-bills-bar">${cols
          .map(
            (x) =>
              `<div class="r-bill-chip"><span class="rbi">${ic(RTI[x.type])}</span><span class="r-bill-name">${esc(rname(x))}</span><b class="r-bill-amt">${fm(ramt(x))}</b><span class="thi">${ico('rbedit', x.id, t('edit'), '✎')}${ico('rbdel', x.id, t('delete'), '✕')}</span></div>`,
          )
          .join('')}</div>`
      : '';
  return `<div class="mu sm" style="margin:-4px 0 18px">ⓘ ${t('rnote')}</div><div class="kg">${kpi('g', t('rtot'), fm(R.total), 'room')}${kpi('l', t('rcoll'), fm(R.paid), 'cart')}${kpi('n', t('rout'), fm(R.out), 'chart')}</div>
<div class="card"><div class="ch2"><h3>${t('rshares')}</h3>${adm && cols.length ? `<button class="btn g s rmb" data-a="rmanage">${t('rmanage')}</button>` : ''}</div>${billChips}<div class="rdt tw"><table class="rtb"><thead><tr>${head}</tr></thead><tbody>${body}</tbody></table></div><div class="rmc">${cards || `<div class="es">${t('rnobill')}</div>`}</div></div>`;
}
