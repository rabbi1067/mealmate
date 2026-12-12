// Lazy CDN libraries (PDF/PNG export, WiFi QR) with CDN fallbacks.

export const LIBS = {
  html2canvas: [
    'https://cdnjs.cloudflare.com/ajax/libs/html2canvas/1.4.1/html2canvas.min.js',
    'https://cdn.jsdelivr.net/npm/html2canvas@1.4.1/dist/html2canvas.min.js',
  ],
  jspdf: [
    'https://cdnjs.cloudflare.com/ajax/libs/jspdf/2.5.1/jspdf.umd.min.js',
    'https://cdn.jsdelivr.net/npm/jspdf@2.5.1/dist/jspdf.umd.min.js',
  ],
  qrcode: [
    'https://cdn.jsdelivr.net/npm/qrcode-generator@1.4.4/qrcode.js',
    'https://unpkg.com/qrcode-generator@1.4.4/qrcode.js',
  ],
};

const _libP = {};
export const loadLib = (name) => {
  if (window[name]) return Promise.resolve();
  if (_libP[name]) return _libP[name];
  const p = new Promise((res, rej) => {
    let i = 0;
    const go = () => {
      if (i >= LIBS[name].length) return rej(new Error(name));
      const sc = document.createElement('script');
      sc.src = LIBS[name][i++];
      sc.onload = () => (window[name] ? res() : go());
      sc.onerror = go;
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
