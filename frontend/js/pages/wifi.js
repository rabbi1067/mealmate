// WiFi page: cards with QR (lazy qrcode lib), add/edit, PNG download.
import { apiMutate, patchWifiCache, rollbackEntry } from '../api/bootstrap.js';
import { ic, ico } from '../components/icons.js';
import { toast } from '../components/toast.js';
import { dOnly, fmtTm } from '../core/format.js';
import { loadLib } from '../core/libs.js';
import { draw } from '../core/render.js';
import { esc } from '../core/utils.js';
import { log, rl } from '../domain/activity.js';
import { notify } from '../domain/notifications.js';
import { bn, t } from '../i18n/i18n.js';
import { S, U, WIFI, cu, ids, uf } from '../state/store.js';

export const secL = (s) => (s === 'WPA' ? 'WPA/WPA2/WPA3' : s === 'WEP' ? 'WEP' : 'Open');

export function wifiQr(w) {
  if (!window.qrcode) return null;
  try {
    const e = (s) => String(s).replace(/([\\;,:"])/g, '\\$1'),
      str =
        w.qr ||
        `WIFI:T:${w.sec === 'nopass' ? 'nopass' : w.sec};S:${e(w.ssid)};${w.sec === 'nopass' ? '' : `P:${e(w.pw)};`}H:${w.hidden ? 'true' : 'false'};;`;
    qrcode.stringToBytes = qrcode.stringToBytesFuncs['UTF-8'];
    const q = qrcode(0, 'M');
    q.addData(str);
    q.make();
    const n = q.getModuleCount(),
      m = 4,
      z = n + m * 2;
    let p = '';
    for (let r = 0; r < n; r++)
      for (let c = 0; c < n; c++) if (q.isDark(r, c)) p += `M${c + m} ${r + m}h1v1h-1z`;
    return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${z} ${z}" shape-rendering="crispEdges"><rect width="${z}" height="${z}" fill="#fff"/><path d="${p}" fill="#111"/></svg>`;
  } catch (e) {
    return null;
  }
}

export async function copyText(s) {
  try {
    await navigator.clipboard.writeText(s);
    return true;
  } catch (e) {
    try {
      const a = document.createElement('textarea');
      a.value = s;
      a.style.cssText = 'position:fixed;opacity:0';
      document.body.appendChild(a);
      a.select();
      const ok = document.execCommand('copy');
      a.remove();
      return ok;
    } catch (e2) {
      return false;
    }
  }
}

export const wfNotify = () =>
  U.filter((u) => !u.del && u.s === 'active' && u.r !== 'super').forEach((u) =>
    notify(u.id, 'info', 'nWifi', 'nWifiM', {}, 'wifi'),
  );

export function wifiCard(w) {
  const adm = cu().r === 'super',
    qr = wifiQr(w),
    sh = !!S.wsh[w.id],
    by = uf(w.u),
    qrBox = qr || `<div class="es" style="padding:52px 10px"><span class="spin" aria-hidden="true"></span></div>`;
  return `<div class="card wfc"><div class="wfq-col"><div class="wfq">${qrBox}</div><div class="wfs">${t('wfscan')}</div></div><div class="wfd"><div class="ch2" style="align-items:flex-start;margin-bottom:6px"><div style="min-width:0"><div class="mu sm">${t('wfname')}</div><div class="wfn">${esc(w.ssid)}</div></div>${adm ? `<span class="hr" style="gap:6px;flex:none">${ico('wfedit', w.id, t('edit'), '✎')}${ico('wfdel', w.id, t('delete'), '✕')}</span>` : ''}</div>
<div class="kv2"><div><span class="k">${t('wfsec')}</span><span><span class="ch l">${secL(w.sec)}</span>${w.hidden ? ` <span class="ch w">${t('wfhid')}</span>` : ''}</span></div>
<div><span class="k">${t('wfpw')}</span>${w.sec === 'nopass' ? `<span class="mu">${t('wfopenn')}</span>` : `<span class="wfpr"><span class="wfp">${sh ? esc(w.pw) : '••••••••••'}</span><button type="button" class="ib2" data-a="wfeye" data-id="${w.id}" title="${t(sh ? 'wfhide' : 'wfshow')}" aria-label="${t(sh ? 'wfhide' : 'wfshow')}">${ic(sh ? 'eyeoff' : 'eye')}</button><button type="button" class="ib2" data-a="wfcp" data-id="${w.id}" data-k="pw" title="${t('wfcopy')}" aria-label="${t('wfcopy')}">${ic('copy')}</button></span>`}</div></div>
<div class="wffoot"><div class="wfupd"><span class="k">${t('wfby')}</span><span class="wfdate">${by ? esc(by.n) + ' · ' : ''}${bn(dOnly(w.ut || w.ts))} · ${fmtTm(w.ut || w.ts)}</span></div><div class="wfact"><button class="btn g s" data-a="wfdl" data-id="${w.id}">⬇ ${t('wfpng')}</button><button class="btn g s" data-a="wfcp" data-id="${w.id}" data-k="ssid">${ic('copy')} ${t('wfname').split(' (')[0]}</button></div></div></div></div>`;
}

export function wifiV() {
  const adm = cu().r === 'super';
  if (WIFI.length && !window.qrcode)
    loadLib('qrcode')
      .then(() => {
        if (S.page === 'wifi' && !S.modal) draw();
      })
      .catch(() => {});
  return `<div class="tb2"><span class="mu" style="align-self:center">${t('wfhint')}</span><span style="flex:1"></span>${adm ? `<button class="btn" data-a="wfadd">+ ${t('wfadd')}</button>` : ''}</div>${WIFI.length ? `<div class="wfg">${WIFI.map(wifiCard).join('')}</div>` : `<div class="card es"><div style="font-size:17px;color:var(--tx)">${t('wfnone')}</div><div style="margin-top:6px">${adm ? t('wfnoneA') : ''}</div></div>`}`;
}

export function openWifi(id) {
  if (!cu() || cu().r !== 'super') return toast(t('deny'));
  const x = id ? WIFI.find((z) => z.id === id) : null;
  S.modal = {
    title: x ? t('edit') : t('wfadd'),
    msg: t('wfqrauto'),
    wide: true,
    grid: true,
    focus: 's',
    f: [
      { k: 's', l: t('wfname'), v: x ? x.ssid : '', full: 1 },
      {
        k: 'sec',
        l: t('wfsec'),
        t: 'select',
        v: x ? x.sec : 'WPA',
        o: [
          ['WPA', 'WPA / WPA2 / WPA3'],
          ['WEP', 'WEP'],
          ['nopass', t('wfopen')],
        ],
      },
      {
        k: 'h',
        l: t('wfhid'),
        t: 'select',
        v: x && x.hidden ? '1' : '0',
        o: [
          ['0', t('no')],
          ['1', t('yes')],
        ],
      },
      { k: 'p', l: t('wfpw'), t: 'password', v: x ? x.pw : '', eye: 1, full: 1 },
    ],
    fn: (v) => {
      const s = v.s.trim(),
        sec = v.sec,
        p = v.p,
        hid = v.h === '1';
      if (s.length < 1 || s.length > 32) return t('wfsbad');
      if (/[<>]/.test(s)) return t('badch');
      if (sec === 'WPA' && (p.length < 8 || p.length > 63)) return t('wfpbad');
      if (sec === 'WEP' && !/^(.{5}|.{13}|[0-9a-fA-F]{10}|[0-9a-fA-F]{26})$/.test(p))
        return t('wfwbad');
      if (WIFI.some((z) => z.ssid === s && z.id !== id)) return t('wfdup');
      if (!rl()) return t('rl');
      const pw = sec === 'nopass' ? '' : p;
      const previous = x && { ...x };
      let created;
      if (x) {
        const bf = [],
          af = [];
        if (x.ssid !== s) {
          bf.push('Name: ' + x.ssid);
          af.push('Name: ' + s);
        }
        if (x.sec !== sec) {
          bf.push('Security: ' + secL(x.sec));
          af.push('Security: ' + secL(sec));
        }
        if (x.pw !== pw) {
          bf.push('Password: ••••••');
          af.push('Password: changed');
        }
        if (!!x.hidden !== hid) {
          bf.push('Hidden: ' + (x.hidden ? 'yes' : 'no'));
          af.push('Hidden: ' + (hid ? 'yes' : 'no'));
        }
        Object.assign(x, { ssid: s, sec, pw, hidden: hid, qr: '', ut: Date.now(), u: S.user });
        log('WiFi edit', s, null, bf.join(' · ') || '—', af.join(' · ') || 'no change');
        if (bf.length) wfNotify();
      } else {
        created = { id: ++ids.wifi, ssid: s, sec, pw, hidden: hid, u: S.user, ts: Date.now() };
        WIFI.push(created);
        log('WiFi add', s, null, '—', `Security: ${secL(sec)} · Password set`);
        wfNotify();
      }
      patchWifiCache();
      const optimistic = x ? { ...x } : undefined;
      apiMutate(x ? '/api/wifi/' + x.id : '/api/wifi', {
        method: x ? 'PUT' : 'POST',
        created,
        rollback: () => {
          rollbackEntry(WIFI, x || created, previous, optimistic);
          patchWifiCache();
        },
        body: { ssid: s, security: sec, password: pw, hidden: hid },
      });
      toast(t('saved'));
    },
  };
  draw();
}

let _qrBusy = false;
export async function dlQr(id) {
  if (_qrBusy) return;
  const w = WIFI.find((z) => z.id === id);
  if (!w) return;
  _qrBusy = true;
  try {
    await _dlQr(w);
  } finally {
    _qrBusy = false;
  }
}
async function _dlQr(w) {
  if (!window.qrcode) {
    try {
      await loadLib('qrcode');
    } catch (e) {}
  }
  const svg = wifiQr(w);
  if (!svg) return toast(t('wfqrfail'));
  try {
    const im = new Image();
    await new Promise((ok, no) => {
      im.onload = ok;
      im.onerror = no;
      im.src =
        'data:image/svg+xml;charset=utf-8,' +
        encodeURIComponent(svg.replace('<svg ', '<svg width="1024" height="1024" '));
    });
    const c = document.createElement('canvas');
    c.width = c.height = 1024;
    c.getContext('2d').drawImage(im, 0, 0, 1024, 1024);
    const blob = await new Promise((r) => c.toBlob(r, 'image/png'));
    await S.dl.save({
      filename: `MealMate-WiFi-${w.ssid.replace(/[^\w]+/g, '_') || 'qr'}.png`,
      data: blob,
    });
    log('WiFi QR download', w.ssid, null, '—', 'PNG');
    toast(t('pdfok'));
  } catch (e) {
    if (!e || e.code !== 'declined') toast(t('pdfno'));
  }
}
