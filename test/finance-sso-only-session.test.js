// SSO-only: the session endpoint tells the page that the token form must not be shown, and still gives the way back to Nordla.
import test from 'node:test';
import assert from 'node:assert/strict';
import { startApp } from './finance-dashboard-helpers.js';
import { K_FINANCE } from './fixtures/sso-test-keys.js';

const sso = { secret: K_FINANCE, checkAccess: async () => ({ ok: true, role: 'OWNER' }) };

test('SSO-only: an anonymous page is told to open Finance from Nordla, with the way back', async () => {
  const a = await startApp({ merchantId: 'merchant-test-1', deps: { ssoOnly: true, homeUrl: 'https://nordla.example.app', sso } });
  try {
    const s = await (await fetch(`${a.base}/api/session?include=settings`)).json();
    assert.deepEqual(s, { authenticated: false, ssoOnly: true, nordlaHome: 'https://nordla.example.app' });
  } finally { await a.close(); }
});

test('without SSO-only: the anonymous page keeps the token form (ssoOnly false)', async () => {
  const a = await startApp({ merchantId: 'merchant-test-1' });
  try {
    const s = await (await fetch(`${a.base}/api/session`)).json();
    assert.deepEqual(s, { authenticated: false }); // unchanged response outside SSO-only mode
  } finally { await a.close(); }
});
