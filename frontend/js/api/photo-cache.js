// Authenticated lazy loader + in-memory cache for profile photos.
// Bulk payloads carry only {hasPhoto, photoVersion}; the data URL is fetched
// on demand from GET /api/users/{id}/photo and cached per user revision.
import { apiFetch } from './client.js';
import { safeImg } from '../core/utils.js';

const _photos = new Map(); // "id|v" -> data URL
const _pending = new Map(); // "id|v" -> Promise<string>
const _failed = new Set(); // "id|v"

const key = (id, v) => `${+id}|${v == null ? 0 : v}`;
const srcOf = (v) => safeImg(v);

export const getCachedPhoto = (id, version) => _photos.get(key(id, version)) || '';

export function invalidatePhoto(id) {
  const k = +id;
  if (!k) return;
  const prefix = k + '|';
  for (const p of [..._photos.keys()]) if (p.startsWith(prefix)) _photos.delete(p);
  for (const p of [..._pending.keys()]) if (p.startsWith(prefix)) _pending.delete(p);
  for (const f of [..._failed]) if (f.startsWith(prefix)) _failed.delete(f);
}

export function clearPhotos() {
  _photos.clear();
  _pending.clear();
  _failed.clear();
}

/** Cache a freshly uploaded/loaded photo under the server-provided version. */
export function putPhoto(id, version, dataUrl) {
  id = +id;
  const src = srcOf(dataUrl);
  if (!id || !src) return '';
  const k = key(id, version);
  _photos.set(k, src);
  _pending.delete(k);
  _failed.delete(k);
  return src;
}

export function loadPhoto(id, version) {
  id = +id;
  if (!id) return Promise.resolve('');
  const cached = getCachedPhoto(id, version);
  if (cached) return Promise.resolve(cached);
  const k = key(id, version);
  if (_pending.has(k)) return _pending.get(k);
  if (_failed.has(k)) return Promise.resolve('');
  const p = apiFetch('/api/users/' + id + '/photo')
    .then((res) => {
      const src = srcOf(res && res.imageData);
      if (src) {
        _photos.set(k, src);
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

/**
 * Fill avatar placeholders ([data-photo][data-pv]) from the cache
 * synchronously, or fetch them lazily on demand. Called once after each render
 * so cached photos appear before the browser paints and uncached ones fill in
 * as their requests complete.
 */
export function hydratePhotos(root) {
  if (!root && typeof document === 'undefined') return;
  const scope = root || document;
  const nodes = scope && scope.querySelectorAll ? scope.querySelectorAll('[data-photo]') : [];
  if (!nodes.length) return;
  const groups = new Map(); // key -> { id, pv, els }
  for (const el of nodes) {
    const id = +el.getAttribute('data-photo');
    const pv = el.getAttribute('data-pv') || '0';
    if (!id) continue;
    const k = key(id, pv);
    let group = groups.get(k);
    if (!group) {
      group = { id, pv, els: [] };
      groups.set(k, group);
    }
    group.els.push(el);
  }
  for (const { id, pv, els } of groups.values()) {
    const apply = (src) => {
      if (!src) return;
      for (const el of els) {
        if (!el.isConnected) continue;
        el.style.backgroundImage = 'url("' + src + '")';
        el.textContent = '';
        el.removeAttribute('data-photo');
        el.removeAttribute('data-pv');
      }
    };
    const cached = getCachedPhoto(id, pv);
    if (cached) {
      apply(cached);
      continue;
    }
    loadPhoto(id, pv).then(apply);
  }
}
