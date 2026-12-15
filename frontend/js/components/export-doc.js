// Statement/room paper -> PDF/PNG via lazy html2canvas + jsPDF.
import { setBtnLoading } from './button.js';
import { toast } from './toast.js';
import { ensureLibs } from '../core/libs.js';
import { log } from '../domain/activity.js';
import { t } from '../i18n/i18n.js';
import { S } from '../state/store.js';

let _expBusy = false;
export async function exportDoc(kind, html, fname, la, lt) {
  if (_expBusy) return;
  _expBusy = true;
  const sel = '[data-a=pdf],[data-a=png],[data-a=rpdf],[data-a=rpng],[data-a=marspdf],[data-a=marspng]';
  document.querySelectorAll(sel).forEach((b) => setBtnLoading(b, true, t('pdfbusy')));
  let el;
  try {
    toast(t('pdfbusy'));
    await ensureLibs(kind);
    el = document.createElement('div');
    el.className = 'paper pdf';
    el.style.cssText = 'position:fixed;left:-10000px;top:0;width:820px';
    el.innerHTML = html;
    document.body.appendChild(el);
    if (document.fonts && document.fonts.ready) await document.fonts.ready;
    await Promise.all(
      [...el.querySelectorAll('img')].map((i) =>
        i.complete ? 0 : i.decode ? i.decode().catch(() => {}) : 0,
      ),
    );
    const cv = await html2canvas(el, { scale: 2, backgroundColor: '#ffffff', windowWidth: 900 });
    let data;
    if (kind === 'png') data = await new Promise((r) => cv.toBlob(r, 'image/png'));
    else {
      const pdf = new window.jspdf.jsPDF('p', 'pt', 'a4'),
        pw = pdf.internal.pageSize.getWidth(),
        ph = pdf.internal.pageSize.getHeight(),
        k = pw / cv.width,
        sh = Math.floor(ph / k);
      let y = 0;
      while (y < cv.height) {
        const hh = Math.min(sh, cv.height - y),
          c2 = document.createElement('canvas');
        c2.width = cv.width;
        c2.height = hh;
        c2.getContext('2d').drawImage(cv, 0, y, cv.width, hh, 0, 0, cv.width, hh);
        if (y) pdf.addPage();
        pdf.addImage(c2.toDataURL('image/jpeg', 0.92), 'JPEG', 0, 0, pw, hh * k);
        y += hh;
      }
      data = pdf.output('blob');
    }
    await S.dl.save({ filename: `${fname}.${kind}`, data });
    log(la, lt, null, '—', kind.toUpperCase());
    toast(t('pdfok'));
  } catch (e) {
    if (!e || e.code !== 'declined') toast(t('pdfno'));
  } finally {
    _expBusy = false;
    if (el) el.remove();
    document.querySelectorAll(sel).forEach((b) => setBtnLoading(b, false));
  }
}
