// Real calendar in Asia/Dhaka; automatic month/year rollover, historical years.

/* ===== calendar: real date in Asia/Dhaka, automatic rollover =====
   CUR = current month key, TODAY = real day-of-month. Nothing hardcoded:
   in Jan 2027 CUR is '2027-01' on Dashboard, Meal Sheet, Bazar, Analytics,
   Settlement/statement, Room and the month selector. Selectable window is
   all supported past years through the current month. */
const _p2 = (n) => String(n).padStart(2, '0');
export const DN = new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Dhaka' }); // YYYY-MM-DD (Dhaka)
export const CUR = DN.slice(0, 7),
  TODAY = +DN.slice(8, 10),
  CURY = +DN.slice(0, 4),
  CURMO = +DN.slice(5, 7);
export const RET_MIN = '2000-01'; // matches the backend supported year range
export const shiftMonth = (k, n) => {
  const t = +k.slice(0, 4) * 12 + (+k.slice(5) - 1) + n;
  return Math.floor(t / 12) + '-' + _p2((t % 12) + 1);
};
export const pm = (k) => shiftMonth(k, -1),
  nx = (k) => shiftMonth(k, 1),
  PREV = pm(CUR);
export const clampMonth = (k) => (!k || k < RET_MIN ? RET_MIN : k > CUR ? CUR : k);

export const CY = +CUR.slice(0, 4);
export const YEARS = Array.from({ length: CY - 2000 + 1 }, (_, i) => CY - i);

/** Shift a YYYY-MM + day by delta days using UTC calendar math (DST-safe). */
export function shiftDate(ym, day, delta) {
  const y = +ym.slice(0, 4),
    mo = +ym.slice(5, 7) - 1,
    dt = new Date(Date.UTC(y, mo, day + delta)),
    ny = dt.getUTCFullYear(),
    nm = dt.getUTCMonth() + 1;
  return {
    ym: `${ny}-${_p2(nm)}`,
    y: ny,
    mo: nm,
    day: dt.getUTCDate(),
    wd: (dt.getUTCDay() + 1) % 7,
  };
}
