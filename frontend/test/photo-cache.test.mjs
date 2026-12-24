import assert from 'node:assert/strict';
import test from 'node:test';
import { applyBootstrap } from '../js/api/bootstrap.js';
import { clearTokens, setTokens } from '../js/api/client.js';
import {
  clearPhotos,
  getCachedPhoto,
  hydratePhotos,
  invalidatePhoto,
  loadPhoto,
  putPhoto,
} from '../js/api/photo-cache.js';
import { av } from '../js/components/icons.js';
import { S, U } from '../js/state/store.js';

const DATA_URL = 'data:image/png;base64,iVBORw0KGgo=';

function fakeAvatarEl(id, pv) {
  return {
    attrs: { 'data-photo': String(id), 'data-pv': String(pv) },
    style: {},
    textContent: 'M',
    isConnected: true,
    getAttribute(k) { return this.attrs[k] ?? null; },
    removeAttribute(k) { delete this.attrs[k]; },
  };
}

test('bootstrap maps hasPhoto/photoVersion without embedding photo bytes', () => {
  clearPhotos();
  S.month = '2026-11';
  applyBootstrap({
    month: '2026-11',
    currentUser: { id: 1, name: 'Admin', role: 'super', status: 'active', hasPhoto: false },
    users: [
      { id: 1, name: 'Admin', role: 'super', status: 'active', hasPhoto: false, photoVersion: 10 },
      { id: 2, name: 'Member', role: 'member', status: 'active', hasPhoto: true, photoVersion: 20 },
    ],
  });
  const admin = U.find((u) => u.id === 1);
  const member = U.find((u) => u.id === 2);
  assert.equal(admin.hp, false);
  assert.equal(member.hp, true);
  assert.equal(member.pv, 20);
  assert.equal(member.pic, '');
});

test('avatars emit lazy photo attributes and inline explicit previews only', () => {
  clearPhotos();
  const lazy = av({ id: 2, n: 'Member', hp: true, pv: 20 });
  assert.match(lazy, /data-photo="2"/);
  assert.match(lazy, /data-pv="20"/);
  assert.doesNotMatch(lazy, /background-image/);
  assert.match(lazy, />M</);

  const preview = av({ id: 2, n: 'Member', hp: true, pv: 20, pic: DATA_URL });
  assert.match(preview, /background-image:url\(&quot;data:image\/png;base64,iVBORw0KGgo=&quot;\)/);
  assert.doesNotMatch(preview, /data-photo/);

  const plain = av({ id: 1, n: 'Admin', hp: false, pv: 10 });
  assert.doesNotMatch(plain, /data-photo/);
});

test('photos load lazily, cache per revision and invalidate on removal', async () => {
  clearPhotos();
  setTokens('access-tok', 'refresh-tok');
  let calls = 0;
  let lastUrl = '';
  let lastAuth = '';
  globalThis.fetch = async (url, init) => {
    calls++;
    lastUrl = url;
    lastAuth = init.headers.Authorization;
    return Response.json({ id: 9, imageData: DATA_URL });
  };
  try {
    assert.equal(getCachedPhoto(9, 1700000000000), '');
    const src = await loadPhoto(9, 1700000000000);
    assert.equal(src, DATA_URL);
    assert.equal(calls, 1);
    assert.match(lastUrl, /\/api\/users\/9\/photo$/);
    assert.equal(lastAuth, 'Bearer access-tok');
    assert.equal(getCachedPhoto(9, 1700000000000), DATA_URL);
    await loadPhoto(9, 1700000000000);
    assert.equal(calls, 1, 'cached photo is reused for the same revision');
    await loadPhoto(9, 1700000000001);
    assert.equal(calls, 2, 'a new photo revision refetches');
    invalidatePhoto(9);
    assert.equal(getCachedPhoto(9, 1700000000001), '');

    // Removing a photo in a later bootstrap drops cached bytes immediately.
    putPhoto(9, 1700000000002, DATA_URL);
    assert.equal(getCachedPhoto(9, 1700000000002), DATA_URL);
    applyBootstrap({
      month: S.month,
      currentUser: { id: 9, name: 'Member', role: 'member', status: 'active', hasPhoto: false, photoVersion: 3 },
      users: [{ id: 9, name: 'Member', role: 'member', status: 'active', hasPhoto: false, photoVersion: 3 }],
    });
    assert.equal(getCachedPhoto(9, 1700000000002), '');
  } finally {
    clearTokens();
    clearPhotos();
    delete globalThis.fetch;
  }
});

test('hydratePhotos applies cached and lazily fetched images to placeholders', async () => {
  clearPhotos();
  setTokens('access-tok', 'refresh-tok');
  globalThis.fetch = async () => Response.json({ id: 5, imageData: DATA_URL });
  try {
    putPhoto(4, 1, DATA_URL);
    const cachedEl = fakeAvatarEl(4, 1);
    const lazyEl = fakeAvatarEl(5, 2);
    const root = { querySelectorAll: () => [cachedEl, lazyEl] };

    hydratePhotos(root);
    // Cached photos apply synchronously, before the browser paints.
    assert.match(cachedEl.style.backgroundImage, /data:image\/png;base64,iVBORw0KGgo=/);
    assert.equal(cachedEl.textContent, '');
    assert.equal(cachedEl.getAttribute('data-photo'), null);
    assert.equal(lazyEl.style.backgroundImage, undefined);

    await new Promise((resolve) => setTimeout(resolve, 0));
    assert.match(lazyEl.style.backgroundImage, /data:image\/png;base64,iVBORw0KGgo=/);
    assert.equal(lazyEl.textContent, '');
    assert.equal(lazyEl.getAttribute('data-photo'), null);
  } finally {
    clearTokens();
    clearPhotos();
    delete globalThis.fetch;
  }
});
