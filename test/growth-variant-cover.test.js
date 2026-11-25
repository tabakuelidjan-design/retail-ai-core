// Regression: the product handler's variant cover (cover.weeks) for the Remax fixture. Bleu sold 8 net units over the 8-week window
// with 6 units in stock, so its cover must be a number (never null with status CALCULATED). The fixture is test-only: the same rows
// the served potential test seeds, one product with two variants (Bleu: usable stock snapshot; Mauve: no snapshot).
import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { createFakeSupabase } from './fixtures/fake-supabase.js';
import { createProductPotentialSource } from '../src/growth/server/products.js';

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

test('variant cover: Bleu (8 net units over 8 weeks, 6 in stock) has a numeric cover, never null with CALCULATED; Mauve (no snapshot) has no cover', async () => {
  const { sb, M, now } = await seed();
  const payload = await createProductPotentialSource({ supabase: sb, merchantId: M, timeZone: 'Europe/Brussels', now: () => now })();
  const [bleu, mauve] = payload.rows[0].variants;
  assert.equal(bleu.title, 'Bleu'); assert.equal(bleu.unitsNet, 8);
  assert.equal(bleu.cover.status, 'CALCULATED');
  assert.ok(Number.isFinite(bleu.cover.weeks) && bleu.cover.weeks > 0, `cover.weeks must be a positive number, got ${bleu.cover.weeks}`);
  assert.equal(mauve.title, 'Mauve'); assert.equal(mauve.cover.status, 'STOCK_UNUSABLE'); assert.equal(mauve.cover.weeks, null);
});
