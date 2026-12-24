import assert from 'node:assert/strict';
import test from 'node:test';
import { apiFetch } from '../js/api/client.js';
import { S } from '../js/state/store.js';

const blocked = () =>
  Response.json(
    {
      error: {
        code: 'MAIL_TRANSPORT_UNREACHABLE',
        message: 'Outbound SMTP is unreachable from this server.',
      },
    },
    { status: 503 },
  );

test('blocked SMTP 503 surfaces an actionable localized email error', async () => {
  globalThis.fetch = async () => blocked();
  const prev = S.lang;
  try {
    S.lang = 'en';
    await assert.rejects(
      apiFetch('/api/statements/email', { method: 'POST', body: {} }),
      (e) =>
        e.status === 503 &&
        e.code === 'MAIL_TRANSPORT_UNREACHABLE' &&
        /RESEND_API_KEY/.test(e.message) &&
        /MAIL_FROM/.test(e.message),
    );
    S.lang = 'bn';
    await assert.rejects(
      apiFetch('/api/statements/email', { method: 'POST', body: {} }),
      (e) =>
        e.code === 'MAIL_TRANSPORT_UNREACHABLE' &&
        /RESEND_API_KEY/.test(e.message) &&
        /[\u0980-\u09FF]/.test(e.message),
    );
  } finally {
    S.lang = prev;
  }
});
