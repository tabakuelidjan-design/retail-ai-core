// Nordla E-commerce module: engine, merchant inputs, routes behind the hosted Growth gate, Core menu. Fictitious data only, no network.
import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { createHash } from 'node:crypto';
import { demoSupabase, demoTables, demoNow, MERCHANT } from './fixtures/ecommerce-demo.js';
import { createEcommerceSource } from '../src/ecommerce/server/source.js';
import { ecommerceFacts } from '../src/ecommerce/core/facts.js';
import { buildOpportunities, saleEconomics, missionInputFor } from '../src/ecommerce/core/engine.js';
import { CHANNELS, channelById, suggestFamily } from '../src/ecommerce/core/channels.js';
import { applyChange, emptyInputs } from '../src/ecommerce/core/inputs.js';
import { createHostedGrowth } from '../src/growth/server/hosted.js';
import { createMemoryFollowUpStore, followUpKeyOk } from '../src/growth/server/follow-up-store.js';
import { ecommerceKey } from '../src/ecommerce/server/routes.js';
import { createEcommerceHost } from '../src/ecommerce/server/host.js';
import { createCoreHttp } from '../src/core-pilot/http.js';
import { homeCards } from '../src/sourcing/ui/screens/nordla-home.js';
import { mergeConfig } from '../src/metrics/config.js';

const config = mergeConfig();
const scope = createHash('sha256').update(MERCHANT).digest('hex');
const compute = async (inputs = emptyInputs()) => {
  const { data } = await createEcommerceSource({ supabase: demoSupabase(), merchantId: MERCHANT, now: demoNow })();
  const facts = ecommerceFacts({ data, now: demoNow(), config, inputs });
  return { facts, opportunities: buildOpportunities({ facts, inputs }) };
};
const source = (channel, family, extra = {}) => ({ channel, family, url: 'https://example.org/etude', title: 'Étude fictive', publisher: 'Éditeur fictif', date: '2026-11-20', country: 'be', proof_type: 'demand', ...extra });

test('ECM-1 facts: existing products only, observed price, synced cost, sales split online / store, missing stays missing', async () => {
  const { facts } = await compute();
  assert.equal(facts.products.length, 7);
  const p1 = facts.products.find((p) => p.id === 'p1');
  assert.deepEqual([p1.priceEur, p1.priceSource, p1.unitCostEur, p1.costSource, p1.stock, p1.online.units, p1.store.units], [22, 'OBSERVED_ON_SALES', 2.1, 'UNVERIFIED', 40, 8, 30]);
  assert.equal(p1.family, 'phone_case'); assert.equal(p1.familyConfirmed, false);
  assert.equal(facts.products.find((p) => p.id === 'p6').unitCostEur, null, 'no cost row: unknown, never 0');
  assert.equal(facts.products.find((p) => p.id === 'p7').priceEur, null, 'never sold: no price is invented');
  assert.equal(facts.totals.online.orders, 18); assert.equal(facts.totals.store.orders, 112);
  assert.equal(suggestFamily('Écouteurs', 'Lumen'), 'electronics'); assert.equal(suggestFamily('Gourdes', 'Fjord'), 'drinkware');
});

test('ECM-2 economics: an unknown fee gives an upper bound said as such; declared costs make it documented; delivery billed counts as revenue', async () => {
  const { facts } = await compute();
  const product = facts.products.find((p) => p.id === 'p1');
  const own = channelById('own_store');
  const a = saleEconomics({ product, channel: own, inputs: emptyInputs() });
  assert.equal(a.status, 'PROVISIONAL');
  assert.deepEqual([...a.missing].sort(), ['packaging', 'payment', 'personalisation', 'production_time', 'shipping']);
  assert.equal(a.contributionEur, Math.round((22 / 1.21 - 2.1) * 100) / 100);
  let inputs = applyChange(emptyInputs(), { channel: { id: 'own_store', shippingCostEur: '4,50', shippingChargedEur: '4', paymentPct: '2', paymentFixedEur: '0.25', packagingEur: '0.60' } });
  inputs = applyChange(inputs, { family: { id: 'phone_case', personalisationEur: '1.20', weeklyCapacity: '50', productionMinutes: '6' } });
  inputs = applyChange(inputs, { hourlyCostEur: '20' });
  const b = saleEconomics({ product, channel: own, inputs });
  assert.equal(b.status, 'DOCUMENTED'); assert.deepEqual(b.missing, []);
  const expected = Math.round(2600 / 1.21) - 210 - 52 - 25 - 450 - 60 - 120 - 200; // cents: net revenue - purchase - payment % - fixed - shipping - packaging - personalisation - production time (6 min x 20 EUR/h)
  assert.equal(Math.round(b.contributionEur * 100), expected);
  assert.equal(saleEconomics({ product, channel: channelById('google_shopping'), inputs }).status, 'DOCUMENTED', 'a channel selling on the own store inherits its costs');
  const etsy = saleEconomics({ product, channel: channelById('etsy'), inputs });
  assert.ok(etsy.contributionEur < b.contributionEur);
  assert.ok(saleEconomics({ product, channel: channelById('amazon'), inputs }).salesToCoverMonthlyFee >= 1);
  assert.equal(saleEconomics({ product: { ...product, priceEur: null }, channel: own, inputs }).status, 'INFORMATION_INSUFFICIENT');
});

test('ECM-3 verdicts: unread commission is missing data, excluded or obligated families are advised against, no verdict on traffic alone', async () => {
  const { opportunities } = await compute();
  const of = (id) => opportunities.find((o) => o.id === id);
  assert.equal(of('phone_case:bol').verdict, 'DATA'); assert.equal(of('phone_case:bol').axes.economics, 'inconnu');
  assert.equal(of('electronics:etsy').verdict, 'ADVISED_AGAINST');
  assert.equal(of('electronics:amazon').verdict, 'ADVISED_AGAINST');
  for (const o of opportunities.filter((x) => !['own_store', 'google_shopping', 'meta'].includes(x.channel))) assert.ok(!['RECOMMENDED', 'TEST'].includes(o.verdict) || o.demand.ownStoreUnits >= 10 || o.demand.sourcedEvidence > 0, `${o.id} needs a demand signal`);
  assert.equal(of('phone_case:own_store').verdict, 'RECOMMENDED'); assert.equal(of('phone_case:own_store').rentability, 'PROVISIONAL', 'recommended stays provisional while costs are missing');
  assert.ok(opportunities.every((o) => o.sources[0].url.startsWith('https://')));
  assert.ok(!('score' in opportunities[0]), 'no single opaque score');
  const inputs = applyChange(emptyInputs(), { addEvidence: source('etsy', 'phone_case', { proof_type: 'competitor_price', priceEur: '15' }) });
  const withPrice = (await compute(inputs)).opportunities.find((o) => o.id === 'phone_case:etsy');
  assert.deepEqual([withPrice.competition.count, withPrice.competition.medianEur, withPrice.competition.position], [1, 15, 'au-dessus']);
});

test('ECM-4 merchant inputs are refused when unknown, out of range or unsourced; an emptied field becomes unknown again', () => {
  assert.throws(() => applyChange(emptyInputs(), { channel: { id: 'nowhere' } }), { code: 'CHANNEL_UNKNOWN' });
  assert.throws(() => applyChange(emptyInputs(), { channel: { id: 'etsy', commissionPct: 200 } }), { code: 'VALUE_OUT_OF_RANGE' });
  assert.throws(() => applyChange(emptyInputs(), { channel: { id: 'etsy', other: 1 } }), { code: 'FIELD_UNKNOWN' });
  assert.throws(() => applyChange(emptyInputs(), { addEvidence: source('etsy', 'phone_case', { url: 'http://x.org' }) }), { code: 'SOURCE_INCOMPLETE' });
  assert.throws(() => applyChange(emptyInputs(), { addEvidence: source('etsy', 'phone_case', { proof_type: 'competitor_price' }) }), { code: 'PRICE_REQUIRED' });
  assert.throws(() => applyChange(emptyInputs(), { product: { id: '__proto__', priceEur: 1 } }), { code: 'PRODUCT_UNKNOWN' });
  const a = applyChange(emptyInputs(), { channel: { id: 'etsy', shippingCostEur: '5' } });
  assert.deepEqual(applyChange(a, { channel: { id: 'etsy', shippingCostEur: '' } }).channels.etsy, {});
});

async function hosted(role = 'OWNER', { store = createMemoryFollowUpStore(), withSource = true } = {}) {
  const supabase = demoSupabase();
  const state = { role, merchantId: MERCHANT };
  const gate = { handle: async () => false, authorize: async () => ({ ok: true, access: { userId: 'u1', role: state.role, merchantId: state.merchantId } }) };
  const handler = createHostedGrowth({ gate, merchantId: MERCHANT, historyScope: scope, app: (req, res) => { res.writeHead(404); res.end(); }, store, ecommerce: withSource ? createEcommerceSource({ supabase, merchantId: MERCHANT, now: demoNow }) : null, now: demoNow });
  const server = http.createServer(handler); await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${server.address().port}`;
  const req = async (path, body, method) => { const r = await fetch(base + path, { method: method ?? (body === undefined ? 'GET' : 'POST'), headers: body === undefined ? {} : { 'content-type': 'application/json' }, body: body === undefined ? undefined : JSON.stringify(body) }); return { status: r.status, body: await r.json() }; };
  return { req, state, store, supabase, close: () => new Promise((r) => server.close(r)) };
}

test('ECM-5 full journey: read, declare costs, add a source, create ONE Croissance mission, see it back; the single missions system', async () => {
  const h = await hosted();
  const first = await h.req('/api/growth/ecommerce');
  assert.equal(first.status, 200); assert.equal(first.body.state, 'OK'); assert.equal(first.body.version, 0); assert.equal(first.body.canSeeCosts, true);
  assert.equal((await h.req('/api/growth/ecommerce/inputs', { version: 0, change: { family: { id: 'phone_case', personalisationEur: '1.2', weeklyCapacity: 60 } } }, 'PUT')).status, 200);
  assert.equal((await h.req('/api/growth/ecommerce/inputs', { version: 0, change: { vatRatePct: 21 } }, 'PUT')).status, 409, 'a stale version is refused');
  assert.equal((await h.req('/api/growth/ecommerce/inputs', { version: 1, change: { addEvidence: source('etsy', 'phone_case') } }, 'PUT')).status, 200);
  const made = await h.req('/api/growth/ecommerce/missions', { opportunityId: 'phone_case:etsy', input: { objective: 'injected' } });
  assert.equal(made.status, 201); assert.equal(made.body.existing, false); assert.match(made.body.mission.objective, /Etsy/); assert.deepEqual(made.body.mission.channels, ['etsy']);
  const again = await h.req('/api/growth/ecommerce/missions', { opportunityId: 'phone_case:etsy' });
  assert.equal(again.body.existing, true); assert.equal(again.body.mission.id, made.body.mission.id);
  const growth = await h.req('/api/growth/missions');
  assert.equal(growth.body.missions.length, 1); assert.deepEqual(growth.body.missions[0].origin, { kind: 'ecommerce', ref: 'phone_case:etsy' }); assert.equal(growth.body.missions[0].status, 'PREPARED');
  assert.ok(growth.body.missions[0].missing.includes('budgetEur'), 'what nobody decided stays blank');
  const after = await h.req('/api/growth/ecommerce');
  assert.equal(after.body.missions.length, 1); assert.equal(after.body.inputs.evidence.length, 1); assert.equal(after.body.inputs.families.phone_case.weeklyCapacity, 60);
  assert.equal((await h.req('/api/growth/ecommerce/missions', { opportunityId: 'electronics:etsy' })).status, 422);
  assert.equal((await h.req('/api/growth/ecommerce/missions', { opportunityId: 'nope' })).status, 404);
  const rows = await h.store.list(MERCHANT);
  assert.ok(rows.every((r) => r.key.startsWith('nordla.growth.')), 'the existing table and its key rule: no new database');
  assert.equal(followUpKeyOk(ecommerceKey(scope), scope), false, 'the generic browser route cannot write the E-commerce row');
  assert.ok(h.supabase.calls.every((c) => c.q.merchant_id === `eq.${MERCHANT}` || !('merchant_id' in c.q)), 'only this merchant is ever read');
  assert.ok(h.supabase.calls.some((c) => c.q.merchant_id === `eq.${MERCHANT}`));
  await h.close();
});

test('ECM-6 rights: viewers read without costs or margins and cannot change; a collaborator writes sources but not costs; another merchant is refused', async () => {
  const store = createMemoryFollowUpStore();
  const owner = await hosted('OWNER', { store });
  await owner.req('/api/growth/ecommerce/inputs', { version: 0, change: { family: { id: 'phone_case', personalisationEur: 1.234 } } }, 'PUT');
  await owner.close();
  const h = await hosted('VIEWER', { store });
  const r = await h.req('/api/growth/ecommerce');
  assert.equal(r.body.canSeeCosts, false); assert.equal(r.body.canEdit, false);
  assert.ok(r.body.products.every((p) => p.unitCostEur === null && p.costSource === 'WITHHELD'));
  assert.ok(r.body.opportunities.every((o) => o.economics.status === 'WITHHELD' && !('contributionEur' in o.economics) && o.product.unitCostEur === null));
  assert.deepEqual(r.body.inputs.families, {}); assert.ok(!JSON.stringify(r.body).includes('1.23'));
  assert.equal((await h.req('/api/growth/ecommerce/inputs', { version: 1, change: { vatRatePct: 6 } }, 'PUT')).status, 403);
  assert.equal((await h.req('/api/growth/ecommerce/missions', { opportunityId: 'phone_case:own_store' })).status, 403);
  h.state.role = 'COLLABORATOR';
  assert.equal((await h.req('/api/growth/ecommerce/inputs', { version: 1, change: { channel: { id: 'etsy', commissionPct: 1 } } }, 'PUT')).body.error.code, 'COSTS_FORBIDDEN');
  assert.equal((await h.req('/api/growth/ecommerce/inputs', { version: 1, change: { addEvidence: source('etsy', 'phone_case') } }, 'PUT')).status, 200);
  h.state.merchantId = '99999999-2222-4333-8444-555555555555';
  assert.equal((await h.req('/api/growth/ecommerce')).body.error.code, 'TENANT_MISMATCH');
  await h.close();
  const none = await hosted('OWNER', { withSource: false });
  assert.deepEqual((await none.req('/api/growth/ecommerce')).body, { state: 'NOT_CONNECTED', reason: 'TENANT_NOT_CONFIGURED' });
  await none.close();
});

test('ECM-7 Core: the page may be framed by the Core only, and the module is listed only where it is built and the Analyses right is active (not Croissance)', async () => {
  const host = createEcommerceHost(); let head; const res = { writeHead: (s, h) => { head = { s, h }; }, end: () => {} };
  assert.equal(await host.handle({ method: 'GET' }, res, new URL('http://x/ecommerce/?embedded=1')), true);
  assert.equal(head.s, 200); assert.equal(head.h['x-frame-options'], 'SAMEORIGIN'); assert.match(head.h['content-security-policy'], /frame-ancestors 'self'/); assert.match(head.h['content-security-policy'], /img-src 'self' data: https:\/\/cdn\.shopify\.com/);
  const modulesOf = async (env, codes) => { const core = createCoreHttp({ runtime: null, env, entitlements: async () => new Set(codes), ecommerce: env.NORDLA_ECOMMERCE_MODULE === '1' ? { handle: async () => true } : null, store: { list: async () => [] } }); let out; await core.handle({ method: 'GET' }, { writeHead: () => {}, end: (b) => { out = JSON.parse(b); }, setHeader: () => {}, getHeader: () => undefined }, new URL('http://x/api/core/modules'), { role: 'OWNER', userId: 'u1' }); return out.modules; };
  const on = { NORDLA_ECOMMERCE_MODULE: '1', GROWTH_UPSTREAM_URL: 'http://g', GROWTH_PROXY_SECRET: 'x'.repeat(40) };
  const listed = (await modulesOf(on, ['ecommerce'])).find((m) => m.key === 'ecommerce');
  assert.equal(listed.state, 'DISPONIBLE'); assert.equal(listed.ecommerce_screen, true);
  assert.equal((await modulesOf(on, [])).find((m) => m.key === 'ecommerce').ecommerce_screen, undefined);
  assert.equal((await modulesOf({}, ['ecommerce'])).find((m) => m.key === 'ecommerce'), undefined);
  assert.equal((await modulesOf(on, ['growth'])).find((m) => m.key === 'ecommerce').ecommerce_screen, undefined, 'the Croissance right alone does not open E-commerce');
  const cards = homeCards([listed]);
  assert.equal(cards[cards.findIndex((c) => c.key === 'growth') + 1].key, 'ecommerce');
  assert.equal(cards.find((c) => c.key === 'ecommerce').action.act, 'nx-open-ecommerce');
  assert.equal(homeCards([]).find((c) => c.key === 'ecommerce'), undefined);
});

test('ECM-8 channels: every fee comes with an official dated source; an unread fee is null; the demo dataset is not touched', () => {
  for (const c of CHANNELS) { assert.match(c.source.url, /^https:\/\//); if (c.source.consultedAt === null) assert.match(c.source.note, /non relue/); else assert.match(c.source.consultedAt, /^\d{4}-\d{2}-\d{2}$/); /* a page named by the owner and not read carries no consultation date */ }
  assert.equal(channelById('bol').commission('phone_case', 20), null); assert.equal(channelById('tiktok_shop').commission('phone_case', 20), null);
  assert.equal(demoTables().products.length, 7);
  assert.equal(missionInputFor({ verdict: 'ADVISED_AGAINST' }), null);
});

test('capacity: declared per product or per family, never assumed; saving without the cost fields keeps the costs', async () => {
  const { agentView, CAPACITY_UNKNOWN } = await import('../src/ecommerce/core/engine.js');
  const { applyChange, emptyInputs } = await import('../src/ecommerce/core/inputs.js');
  let i = applyChange(emptyInputs(), { product: { id: 'p1', family: 'phone_case', unitCostEur: 3 } });
  i = applyChange(i, { product: { id: 'p1', family: 'phone_case', weeklyCapacity: 12 } });
  assert.deepEqual(i.products.p1, { unitCostEur: 3, weeklyCapacity: 12, family: 'phone_case' });
  i = applyChange(i, { family: { id: 'phone_case', weeklyCapacity: 40 } });
  const product = (id, family) => ({ id, family, title: id, priceEur: 20, online: { units: 2 }, store: { units: 0 }, stock: 3 });
  const view = agentView({ facts: { products: [product('p1', 'phone_case'), product('p2', 'phone_case'), product('p3', 'drinkware')] }, opportunities: [], inputs: i });
  assert.deepEqual(view.bestSellers.map((p) => p.weeklyCapacity), [12, 40, CAPACITY_UNKNOWN]);
});

test('ECM-9 production time: entered, persisted, used in the contribution, named when missing, never 0, and the cost right is needed to enter it', async () => {
  const store = createMemoryFollowUpStore();
  const h = await hosted('OWNER', { store });
  const before = await h.req('/api/growth/ecommerce');
  const perso = (r) => r.body.opportunities.filter((o) => ['phone_case', 'personalised', 'drinkware'].includes(o.family) && o.economics.contributionEur !== null);
  assert.ok(perso(before).length > 0);
  assert.ok(perso(before).every((o) => o.economics.missing.includes('production_time') && o.rentability === 'PROVISIONAL'), 'undeclared: named missing and provisional, not a zero');
  // minutes without an hourly cost = still unknown
  assert.equal((await h.req('/api/growth/ecommerce/inputs', { version: 0, change: { family: { id: 'phone_case', personalisationEur: 1, productionMinutes: 6 } } }, 'PUT')).status, 200);
  assert.ok(perso(await h.req('/api/growth/ecommerce')).filter((o) => o.family === 'phone_case').every((o) => o.economics.missing.includes('production_time')));
  const c0 = perso(await h.req('/api/growth/ecommerce')).find((o) => o.family === 'phone_case').economics.contributionEur;
  assert.equal((await h.req('/api/growth/ecommerce/inputs', { version: 1, change: { hourlyCostEur: 20 } }, 'PUT')).status, 200);
  const after = await h.req('/api/growth/ecommerce');
  assert.equal(after.body.inputs.hourlyCostEur, 20); assert.equal(after.body.inputs.families.phone_case.productionMinutes, 6, 'persisted and read back');
  const c1 = perso(after).find((o) => o.family === 'phone_case').economics;
  assert.ok(!c1.missing.includes('production_time')); assert.equal(Math.round((c0 - c1.contributionEur) * 100) / 100, 2, '6 min x 20 EUR/h = 2.00 EUR deducted');
  // emptied = unknown again, never 0
  assert.equal((await h.req('/api/growth/ecommerce/inputs', { version: 2, change: { hourlyCostEur: '' } }, 'PUT')).status, 200);
  const emptied = await h.req('/api/growth/ecommerce'); assert.ok(!('hourlyCostEur' in emptied.body.inputs) || emptied.body.inputs.hourlyCostEur === null);
  assert.ok(perso(emptied).find((o) => o.family === 'phone_case').economics.missing.includes('production_time'));
  await h.close();
  const c = await hosted('COLLABORATOR', { store });
  assert.equal((await c.req('/api/growth/ecommerce/inputs', { version: 3, change: { hourlyCostEur: 5 } }, 'PUT')).body.error.code, 'COSTS_FORBIDDEN');
  await c.close();
});

test('ECM-10 the E-commerce screen lets the merchant enter production time and names it when missing (never a 0)', async () => {
  const { readFileSync } = await import('node:fs');
  const ui = readFileSync(new URL('../src/ecommerce/ui/ecommerce.js', import.meta.url), 'utf8');
  for (const needle of ["numberInput('productionMinutes'", "numberInput('hourlyCostEur'", "'Temps de production par pièce (minutes)'", "'Coût d’une heure de production'", "' — temps de production manquant'", "production_time: 'Temps de production'"]) assert.ok(ui.includes(needle), needle);
});
