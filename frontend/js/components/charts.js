// Dependency-free SVG charts + palette.
import { fx, mf } from '../core/format.js';
import { esc, sum } from '../core/utils.js';
import { bn, t } from '../i18n/i18n.js';

export const COL = ['var(--gt)', 'var(--pt)', 'var(--lt)', '#c49a1c', '#3f8a96', '#8a5a9e'];

export const nice = (m) => {
  const p = Math.pow(10, Math.floor(Math.log10(m))),
    r = m / p;
  return (r <= 1 ? 1 : r <= 2 ? 2 : r <= 5 ? 5 : 10) * p;
};

export function grid(W, h, pl, pt, pb, nx) {
  let s = '';
  for (let i = 0; i <= 4; i++) {
    const y = pt + (h - pt - pb) * (1 - i / 4);
    s += `<line x1="${pl}" x2="${W}" y1="${y}" y2="${y}" stroke="var(--ln)"/><text x="${pl - 6}" y="${y + 3}" text-anchor="end">${bn(+((nx * i) / 4).toFixed(1))}</text>`;
  }
  return s;
}

export function bar(v, lb, h = 190, col = 'var(--ac)') {
  const W = 640,
    pl = 40,
    pb = 20,
    pt = 8,
    n = v.length,
    nx = nice(Math.max(...v, 1)),
    bw = (W - pl) / n;
  let s = `<svg class="cv" viewBox="0 0 ${W} ${h}">` + grid(W, h, pl, pt, pb, nx);
  v.forEach((x, i) => {
    const bh = (x / nx) * (h - pt - pb);
    s += `<rect x="${pl + i * bw + bw * 0.15}" y="${h - pb - bh}" width="${bw * 0.7}" height="${bh}" rx="2" fill="${col}"><title>${esc(lb[i])}: ${mf(x)}</title></rect>`;
    if (n <= 14 || i % Math.ceil(n / 14) === 0)
      s += `<text x="${pl + i * bw + bw / 2}" y="${h - 6}" text-anchor="middle">${esc(lb[i])}</text>`;
  });
  return s + '</svg>';
}

export function line(v, lb, h = 190) {
  const W = 640,
    pl = 40,
    pb = 20,
    pt = 8,
    n = v.length,
    P = v
      .map((x, i) => (x == null ? null : [pl + ((i + 0.5) * (W - pl)) / n, x, i]))
      .filter(Boolean);
  if (!P.length) return `<div class="es">${t('nodata')}</div>`;
  const nx = nice(Math.max(...P.map((p) => p[1]), 1)),
    Y = (x) => pt + (h - pt - pb) * (1 - x / nx),
    d = P.map((p, i) => (i ? 'L' : 'M') + p[0].toFixed(1) + ' ' + Y(p[1]).toFixed(1)).join('');
  return (
    `<svg class="cv" viewBox="0 0 ${W} ${h}">` +
    grid(W, h, pl, pt, pb, nx) +
    `<path d="${d}L${P[P.length - 1][0]} ${h - pb}L${P[0][0]} ${h - pb}Z" fill="var(--pt)" opacity=".12"/><path d="${d}" fill="none" stroke="var(--pt)" stroke-width="2"/>` +
    P.map(
      (p) =>
        `<circle cx="${p[0]}" cy="${Y(p[1])}" r="3" fill="var(--pt)"><title>${esc(lb[p[2]])}: ${fx(p[1])}</title></circle>`,
    ).join('') +
    P.filter((p) => n <= 14 || p[2] % Math.ceil(n / 14) === 0)
      .map((p) => `<text x="${p[0]}" y="${h - 6}" text-anchor="middle">${esc(lb[p[2]])}</text>`)
      .join('') +
    '</svg>'
  );
}

export function hb(items) {
  const mx = Math.max(...items.map((i) => i.v), 1);
  return items
    .map(
      (i) =>
        `<div class="hb"><span>${esc(i.l)}</span><div><i style="width:${(i.v / mx) * 100}%;background:${i.c}"></i></div><b>${i.t || fx(i.v, 0)}</b></div>`,
    )
    .join('');
}

export function donut(items) {
  const T_ = sum(items.map((i) => i.v)) || 1,
    R = 52,
    C = 2 * Math.PI * R;
  let off = 0;
  const arcs = items
    .map((i) => {
      const len = (i.v / T_) * C,
        s = `<circle r="${R}" cx="70" cy="70" fill="none" stroke="${i.c}" stroke-width="22" stroke-dasharray="${len} ${C - len}" stroke-dashoffset="${-off}" transform="rotate(-90 70 70)"><title>${esc(i.l)}: ${mf(i.v)}</title></circle>`;
      off += len;
      return s;
    })
    .join('');
  return `<div class="dn"><svg viewBox="0 0 140 140" width="180">${arcs}<text x="70" y="70" text-anchor="middle" style="font-size:18px;fill:var(--tx)">${mf(T_)}</text><text x="70" y="86" text-anchor="middle">${t('tmeals')}</text></svg><div style="min-width:150px">${items.map((i) => `<div class="lg2"><i style="background:${i.c}"></i>${esc(i.l)}<b>${Math.round((i.v / T_) * 100)}%</b></div>`).join('')}</div></div>`;
}
