import assert from 'node:assert/strict';
import test from 'node:test';
import { applyBootstrap } from '../js/api/bootstrap.js';
import { clearTokens, setTokens } from '../js/api/client.js';
import {
  getCachedSlipImage,
  invalidateSlipImage,
  loadSlipImage,
} from '../js/api/slip-images.js';
import { S, SLIPS } from '../js/state/store.js';

test('bootstrap maps slip hasImage without embedding image bytes', () => {
  S.month = '2026-11';
  applyBootstrap({
    month: '2026-11',
    slips: [
      {
        id: 1,
        userId: 2,
        month: '2026-11',
        day: 3,
        title: 'Receipt',
        hasImage: true,
        createdAt: '2026-11-03T10:00:00Z',
        updatedAt: '2026-11-04T10:00:00Z',
      },
      {
        id: 2,
        userId: 2,
        month: '2026-11',
        day: 4,
        title: 'No image',
        hasImage: false,
        createdAt: '2026-11-04T10:00:00Z',
      },
    ],
  });
  const withImg = SLIPS.find((x) => x.id === 1);
  assert.equal(withImg.hasImg, true);
  assert.equal(withImg.img, '');
  assert.equal(withImg.ut, Date.parse('2026-11-04T10:00:00Z'));
  assert.equal(SLIPS.find((x) => x.id === 2).hasImg, false);
});

test('slip images load lazily, cache per revision and invalidate', async () => {
  setTokens('access-tok', 'refresh-tok');
  let calls = 0;
  let lastUrl = '';
  let lastAuth = '';
  globalThis.fetch = async (url, init) => {
    calls++;
    lastUrl = url;
    lastAuth = init.headers.Authorization;
    return new Response(
      JSON.stringify({ id: 9, imageData: 'data:image/png;base64,iVBORw0KGgo=' }),
      { headers: { 'Content-Type': 'application/json' } },
    );
  };
  try {
    assert.equal(getCachedSlipImage(9, 'v1'), '');
    const src = await loadSlipImage(9, 'v1');
    assert.equal(src, 'data:image/png;base64,iVBORw0KGgo=');
    assert.equal(calls, 1);
    assert.match(lastUrl, /\/api\/slips\/9\/image$/);
    assert.equal(lastAuth, 'Bearer access-tok');
    assert.equal(getCachedSlipImage(9, 'v1'), src);
    await loadSlipImage(9, 'v1');
    assert.equal(calls, 1, 'cached image is reused for the same revision');
    await loadSlipImage(9, 'v1b');
    assert.equal(calls, 2, 'a new slip revision refetches the image');
    invalidateSlipImage(9);
    assert.equal(getCachedSlipImage(9, 'v1b'), '');
  } finally {
    clearTokens();
    delete globalThis.fetch;
  }
});
