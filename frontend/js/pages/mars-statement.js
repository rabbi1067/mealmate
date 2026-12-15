import { exportDoc } from '../components/export-doc.js';
import { paperLogo } from '../components/logo.js';
import { fmtD, fx, mf, mfull } from '../core/format.js';
import { esc } from '../core/utils.js';
import { marsBalances, marsCalc, marsLines } from '../domain/mars.js';
import { t } from '../i18n/i18n.js';
import { S, cu, isAdm } from '../state/store.js';

export function marsSelection(report) {
  const me = cu();
  if (me.r === 'member') return report.rows.find((row) => row.u.id === me.id);
  return report.rows.find((row) => String(row.u.id) === String(S.msv)) ?? null;
}

function amountRows(lines) {
  return lines.map(([label, value]) => `<tr><th scope="row">${esc(label)}</th><td>${fx(value)}</td></tr>`).join('');
}

export function marsInner(report, row, month) {
  if (row === undefined || (!row && !report.rows.length)) return `<p>${t('noentries')}</p>`;
  const table = `<table class="pt mars-table"><tbody>${amountRows(marsLines(report, row))}</tbody>
    <tfoot>${amountRows(marsBalances(report, row))}</tfoot></table>`;
  const members = row ? '' : `<h4>${t('mem')}</h4><table class="pt mars-table">
    <thead><tr><th scope="col">${t('name')}</th><th scope="col">${t('final')}</th></tr></thead>
    <tbody>${report.rows.map((member) => {
      const [[label, amount]] = marsBalances(report, member);
      return `<tr><th scope="row">${esc(member.u.n)}
        <span class="mars-member-details">${t('marsRoomTotal')} ${fx(member.room?.tot ?? 0)} ·
        ${t('mealCharge')} ${fx(member.meal?.mc ?? 0)} ·
        ${t('receiptBazarPaid')} ${fx(member.meal?.sp ?? 0)}</span></th>
        <td>${label}<br>${fx(amount)}</td></tr>`;
    }).join('')}</tbody></table>`;
  return `<div class="ph receipt-header"><div>${paperLogo()}<div class="pm">${t('marsTitle')}</div></div>
    <div style="text-align:right"><b>${esc(row ? row.u.n : t('allm'))}</b><div class="pm">${mfull(month)}</div></div></div>
    <div class="pk"><div><small>${t('ml')}</small><b>${mf(row ? row.meal?.tm ?? 0 : report.meal.T)}</b></div>
    <div><small>${t('rate')}</small><b>${fx(report.meal.rate)}</b></div></div>
    <h4>${t('marsBreakdown')}</h4>${table}${members}<p class="pm">${t('gen')} ${fmtD(Date.now())}</p>`;
}

export function marsV() {
  const report = marsCalc(S.month);
  const row = marsSelection(report);
  const selector = isAdm() ? `<label class="mars-select">${t('stfor')}<select data-a="msvs">
    ${[['all', t('allm')], ...report.rows.map((member) => [member.u.id, member.u.n])]
      .map(([id, name]) => `<option value="${id}" ${(row?.u.id ?? 'all') === id ? 'selected' : ''}>${esc(name)}</option>`).join('')}
    </select></label>` : '';
  const actions = row === undefined || !report.rows.length ? '' : `<div class="sa">
    <button class="btn" data-a="marspdf">⬇ PDF</button><button class="btn g" data-a="marspng">⬇ PNG</button>
    ${isAdm() ? `<button class="btn g mars-mail" data-a="mailmars">✉ ${t(row ? 'sendm' : 'sendall')}</button>` : ''}</div>`;
  return `<div class="stl"><div class="paper">${marsInner(report, row, S.month)}</div>
    <div class="card stp"><h3>${t('marsTitle')}</h3><p class="mu sm">${mfull(S.month)}</p>${selector}${actions}</div></div>`;
}

export function dlMars(kind) {
  const report = marsCalc(S.month);
  const row = marsSelection(report);
  if (row === undefined || !report.rows.length) return;
  const id = row ? row.u.id : 'All';
  const month = S.month;
  return exportDoc(kind, marsInner(report, row, month), `MealMate-Mars-${month}-${id}`,
    'Mars statement export', `${row?.u.n ?? t('allm')} · ${month}`);
}
