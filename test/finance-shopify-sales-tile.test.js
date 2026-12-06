// Finance home: the tile "Chiffre d'affaires" is renamed "Factures émises dans Nordla" (same calculation) and a separate line
// "Ventes Shopify — boutique et web" shows the accountant pack's own retail figure (month to date, excl. VAT, shipping included).
// Guards: the sales stay visible with no invoice at all; an invoice (linked to a Shopify order or standalone) never changes the Shopify figure
// (no double counting: the two figures are side by side, never added); the figure IS the pack's; a failure of the source never breaks the overview.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { invoiceBody, startApp } from './finance-dashboard-helpers.js';

const withApp = (opts, fn) => async () => { const a = await startApp(opts); try { await fn(a, await a.authed()); } finally { await a.close(); } };
const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8');
const overview = async (c) => { const r = await c.get('/api/overview'); assert.equal(r.status, 200, JSON.stringify(r.data)); return r.data; };
async function issue(c, over = {}) {
  const d = (await c.post('/api/documents', invoiceBody(over))).data; assert.ok(d.id, JSON.stringify(d));
  await c.post(`/api/documents/${d.id}/submit`, {}); const r = await c.post(`/api/documents/${d.id}/approve`, {}); assert.equal(r.status, 200, JSON.stringify(r.data)); return d.id;
}
// the fixture orders are dated 10-18 September 2026; the default clock says 2026-09-21: the month to date holds all of them

test('FS-1 no invoice issued: the invoice tile is 0 and the Shopify sales are still there (excl. VAT, shipping included, month to date)', withApp({}, async (a, c) => {
  const o = await overview(c);
  assert.equal(o.revenue.thisMonthCents, 0);
  const s = o.shopifySales;
  assert.equal(s.status, 'OK'); assert.deepEqual(s.period, { start: '2026-09-01', end: '2026-09-21' });
  assert.ok(s.orders >= 5 && s.netExVatCents > 0, JSON.stringify(s));
  assert.equal(s.shippingIncluded, true); assert.equal(s.source, 'accountant_pack');
}));

test('FS-2 the figure IS the accountant pack\'s (same orders, same excl.-VAT amount) over the same period', withApp({}, async (a, c) => {
  const s = (await overview(c)).shopifySales;
  const pack = (await c.post('/api/pack-comptable/status', { kind: 'custom', from: s.period.start, to: s.period.end })).data;
  assert.equal(pack.model.sales.orders, s.orders); assert.equal(pack.model.sales.netExVatCents, s.netExVatCents);
}));

test('FS-3 an invoice LINKED to a Shopify order adds to the invoice tile only: the Shopify figure does not move (no double counting)', withApp({}, async (a, c) => {
  const before = await overview(c);
  const target = (await c.get('/api/orders')).data.rows[0];
  const lines = [{ description: 'Order', quantity: '1', unitPrice: (Math.round(target.totalCents / 1.21) / 100).toFixed(2), vatRate: '21' }];
  await issue(c, { revenueBasis: 'linked_source_order', sourceOrderId: target.sourceOrderId, lines });
  const after = await overview(c);
  assert.deepEqual(after.shopifySales, before.shopifySales);
  assert.ok(after.revenue.thisMonthCents > 0, 'the issued invoice shows in its own tile, as before');
}));

test('FS-4 a STANDALONE B2B invoice adds to the invoice tile only: the Shopify figure does not move', withApp({}, async (a, c) => {
  const before = await overview(c);
  await issue(c);
  const after = await overview(c);
  assert.deepEqual(after.shopifySales, before.shopifySales);
  assert.ok(after.revenue.thisMonthCents > 0);
}));

test('FS-5 the invoice-tile calculation is unchanged: gross of invoices issued in the month', withApp({}, async (a, c) => {
  const id = await issue(c); const d = (await c.get(`/api/documents/${id}`)).data;
  const o = await overview(c);
  assert.equal(o.revenue.thisMonthCents, d.grossCents);
}));

test('FS-6 isolation: no retail source, or a source that throws -> UNAVAILABLE, the overview and the invoice tile still answer', async () => {
  for (const retail of [null, { ledgerData: async () => { throw new Error('boom'); }, getOrder: async () => null, searchOrders: async () => [] }]) {
    const a = await startApp({ retail }); try {
      const c = await a.authed(); await issue(c).catch(() => null);
      const o = await overview(c);
      assert.equal(o.shopifySales.status, 'UNAVAILABLE'); assert.ok(typeof o.revenue.thisMonthCents === 'number'); assert.ok(o.amounts && o.counts);
    } finally { await a.close(); }
  }
});

test('FS-7 page: the tile is renamed (same data), the Shopify line carries the period, the excl.-VAT amount and "livraison incluse"; FR and NL exist', () => {
  const ui = read('src/finance/ui/app.js');
  assert.match(ui, /metric\('doc', tt\('Invoices issued in Nordla'\), fmtMoney\(o\.revenue\.thisMonthCents, cur\)/);
  assert.doesNotMatch(ui, /metric\('doc', tt\('Revenue'\)/);
  assert.match(ui, /tt\('Shopify sales — shop and web'\)/); assert.match(ui, /tt\('excl\. VAT, shipping included'\)/); assert.match(ui, /tt\('From \{0\} to \{1\}'/);
  assert.match(ui, /fmtMoney\(ss\.netExVatCents, cur\)/);
  for (const [f, words] of [['lang-fr.js', ['Factures émises dans Nordla', 'Ventes Shopify — boutique et web', 'HT, livraison incluse']], ['lang-nl.js', ['In Nordla uitgegeven facturen', 'Shopify-verkopen — winkel en web', 'excl. btw, verzending inbegrepen']]]) {
    const t = read(`src/finance/ui/${f}`); for (const w of words) assert.ok(t.includes(w), `${f}: ${w}`);
  }
  // the product table keeps its own "Revenue" column label
  assert.match(read('src/finance/ui/views-workspace.js'), /tt\('Revenue'\)/);
});
