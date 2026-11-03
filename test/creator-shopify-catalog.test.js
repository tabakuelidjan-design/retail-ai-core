// The Creator's product picker over a REAL Shopify connector (read only): what it asks, what it lists, what it never touches. Fake connector: no network, no credential.
import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { createShopifyCatalog, CREATOR_CATALOG_QUERY, CATALOG_PAGE, CATALOG_VARIANTS, CATALOG_MAX_PRODUCTS, CatalogUnavailable } from '../src/creative-autonomy/creator/shopify-catalog.js';
import { createCreatorApp } from '../src/creative-autonomy/creator/app.js';

const product = (n, over = {}) => ({ id: `gid://shopify/Product/${n}`, title: `Produit ${String(n).padStart(3, '0')}`, status: 'ACTIVE', variants: { nodes: [{ id: `gid://shopify/ProductVariant/${n}1`, title: 'Noir', price: '25.00' }, { id: `gid://shopify/ProductVariant/${n}2`, title: 'Blanc / 10000mAh', price: '19.9' }] }, ...over });
function fakeShopify(pages, { currency = 'EUR', fail = null } = {}) {
  const calls = [];
  return { calls, kind: 'shopify', merchantId: 'm-1', state: async () => 'CONFIGURED', async graphql(query, variables) {
    calls.push({ query, variables }); if (fail) throw fail;
    const i = calls.length - 1; const nodes = pages[i] ?? [];
    return { shop: { currencyCode: currency }, products: { nodes, pageInfo: { hasNextPage: i < pages.length - 1, endCursor: `c${i}` } } };
  } };
}

test('the query is read only, asks only for the catalog (no customer, order, e-mail, cost), and its cost fits one Shopify request', () => {
  assert.match(CREATOR_CATALOG_QUERY, /^query /); assert.doesNotMatch(CREATOR_CATALOG_QUERY, /mutation|customer|order|email|cost|inventory|metafield/i);
  assert.ok(CATALOG_PAGE + CATALOG_PAGE * CATALOG_VARIANTS + 1 <= 1000, 'requested cost under the 1000-point single query limit');
});

test('lists ACTIVE products with their variants and prices (euros in French format), sorted by title; empty or non-active products are left out', async () => {
  const sh = fakeShopify([[product(3), product(1), product(2, { status: 'DRAFT' }), product(4, { variants: { nodes: [] } })]]);
  const list = await createShopifyCatalog({ shopify: sh })();
  assert.deepEqual(list.map((p) => p.title), ['Produit 001', 'Produit 003']);
  assert.deepEqual(list[0], { product_id: 'gid://shopify/Product/1', title: 'Produit 001', variants: [{ variant_id: 'gid://shopify/ProductVariant/11', title: 'Noir', price: '25,00 €' }, { variant_id: 'gid://shopify/ProductVariant/12', title: 'Blanc / 10000mAh', price: '19,90 €' }] });
  assert.deepEqual(sh.calls[0].variables, { first: CATALOG_PAGE, after: null });
});

test('pagination follows the cursor and stops at the last page, and never reads more than the cap', async () => {
  const sh = fakeShopify([[product(1)], [product(2)], [product(3)]]);
  assert.equal((await createShopifyCatalog({ shopify: sh })()).length, 3); assert.deepEqual(sh.calls.map((c) => c.variables.after), [null, 'c0', 'c1']);
  const many = fakeShopify(Array.from({ length: 50 }, (_, i) => Array.from({ length: CATALOG_PAGE }, (_, j) => product(i * CATALOG_PAGE + j + 1))));
  const capped = await createShopifyCatalog({ shopify: many })(); assert.ok(capped.length <= CATALOG_MAX_PRODUCTS, String(capped.length)); assert.ok(many.calls.length <= Math.ceil(CATALOG_MAX_PRODUCTS / CATALOG_PAGE));
});

test('other currencies keep their code, an unknown price is never invented, and an ugly title or price cannot break the screen', async () => {
  const sh = fakeShopify([[product(1, { title: '<script>x</script>\r\nÉtui', variants: { nodes: [{ id: 'gid://shopify/ProductVariant/1', title: 'A', price: 'not a number' }, { id: 'gid://shopify/ProductVariant/2', title: 'B', price: '12.5' }] } })]], { currency: 'CHF' });
  const [p] = await createShopifyCatalog({ shopify: sh })();
  assert.equal(p.title, '<script>x</script> Étui', 'control characters are collapsed (the screen escapes text anyway)'); assert.deepEqual(p.variants.map((v) => v.price), ['', '12.50 CHF']);
});

test('a short cache spares Shopify; a failure is reported as CATALOG_UNAVAILABLE, never a half list', async () => {
  let t = 1_000_000; const sh = fakeShopify([[product(1)]]); const catalog = createShopifyCatalog({ shopify: sh, now: () => t, ttlMs: 60_000 });
  await catalog(); await catalog(); assert.equal(sh.calls.length, 1); t += 61_000; await catalog(); assert.equal(sh.calls.length, 2);
  const down = fakeShopify([], { fail: Object.assign(new Error('boom: secret-token-123'), { code: 'X' }) });
  await assert.rejects(() => createShopifyCatalog({ shopify: down })(), (e) => e instanceof CatalogUnavailable && e.code === 'CATALOG_UNAVAILABLE' && !/secret-token/.test(e.message));
  await assert.rejects(() => createShopifyCatalog({ shopify: { kind: 'other' } })(), CatalogUnavailable);
  await assert.rejects(() => createShopifyCatalog({ shopify: { kind: 'shopify', state: async () => 'NOT_CONFIGURED', graphql: async () => { throw new Error('must not be called'); } } })(), CatalogUnavailable);
});

test('in the Creator app an unavailable catalog is a clear 503 (no stack, no secret), and a working one fills the product list', async () => {
  const actor = { id: 'u1', role: 'OWNER' }; const hub = { call: async () => ({ ok: true, result: { results: [] } }) };
  const serve = async (catalog) => { const app = createCreatorApp({ integration: hub, catalog, actor }); const s = http.createServer(app); await new Promise((r) => s.listen(0, '127.0.0.1', r)); const base = `http://127.0.0.1:${s.address().port}`; return { get: async (p) => { const r = await fetch(base + p); return { status: r.status, body: await r.json() }; }, close: () => new Promise((r) => s.close(r)) }; };
  const bad = await serve(createShopifyCatalog({ shopify: fakeShopify([], { fail: new Error('token abc') }) })); const good = await serve(createShopifyCatalog({ shopify: fakeShopify([[product(1)]]) }));
  try {
    const r = await bad.get('/api/creator/products'); assert.equal(r.status, 503); assert.deepEqual(r.body, { error: { code: 'CATALOG_UNAVAILABLE' } });
    const ok = await good.get('/api/creator/products'); assert.equal(ok.status, 200); assert.equal(ok.body.products[0].variants[0].price, '25,00 €');
  } finally { await bad.close(); await good.close(); }
});
