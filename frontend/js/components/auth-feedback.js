// Auth form error line (shared by the auth page and the auth API calls).
import { g } from '../core/utils.js';
import { S } from '../state/store.js';

export const aerr = (m, id) => {
  const e = g('ae');
  if (e) {
    e.textContent = m;
    e.hidden = false;
  }
  document.querySelectorAll('.auth input[aria-invalid]').forEach((i) => {
    i.removeAttribute('aria-invalid');
    i.removeAttribute('aria-describedby');
  });
  const f = id && g(id);
  if (f) {
    f.setAttribute('aria-invalid', 'true');
    f.setAttribute('aria-describedby', 'ae');
    f.focus();
  }
};

export const aclear = () => {
  const e = g('ae');
  if (e && !S.note) {
    e.textContent = '';
    e.hidden = true;
  }
  document.querySelectorAll('.auth input[aria-invalid]').forEach((i) => {
    i.removeAttribute('aria-invalid');
    i.removeAttribute('aria-describedby');
  });
};
