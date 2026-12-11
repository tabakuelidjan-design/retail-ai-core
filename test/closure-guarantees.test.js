// Closure guarantees (owner, 11/12): what the agents receive about stock cover, restock, unsold products, capacity and the quality of data.
// Fictitious data through the real server chain; simulated provider, no paid call.
import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { createFakeSupabase } from './fixtures/fake-supabase.js';
import { createProductPotentialSource } from '../src/growth/server/products.js';
import { createPrioritiesSource } from '../src/growth/server/priorities.js';
import { createAgentGateway } from '../src/growth/agents/gateway.js';
import { createCommercialContext } from '../src/core-pilot/commercial-context.js';
import { agentView, CAPACITY_UNKNOWN } from '../src/ecommerce/core/engine.js';
import { agentInputsOf } from '../src/ecommerce/core/agent-inputs.js';
import { applyChange, emptyInputs } from '../src/ecommerce/core/inputs.js';

const NOW = new Date('2026-11-15T12:00:00Z');
/** Three active products: B sells a lot with little stock, A sells a little with a lot, C never sold. `read` = the sales were read in full. */
async function shop({ read }) {
  const sb = createFakeSupabase(); const M = randomUUID(); const loc = randomUUID();
  await sb.insert('locations', [{ id: loc, merchant_id: M, name: 'Boutique', type: 'STORE', source_id: 'l' }]);
  for (const [i, title, stock, perWeek] of [[1, 'Article A', 40, 1], [2, 'Article B', 1, 3], [3, 'Article C jamais vendu', 12, 0]]) {
    const p = randomUUID(); const v = randomUUID();
    await sb.insert('products', [{ id: p, merchant_id: M, title, product_type: 'Test', source_system: 'shopify', source_id: `p${i}`, source_status: 'ACTIVE', source_created_at: '2026-01-01T00:00:00Z' }]);
    await sb.insert('variants', [{ id: v, merchant_id: M, product_id: p, sku: `S${i}`, title: 'Modèle', source_system: 'shopify', source_id: `v${i}` }]);
    await sb.insert('inventory_snapshots', [{ id: randomUUID(), merchant_id: M, variant_id: v, location_id: loc, quantity: stock, synced_at: '2026-11-15T10:00:00Z' }]);
    for (let w = 0; perWeek && w < 8; w += 1) {
      const o = randomUUID();
      await sb.insert('orders', [{ id: o, merchant_id: M, source_system: 'shopify', source_id: `o${i}-${w}`, ordered_at: new Date(Date.UTC(2026, 8, 20) + w * 7 * 86400000).toISOString(), currency: 'EUR', status: 'PAID', taxes_included: true, is_test: false }]);
      await sb.insert('order_lines', [{ id: randomUUID(), order_id: o, merchant_id: M, variant_id: v, source_system: 'shopify', source_id: `ol${i}-${w}`, title_snapshot: title, quantity: perWeek, unit_price: 20, discount_amount: 0, tax_amount: 0 }]);
    }
  }
  if (read) await sb.insert('sync_runs', [{ id: randomUUID(), merchant_id: M, mode: 'all', status: 'SUCCESS', started_at: NOW.toISOString(), summary: { orders: { coverage: { intervals: [{ from: '2026-01-01T00:00:00.000Z', to: NOW.toISOString() }] } } } }]);
  const products = createProductPotentialSource({ supabase: sb, merchantId: M, timeZone: 'Europe/Brussels', now: () => NOW });
  return { products, priorities: createPrioritiesSource({ productPotential: products, now: () => NOW }) };
}
const context = () => createCommercialContext({
  merchantId: 'm', decide: () => ({ ok: true }),
  readers: { procurement: { call: async (name) => ({ status: 'OK', positions: [], orders: [], delayed: [], alerts: name === 'reorder_alerts' ? [{ sku: 'S2', level: 'LOW', available: 1, incoming: 0, reorderPoint: 5, suggestedQty: 10 }] : [] }) } },
}).snapshot();
async function sentTo(agentId, chain) {
  let user = null;
  const g = createAgentGateway({ provider: { name: 's', model: 'm', complete: async (a) => { user = a.user; return '{"draft":"d","reason":"r","limits":["l"]}'; } }, getters: { products: chain.products, priorities: chain.priorities, audience: async () => null, store: async () => null } });
  await g.run({ agentId, nordla: await context() });
  return user;
}
const COVER_FIGURE = /"(coverWeeks|coverDays|weeks_of_cover|days_of_cover)":\s*\d|"cover":\{[^}]*"(days|weeks)":\s*\d|"code":"coverDays"|semaines de couverture/;

for (const agentId of ['strategist', 'products', 'experiments']) {
  test(`G1 ${agentId}: on partial sales no stock cover figure reaches the agent, by the Growth sources or by the Core context`, async () => {
    const user = await sentTo(agentId, await shop({ read: false }));
    assert.doesNotMatch(user, COVER_FIGURE);
    assert.match(user, /"reorderPoint":5/, 'the Core sends the merchant’s own reorder threshold, not an estimate');
  });
}

test('G2 restock alerts keep working: without a figure on partial sales, with it on a period read in full', async () => {
  const partial = await shop({ read: false }); const full = await shop({ read: true });
  for (const [chain, code] of [[partial, 'coverShort'], [full, 'coverDays']]) {
    const b = (await chain.products()).rows.find((r) => r.title === 'Article B');
    assert.equal(b.status, 'restock'); assert.equal(b.signal.code, code);
    assert.match(JSON.stringify((await chain.priorities()).sections), /Article B/, 'it stays in Opportunités');
  }
});

test('G3 a product without any sale reaches Stratège, Produits and Market Opportunity', async () => {
  for (const agentId of ['strategist', 'products']) assert.match(await sentTo(agentId, await shop({ read: false })), /Article C jamais vendu/);
  const view = agentView({ facts: { products: [{ id: 'c', family: 'drinkware', title: 'Article C jamais vendu', priceEur: 15, online: { units: 0 }, store: { units: 0 }, stock: 12 }] }, opportunities: [] });
  assert.equal(view.productsWithoutSales12m.count, 1); assert.equal(view.productsWithoutSales12m.listed[0].title, 'Article C jamais vendu');
});

test('G4/G5 capacity: the product’s own, else its family’s; a declared 0 stays 0; nothing declared is said unknown, never 0 nor unlimited', () => {
  let i = applyChange(emptyInputs(), { family: { id: 'phone_case', weeklyCapacity: 40 } });
  i = applyChange(i, { product: { id: 'p1', family: 'phone_case', weeklyCapacity: 0 } });
  i = applyChange(i, { product: { id: 'p2', family: 'phone_case', weeklyCapacity: 7 } });
  const relayed = agentInputsOf(i); // what the Core actually sends to the agent's service
  const product = (id, family) => ({ id, family, title: id, priceEur: 20, online: { units: 1 }, store: { units: 0 }, stock: 3 });
  const view = agentView({ facts: { products: ['p1', 'p2', 'p3'].map((id) => product(id, 'phone_case')).concat(product('p4', 'drinkware')) }, opportunities: [], inputs: relayed });
  assert.deepEqual(view.bestSellers.map((p) => p.weeklyCapacity), [0, 7, 40, CAPACITY_UNKNOWN]);
});

test('G6 the agent can tell absent, partial and confirmed data apart', async () => {
  const box = (user) => JSON.parse(user).context.products.data;
  const partial = box(await sentTo('products', await shop({ read: false })));
  const full = box(await sentTo('products', await shop({ read: true })));
  const line = (v, name) => v.produits.find((p) => p.produit === name);
  assert.match(String(line(partial, 'Article B').quantiteVendue), /observées \(partiel\)/);
  assert.equal(line(full, 'Article B').quantiteVendue, 24);
  assert.equal(partial.ventes.startsWith('incomplètes'), true); assert.equal(full.ventes, 'fenêtre entièrement lue');
  assert.ok(partial.produitsSansVenteLue.includes('Article C jamais vendu'));
  assert.match(line(partial, 'Article B').marge, /^inconnue/);
  const absent = JSON.parse(await sentTo('strategist', await shop({ read: false }))).context.audience;
  assert.equal(absent.status, 'unavailable'); assert.match(absent.meaning, /rien ne peut en être déduit/);
});

test('G1-control the detector sees a cover figure when there is one (period read in full)', async () => {
  const full = await shop({ read: true });
  assert.match(await sentTo('experiments', full), COVER_FIGURE);
});
