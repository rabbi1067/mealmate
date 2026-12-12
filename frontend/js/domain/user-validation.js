// User field validation shared by register and the users panel.
import { emailOk } from '../core/utils.js';
import { t } from '../i18n/i18n.js';
import { live } from '../state/store.js';

export const norm = (s) => s.trim().toLowerCase().replace(/\s+/g, ' ');

export function dup(v, id) {
  const L = live().filter((x) => x.id !== id);
  if (L.some((x) => x.e === v.e)) return t('emailtaken');
  if (L.some((x) => x.ph === v.ph)) return t('phtaken');
  if (L.some((x) => norm(x.ad || '') === norm(v.ad))) return t('adtaken');
}

export function checkP(v, id, em) {
  if (/[<>]/.test((v.n || '') + (v.e || '') + (v.ad || ''))) return t('badch');
  v.ph = (v.ph || '').replace(/[\s-]/g, '').replace(/^\+?88(?=01)/, '');
  if (v.n.length < 2 || v.n.length > 40) return t('namebad');
  if (em && !emailOk(v.e)) return t('emailbad');
  if (!/^01\d{9}$/.test(v.ph)) return t('phreq');
  if (v.ad.length < 5 || v.ad.length > 120) return t('adbad');
  return dup(v, id);
}
