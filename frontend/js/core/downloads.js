// File saving: native browser download; the host downloads API replaces
// it when present (see main.js).
import { S } from '../state/store.js';

/* downloads: native browser save always works; the Claude downloads API replaces it when present */
export const nativeDl = {
  save: async (o) => {
    const blob = o.data instanceof Blob ? o.data : new Blob([o.data]);
    const url = URL.createObjectURL(blob),
      a = document.createElement('a');
    a.href = url;
    a.download = o.filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 4000);
  },
};
S.dl = nativeDl;
