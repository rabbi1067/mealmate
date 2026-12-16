// Lazy CDN libraries (PDF/PNG export, WiFi QR) with CDN fallbacks.
// Every build is pinned to an exact version + Subresource Integrity hash
// (with crossOrigin="anonymous") so a compromised CDN cannot inject code.

const HTML2CANVAS_SRI = 'sha384-ZZ1pncU3bQe8y31yfZdMFdSpttDoPmOZg2wguVK9almUodir1PghgT0eY7Mrty8H';
const JSPDF_SRI = 'sha384-JcnsjUPPylna1s1fvi1u12X5qjY5OL56iySh75FdtrwhO/SWXgMjoVqcKyIIWOLk';
const QRCODE_SRI = 'sha384-8FWZA6BGMXhsfO+BLtrJK0We6gg5o1JyO8xQm6peWDEUs17ACA5ziE/NIAkl9z2k';

export const LIBS = {
  html2canvas: [
    {
      src: 'https://cdnjs.cloudflare.com/ajax/libs/html2canvas/1.4.1/html2canvas.min.js',
      integrity: HTML2CANVAS_SRI,
    },
    {
      src: 'https://cdn.jsdelivr.net/npm/html2canvas@1.4.1/dist/html2canvas.min.js',
      integrity: HTML2CANVAS_SRI,
    },
  ],
  jspdf: [
    {
      src: 'https://cdnjs.cloudflare.com/ajax/libs/jspdf/2.5.1/jspdf.umd.min.js',
      integrity: JSPDF_SRI,
    },
    {
      src: 'https://cdn.jsdelivr.net/npm/jspdf@2.5.1/dist/jspdf.umd.min.js',
      integrity: JSPDF_SRI,
    },
  ],
  qrcode: [
    {
      src: 'https://cdn.jsdelivr.net/npm/qrcode-generator@1.4.4/qrcode.js',
      integrity: QRCODE_SRI,
    },
    {
      src: 'https://unpkg.com/qrcode-generator@1.4.4/qrcode.js',
      integrity: QRCODE_SRI,
    },
  ],
};

const _libP = {};
export const loadLib = (name) => {
  if (window[name]) return Promise.resolve();
  if (_libP[name]) return _libP[name];
  const p = new Promise((res, rej) => {
    const entries = LIBS[name];
    if (!entries || !entries.length) return rej(new Error(name));
    let i = 0;
    const go = () => {
      if (i >= entries.length) return rej(new Error(name));
      const entry = entries[i++];
      const sc = document.createElement('script');
      sc.src = entry.src;
      if (entry.integrity) sc.integrity = entry.integrity;
      sc.crossOrigin = 'anonymous';
      sc.referrerPolicy = 'no-referrer';
      sc.onload = () => (window[name] ? res() : go());
      sc.onerror = () => {
        sc.remove();
        go();
      };
      document.head.appendChild(sc);
    };
    go();
  });
  _libP[name] = p;
  p.catch(() => {
    if (_libP[name] === p) delete _libP[name];
  });
  return p;
};

export const ensureLibs = async (kind) => {
  await loadLib('html2canvas');
  if (kind === 'pdf') await loadLib('jspdf');
};
