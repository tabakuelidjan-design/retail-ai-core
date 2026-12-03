// Stock & Achats shows the SHOPIFY stock of the HABB store, read only, from the Core's daily Shopify snapshots; anything unprovable = "Stock Shopify indisponible".
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createShopifyStockReader, SNAPSHOT_MAX_AGE_MS } from '../src/procurement/shopify-stock.js';

const NOW = new Date('2026-12-03T10:00:00Z');
const M = 'm-1';
const LOC = { id: 'loc-1', name: 'Habb', source_id: 'gid://shopify/Location/1' };
const fake = ({ locations = [LOC], snaps, variants, products }) => ({
  calls: [],
  async select(table, p) { this.calls.push([table, p]); if (table === 'locations') return locations; throw new Error('unexpected select ' + table); },
  async selectAll(table, p) { this.calls.push([table, p]); return { inventory_snapshots: snaps, variants, products }[table]; },
});
const data = () => ({
  snaps: [
    { variant_id: 'v1', quantity: 5, synced_at: '2026-12-01T23:00:00Z' }, { variant_id: 'v1', quantity: 3, synced_at: '2026-12-02T23:00:00Z' }, // the LATEST snapshot wins
    { variant_id: 'v2', quantity: 0, synced_at: '2026-12-02T23:00:00Z' },
  ],
  variants: [{ id: 'v1', sku: 'AUD-1', title: 'Default Title', product_id: 'p1' }, { id: 'v2', sku: 'AUD-2', title: 'Kaki', product_id: 'p2' }, { id: 'v3', sku: 'X', title: 'No snapshot', product_id: 'p3' }],
  products: [{ id: 'p1', title: 'Casque A' }, { id: 'p2', title: 'Casque B' }, { id: 'p3', title: 'Autre' }],
});

test('SS-1 latest `available` quantity per variant at the store location, with a name, the location and the sync time; variants without a snapshot are not shown', async () => {
  const sb = fake(data()); const r = await createShopifyStockReader({ supabase: sb, merchantId: M, now: () => NOW }).read();
  assert.equal(r.available, true); assert.equal(r.source, 'SHOPIFY'); assert.equal(r.quantityType, 'available'); assert.equal(r.location.name, 'Habb');
  assert.deepEqual(r.items.map((i) => [i.sku, i.name, i.available]), [['AUD-1', 'Casque A', 3], ['AUD-2', 'Casque B - Kaki', 0]]);
  assert.equal(r.syncedAt, '2026-12-02T23:00:00.000Z');
  const snapCall = sb.calls.find((c) => c[0] === 'inventory_snapshots')[1];
  assert.equal(snapCall.merchant_id, `eq.${M}`); assert.equal(snapCall.location_id, `eq.${LOC.id}`); assert.equal(snapCall.synced_at, `gte.${new Date(NOW.getTime() - SNAPSHOT_MAX_AGE_MS).toISOString()}`);
});

test('SS-2 several locations: the store is never guessed; a configured Shopify location id selects it', async () => {
  const two = [LOC, { id: 'loc-2', name: 'Entrepôt', source_id: 'gid://shopify/Location/2' }];
  assert.deepEqual(await createShopifyStockReader({ supabase: fake({ ...data(), locations: two }), merchantId: M, now: () => NOW }).read(), { available: false, reason: 'LOCATION_UNDEFINED' });
  const ok = await createShopifyStockReader({ supabase: fake({ ...data(), locations: two }), merchantId: M, storeLocationSourceId: 'gid://shopify/Location/1', now: () => NOW }).read();
  assert.equal(ok.available, true); assert.equal(ok.location.name, 'Habb');
  assert.deepEqual(await createShopifyStockReader({ supabase: fake({ ...data(), locations: two }), merchantId: M, storeLocationSourceId: 'gid://shopify/Location/9', now: () => NOW }).read(), { available: false, reason: 'LOCATION_NOT_FOUND' });
});

test('SS-3 unavailable (never an invented quantity): no connection, no recent snapshot, a failing read', async () => {
  assert.deepEqual(await createShopifyStockReader({ supabase: null, merchantId: M }).read(), { available: false, reason: 'NOT_CONFIGURED' });
  assert.deepEqual(await createShopifyStockReader({ supabase: fake({ ...data(), snaps: [] }), merchantId: M, now: () => NOW }).read(), { available: false, reason: 'NO_RECENT_SNAPSHOT' });
  const boom = { async select() { throw new Error('supabase down'); }, async selectAll() { throw new Error('supabase down'); } };
  assert.deepEqual(await createShopifyStockReader({ supabase: boom, merchantId: M, now: () => NOW }).read(), { available: false, reason: 'READ_FAILED' });
});

test('SS-4 read only: the reader exposes read() and nothing that writes', () => {
  const r = createShopifyStockReader({ supabase: fake(data()), merchantId: M });
  assert.deepEqual(Object.keys(r), ['read']);
  const src = readFileSync(new URL('../src/procurement/shopify-stock.js', import.meta.url), 'utf8');
  assert.ok(!/\.(insert|update|upsert|delete|rpc)\(|method:\s*'(POST|PATCH|PUT|DELETE)'/.test(src), 'no write call');
});

test('SS-5 the Stock screen reads /api/stock/shopify, says "Stock Shopify indisponible" when it is not available, and no longer sums the ledger as stock', () => {
  const ui = readFileSync(new URL('../src/procurement/ui/app.js', import.meta.url), 'utf8');
  assert.match(ui, /getJson\('\/api\/stock\/shopify'\)/); assert.match(ui, /Stock Shopify indisponible/);
  assert.ok(!/d\.items\.reduce\(\(sum, i\) => sum \+ \(i\.physical/.test(ui), 'the ledger is not the displayed stock');
  const srv = readFileSync(new URL('../src/procurement/server/app.js', import.meta.url), 'utf8');
  assert.match(srv, /p === '\/api\/stock\/shopify' && m === 'GET'/);
});

test('SS-5 checkedAt = end of the last SUCCESSFUL sync run (proves the connection looked even when nothing changed); a failing read never blocks the stock', async () => {
  const withRun = fake(data()); const base = withRun.select.bind(withRun);
  withRun.select = async function (t, p) { if (t === 'sync_runs') { this.calls.push([t, p]); return [{ finished_at: '2026-12-03T09:55:10Z' }]; } return base(t, p); };
  const r = await createShopifyStockReader({ supabase: withRun, merchantId: M, now: () => NOW }).read();
  assert.equal(r.available, true); assert.equal(r.checkedAt, '2026-12-03T09:55:10.000Z'); assert.equal(r.syncedAt, '2026-12-02T23:00:00.000Z');
  const call = withRun.calls.find((c) => c[0] === 'sync_runs')[1];
  assert.equal(call.status, 'eq.SUCCESS'); assert.equal(call.merchant_id, `eq.${M}`);
  const none = await createShopifyStockReader({ supabase: fake(data()), merchantId: M, now: () => NOW }).read(); // fake throws on sync_runs
  assert.equal(none.available, true); assert.equal(none.checkedAt, null);
});
