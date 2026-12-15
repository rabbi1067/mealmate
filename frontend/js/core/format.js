// Localized number/date formatting (EN/BN digits, Asia/Dhaka).
import { pad } from './utils.js';
import { bn } from '../i18n/i18n.js';
import { MF, MN } from '../i18n/months.js';
import { S } from '../state/store.js';

export const fx = (n, d = 2) => {
  const v = +n || 0;
  return (v < 0 ? '-' : '') + '৳' + bn(Math.abs(v).toLocaleString('en-US', { minimumFractionDigits: d, maximumFractionDigits: d }));
};
// Compact only navigation amounts. Statements keep the exact monetary value.
export const compactMoney = (amount) =>
  Math.abs(amount) < 10000
    ? fx(amount)
    : '৳' + bn(new Intl.NumberFormat('en-US', {
        notation: 'compact',
        maximumFractionDigits: 1,
      }).format(amount));

export const mf = (x) => bn(+(+x).toFixed(2));

export const MEN = MN[0],
  fd = (m, d) => `${pad(d)} ${MEN[+m.slice(5) - 1]} ${m.slice(0, 4)}`,
  fdl = (m, d) =>
    `${bn(pad(d))} ${MN[S.lang === 'bn' ? 1 : 0][+m.slice(5) - 1]} ${bn(m.slice(0, 4))}`;

export const fmtT = (ts) =>
    bn(
      new Date(ts).toLocaleString('en-GB', {
        timeZone: 'Asia/Dhaka',
        day: '2-digit',
        month: 'short',
        year: 'numeric',
        hour: 'numeric',
        minute: '2-digit',
        hour12: true,
      }),
    ),
  fmtD = (ts) =>
    bn(
      new Date(ts).toLocaleDateString('en-GB', {
        timeZone: 'Asia/Dhaka',
        day: '2-digit',
        month: 'short',
        year: 'numeric',
      }),
    );

export const fmtTm = (ts) =>
  bn(
    new Date(ts).toLocaleString('en-GB', {
      timeZone: 'Asia/Dhaka',
      hour: 'numeric',
      minute: '2-digit',
      hour12: true,
    }),
  );

export const mfull = (m) => MF[S.lang === 'bn' ? 1 : 0][+m.slice(5) - 1] + ' ' + bn(m.slice(0, 4));

export const fm = (n) => fx(n, Math.abs(n - Math.round(n)) < 0.005 ? 0 : 2);

export const mlabelEn = (m) => MEN[+m.slice(5) - 1] + ' ' + m.slice(0, 4);

export const dOnly = (ts) =>
  new Date(ts).toLocaleDateString('en-GB', {
    timeZone: 'Asia/Dhaka',
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  });
