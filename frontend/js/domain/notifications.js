// In-app notifications (bell). Server notifications replace these on
// bootstrap; local ones cover optimistic actions.
import { fdl, mf } from '../core/format.js';
import { bn, t } from '../i18n/i18n.js';
import { MN } from '../i18n/months.js';
import { NOTE, S, ids } from '../state/store.js';

/* Icon per type, keyed by every alias callers use (ok/err/warn/info and
   success/error/warning) so a toast/bell icon is never undefined. */
export const NICO = {
  ok: '✓',
  success: '✓',
  err: '!',
  error: '!',
  warn: '⚠',
  warning: '⚠',
  info: 'i',
};

export function addNote(uid, type, tk, mk, p, pg, mkey, key, raw) {
  const n = {
    id: ++ids.note,
    uid,
    type,
    tk,
    mk,
    p: p || {},
    pg,
    mkey,
    key,
    raw,
    ts: Date.now(),
    read: false,
  };
  NOTE.push(n);
  return n;
}

export const notify = (uid, type, tk, mk, p, pg, mkey) => addNote(uid, type, tk, mk, p, pg, mkey);

export const rn = (k, p) => {
  let s = t(k);
  for (const x in p) {
    let v = p[x];
    if (Array.isArray(v)) v = fdl(v[0], v[1]);
    else if (typeof v === 'number') v = mf(v);
    else if (/^\d{4}-\d{2}$/.test(v))
      v = MN[S.lang === 'bn' ? 1 : 0][+v.slice(5) - 1] + ' ' + v.slice(0, 4);
    s = s.split('{' + x + '}').join(v);
  }
  return bn(s);
};

export const nTxt = (n) => (n.raw != null ? n.raw : rn(n.mk, n.p));
