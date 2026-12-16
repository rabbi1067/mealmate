// Modal system: S.modal describes fields; mok() collects + validates
// (incl. closed-month reason), modalV() renders.
import { isBackgroundWriting } from '../api/bootstrap.js';
import { setBtnLoading } from './button.js';
import { ic } from './icons.js';
import { rmemH } from './room-bill-field.js';
import { toast } from './toast.js';
import { draw } from '../core/render.js';
import { esc, g, pad } from '../core/utils.js';
import { needR } from '../domain/month-state.js';
import { bn, t } from '../i18n/i18n.js';
import { MN } from '../i18n/months.js';
import { S } from '../state/store.js';

export const dmyH = (f) =>
  `<div class="dmy"><label>${t('day')}<select data-k="${f.k}">${Array.from({ length: f.mx }, (_, i) => `<option value="${i + 1}" ${i + 1 == f.v ? 'selected' : ''}>${bn(pad(i + 1))}</option>`).join('')}</select></label><label>${t('mo1')}<select disabled><option>${MN[S.lang === 'bn' ? 1 : 0][+S.month.slice(5) - 1]}</option></select></label><label>${t('yr1')}<select disabled><option>${bn(S.month.slice(0, 4))}</option></select></label></div>`;

export function mok() {
  const m = S.modal;
  if (!m || m._busy) return;
  if (m.dm && isBackgroundWriting()) return toast(t('writePending'), 'info');
  const v = {};
  document
    .querySelectorAll('.md input[data-k],.md select[data-k],.md textarea[data-k]')
    .forEach((i) => (v[i.dataset.k] = i.type === 'checkbox' ? (i.checked ? '1' : '0') : i.value));
  if (m.dm && needR(S.month)) {
    if ((v.rs || '').trim().length < 5) {
      g('me').textContent = t('reasonbad');
      toast(t('reasonbad'), 'err');
      return;
    }
    S.rsn = v.rs.trim();
  }
  const btn = g('mok');
  m._pendingWrites = [];
  m._busy = true;
  setBtnLoading(btn, true, m.busy || t(m.danger ? 'delBusy' : 'saveBusy'));
  const fail = (e) => {
    m._busy = false;
    setBtnLoading(btn, false);
    if (e) {
      g('me').textContent = e;
      const f = m.focus && document.querySelector(`.md input[data-k="${m.focus}"]`);
      if (f) {
        f.setAttribute('aria-invalid', 'true');
        f.setAttribute('aria-describedby', 'me');
        f.focus();
      }
    }
  };
  let e;
  try {
    e = m.fn(v);
  } catch (err) {
    S.rsn = '';
    fail(err && err.message);
    return;
  }
  S.rsn = '';
  if (!e && m._backgroundWrite) {
    S.modal = null;
    draw();
    toast(t('writePending'), 'info');
    return;
  }
  if (!e && m._pendingWrites.length) {
    e = Promise.all(m._pendingWrites).then(() => { toast(t('saved')); });
  }
  if (e && typeof e.then === 'function') {
    e.then(
      () => {
        m._busy = false;
        setBtnLoading(btn, false);
        if (S.modal === m) {
          S.modal = null;
          draw();
        }
      },
      (err) => fail(err && err._ui),
    );
    return;
  }
  if (e) {
    fail(e);
    return;
  }
  S.modal = null;
  draw();
}
export const ask = (title, msg, fn, ok, danger) => {
  S.modal = { title, msg, fn, ok, danger };
  draw();
};

function previousReasonsHtml(items) {
  return items.map(([name, reason]) => `<div><b>${esc(name || t('previousReason'))}</b>
    <div class="mu" style="overflow-wrap:anywhere;white-space:pre-wrap">${esc(reason)}</div></div>`).join('');
}

export async function showPreviousReasons(load) {
  const modal = S.modal;
  if (!modal) return;
  modal.previousReasons = [];
  let items;
  try {
    items = await load();
  } catch (error) {
    if (S.modal === modal) toast(error.message, 'err');
    return;
  }
  if (S.modal !== modal) return;
  modal.previousReasons = items;
  const history = g('previous-reasons');
  if (history) {
    history.innerHTML = previousReasonsHtml(items);
    history.hidden = !items.length;
  }
}

export function modalV() {
  const m = S.modal;
  if (!m) return '';
  const fld = (f) => {
    let c;
    if (f.t === 'dmy') return dmyH(f);
    if (f.t === 'rmem') return rmemH(f);
    if (f.t === 'chips')
      return `<div class="fw chips">${f.items.map((c) => `<button type="button" class="fc" data-a="chip" data-k="${esc(c.k)}" data-v="${esc(c.v)}" ${c.k2 ? `data-k2="${c.k2}" data-v2="${c.v2}"` : ''}>${esc(c.l)}</button>`).join('')}</div>`;
    if (f.t === 'select')
      c = `<select data-k="${f.k}" ${f.ro ? 'disabled' : ''}>${f.o.map((o) => `<option value="${esc(o[0])}" ${o[0] == f.v ? 'selected' : ''} ${o[2] ? 'disabled' : ''}>${esc(o[1])}</option>`).join('')}</select>`;
    else if (f.t === 'textarea')
      c = `<textarea data-k="${f.k}" rows="${f.rows || 8}" ${f.ro ? 'readonly' : ''}>${esc(f.v)}</textarea>`;
    else
      c = `<input data-k="${f.k}" type="${f.t || 'text'}" value="${esc(f.v)}" ${f.ro ? 'readonly' : ''} ${f.s ? `step="${f.s}"` : ''} ${f.gate ? 'data-gate autocomplete="off" placeholder="DELETE"' : ''}>`;
    const w =
      f.copy && !f.ro
        ? `<span class="ir">${c}<button type="button" class="btn g s" data-a="cpall" data-k="${f.k}">${t('applyall')}</button></span>`
        : f.eye
          ? `<span class="pwm">${c}<button type="button" class="eye" data-a="eyem" data-k="${f.k}" aria-label="Show password">${ic('eye')}</button></span>`
          : c;
    return `<label class="${f.full ? 'fw' : ''}">${esc(f.l)}${w}</label>${f.meter ? `<div class="mt" id="mtw2" hidden><i id="mi2"></i></div><div class="sm mu" id="mx2" style="margin-top:6px" hidden></div>` : ''}`;
  };
  return `<div class="ov" data-a="mclose"><form class="md ${m.wide ? 'wide' : ''}"><h3>${esc(m.title)}</h3>${m.msg ? `<div class="mu">${esc(m.msg)}</div>` : ''}${m.pre ? m.pre() : ''}${m.grid ? '<div class="mg">' : ''}${(m.f || []).map(fld).join('')}${m.grid ? '</div>' : ''}${m.qf ? `<div class="qf"><div><b>${t('qfa')}</b><div class="mu sm">${t('qfh')}</div></div><span class="ir"><input id="qfv" type="number" step="0.25" min="0" max="5" value="0"><button type="button" class="btn s" data-a="qfapply">${t('apply')}</button></span></div>` : ''}${m.dm && needR(S.month) ? `<label>${t('reason')}<input data-k="rs" type="text" autocomplete="off"></label>` : ''}${m.reasonHistory ? `<div id="previous-reasons" aria-label="${t('previousReason')}" ${m.previousReasons?.length ? '' : 'hidden'}>${previousReasonsHtml(m.previousReasons || [])}</div>` : ''}<div class="err" id="me"></div><div class="mb">${m.alt ? `<button type="button" class="btn g ${m.alt.cls || ''}" data-a="malt">${esc(m.alt.l)}</button>` : ''}<span style="flex:1"></span><button type="button" class="btn g" data-a="mx">${t('cancel')}</button><button type="submit" id="mok" class="btn ${m.danger ? 'd' : ''}" data-a="mok" ${m.gate ? 'disabled' : ''}>${m.ok || t('save')}</button></div></form></div>`;
}
