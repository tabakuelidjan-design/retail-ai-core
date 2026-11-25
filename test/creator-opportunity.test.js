// THE NEXT ADVERTISEMENT: the choice of the product and of the variant from the recent sales and the sellable stock (src/creative-autonomy/opportunity.js). OFFLINE, on the real HABB figures of 2026-11-15
// (a fixture read from the Nordla dataset). It shows how the rule behaves on those figures; it does not show that the rule is the right commercial rule (the thresholds are named and movable).
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { rankAdOpportunities, MIN_STOCK_UNITS } from '../src/creative-autonomy/opportunity.js';

const D = JSON.parse(readFileSync(join(dirname(fileURLToPath(import.meta.url)), 'fixtures', 'creative-autonomy', 'opportunity-habb-20261115.json'), 'utf8'));
const run = (o = {}) => rankAdOpportunities(D.rows, { now: new Date(D.now), ...o });

test('OP-1 on the HABB figures of 2026-11-15 the first opportunity is the blue Remax headphones (best-selling product, the blue variant has sellable stock); the purple one sold more but has 2 units left and is NOT promoted', () => {
  const r = run(); const first = r.ranked[0]; assert.match(first.title, /Casque Bluetooth Remax RB-300HB/); assert.equal(first.variant_title, 'Bleu'); assert.equal(first.units, 4); assert.equal(first.stock, 6); assert.equal(first.product_units, 12); assert.equal(first.coloured, true);
  const mauve = r.excluded.find((x) => x.variant_title === 'Mauve'); assert.ok(mauve && mauve.units === 8 && mauve.why.some((w) => w.startsWith('STOCK_TOO_LOW')), JSON.stringify(mauve));
  assert.ok(first.cover_weeks >= 8, `cover ${first.cover_weeks} weeks`);
});

test('OP-2 the next products are tried in order when one is skipped (a photo or a sheet that blocks): the blue mini battery, then the others; a product with no sale in the window, or too little stock, never appears', () => {
  const second = run({ exclude: [D.rows.find((x) => /Casque/.test(x.title)).product_id] }).ranked[0]; assert.match(second.title, /Batterie externe Mini/); assert.equal(second.variant_title, 'Bleu / 10000mAh');
  const names = run().ranked.map((x) => `${x.title} | ${x.variant_title}`); assert.ok(!names.some((n) => /Noir \/ 10000mAh/.test(n)), 'a variant with no sale is not an opportunity'); assert.ok(run().excluded.every((x) => x.why.length > 0));
  assert.equal(MIN_STOCK_UNITS, 5);
});

import { variantRowsFromDataset } from '../src/creative-autonomy/opportunity.js';
test('OP-3 the rows come from the Nordla dataset shape: test and cancelled orders and orders outside the window are ignored, the stock is the latest snapshot of each location summed, a variant with no snapshot has stock null (never zero)', () => {
  const data = { products: [{ id: 'p1', source_id: 'gid://P/1', title: 'Casque' }], variants: [{ id: 'v1', product_id: 'p1', source_id: 'gid://V/1', title: 'Bleu' }, { id: 'v2', product_id: 'p1', source_id: 'gid://V/2', title: 'Mauve' }],
    orders: [{ id: 'o1', ordered_at: '2026-11-01T10:00:00Z', is_test: false, status: 'PAID' }, { id: 'o2', ordered_at: '2026-11-02T10:00:00Z', is_test: true }, { id: 'o3', ordered_at: '2026-11-03T10:00:00Z', is_test: false, status: 'CANCELLED' }, { id: 'o4', ordered_at: '2026-01-01T10:00:00Z', is_test: false, status: 'PAID' }],
    orderLines: [{ order_id: 'o1', variant_id: 'v1', quantity: 2 }, { order_id: 'o2', variant_id: 'v1', quantity: 9 }, { order_id: 'o3', variant_id: 'v1', quantity: 9 }, { order_id: 'o4', variant_id: 'v1', quantity: 9 }],
    snapshots: [{ variant_id: 'v1', location_id: 'L1', quantity: 3, synced_at: '2026-11-13T00:00:00Z' }, { variant_id: 'v1', location_id: 'L1', quantity: 5, synced_at: '2026-11-14T00:00:00Z' }, { variant_id: 'v1', location_id: 'L2', quantity: 1, synced_at: '2026-11-14T00:00:00Z' }] };
  const rows = variantRowsFromDataset(data, { now: new Date('2026-11-15') }); const v1 = rows.find((r) => r.variant_title === 'Bleu'); const v2 = rows.find((r) => r.variant_title === 'Mauve');
  assert.deepEqual([v1.units, v1.stock, v1.last_sale], [2, 6, '2026-11-01']); assert.deepEqual([v2.units, v2.stock], [0, null]);
});
