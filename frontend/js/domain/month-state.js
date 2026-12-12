// Month open/grace/closed state, status chips and lock banner.
import { CUR, TODAY, nx, pm } from '../core/calendar.js';
import { fdl } from '../core/format.js';
import { bn, t } from '../i18n/i18n.js';
import { MN } from '../i18n/months.js';
import { CFG, S, cu } from '../state/store.js';

export const mState = (m) =>
    m >= CUR
      ? { s: 'open' }
      : m === pm(CUR) && TODAY < CFG.closeDay
        ? { s: 'grace' }
        : { s: 'closed' },
  mClosed = (m) => mState(m).s === 'closed',
  locked = (m) => mClosed(m) && !!cu() && cu().r === 'member',
  needR = (m) => mClosed(m) && !!cu() && cu().r !== 'member';

export const stChip = (m) => {
  const s = mState(m).s,
    d = fdl(nx(m), CFG.closeDay);
  return s === 'open'
    ? `<span class="ch ok">${t('stOpen')}</span>`
    : s === 'grace'
      ? `<span class="ch" style="background:var(--am);color:var(--amt)">${t('stGrace').replace('{d}', d)}</span>`
      : `<span class="ch w">🔒 ${t('stClosed').replace('{d}', d)}</span>`;
};

export function lockBanner(m) {
  const s = mState(m).s;
  if (s === 'open') return '';
  const lab = MN[S.lang === 'bn' ? 1 : 0][+m.slice(5) - 1] + ' ' + bn(m.slice(0, 4)),
    d = fdl(nx(m), CFG.closeDay);
  return s === 'grace'
    ? `<div class="bn am">⏳ ${t('grB').replace('{m}', lab).replace('{d}', d)}</div>`
    : `<div class="bn lk">🔒 ${t(!cu() || cu().r !== 'member' ? 'lkS' : 'lkU').replace('{m}', lab)}</div>`;
}

export const stS = (k) => {
  const s = mState(k).s;
  return s === 'open'
    ? `<span class="ch ok">${t('stOpen')}</span>`
    : s === 'grace'
      ? `<span class="ch" style="background:var(--am);color:var(--amt)">${t('stClosing')}</span>`
      : `<span class="ch w">🔒 ${t('stClosedS')}</span>`;
};
