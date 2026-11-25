// Growth correction dossier, backend only (no UI harness): the real corrections source and the real route, read-only.
// Fixture: the same Remax product with two variants as test/growth-variant-cover.test.js (test-only rows).
import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { randomUUID } from 'node:crypto';
import { createFakeSupabase } from './fixtures/fake-supabase.js';
import { createCorrectionsSource } from '../src/growth/server/corrections.js';
import { createGrowthApp } from '../src/growth/server/app.js';

async function seed() {
  const sb = createFakeSupabase(); const M = randomUUID(); const now = new Date('2026-11-15T12:00:00Z');
  const productId = randomUUID(); const v1 = randomUUID(); const v2 = randomUUID(); const loc = randomUUID();
  await sb.insert('products', [{ id: productId, merchant_id: M, title: 'Remax RB-300HB', product_type: 'Casque', source_system: 'shopify', source_id: 'rb300', source_created_at: '2026-01-01T00:00:00Z' }]);
  await sb.insert('variants', [
    { id: v1, merchant_id: M, product_id: productId, sku: 'RB300-BLEU', title: 'Bleu', source_system: 'shopify', source_id: 'rb300-bleu' },
    { id: v2, merchant_id: M, product_id: productId, sku: 'RB300-MAUVE', title: 'Mauve', source_system: 'shopify', source_id: 'rb300-mauve' }]);
  await sb.insert('locations', [{ id: loc, merchant_id: M, name: 'Namur', type: 'STORE', source_id: 'namur' }]);
  await sb.insert('inventory_snapshots', [{ id: randomUUID(), merchant_id: M, variant_id: v1, location_id: loc, quantity: 6, synced_at: '2026-11-15T10:00:00Z' }]);
  for (let w = 0; w < 8; w += 1) {
    const orderId = randomUUID();
    await sb.insert('orders', [{ id: orderId, merchant_id: M, source_system: 'shopify', source_id: 'o' + w, ordered_at: new Date(Date.UTC(2026, 8, 20) + w * 7 * 86400000).toISOString(), currency: 'EUR', status: 'PAID', taxes_included: true, is_test: false }]);
    await sb.insert('order_lines', [{ id: randomUUID(), order_id: orderId, merchant_id: M, variant_id: v1, source_system: 'shopify', source_id: 'l' + w, title_snapshot: 'Remax RB-300HB', quantity: 1, unit_price: 40, discount_amount: 0, tax_amount: 0 }]);
  }
  return { sb, M, now };
}
const rowCount = (sb) => [...sb._tables.values()].reduce((n, rows) => n + rows.length, 0);
async function serve(opts) {
  const server = http.createServer(createGrowthApp(opts));
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  return { base: `http://127.0.0.1:${server.address().port}`, close: () => new Promise((r) => server.close(r)) };
}

test('corrections route: the Markdown dossier is served read-only, merchant from the server context, and the data is unchanged', async () => {
  const { sb, M, now } = await seed();
  const before = rowCount(sb);
  const corrections = createCorrectionsSource({ supabase: sb, merchantId: M, timeZone: 'Europe/Brussels', now: () => now });
  const app = await serve({ now: () => now, corrections });
  try {
    const r = await fetch(`${app.base}/api/growth/corrections`);
    assert.equal(r.status, 200);
    assert.match(r.headers.get('content-type'), /text\/markdown/);
    assert.match(r.headers.get('content-disposition'), /^attachment; filename=/);
    const md = await r.text();
    assert.ok(md.length > 0);
    assert.match(md, /Périmètre analysé | Produits actifs du catalogue synchronisé dans Nordla : 1 analysés sur 1/);
    assert.equal(rowCount(sb), before, 'the dossier writes nothing');
  } finally { await app.close(); }
});

test('corrections route: no tenant -> 503 TENANT_NOT_CONFIGURED; a bad category -> 400; the request cannot choose the merchant', async () => {
  const { sb, M, now } = await seed();
  const none = await serve({ now: () => now });
  try {
    const r = await fetch(`${none.base}/api/growth/corrections`);
    assert.equal(r.status, 503); assert.deepEqual(await r.json(), { error: { code: 'TENANT_NOT_CONFIGURED' } });
  } finally { await none.close(); }
  const corrections = createCorrectionsSource({ supabase: sb, merchantId: M, timeZone: 'Europe/Brussels', now: () => now });
  const app = await serve({ now: () => now, corrections });
  try {
    const bad = await fetch(`${app.base}/api/growth/corrections?category=not-a-category`);
    assert.equal(bad.status, 400); assert.deepEqual(await bad.json(), { error: { code: 'BAD_REQUEST' } });
    const other = await fetch(`${app.base}/api/growth/corrections?merchantId=${randomUUID()}`);
    assert.equal(other.status, 200);
    assert.doesNotMatch(await other.text(), /merchantId/);
  } finally { await app.close(); }
});
