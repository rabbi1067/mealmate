// Pure helpers with no app state.

export const safeImg = (v) => {
  v = String(v || '');
  return /^(data:image\/(png|jpe?g|webp);base64,[A-Za-z0-9+/=]+|https:\/\/[^\s"'()<>]+)$/.test(v)
    ? v
    : '';
};

export const emailOk = (e) => /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(e || '');

export const sum = (a) => a.reduce((x, y) => x + y, 0);
export const g = (id) => document.getElementById(id);

export const dim = (m) => new Date(+m.slice(0, 4), +m.slice(5), 0).getDate(),
  pad = (n) => String(n).padStart(2, '0');

export const esc = (s) =>
  String(s == null ? '' : s)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
