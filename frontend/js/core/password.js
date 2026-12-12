// Password strength rules + meter UI.
import { g } from './utils.js';
import { t } from '../i18n/i18n.js';

export const pwOk = (p) => p.length >= 8 && /[A-Za-z]/.test(p) && /\d/.test(p),
  pwScore = (p) => {
    let s = 0;
    if (p.length >= 8) s++;
    if (/[a-z]/.test(p) && /[A-Z]/.test(p)) s++;
    if (/\d/.test(p)) s++;
    if (/[^A-Za-z0-9]/.test(p) || p.length >= 12) s++;
    return p ? Math.max(1, s) : 0;
  };

export function meter(p, i, x) {
  const s = pwScore(p),
    e = g(i),
    tx = g(x),
    w = g(i === 'mti' ? 'mtw' : 'mtw2');
  if (w) w.hidden = !p;
  if (e) {
    e.style.width = s * 25 + '%';
    e.style.background = ['var(--ln)', 'var(--bd)', '#c49a1c', '#4a8f5c', 'var(--gt)'][s];
  }
  if (tx) {
    tx.hidden = !p;
    tx.textContent = p ? t('pw' + (s - 1)) : '';
  }
}
