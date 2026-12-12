// Room-bill participant field inside the modal (equal/custom split).
import { av } from './icons.js';
import { fm } from '../core/format.js';
import { esc, g, sum } from '../core/utils.js';
import { rmem } from '../domain/room.js';
import { t } from '../i18n/i18n.js';

export const rmemH = (f) => {
  const mem = rmem();
  return `<div class="rmx fw"><div class="sp-eq"><div class="rmh"><b>${t('rpart')}</b><a class="lk" data-a="rmall">${t('selall')}</a></div><div class="rmg">${mem.map((u) => `<label class="chk"><input type="checkbox" data-k="p${u.id}" ${f.sel.includes(u.id) ? 'checked' : ''}>${av(u)}<span>${esc(u.n)}</span></label>`).join('')}</div>${f.cur ? `<label class="chk chk2"><input type="checkbox" data-k="auto" ${f.auto ? 'checked' : ''}><span>${t('rauto')}</span></label>` : ''}</div>
<div class="sp-cu"><div class="rmh"><b>${t('rcu')}</b><span class="mu sm">${t('tot')}: <b id="rmtot">0</b></span></div><div class="rmg2">${mem.map((u) => `<label class="amt"><span>${av(u)}${esc(u.n)}</span><input type="number" min="0" step="1" data-k="c${u.id}" value="${f.cu[u.id] || ''}"></label>`).join('')}</div></div></div>`;
};

export function cuTot() {
  const el = g('rmtot');
  if (el)
    el.textContent = fm(
      sum(
        [...document.querySelectorAll('.md input')]
          .filter((i) => /^c\d+$/.test(i.dataset.k || ''))
          .map((i) => +i.value || 0),
      ),
    );
}

export function syncBill() {
  const q = (k) => document.querySelector(`.md [data-k="${k}"]`);
  if (!q('type') || !q('split')) return;
  const cu = q('split').value === 'custom',
    oth = q('type').value === 'other',
    L = (k) => q(k) && q(k).closest('label');
  if (L('name')) L('name').style.display = oth ? '' : 'none';
  if (L('amt')) L('amt').style.display = cu ? 'none' : '';
  document.querySelectorAll('.md .sp-eq').forEach((e) => (e.style.display = cu ? 'none' : ''));
  document.querySelectorAll('.md .sp-cu').forEach((e) => (e.style.display = cu ? '' : 'none'));
  cuTot();
}
