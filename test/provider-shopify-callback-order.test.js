// Shopify callback ORDER: the HMAC and the shop are checked BEFORE the OAuth state is consumed. A forged callback changes nothing, the
// genuine callback still works, a replay is refused without a second code exchange, and an unknown state is refused without any exchange.
// Synthetic data only: fake app secret, fake shop, fake tokens; the Shopify API is a fake route table (no network).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import { makeRuntime, ENV, M1, tenantOf, connectorRows, sessionRows } from './provider-fixtures.js';

const APP_SECRET = 'SHOPIFY-APP-SECRET-SYNTHETIC-ORDER-0001';
const TOKEN = 'shpat_synthetic_order_token_0001';
const SHOP = 'nordla-order.myshopify.com';
const SHOP_GID = 'gid://shopify/Shop/900077';
const REDIRECT = 'https://staging.example.test/api/connections/shopify/callback';
const ENV_SHOPIFY = { ...ENV, NORDLA_SHOPIFY_APP_CLIENT_ID: 'nordla-app-client-synthetic', NORDLA_SHOPIFY_APP_CLIENT_SECRET: APP_SECRET, NORDLA_SHOPIFY_REDIRECT_URI: REDIRECT };

const sign = (query) => ({ ...query, hmac: createHmac('sha256', APP_SECRET).update(
  Object.keys(query).filter((k) => k !== 'hmac').sort().map((k) => `${k}=${String(query[k]).replace(/%/g, '%25').replace(/&/g, '%26')}`).join('&'),
).digest('hex') });

function routes(counter) {
  return [
    { method: 'POST', url: `${SHOP}/admin/oauth/access_token`, respond: () => { counter.exchanges += 1; return { status: 200, body: { access_token: TOKEN, scope: 'read_orders,read_products,read_inventory,read_locations', expires_in: 3600, refresh_token: 'shprt_order_refresh_0001' } }; } },
    { method: 'POST', url: `${SHOP}/admin/api/2024-10/graphql.json`, respond: { status: 200, body: { data: { shop: { id: SHOP_GID, name: 'Nordla Order', myshopifyDomain: SHOP } } } } },
  ];
}

async function startFor(ctx) {
  const started = await ctx.rt.connectionCenter.startConnect({ tenant: tenantOf(M1), provider: 'shopify', returnTo: '/connections', targetHint: SHOP });
  return new URL(started.authorization_url).searchParams.get('state');
}
const callback = (ctx, query) => ctx.rt.provisioning.handleCallback({ tenant: tenantOf(M1), provider: 'shopify', query });

test('a forged callback (wrong HMAC) with a valid state is refused, consumes nothing, and the genuine callback still succeeds', async () => {
  const counter = { exchanges: 0 };
  const ctx = makeRuntime({ env: ENV_SHOPIFY, routes: routes(counter) });
  const state = await startFor(ctx);
  await assert.rejects(callback(ctx, { code: 'c-forged', shop: SHOP, state, hmac: 'a'.repeat(64) }), /INVALID_STATE|does not match/);
  assert.equal(counter.exchanges, 0, 'no code exchange for a forged callback');
  assert.equal(sessionRows(ctx)[0].status, 'PENDING', 'the pending authorization is NOT consumed');
  assert.equal(connectorRows(ctx).length, 0, 'no credential or connector is written before the signature is valid');
  const ok = await callback(ctx, sign({ code: 'c-genuine', shop: SHOP, state, timestamp: '1700000000' }));
  assert.equal(ok.status, 'AUTHORIZED');
  assert.equal(counter.exchanges, 1, 'exactly one exchange, for the genuine callback');
  assert.equal(JSON.stringify(ok).includes(TOKEN), false, 'the token never leaves the server');
});

test('replaying the valid callback is refused and does not exchange the code a second time', async () => {
  const counter = { exchanges: 0 };
  const ctx = makeRuntime({ env: ENV_SHOPIFY, routes: routes(counter) });
  const state = await startFor(ctx);
  const query = sign({ code: 'c-replay', shop: SHOP, state, timestamp: '1700000000' });
  await callback(ctx, query);
  assert.equal(counter.exchanges, 1);
  await assert.rejects(callback(ctx, query), /INVALID_STATE|already used/);
  assert.equal(counter.exchanges, 1, 'no second code exchange on replay');
});

test('an unknown state with a VALID HMAC is refused and nothing is exchanged', async () => {
  const counter = { exchanges: 0 };
  const ctx = makeRuntime({ env: ENV_SHOPIFY, routes: routes(counter) });
  await startFor(ctx); // a real pending authorization exists; the forged one names a different state
  await assert.rejects(callback(ctx, sign({ code: 'c-unknown', shop: SHOP, state: 'synthetic-unknown-state-0001', timestamp: '1700000000' })), /INVALID_STATE|does not match/);
  assert.equal(counter.exchanges, 0);
  assert.equal(connectorRows(ctx).length, 0);
});

test('a forged DENIAL (error parameter, wrong HMAC) cannot deny the pending authorization', async () => {
  const counter = { exchanges: 0 };
  const ctx = makeRuntime({ env: ENV_SHOPIFY, routes: routes(counter) });
  const state = await startFor(ctx);
  await assert.rejects(callback(ctx, { error: 'access_denied', shop: SHOP, state, hmac: 'b'.repeat(64) }), /INVALID_STATE|does not match/);
  assert.equal(sessionRows(ctx)[0].status, 'PENDING');
  const ok = await callback(ctx, sign({ code: 'c-after-forgery', shop: SHOP, state, timestamp: '1700000000' }));
  assert.equal(ok.status, 'AUTHORIZED');
  assert.equal(counter.exchanges, 1);
});

test('a callback for another shop with a valid signature for that shop is refused before consumption (shop must match the authorization)', async () => {
  const counter = { exchanges: 0 };
  const ctx = makeRuntime({ env: ENV_SHOPIFY, routes: routes(counter) });
  const state = await startFor(ctx);
  await assert.rejects(callback(ctx, sign({ code: 'c-other-shop', shop: 'other-order.myshopify.com', state, timestamp: '1700000000' })), /INVALID_STATE|does not match/);
  assert.equal(counter.exchanges, 0);
  assert.equal(sessionRows(ctx)[0].status, 'PENDING');
});

// ---- other providers: the order they had before the Shopify change is preserved (no appConfigFor before the expiry check)
test('an instagram callback with an UNKNOWN state is refused as before (INVALID_STATE), and nothing is written', async () => {
  const ctx = makeRuntime({});
  await ctx.rt.connectionCenter.startConnect({ tenant: tenantOf(M1), provider: 'instagram', returnTo: '/connections' });
  await assert.rejects(ctx.rt.provisioning.handleCallback({ tenant: tenantOf(M1), provider: 'instagram', query: { code: 'c-x', state: 'synthetic-unknown-ig-state' } }), /INVALID_STATE|does not match/);
  assert.equal(connectorRows(ctx).length, 0);
});

test('an instagram callback on an EXPIRED state still answers SESSION_EXPIRED (the expiry check is unchanged for other providers)', async () => {
  const ctx = makeRuntime({});
  const started = await ctx.rt.connectionCenter.startConnect({ tenant: tenantOf(M1), provider: 'instagram', returnTo: '/connections' });
  const state = new URL(started.authorization_url).searchParams.get('state');
  ctx.clock.t += 11 * 60_000; // the authorisation lasts 10 minutes
  await assert.rejects(ctx.rt.provisioning.handleCallback({ tenant: tenantOf(M1), provider: 'instagram', query: { code: 'c-late', state } }), /expired/);
  assert.equal(connectorRows(ctx).length, 0);
});
