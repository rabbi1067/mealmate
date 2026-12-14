// Page navigation: instant from the in-memory bootstrap cache; only an
// uncached month fetches (brief skeleton, always resolves via timeout).
import { bootstrapAge, hasBootstrap, isMutating, refreshBootstrap, restoreSnapshot } from '../api/bootstrap.js';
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
  if (!hasBootstrap(S.month)) restoreSnapshot(S.month);
  if (hasBootstrap(S.month)) {
    S.loading = false;
    S.apiErr = '';
    draw();
    const mc = document.querySelector('.mc');
    if (mc) mc.scrollTop = 0;
    f && f();
    /* Stale-while-revalidate: instant from cache, but if the entry is
       older than 45s quietly refetch so another member's changes show
       up without a reload. A failed background refresh keeps the
       current view (no error page over good data). */
    if (!isMutating() && bootstrapAge(S.month) > 2500) {
      const m = S.month;
      refreshBootstrap(m, true)
        .then(() => {
          if (S.user && S.month === m && !S.modal && !isMutating()) draw();
        })
        .catch(() => {
          if (S.month === m) S.apiErr = '';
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
