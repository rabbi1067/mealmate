// Page navigation: instant from the in-memory bootstrap cache; only an
// uncached month fetches (brief skeleton, always resolves via timeout).
import { bootstrapAge, hasBootstrap, isDashboardOnlyBootstrap, isMutating, refreshBootstrap, syncIfChanged } from '../api/bootstrap.js';
import { toast } from '../components/toast.js';
import { draw } from '../core/render.js';
import { S } from '../state/store.js';
import { syncUrl } from './url.js';

export function go(f, opts = {}) {
  S.bell = false;
  S.um = false;
  S.wsh = {};
  S.mm = false;
  if (!opts.skipPush) syncUrl({ push: true });
  try {
    if (S.user && S.page) sessionStorage.setItem('mealmate-page', S.page);
  } catch (e) {}
  const m = S.month;
  if (hasBootstrap(m)) {
    S.loading = false;
    S.apiErr = '';
    draw();
    const mc = document.querySelector('.mc');
    if (mc) mc.scrollTop = 0;
    f && f();
    // A dashboard-only snapshot lacks slips/bazar dates/WiFi/room data:
    // paint the cached shell instantly, then hydrate the full payload in
    // the background without a skeleton or loading lock.
    if (isDashboardOnlyBootstrap(m) && S.page !== 'dash') {
      refreshBootstrap(m, false, { silent: true, fetchSummaries: false })
        .then(() => {
          if (S.user && S.month === m && !S.modal && !isMutating()) draw();
        })
        .catch(() => {});
      return;
    }
    // Reuse the current page data and ask for updates only when its revision changes.
    if (!isMutating() && bootstrapAge(m) > 8000) {
      syncIfChanged(m).then((changed) => {
        if (changed && S.user && S.month === m && !S.modal && !isMutating()) draw();
      });
    }
    return;
  }
  S.loading = true;
  draw();
  refreshBootstrap(S.month)
    .then(() => {
      f && f();
    })
    .catch((e) => {
      S.apiErr = e.message || 'Error';
      toast(e.message, 'err', true);
    })
    .finally(() => {
      S.loading = false;
      draw();
    });
}
