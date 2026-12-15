// Activity Log page: 2-year rolling calendar-month filter, quick tags, pagination & CSV export.
import { emptyState, kpi, pagerH, srch } from '../components/layout.js';
import { toast } from '../components/toast.js';
import { CUR, CY, DN, RET_MIN, YEARS } from '../core/calendar.js';
import { draw } from '../core/render.js';
import { esc, pad } from '../core/utils.js';
import { log, showIp, visLog } from '../domain/activity.js';
import { bn, t } from '../i18n/i18n.js';
import { MN } from '../i18n/months.js';
import { LOG, S, cu } from '../state/store.js';

const logYm = (l) =>
  /^\d{4}-\d{2}$/.test(l.mk || '')
    ? l.mk
    : l.t.toLocaleDateString('en-CA', { timeZone: 'Asia/Dhaka' }).slice(0, 7);

function shortDevice(ua) {
  const s = String(ua || '').trim();
  if (!s || s === '—') return '';
  if (/^(Desktop|Mobile|Android|iPhone|iPad)\s*·/i.test(s)) return s;
  const os = /Android|iPhone|iPad|iPod|Mobile/i.test(s) ? 'Mobile' : 'Desktop';
  const br = /Edg\//i.test(s)
    ? 'Edge'
    : /OPR\/|Opera/i.test(s)
      ? 'Opera'
      : /Firefox\//i.test(s)
        ? 'Firefox'
        : /Chrome\/|CriOS\//i.test(s)
          ? 'Chrome'
          : /Safari\//i.test(s)
            ? 'Safari'
            : 'Browser';
  return `${os} · ${br}`;
}

export const inP = (l) => {
  const ym = logYm(l);
  if (ym < RET_MIN) return false;
  if (S.ly !== 'all' && ym.slice(0, 4) !== String(S.ly)) return false;
  if (S.lm !== 'all' && ym.slice(5, 7) !== String(S.lm)) return false;
  if (S.lp === 'all') return true;
  const ago = Date.now() - l.t.getTime();
  return S.lp === 't'
    ? l.t.toLocaleDateString('en-CA', { timeZone: 'Asia/Dhaka' }) === DN
    : ago <= (S.lp === '7' ? 7 : 30) * 864e5;
};

const matchTag = (l, tag = S.lt) => {
  if (tag === 'all') return true;
  if (tag === 'member') return l.r === 'member';
  if (tag === 'admin') return l.r === 'super' || l.r === 'manager';
  if (tag === 'auth') return /Login|Logout|Register|Password|Bootstrap/i.test(l.a);
  if (tag === 'mess') return ['aMeal', 'aBaz'].includes(l.m);
  if (tag === 'del') return /delete|block|reject|failed|denied/i.test(l.a);
  return true;
};

export function logRows(custom) {
  const q = (S.q.log || '').toLowerCase();
  return LOG.filter(visLog)
    .filter((l) => {
      const ym = logYm(l);
      if (ym < RET_MIN) return false;
      if (custom) {
        if (custom.yr !== 'all' && ym.slice(0, 4) !== String(custom.yr)) return false;
        if (custom.mo !== 'all' && ym.slice(5, 7) !== String(custom.mo)) return false;
        return true;
      }
      return (
        inP(l) &&
        matchTag(l) &&
        (S.lu === 'all' || l.w === S.lu) &&
        (S.la === 'all' || l.m === S.la) &&
        (!q ||
          `${l.w} ${l.a} ${l.tg} ${l.b} ${l.af}${showIp(l) ? ' ' + l.ip + ' ' + l.dev : ''}`
            .toLowerCase()
            .includes(q))
      );
    })
    .sort((a, b) => (b.id || 0) - (a.id || 0));
}

async function downloadCsv(yr, mo) {
  const q = (s) => '"' + String(s == null ? '' : s).replace(/"/g, '""') + '"',
    ip = (l) => (showIp(l) ? l.ip : ''),
    dv = (l) => (showIp(l) ? l.dev : ''),
    filtered = logRows({ yr, mo });
  if (!filtered.length) return t('nodata');
  const rows = [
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
    ...filtered.map((l) => [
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
  const tag = `${yr === 'all' ? '2yr' : yr}-${mo === 'all' ? 'all' : mo}`;
  try {
    await S.dl.save({
      filename: `MealMate-activity-${tag}.csv`,
      data: new Blob(['\ufeff' + rows.map((r) => r.map(q).join(',')).join('\r\n')], {
        type: 'text/csv',
      }),
    });
    log('Log export', `${rows.length - 1} rows (${tag})`, null, '—', 'CSV');
    toast(t('pdfok'));
  } catch (e) {
    if (!e || e.code !== 'declined') toast(t('pdfno'));
  }
}

export function exportLog() {
  if (!cu() || cu().r === 'member') return toast(t('perm'));
  const defYr = S.ly !== 'all' ? String(S.ly) : CUR.slice(0, 4),
    defMo = S.lm !== 'all' ? String(S.lm) : CUR.slice(5, 7),
    months = MN[S.lang === 'bn' ? 1 : 0];
  S.modal = {
    title: t('csvModalT'),
    ok: t('downloadCsv'),
    busy: t('pdfbusy'),
    f: [
      {
        k: 'yr',
        l: t('csvYear'),
        t: 'select',
        v: defYr,
        o: [['all', t('allYears')], ...[...YEARS].reverse().map((y) => [String(y), bn(y)])],
      },
      {
        k: 'mo',
        l: t('csvMonth'),
        t: 'select',
        v: defMo,
        o: [['all', t('allMonths')], ...months.map((m, i) => [pad(i + 1), m])],
      },
    ],
    fn: (v) => downloadCsv(v.yr, v.mo),
  };
  draw();
}

export function activityDiff(entry) {
  if (entry.a.toLowerCase() !== 'bazar edit') return [entry.b, entry.af];
  const parse = (value) => value?.match(/^(.*?) · (\d+(?:\.\d+)?) · (\d{4}-\d{2}-\d{1,2})(?: · (.*))?$/s);
  const before = parse(entry.b), after = parse(entry.af);
  if (!before || !after || before[1] !== after[1] || before[3] !== after[3]) return [entry.b, entry.af];
  return [before, after].map(([, , amount, , note]) => [amount, note].filter(Boolean).join(' · '));
}

export function logList() {
  const L = logRows(),
    pages = Math.max(1, Math.ceil(L.length / S.lgps));
  if (S.lgp > pages) S.lgp = pages;
  const cur = Math.max(1, S.lgp),
    slice = L.slice((cur - 1) * S.lgps, cur * S.lgps),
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
  const mobLogs = slice.map((l) => {
    const dev = shortDevice(l.dev);
    const [before, after] = activityDiff(l);
    const hasDiff = (before && before !== '—') || (after && after !== '—');
    const diffHtml = hasDiff
      ? `<span class="l-diff">${before && before !== '—' ? `<span class="ch w">${esc(before)}</span>` : ''}${before && before !== '—' && after && after !== '—' ? ' → ' : ''}${after && after !== '—' ? `<span class="ch ok">${esc(after)}</span>` : ''}</span>`
      : '';
    const netLine = showIp(l)
      ? `${esc(l.ip)}${dev ? ` · ${esc(dev)}` : ''}`
      : dev ? esc(dev) : '';
    return `<div class="lcard" data-a="lrow" data-id="${l.id}"><div class="l-top"><div class="l-act"><span class="ch ok">${t(l.m)}</span><span>${esc(l.a)}</span></div><span class="l-time">${dd(l)} · ${tt(l)} · #${bn(l.id)}</span></div><div class="l-mid"><span><b>${esc(l.w)}</b>${l.tg && l.tg !== '—' ? ` → ${esc(l.tg)}` : ''}</span>${diffHtml}</div>${l.rs ? `<div class="mu sm" style="margin-top:4px">${t('reason')}: ${esc(l.rs)}</div>` : ''}${netLine ? `<div class="l-foot"><span>${netLine}</span></div>` : ''}</div>`;
  }).join('') || `<div class="card es">${t('nodata')}</div>`;
  return `<div class="tw ldt"><table class="rt lg lt"><thead><tr><th>${t('lh')}</th><th>${t('lu')}</th><th>${t('la')}</th><th>${t('target')}</th><th>${t('before')}</th><th>${t('after')}</th><th>${t('lip')} · ${t('ldev')}</th></tr></thead><tbody>${slice.map((l) => {
    const dev = shortDevice(l.dev);
    const [before, after] = activityDiff(l);
    return `<tr class="lr" data-a="lrow" data-id="${l.id}"><td data-l="${t('lh')}"><div class="cv2"><span>${dd(l)}</span><div class="mu sm nowrap">${tt(l)} · #${bn(l.id)}</div></div></td><td data-l="${t('lu')}"><div class="cv2"><span>${esc(l.w)}</span>${cu().r === 'super' ? `<div><span class="ch l">${l.r === '—' ? '—' : t(l.r)}</span></div>` : ''}</div></td><td data-l="${t('la')}"><div class="act-in"><span class="ch ok">${t(l.m)}</span><span class="nowrap">${esc(l.a)}</span></div></td><td data-l="${t('target')}"><span class="tg-val" title="${esc(l.tg)}">${esc(l.tg)}</span>${l.rs ? `<div class="mu sm">${t('reason')}: ${esc(l.rs)}</div>` : ''}</td><td data-l="${t('before')}">${dv(before, 'b')}</td><td data-l="${t('after')}">${dv(after, 'a')}</td><td data-l="${t('lip')}">${showIp(l) ? `<div class="cv2"><span class="nowrap">${esc(l.ip)}</span>${dev ? `<div class="mu sm nowrap" title="${esc(l.dev)}">${esc(dev)}</div>` : ''}</div>` : dev ? `<span class="mu sm nowrap" title="${esc(l.dev)}">${esc(dev)}</span>` : '—'}</td></tr>`;
  }).join('') || `<tr><td colspan="7" class="es">${t('nodata')}</td></tr>`}</tbody></table></div><div class="lmob">${mobLogs}</div>${pagerH({ page: cur, total: L.length, size: S.lgps, sizes: [10, 25, 50, 100], pAct: 'lgp', sAct: 'lgps' })}`;
}

export function logV() {
  const V2yr = LOG.filter(visLog).filter((l) => logYm(l) >= RET_MIN);
  if (!V2yr.length) return emptyState('log', t('esLogT'), t('esLogM'));
  const V = V2yr.filter((l) => {
    const ym = logYm(l);
    if (S.ly !== 'all' && ym.slice(0, 4) !== String(S.ly)) return false;
    if (S.lm !== 'all' && ym.slice(5, 7) !== String(S.lm)) return false;
    return true;
  });
  const me = cu(),
    cnt = (f) => V.filter((l) => f.test(l.a)).length,
    ws = [...new Set(V2yr.map((l) => l.w))],
    ac = [...new Set(V2yr.map((l) => l.m))],
    months = MN[S.lang === 'bn' ? 1 : 0],
    tags = [
      ['all', 'allLogs', V.length],
      ['member', 'memberActs', V.filter((l) => matchTag(l, 'member')).length],
      ['admin', 'adminActs', V.filter((l) => matchTag(l, 'admin')).length],
      ['auth', 'authActs', V.filter((l) => matchTag(l, 'auth')).length],
      ['mess', 'messActs', V.filter((l) => matchTag(l, 'mess')).length],
      ['del', 'delActs', V.filter((l) => matchTag(l, 'del')).length],
    ];
  return `<div class="kg">${kpi('g', t('ltot'), bn(V.length), 'log')}${kpi('l', t('lsign'), bn(cnt(/^Login$/)), 'users')}${kpi('n', t('lchg'), bn(cnt(/ (edit|add|set|approve|fill|change|upload)/)), 'sheet')}${kpi('p', t('ldel'), bn(cnt(/delete|User block|failed|denied/)), 'cart')}</div>
<div class="tb2">${srch()}<select data-a="ly"><option value="all">${t('allYears')}</option>${[...YEARS]
    .reverse()
    .map((y) => `<option value="${y}" ${String(S.ly) === String(y) ? 'selected' : ''}>${bn(y)}</option>`)
    .join('')}</select><select data-a="lm"><option value="all">${t('allMonths')}</option>${months
    .map((m, i) => {
      const k = pad(i + 1);
      return `<option value="${k}" ${S.lm === k ? 'selected' : ''}>${m}</option>`;
    })
    .join('')}</select><select data-a="lp">${[
    ['all', 'pAll'],
    ['t', 'pT'],
    ['7', 'p7'],
    ['30', 'p30'],
  ]
    .map((p) => `<option value="${p[0]}" ${S.lp === p[0] ? 'selected' : ''}>${t(p[1])}</option>`)
    .join(
      '',
    )}</select><select data-a="lu"><option value="all">${t('allu')}</option>${ws.map((w) => `<option ${S.lu === w ? 'selected' : ''}>${esc(w)}</option>`).join('')}</select><select data-a="la"><option value="all">${t('alla')}</option>${ac.map((a) => `<option value="${esc(a)}" ${S.la === a ? 'selected' : ''}>${t(a)}</option>`).join('')}</select><span style="flex:1"></span>${me.r !== 'member' ? `<button class="btn g" data-a="logcsv">⬇ ${t('csv')}</button>` : ''}</div><div class="chips">${tags.map(([k, lb, c]) => `<button type="button" class="fc chip ${S.lt === k ? 'on' : ''}" data-a="lt" data-v="${k}">${t(lb)} <span class="cnt">${bn(c)}</span></button>`).join('')}</div><div class="mu sm" style="margin:6px 0 14px">🔒 ${t('lock')} · ${t('openhint')}</div><div id="lv">${logList()}</div>`;
}
