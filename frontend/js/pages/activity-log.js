// Activity Log page: filtered list + CSV export.
import { emptyState, kpi, srch } from '../components/layout.js';
import { toast } from '../components/toast.js';
import { DN } from '../core/calendar.js';
import { esc } from '../core/utils.js';
import { log, showIp, visLog } from '../domain/activity.js';
import { bn, t } from '../i18n/i18n.js';
import { LOG, S, cu } from '../state/store.js';

export const inP = (l) => {
  if (S.lp === 'all') return true;
  const ago = Date.now() - l.t.getTime();
  return S.lp === 't'
    ? l.t.toLocaleDateString('en-CA', { timeZone: 'Asia/Dhaka' }) === DN
    : ago <= (S.lp === '7' ? 7 : 30) * 864e5;
};

export function logRows() {
  const q = (S.q.log || '').toLowerCase();
  return LOG.filter(visLog).filter(
    (l) =>
      inP(l) &&
      (S.lu === 'all' || l.w === S.lu) &&
      (S.la === 'all' || l.m === S.la) &&
      (!q ||
        `${l.w} ${l.a} ${l.tg} ${l.b} ${l.af}${showIp(l) ? ' ' + l.ip + ' ' + l.dev : ''}`
          .toLowerCase()
          .includes(q)),
  );
}

export async function exportLog() {
  if (!cu() || cu().r === 'member') return toast(t('perm'));
  const q = (s) => '"' + String(s == null ? '' : s).replace(/"/g, '""') + '"',
    ip = (l) => (showIp(l) ? l.ip : ''),
    dv = (l) => (showIp(l) ? l.dev : ''),
    rows = [
      [
        'ID',
        'Time (Asia/Dhaka)',
        'User',
        'Role',
        'Module',
        'Action',
        'Target',
        'Before',
        'After',
        'Reason',
        'IP',
        'Device',
      ],
      ...logRows().map((l) => [
        l.id,
        l.t.toLocaleString('en-GB', { timeZone: 'Asia/Dhaka' }),
        l.w,
        l.r,
        l.m,
        l.a,
        l.tg,
        l.b,
        l.af,
        l.rs || '',
        ip(l),
        dv(l),
      ]),
    ];
  try {
    await S.dl.save({
      filename: `MealMate-activity-${DN}.csv`,
      data: new Blob(['\ufeff' + rows.map((r) => r.map(q).join(',')).join('\r\n')], {
        type: 'text/csv',
      }),
    });
    log('Log export', `${rows.length - 1} rows`, null, '—', 'CSV');
    toast(t('pdfok'));
  } catch (e) {
    if (!e || e.code !== 'declined') toast(t('pdfno'));
  }
}

export function logList() {
  const q = (S.q.log || '').toLowerCase(),
    L = LOG.filter(visLog).filter(
      (l) =>
        inP(l) &&
        (S.lu === 'all' || l.w === S.lu) &&
        (S.la === 'all' || l.m === S.la) &&
        (!q ||
          `${l.w} ${l.a} ${l.tg} ${l.b} ${l.af}${showIp(l) ? ' ' + l.ip + ' ' + l.dev : ''}`
            .toLowerCase()
            .includes(q)),
    ),
    dv = (s, c) => (!s || s === '—' ? '—' : `<span class="dv ${c}">${esc(s)}</span>`),
    dd = (l) =>
      l.t.toLocaleDateString('en-GB', {
        timeZone: 'Asia/Dhaka',
        day: '2-digit',
        month: 'short',
        year: 'numeric',
      }),
    tt = (l) =>
      l.t.toLocaleTimeString('en-GB', {
        timeZone: 'Asia/Dhaka',
        hour: 'numeric',
        minute: '2-digit',
        second: '2-digit',
        hour12: true,
      });
  return `<div class="tw"><table class="rt lg lt"><thead><tr><th>${t('lh')}</th><th>${t('lu')}</th><th>${t('la')}</th><th>${t('target')}</th><th>${t('before')}</th><th>${t('after')}</th><th>${t('lip')} · ${t('ldev')}</th></tr></thead><tbody>${L.map((l) => `<tr class="lr" data-a="lrow" data-id="${l.id}"><td data-l="${t('lh')}"><div class="cv2">${dd(l)}<div class="mu sm">${tt(l)} · #${bn(l.id)}</div></div></td><td data-l="${t('lu')}"><div class="cv2">${esc(l.w)}<div><span class="ch l">${l.r === '—' ? '—' : t(l.r)}</span></div></div></td><td data-l="${t('la')}"><div class="cv2"><span class="ch ok">${t(l.m)}</span><div>${esc(l.a)}</div></div></td><td data-l="${t('target')}">${esc(l.tg)}${l.rs ? `<div class="mu sm">${t('reason')}: ${esc(l.rs)}</div>` : ''}</td><td data-l="${t('before')}">${dv(l.b, 'b')}</td><td data-l="${t('after')}">${dv(l.af, 'a')}</td><td data-l="${t('lip')}">${showIp(l) ? `<div class="cv2">${esc(l.ip)}<div class="mu sm">${esc(l.dev)}</div></div>` : '—'}</td></tr>`).join('') || `<tr><td colspan="7" class="es">${t('nodata')}</td></tr>`}</tbody></table></div>`;
}

export function logV() {
  const V = LOG.filter(visLog);
  if (!V.length) return emptyState('log', t('esLogT'), t('esLogM'));
  const me = cu(),
    cnt = (f) => V.filter((l) => f.test(l.a)).length,
    ws = [...new Set(V.map((l) => l.w))],
    ac = [...new Set(V.map((l) => l.m))];
  return `<div class="kg">${kpi('g', t('ltot'), bn(V.length), 'log')}${kpi('l', t('lsign'), bn(cnt(/^Login$/)), 'users')}${kpi('n', t('lchg'), bn(cnt(/ (edit|add|set|approve|fill|change|upload)/)), 'sheet')}${kpi('p', t('ldel'), bn(cnt(/delete|User block|failed|denied/)), 'cart')}</div>
<div class="tb2">${srch()}<select data-a="lp">${[
    ['all', 'pAll'],
    ['t', 'pT'],
    ['7', 'p7'],
    ['30', 'p30'],
  ]
    .map((p) => `<option value="${p[0]}" ${S.lp === p[0] ? 'selected' : ''}>${t(p[1])}</option>`)
    .join(
      '',
    )}</select><select data-a="lu"><option value="all">${t('allu')}</option>${ws.map((w) => `<option ${S.lu === w ? 'selected' : ''}>${esc(w)}</option>`).join('')}</select><select data-a="la"><option value="all">${t('alla')}</option>${ac.map((a) => `<option value="${esc(a)}" ${S.la === a ? 'selected' : ''}>${t(a)}</option>`).join('')}</select><span style="flex:1"></span>${me.r !== 'member' ? `<button class="btn g" data-a="logcsv">⬇ ${t('csv')}</button>` : ''}</div><div class="mu sm" style="margin:-6px 0 16px">🔒 ${t('lock')} · ${t('openhint')}</div><div id="lv">${logList()}</div>`;
}
