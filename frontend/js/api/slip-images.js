// Authenticated lazy loader + small in-memory cache for slip images.
// Bootstrap only carries {hasImage}; the full image data URL is fetched on
// demand from GET /api/slips/{id}/image and cached per slip revision.
import { apiFetch } from './client.js';
import { safeImg } from '../core/utils.js';

const _imgs = new Map(); // "id|v" -> data URL
const _pending = new Map(); // "id|v" -> Promise<string>
const _failed = new Set(); // "id|v"

const key = (id, v) => `${id}|${v || ''}`;
const ver = (v) => String(v == null ? '' : v);

export const getCachedSlipImage = (id, version) => {
  return _imgs.get(key(+id, ver(version))) || '';
};

export function invalidateSlipImage(id) {
  const k = +id;
  const prefix = k + '|';
  for (const p of [..._imgs.keys()]) if (p.startsWith(prefix)) _imgs.delete(p);
  for (const p of [..._pending.keys()]) if (p.startsWith(prefix)) _pending.delete(p);
  for (const f of [..._failed]) if (f.startsWith(prefix)) _failed.delete(f);
}

export function clearSlipImages() {
  _imgs.clear();
  _pending.clear();
  _failed.clear();
}

export function loadSlipImage(id, version) {
  id = +id;
  if (!id) return Promise.resolve('');
  const v = ver(version);
  const cached = getCachedSlipImage(id, v);
  if (cached) return Promise.resolve(cached);
  const k = key(id, v);
  if (_pending.has(k)) return _pending.get(k);
  if (_failed.has(k)) return Promise.resolve('');
  const p = apiFetch('/api/slips/' + id + '/image')
    .then((res) => {
      const src = safeImg(res && (res.imageData || res.img));
      if (src) {
        _imgs.set(k, src);
        _failed.delete(k);
      } else {
        _failed.add(k);
      }
      return src || '';
    })
    .catch((err) => {
      // Permission/not-found errors are permanent; transient failures retry later.
      if (err && [400, 403, 404].includes(err.status)) _failed.add(k);
      return '';
    })
    .finally(() => {
      if (_pending.get(k) === p) _pending.delete(k);
    });
  _pending.set(k, p);
  return p;
}
