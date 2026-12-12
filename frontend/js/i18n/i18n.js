// Language lookup: t(key) and Bangla digit conversion, driven by S.lang.
import { T } from './translations.js';
import { S } from '../state/store.js';

export const t = (k) => (T[k] || [k, k])[S.lang === 'bn' ? 1 : 0],
  bn = (s) => (S.lang === 'bn' ? String(s).replace(/\d/g, (c) => '০১২৩৪৫৬৭৮৯'[c]) : String(s));
