// Shopify token expiry and revocation: a rejected token is discarded and renewed once; a store that still refuses is
// reported as REAUTH_REQUIRED (the merchant must reconnect); a reconnected store works again. No secret is logged.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createShopifyClient } from '../src/shopify/client.js';

const CONFIG = { shopDomain: 'habb-test.myshopify.com', clientId: 'cid', clientSecret: 'csecret', apiVersion: '2026-01' };
const json = (status, body) => ({ ok: status >= 200 && status < 300, status, text: async () => JSON.stringify(body), json: async () => body });

/** A fake store: tokens are issued by a counter; `accepted` decides which token value the Admin API accepts. */
function fakeStore({ accepted = () => true, exchangeStatus = 200 } = {}) {
  const calls = { exchange: 0, graphql: 0 }; let issued = 0; const tokens = [];
  const fetchImpl = async (url, opts) => {
    if (String(url).endsWith('/admin/oauth/access_token')) {
      calls.exchange += 1;
      if (exchangeStatus !== 200) return json(exchangeStatus, { error: 'invalid_client' });
      issued += 1; const t = `tok-${issued}`; tokens.push(t);
      return json(200, { access_token: t, expires_in: 3600 });
    }
    calls.graphql += 1;
    const sent = opts.headers['X-Shopify-Access-Token'];
    if (!accepted(sent)) return json(401, { errors: '[API] Invalid API key or access token (unrecognized login or wrong password)' });
    return json(200, { data: { shop: { name: 'HABB' } } });
  };
  return { fetchImpl, calls, tokens };
}

test('an expired token is renewed once and the request succeeds (no reconnection needed)', async () => {
  const store = fakeStore({ accepted: (t) => t === 'tok-2' }); // tok-1 has expired on Shopify's side
  const client = createShopifyClient(CONFIG, { fetchImpl: store.fetchImpl });
  const data = await client.graphql('{ shop { name } }');
  assert.equal(data.shop.name, 'HABB');
  assert.equal(store.calls.exchange, 2, 'a second token was requested after the 401');
});

test('a store that still refuses after a fresh token is REAUTH_REQUIRED, and the rejected token is not kept', async () => {
  const store = fakeStore({ accepted: () => false });
  const client = createShopifyClient(CONFIG, { fetchImpl: store.fetchImpl });
  await assert.rejects(client.graphql('{ shop { name } }'), (e) => e.code === 'REAUTH_REQUIRED' && e.status === 401);
  const before = store.calls.exchange;
  await assert.rejects(client.graphql('{ shop { name } }'), (e) => e.code === 'REAUTH_REQUIRED');
  assert.ok(store.calls.exchange > before, 'the next call does not reuse the rejected token');
});

test('a rejected client secret at the token endpoint is REAUTH_REQUIRED (the merchant must reconnect)', async () => {
  const store = fakeStore({ exchangeStatus: 401 });
  const client = createShopifyClient(CONFIG, { fetchImpl: store.fetchImpl });
  await assert.rejects(client.graphql('{ shop { name } }'), (e) => e.code === 'REAUTH_REQUIRED');
});

test('reconnection: after REAUTH_REQUIRED, once the store accepts the app again, the same client works', async () => {
  let reconnected = false;
  const store = fakeStore({ accepted: () => reconnected });
  const client = createShopifyClient(CONFIG, { fetchImpl: store.fetchImpl });
  await assert.rejects(client.graphql('{ shop { name } }'), (e) => e.code === 'REAUTH_REQUIRED');
  reconnected = true; // the merchant reconnected the store
  assert.equal((await client.graphql('{ shop { name } }')).shop.name, 'HABB');
});

test('secrets never appear in the error message', async () => {
  const store = fakeStore({ exchangeStatus: 401 });
  const client = createShopifyClient(CONFIG, { fetchImpl: store.fetchImpl });
  await assert.rejects(client.graphql('{ shop { name } }'), (e) => !String(e.message).includes('csecret') && !String(e.stack ?? '').includes('csecret'));
});
