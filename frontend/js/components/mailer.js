import { marsCalc } from '../domain/mars.js';
// Statement + room email composer (Super Admin/Manager only).
import { refreshBootstrap } from '../api/bootstrap.js';
import { apiFetch } from '../api/client.js';
import { setBtnLoading } from './button.js';
import { av } from './icons.js';
import { logoImg } from './logo.js';
import { toast } from './toast.js';
import { fm, fx, mf } from '../core/format.js';
import { draw } from '../core/render.js';
import { esc } from '../core/utils.js';
import { calc } from '../domain/calc.js';
import { rcalc, rname } from '../domain/room.js';
import { bn, t } from '../i18n/i18n.js';
import { MN } from '../i18n/months.js';
import { S, cu, isAdm } from '../state/store.js';

/* ===== professional mailer (settlement + room) ===== */
export function mailRecips(kind) {
  const m = S.month,
    B = S.lang === 'bn',
    nm = (u) => u.n.replace(/[^\w]+/g, '_').replace(/^_|_$/g, '') || 'member' + u.id,
    bal = (d) =>
      d > 0.5
        ? B
          ? `আপনি দিবেন ${fm(d)} টাকা`
          : `You owe ${fm(d)}`
        : d < -0.5
          ? B
            ? `আপনি পাবেন ${fm(-d)} টাকা`
            : `You get back ${fm(-d)}`
          : B
            ? 'হিসাব পরিশোধিত'
            : 'Settled';
  if (kind === 'mars') {
    return marsCalc(m).rows.filter(({ u }) => !u.del && u.s !== 'pending' && u.e);
  }
  if (kind === 'room') {
    const R = rcalc(m);
    return R.rows.map((r) => ({
      u: r.u,
      file: `MealMate-Room-${m}-${nm(r.u)}.pdf`,
      summary: [
        ...R.items.filter((x) => r.sh[x.id] > 0).map((x) => `• ${rname(x)}: ${fm(r.sh[x.id])}`),
        `• ${t('tot')}: ${fm(r.tot)}`,
        `• ${t('paid')}: ${fm(r.paid)}`,
        `• ${bal(r.due)}`,
      ].join('\n'),
    }));
  }
  const c = calc(m);
  return c.rows.map((r) => ({
    u: r.u,
    file: `MealMate-${m}-${nm(r.u)}.pdf`,
    summary: [
      `• ${t('ml')}: ${mf(r.tm)}`,
      `• ${t('rate')}: ${fx(c.rate)}`,
      `• ${t('mc') || t('cost')}: ${fx(r.mc)}`,
      `• ${t('mybz')}: ${fx(r.sp, 0)}`,
      `• ${t('paid')}: ${fx(r.paid, 0)}`,
      `• ${bal(r.due)}`,
    ].join('\n'),
  }));
}
export function openMailer(kind) {
  if (!isAdm()) return;
  const R = mailRecips(kind),
    B = S.lang === 'bn',
    sv = kind === 'mars' ? S.msv : kind === 'room' ? S.rsv : S.sv;
  S.ml = {
    kind,
    sel: sv === 'all' ? R.map((r) => r.u.id) : [+sv],
    sub:
      kind === 'mars'
        ? 'MealMate — ' + t('marsTitle') + ' · {month}'
        : kind === 'room'
        ? B
          ? 'MealMate — {month} মাসের রুমের বিল স্টেটমেন্ট'
          : 'MealMate — Room Bills Statement for {month}'
        : B
          ? 'MealMate — {month} মাসের মিল স্টেটমেন্ট'
          : 'MealMate — Meal Statement for {month}',
    body: B
      ? `প্রিয় {name},\n\n{month} মাসের আপনার ${kind === 'mars' ? 'রুম ও মিলের' : kind === 'room' ? 'রুমের বিলের' : 'মিলের'} বিস্তারিত হিসাব নিচে দেওয়া হলো:\n{summary}\n\nযেকোনো প্রশ্নের জন্য হোয়াটসঅ্যাপ গ্রুপে যোগাযোগ করুন অথবা MealMate ড্যাশবোর্ডে সম্পূর্ণ হিসাব দেখুন।\n\nধন্যবাদ,\n${cu().n}\nMealMate — Engineer Brothers`
      : `Dear {name},\n\nHere is your verified ${kind === 'mars' ? 'combined room and meal' : kind === 'room' ? 'room bills' : 'meal'} statement for {month}:\n{summary}\n\nPlease review your details on the MealMate dashboard or reach out in our WhatsApp group if anything needs adjustment.\n\nBest regards,\n${cu().n}\nMealMate — Engineer Brothers`,
  };
  draw();
}
export function mailV() {
  const ml = S.ml;
  if (!ml) return '';
  const R = mailRecips(ml.kind),
    n = ml.sel.length,
    all = R.length,
    mn = MN[S.lang === 'bn' ? 1 : 0][+S.month.slice(5) - 1] + ' ' + bn(S.month.slice(0, 4));
  return `<div class="mlo" data-a="mlx"><div class="ml"><div class="mlh"><div>${logoImg('h', 'mllogo')}<h3>${t('mltitle')}</h3><div class="mu sm">${t(ml.kind === 'mars' ? 'marsTitle' : ml.kind === 'room' ? 'rstmtT' : 'stmt')} · ${mn}</div></div><button type="button" class="ib2" data-a="mlx2" aria-label="Close">✕</button></div>
<div class="mlb"><div><div class="mlt"><b>${t('mlto')}</b><span class="mu sm">${bn(n)} / ${bn(all)}</span><a class="lk" data-a="mlall">${t(n === all ? 'mlnone' : 'selall')}</a></div><div class="mlr">${R.map(
    (r) => {
      const on = ml.sel.includes(r.u.id);
      return `<label class="mlc ${on ? 'on' : ''}"><input type="checkbox" data-a="mlsel" data-u="${r.u.id}" ${on ? 'checked' : ''}>${av(r.u)}<span class="gr"><b>${esc(r.u.n)}</b><small>${esc(r.u.e)}</small></span></label>`;
    },
  ).join('')}</div></div>
<label class="mlf"><span>${t('msub')}</span><input data-ml="sub" value="${esc(ml.sub)}" autocomplete="off"></label><label class="mlf"><span>${t('mbody')}</span><textarea data-ml="body" rows="5">${esc(ml.body)}</textarea></label>
</div>
<div class="mlfoot"><button class="btn g" data-a="mlx2">${t('cancel')}</button><button class="btn" data-a="mlsend" ${n ? '' : 'disabled'}>✉ ${t('mlsend').replace('{n}', bn(n))}</button></div></div></div>`;
}
let _mailBusy = false;
export async function sendMail(btn) {
  if (_mailBusy || !isAdm() || !S.ml || !S.ml.sel.length) return;
  _mailBusy = true;
  const ml = S.ml;
  setBtnLoading(btn, true, t('mailbusy'));
  try {
    const result = await apiFetch('/api/statements/email', {
      method: 'POST',
      body: {
        kind: ml.kind === 'stmt' ? 'settlement' : ml.kind,
        month: S.month,
        userIds: ml.sel,
        subject: ml.sub,
        body: ml.body,
      },
    });
    S.ml = null;
    draw();
    toast(t('mailQueued').replace('{n}', bn(result.queued)), 'info', true);
    /* Mail is logged server-side; refresh so Activity Log is current. */
    refreshBootstrap(S.month, true)
      .then(() => draw())
      .catch(() => {
        S.apiErr = '';
      });
  } catch (e) {
    setBtnLoading(btn, false);
    toast(e.message || t('mailfail'), 'err', true);
  } finally {
    _mailBusy = false;
  }
}
export function autoGrow() {
  document.querySelectorAll('textarea[data-ml]').forEach((x) => {
    x.style.height = 'auto';
    x.style.height = x.scrollHeight + 'px';
  });
}
