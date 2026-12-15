// Notification bell + dropdown in the header.
import { ic } from './icons.js';
import { fmtT } from '../core/format.js';
import { esc } from '../core/utils.js';
import { NICO, nTxt } from '../domain/notifications.js';
import { bn, t } from '../i18n/i18n.js';
import { NOTE, S } from '../state/store.js';

export function bellH() {
  const L = NOTE.filter((n) => n.uid === S.user).sort((a, b) => b.ts - a.ts),
    un = L.filter((n) => !n.read).length;
  return `<div class="bellw"><button class="btn g ib bell" data-a="bell" aria-label="${t('notif')}${un ? ' (' + bn(un) + ')' : ''}" aria-expanded="${!!S.bell}">${ic('bell')}${un ? `<span class="nb">${un > 9 ? bn('9') + '+' : bn(un)}</span>` : ''}</button>${
    S.bell
      ? `<div class="np"><div class="nph"><b class="serif" style="font-size:17px">${t('notif')}</b><span class="hr" style="gap:6px"><button class="btn g s" data-a="nread">${t('markread')}</button><button class="btn g s" data-a="nclear">${t('clearall')}</button></span></div><div class="npl">${
          L.length
            ? L.slice(0, 30)
                .map(
                  (n) =>
                    `<button type="button" class="ni ${n.read ? '' : 'un'}" data-a="nopen" data-id="${n.id}"><span class="ndot ${n.type}">${NICO[n.type]}</span><span class="gr"><span class="nt">${esc(t(n.tk))}</span><span class="nm2">${esc(nTxt(n))}</span><span class="mu sm">${fmtT(n.ts)}</span></span>${n.read ? '' : '<i class="udot"></i>'}</button>`,
                )
                .join('')
            : `<div class="es">${t('nnone')}</div>`
        }</div></div>`
      : ''
  }</div>`;
}
