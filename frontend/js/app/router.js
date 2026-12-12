// Route S.page to its page view; empty month shows zeros + no-data.
import { apiErrV } from '../components/layout.js';
import { calc } from '../domain/calc.js';
import { logV } from '../pages/activity-log.js';
import { chartsV } from '../pages/analytics.js';
import { bazarV } from '../pages/bazar.js';
import { dashV } from '../pages/dashboard.js';
import { mealsV } from '../pages/meal-sheet.js';
import { roomV } from '../pages/room.js';
import { stmtV } from '../pages/settlement.js';
import { usersV } from '../pages/users.js';
import { wifiV } from '../pages/wifi.js';
import { t } from '../i18n/i18n.js';
import { S, cu, hasMonth } from '../state/store.js';

export function page() {
  if (S.apiErr) return apiErrV();
  if (S.page === 'users' && cu().r === 'member') S.page = 'dash';
  const p = S.page;
  if (p === 'wifi') return wifiV();
  if (p === 'room') return roomV();
  if (p === 'users') return usersV();
  if (p === 'log') return logV();
  if (p === 'bazar') return bazarV();
  if (p === 'meals') return mealsV();
  if (p === 'stmt') return stmtV();
  const c = calc(S.month);
  /* Empty month/DB: KPI zeros from calc() plus a clear no-data state. */
  const emptyNote =
    p === 'dash' && !hasMonth(S.month) ? `<div class="card es2">${t('nodata')}</div>` : '';
  return emptyNote + (p === 'dash' ? dashV(c) : chartsV(c));
}
