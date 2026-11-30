// NORDLA NOW N1 - the Core's commercial context: explicit states, module doors per person, no invented figure, signed envelope for Croissance.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createCommercialContext, CONTEXT_STATES as S, CONTEXT_SECTIONS } from '../src/core-pilot/commercial-context.js';
import { signContext, createContextVerifier, CONTEXT_MAX_TTL_SECONDS } from '../src/identity/context-envelope.js';
import { issueHandoff, createHandoffVerifier } from '../src/identity/handoff.js';
import { createCoreHttp } from '../src/core-pilot/http.js';

const M = '7e570000-0000-4000-8000-000000000001';
const U = '7e570000-0000-4000-8000-0000000000aa';
const SECRET = 'n1-test-secret-0123456789-abcdef';
const allow = () => ({ ok: true });

const finance = {
  source: 'Finance · test',
  payables: async () => ({ source: 'Finance · test', asOf: '2026-11-30', items: [{ id: 'i1' }, { id: 'i2' }], totals: { EUR: 12345 }, overdue: 1, dueSoon: 1, notYetValidated: 2 }),
  treasury: async () => ({ horizonDays: 30, position: { observedCents: 500000, currency: 'EUR' }, warnings: [], undated: 0 }),
};
const analytics = { source: 'Analyses · test', salesOverview: async () => ({ ok: true, source: 'Analyses · test', period: { from: '2026-10-31', to: '2026-11-29' }, currency: 'EUR', values: { net_sales_ex_tax: 1500 }, comparison: { rows: [] }, freshness: { stale: false }, completeness: 'COMPLETE', channels: [{ name: 'Online Store' }] }) };
const procurement = {
  call: async (name) => ({
    stock_overview: { status: 'OK', positions: [{ itemId: 'a' }, { itemId: 'b' }], valuation: { confirmedEurMinor: 1000 } },
    goods_in_transit: { status: 'OK', orderedNotReceived: { units: 60, goodsValueMinorByCurrency: { USD: 30000 }, lines: [{ supplierId: 'secret-supplier' }] } },
    open_purchase_orders: { status: 'OK', orders: [{ status: 'SENT' }, { status: 'PENDING_APPROVAL' }] },
    delayed_orders: { status: 'OK', delayed: [] },
    reorder_alerts: { status: 'OK', alerts: [{ sku: 'COQ-01', level: 'STOCKOUT', available: 0, incoming: 0, reorderPoint: 3, suggestedQty: 10 }] },
  })[name],
};
const store = { list: async () => [{ id: 'c1', status: 'OPEN', supplier: 'Yiwu Greenline', price: 4.2 }, { id: 'c2', status: 'OPEN' }] };
const general = { contextFor: async () => ({ module: 'growth', merchantId: M, objectives: { priority: { value: 'more_sales', label: 'Plus de ventes' }, deadline: '2026-12-24', featured_offers: ['Coques'], expected_result: null, constraints: ['budget 150 €'] }, activity: { main: { value: 'gifts' } } }) };

const ctx = (o = {}) => createCommercialContext({ readers: { finance, analytics, procurement, store, general, ...o.readers }, decide: o.decide ?? allow, merchantId: M, now: () => new Date('2026-11-30T08:00:00Z'), timeoutMs: o.timeoutMs ?? 500 });

test('N1-1 every section has an explicit state; available modules give their own figures with a source', async () => {
  const c = await ctx().snapshot();
  assert.deepEqual(Object.keys(c.sections), CONTEXT_SECTIONS);
  for (const k of ['finance', 'analytics', 'stock', 'sourcing', 'objectives']) { assert.equal(c.sections[k].state, S.AVAILABLE, k); assert.ok(c.sections[k].source, k); }
  assert.equal(c.sections.finance.data.payables.remainingCentsByCurrency.EUR, 12345);
  assert.equal(c.sections.stock.data.reorderAlerts.stockouts, 1);
  assert.equal(c.sections.stock.data.purchaseOrders.byStatus.PENDING_APPROVAL, 1);
  assert.equal(c.sections.shopify.state, S.NOT_CONNECTED); assert.equal(c.sections.shopify.reason, 'READ_BY_GROWTH');
  assert.equal(c.merchantId, M); assert.equal(c.generatedAt, '2026-11-30T08:00:00.000Z');
});

test('N1-2 a module this person or merchant may not open is REFUSED and its reader is never called', async () => {
  let read = 0; const guarded = { ...finance, payables: async () => { read += 1; return finance.payables(); } };
  const c = await ctx({ readers: { finance: guarded }, decide: (k) => (k === 'finance' ? { ok: false, code: 'FORBIDDEN', state: 'NON_AUTORISE' } : { ok: true }) }).snapshot();
  assert.equal(c.sections.finance.state, S.REFUSED); assert.equal(c.sections.finance.refusal, 'NON_AUTORISE'); assert.equal(c.sections.finance.data, undefined);
  assert.equal(read, 0, 'a refused module is not read');
  assert.equal(c.sections.analytics.state, S.AVAILABLE);
});

test('N1-3 no reader is NOT_CONNECTED; a failing or slow reader is UNKNOWN; nothing is ever filled with a zero', async () => {
  const c = await ctx({ readers: { finance: null, analytics: { salesOverview: async () => { throw Object.assign(new Error('x'), { code: 'NO_REPORT' }); } }, procurement: { call: () => new Promise(() => {}) } }, timeoutMs: 50 }).snapshot();
  assert.equal(c.sections.finance.state, S.NOT_CONNECTED); assert.equal(c.sections.finance.data, undefined);
  assert.equal(c.sections.analytics.state, S.UNKNOWN); assert.equal(c.sections.analytics.reason, 'NO_REPORT');
  assert.equal(c.sections.stock.state, S.UNKNOWN); assert.equal(c.sections.stock.reason, 'TIMEOUT');
  const a2 = await ctx({ readers: { analytics: { salesOverview: async () => ({ ok: false, error: 'DATA_UNAVAILABLE' }) } } }).snapshot();
  assert.equal(a2.sections.analytics.state, S.UNKNOWN); assert.equal(a2.sections.analytics.data, undefined);
});

test('N1-4 objectives the merchant never set are UNKNOWN (NOT_SET_BY_MERCHANT), never invented', async () => {
  const c = await ctx({ readers: { general: { contextFor: async () => ({ objectives: { priority: null, deadline: null, featured_offers: [], constraints: [] } }) } } }).snapshot();
  assert.equal(c.sections.objectives.state, S.UNKNOWN); assert.equal(c.sections.objectives.reason, 'NOT_SET_BY_MERCHANT');
});

test('N1-5 Sourcing gives counts only: no supplier name, price or document leaves through the context', async () => {
  const c = await ctx().snapshot();
  assert.deepEqual(c.sections.sourcing.data, { cases: 2, byStatus: { OPEN: 2 } });
  const text = JSON.stringify(c);
  assert.ok(!text.includes('Yiwu') && !text.includes('secret-supplier'), 'no supplier identity in the context');
});

function fakeRes() { const r = { status: 0, headers: {}, body: '' }; r.writeHead = (s, h) => { r.status = s; r.headers = h; }; r.end = (b) => { r.body = String(b ?? ''); }; return r; }
async function get(http, path, actor) { const res = fakeRes(); const handled = await http.handle({ method: 'GET', headers: {} }, res, new URL(`http://x${path}`), actor); return { handled, status: res.status, body: res.body ? JSON.parse(res.body) : null }; }

test('N1-6 GET /api/core/context applies the module doors of THIS person: a viewer gets no Finance or Analyses figure', async () => {
  const http = createCoreHttp({ runtime: null, store, finance, analytics, procurement, general, merchantId: M, entitlements: async () => new Set(['finance', 'analytics', 'sourcing', 'growth']), env: {} });
  const owner = await get(http, '/api/core/context', { userId: U, role: 'OWNER' });
  assert.equal(owner.status, 200); assert.equal(owner.body.sections.finance.state, S.AVAILABLE); assert.equal(owner.body.sections.stock.state, S.AVAILABLE);
  const viewer = await get(http, '/api/core/context', { userId: U, role: 'VIEWER' });
  assert.equal(viewer.body.sections.finance.state, S.REFUSED); assert.equal(viewer.body.sections.analytics.state, S.REFUSED);
  assert.ok(!JSON.stringify(viewer.body.sections.finance).includes('12345'));
});

test('N1-7 a merchant without the ACTIVE entitlement gets REFUSED, not a figure (default deny, also with no entitlement reader)', async () => {
  const noFin = createCoreHttp({ runtime: null, store, finance, analytics, procurement, general, merchantId: M, entitlements: async () => new Set(['sourcing']), env: {} });
  const r = await get(noFin, '/api/core/context', { userId: U, role: 'OWNER' });
  assert.equal(r.body.sections.finance.state, S.REFUSED); assert.equal(r.body.sections.stock.state, S.AVAILABLE);
  const none = createCoreHttp({ runtime: null, store, finance, analytics, procurement, general, merchantId: M, env: {} });
  const n = await get(none, '/api/core/context', { userId: U, role: 'OWNER' });
  for (const k of ['finance', 'analytics', 'stock', 'sourcing']) assert.equal(n.body.sections[k].state, S.REFUSED, k);
});

test('N1-8 the signed context for Croissance needs the Growth link and a personal session; otherwise NOT_CONNECTED', async () => {
  const env = { GROWTH_PUBLIC_URL: 'https://growth.example', GROWTH_SSO_SECRET: SECRET };
  const http = createCoreHttp({ runtime: null, store, finance, analytics, procurement, general, merchantId: M, entitlements: async () => new Set(['finance', 'analytics', 'sourcing', 'growth']), env });
  const ok = await get(http, '/api/core/context/growth', { userId: U, role: 'OWNER' });
  assert.equal(ok.body.status, 'AVAILABLE'); assert.ok(typeof ok.body.envelope === 'string');
  const v = createContextVerifier({ secret: SECRET, merchantId: M }).verify(ok.body.envelope, { userId: U });
  assert.equal(v.ok, true); assert.equal(v.context.sections.finance.state, S.AVAILABLE);
  assert.equal((await get(http, '/api/core/context/growth', { role: 'OWNER' })).body.reason, 'PERSONAL_SESSION_REQUIRED');
  const unlinked = createCoreHttp({ runtime: null, store, merchantId: M, env: {} });
  assert.equal((await get(unlinked, '/api/core/context/growth', { userId: U, role: 'OWNER' })).body.reason, 'GROWTH_LINK_NOT_CONFIGURED');
});

test('N1-9 envelope: tampering, another merchant, another person, expiry and the hand-off audience are all refused', async () => {
  const now = Date.parse('2026-11-30T08:00:00Z');
  const context = { merchantId: M, sections: {} };
  const env = signContext({ secret: SECRET, merchantId: M, userId: U, context, ttlSeconds: 120, now: () => now });
  const verifier = createContextVerifier({ secret: SECRET, merchantId: M, now: () => now });
  assert.equal(verifier.verify(env).ok, true);
  const [body, sig] = env.split('.'); const forged = Buffer.from(JSON.stringify({ ...JSON.parse(Buffer.from(body, 'base64url')), ctx: { merchantId: M, sections: { finance: { state: 'AVAILABLE', data: { fake: 1 } } } } })).toString('base64url');
  assert.equal(verifier.verify(`${forged}.${sig}`).code, 'CONTEXT_BAD_SIGNATURE');
  assert.equal(createContextVerifier({ secret: SECRET, merchantId: '7e570000-0000-4000-8000-000000000002', now: () => now }).verify(env).code, 'CONTEXT_WRONG_MERCHANT');
  assert.equal(verifier.verify(env, { userId: '7e570000-0000-4000-8000-0000000000bb' }).code, 'CONTEXT_WRONG_PERSON');
  assert.equal(createContextVerifier({ secret: SECRET, merchantId: M, now: () => now + (CONTEXT_MAX_TTL_SECONDS + 200) * 1000 }).verify(env).code, 'CONTEXT_EXPIRED');
  assert.throws(() => signContext({ secret: SECRET, merchantId: M, userId: U, context: { merchantId: 'other' } }), /CONTEXT_MERCHANT_MISMATCH/);
  // domain separation with the Growth hand-off that uses the same server secret
  const ticket = issueHandoff({ secret: SECRET, merchantId: M, userId: U, now: () => now });
  assert.equal(verifier.verify(ticket).ok, false, 'a hand-off ticket is not a context');
  assert.equal(createHandoffVerifier({ secret: SECRET, merchantId: M, now: () => now }).verify(env).ok, false, 'a context is not a hand-off ticket');
});

test('N1-10 Parle à Nordla answers the commercial situation from the same context: a refused module is said refused, with no figure', async () => {
  const http = createCoreHttp({ runtime: null, store, finance, analytics, procurement, general, merchantId: M, entitlements: async () => new Set(['finance', 'analytics', 'sourcing']), env: {} });
  const ask = async (role) => { const res = fakeRes(); const req = { method: 'POST', headers: {}, async *[Symbol.asyncIterator]() { yield Buffer.from(JSON.stringify({ text: 'Quelle est la situation commerciale de mon commerce ?' })); } }; await http.handle(req, res, new URL('http://x/api/core/ask'), { userId: U, role }); return JSON.parse(res.body); };
  const o = await ask('OWNER');
  assert.equal(o.status, 'ANSWERED'); assert.match(o.answer, /2 facture\(s\) fournisseur/); assert.match(o.answer, /1 en rupture/); assert.match(o.answer, /2 dossier\(s\) fournisseur/); assert.match(o.answer, /Plus de ventes/);
  const v = await ask('VIEWER');
  assert.match(v.answer, /Finance : non accessible/); assert.ok(!/123,45|facture\(s\) fournisseur à payer/.test(v.answer), 'no Finance figure for a viewer');
});

test('N1-11 the older `denied` form is answered MODULE_REFUSED with its state (MS-3 contract), never "not connected"', async () => {
  const { askNordla } = await import('../src/core-pilot/ask.js');
  const out = await askNordla({ text: 'echeances fournisseurs a payer' }, { runtime: null, getCase: async () => null, actor: { role: 'VIEWER' }, finance: null, denied: { finance: 'NON_AUTORISE' } });
  assert.equal(out.status, 'MODULE_REFUSED'); assert.equal(out.state, 'NON_AUTORISE'); assert.ok(!/pas encore relié/.test(out.answer));
});
