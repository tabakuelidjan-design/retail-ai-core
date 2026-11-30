// NORDLA NOW N3 - commercial missions in Croissance: lifecycle, shared validation and revocation, gate before external execution,
// briefs for external tools from the REAL product sheet, results with observed / attributed / incremental kept apart.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createHostedGrowth } from '../src/growth/server/hosted.js';
import { createMemoryFollowUpStore } from '../src/growth/server/follow-up-store.js';
import { createHash } from 'node:crypto';

const M = '7e570000-0000-4000-8000-000000000001';
const SCOPE = createHash('sha256').update(M).digest('hex');
const OWNER = { userId: '7e570000-0000-4000-8000-0000000000aa', role: 'OWNER' };
const COLLAB = { userId: '7e570000-0000-4000-8000-0000000000cc', role: 'COLLABORATOR' };
const VIEWER = { userId: '7e570000-0000-4000-8000-0000000000dd', role: 'VIEWER' };

function world() {
  let who = OWNER;
  const gate = { authorize: async () => ({ ok: true, access: { merchantId: M, ...who } }), handle: async () => false };
  const store = createMemoryFollowUpStore();
  let t = Date.parse('2026-11-30T09:00:00Z');
  const handler = createHostedGrowth({ gate, merchantId: M, historyScope: SCOPE, app: async (rq, res) => { res.writeHead(404); res.end('{}'); }, store, brandKey: 'habb', now: () => new Date(t += 1000) });
  const call = async (method, path, body) => {
    const res = { status: 0, headers: {}, body: '' }; res.writeHead = (s, h) => { res.status = s; res.headers = h ?? {}; }; res.end = (b) => { res.body = String(b ?? ''); };
    const data = body === undefined ? [] : [Buffer.from(JSON.stringify(body))];
    await handler({ method, url: path, headers: { 'content-type': 'application/json' }, async *[Symbol.asyncIterator]() { for (const d of data) yield d; } }, res);
    let parsed = null; try { parsed = JSON.parse(res.body); } catch { parsed = res.body; }
    return { status: res.status, body: parsed, headers: res.headers };
  };
  return { call, as: (a) => { who = a; }, store };
}

const COMPLETE = { objective: 'Vendre 10 gourdes Tyeso avant Noël', problem: 'Peu de visibilité de la gamme gourdes en ligne', audience: 'Parents et sportifs à Namur', arguments: ['Garde au froid', 'Poignée de transport'], channels: ['instagram', 'meta_ads', 'google_business'], budgetEur: 40, period: { from: '2026-12-01', to: '2026-12-20' } };

test('N3-1 a mission is prepared from the real product sheet; it cannot be submitted while fields are missing', async () => {
  const w = world();
  const p = await w.call('POST', '/api/growth/missions', { prepare: { productKey: 'gourde-tyeso-ts8755c' } });
  assert.equal(p.status, 201); const m = p.body.mission;
  assert.equal(m.status, 'PREPARED'); assert.equal(m.statusLabel, 'Préparée');
  assert.equal(m.content.products[0].key, 'gourde-tyeso-ts8755c');
  assert.ok(m.content.arguments.length > 0, 'arguments come from the sheet facts only');
  assert.ok(m.facts.product.variants.length > 0 && m.facts.product.snapshotReadAt);
  assert.ok(p.body.missing.includes('objective') && p.body.missing.includes('budgetEur'));
  const s = await w.call('POST', `/api/growth/missions/${m.id}/submit`, {});
  assert.equal(s.status, 422); assert.equal(s.body.error.code, 'MISSION_INCOMPLETE'); assert.ok(s.body.error.missing.includes('budgetEur'));
  assert.equal((await w.call('POST', '/api/growth/missions', { prepare: { productKey: 'unknown-product' } })).body.error.code, 'PRODUCT_SHEET_NOT_FOUND');
});

test('N3-2 validation: a collaborator cannot validate, a stale version is refused, the owner validates THE version shown; an edit needs a new approval', async () => {
  const w = world();
  const m = (await w.call('POST', '/api/growth/missions', { prepare: { productKey: 'gourde-tyeso-ts8755c' } })).body.mission;
  const e = (await w.call('POST', `/api/growth/missions/${m.id}/edit`, { input: COMPLETE })).body.mission;
  assert.equal((await w.call('POST', `/api/growth/missions/${m.id}/submit`, {})).body.mission.status, 'TO_VALIDATE');
  w.as(COLLAB); const c = await w.call('POST', `/api/growth/missions/${m.id}/decide`, { decision: 'approve', version: e.version });
  assert.equal(c.status, 403); assert.equal(c.body.error.code, 'DECISION_FORBIDDEN');
  w.as(OWNER); assert.equal((await w.call('POST', `/api/growth/missions/${m.id}/decide`, { decision: 'approve', version: 'f'.repeat(64) })).body.error.code, 'VERSION_CHANGED');
  const v = (await w.call('POST', `/api/growth/missions/${m.id}/decide`, { decision: 'approve', version: e.version })).body.mission;
  assert.equal(v.status, 'VALIDATED');
  const changed = (await w.call('POST', `/api/growth/missions/${m.id}/edit`, { input: { budgetEur: 60 } })).body.mission;
  assert.equal(changed.status, 'TO_VALIDATE', 'a changed budget needs a new approval'); assert.notEqual(changed.version, v.version);
  assert.equal((await w.call('POST', `/api/growth/missions/${m.id}/start-external`, {})).body.error.code, 'MISSION_STATE', 'nothing leaves Nordla without the approval of the current version');
  w.as(VIEWER); assert.equal((await w.call('POST', `/api/growth/missions/${m.id}/edit`, { input: { budgetEur: 1 } })).status, 403, 'a viewer writes nothing');
});

async function validated(w) {
  const m = (await w.call('POST', '/api/growth/missions', { prepare: { productKey: 'gourde-tyeso-ts8755c' } })).body.mission;
  const e = (await w.call('POST', `/api/growth/missions/${m.id}/edit`, { input: COMPLETE })).body.mission;
  await w.call('POST', `/api/growth/missions/${m.id}/submit`, {});
  return (await w.call('POST', `/api/growth/missions/${m.id}/decide`, { decision: 'approve', version: e.version })).body.mission;
}

test('N3-3 the briefs use the product sheet facts, the never-change list and the brand file; blanks are named; the Markdown export downloads', async () => {
  const w = world(); const m = await validated(w);
  const b = (await w.call('GET', `/api/growth/missions/${m.id}/briefs`)).body.briefs;
  assert.match(b.creator.prompt, /Caractéristique vérifiée : /); assert.match(b.creator.prompt, /exactement identique à la photo/);
  assert.match(b.creator.prompt, /#0f2a52/); assert.match(b.creator.prompt, /faux or/);
  assert.match(b.creator.prompt, /à revérifier dans Shopify avant publication/);
  assert.ok(!b.marketing.texts.primary.includes(COMPLETE.problem) && !b.video.prompt.includes(COMPLETE.problem), 'the internal problem of the shop never goes into an ad or a video');
  assert.ok(b.missing.includes('product_url')); assert.match(b.marketing.destinations[0].url, /À COMPLÉTER/);
  const withUrl = (await w.call('GET', `/api/growth/missions/${m.id}/briefs?productUrl=${encodeURIComponent('https://habb.be/products/gourde-tyeso')}`)).body.briefs;
  assert.match(withUrl.marketing.destinations[0].url, new RegExp(`utm_campaign=nordla-${m.id}`));
  assert.equal(withUrl.research.requiredFields.length, 6);
  const md = await w.call('GET', `/api/growth/missions/${m.id}/briefs.md`);
  assert.equal(md.status, 200); assert.match(md.headers['content-type'], /text\/markdown/); assert.match(String(md.body), /# Brief Nordla — mission/);
});

test('N3-4 external execution, imported creations and results: observed, attributed (only with a trace) and incremental (only with a method) stay apart', async () => {
  const w = world(); const m = await validated(w);
  const ex = (await w.call('POST', `/api/growth/missions/${m.id}/start-external`, { productUrl: 'https://habb.be/products/gourde-tyeso' })).body.mission;
  assert.equal(ex.status, 'EXTERNAL_EXECUTION'); assert.equal(ex.executedVersion, m.version); assert.ok(ex.externalBriefs.markdown);
  assert.equal((await w.call('POST', `/api/growth/missions/${m.id}/creation`, { creation: { kind: 'image', tool: 'ChatGPT', file: 'gourde-ig-4x5.png', sha256: 'a'.repeat(64), approvedByOwner: true } })).body.mission.creations.length, 1);
  assert.equal((await w.call('POST', `/api/growth/missions/${m.id}/done`, { publishedOn: ['instagram'] })).body.mission.status, 'DONE');
  const r1 = (await w.call('POST', `/api/growth/missions/${m.id}/result`, { result: { source: 'manual', period: { from: '2026-12-01', to: '2026-12-07' }, spendEur: 20, visits: 140, observed: { orders: 3, revenueEur: 74.7 } } })).body.mission;
  assert.equal(r1.status, 'MEASURING'); assert.equal(r1.conclusions.attribution.state, 'NOT_ESTABLISHED'); assert.equal(r1.conclusions.increment.state, 'NOT_ESTABLISHED'); assert.equal(r1.conclusions.marginOnAttributedEur, null);
  const r2 = (await w.call('POST', `/api/growth/missions/${m.id}/result`, { result: { source: 'shopify', period: { from: '2026-12-01', to: '2026-12-07' }, spendEur: 0, attributed: { trace: 'utm', traceValue: `nordla-${m.id}`, orders: 2, revenueEur: 49.8 }, margin: { knownCostEur: 18, costBasis: 'facture fournisseur' } } })).body.mission;
  assert.equal(r2.conclusions.attribution.state, 'ESTABLISHED'); assert.equal(r2.conclusions.attribution.revenueEur, 49.8); assert.equal(r2.conclusions.marginOnAttributedEur, 11.8);
  assert.equal((await w.call('POST', `/api/growth/missions/${m.id}/result`, { result: { period: { from: 'x', to: 'y' } } })).body.error.code, 'RESULT_SOURCE_REQUIRED');
  const closed = (await w.call('POST', `/api/growth/missions/${m.id}/close`, { nextDecisions: ['Refaire avec le visuel 2'], improve: true })).body.mission;
  assert.equal(closed.status, 'TO_IMPROVE'); assert.equal(closed.statusLabel, 'À améliorer');
});

test('N3-5 revocation stops the external execution; research keeps only sourced results; the generic follow-up route cannot write a mission', async () => {
  const w = world(); const m = await validated(w);
  await w.call('POST', `/api/growth/missions/${m.id}/start-external`, {});
  const rv = (await w.call('POST', `/api/growth/missions/${m.id}/revoke`, { version: m.version })).body.mission;
  assert.equal(rv.status, 'TO_VALIDATE');
  const rs = (await w.call('POST', `/api/growth/missions/${m.id}/research`, { results: [{ url: 'https://example.be/p', title: 'Gourde 500 ml', publisher: 'Example', date: '2026-11-20', country: 'BE', proof_type: 'price_page' }, { url: 'http://x', title: 'sans source' }] })).body.mission;
  assert.equal(rs.research.length, 1);
  const key = `nordla.growth.missions.v1:${SCOPE}`;
  const put = await w.call('PUT', '/api/growth/follow-up', { key, value: { missions: [] }, version: 1 });
  assert.notEqual(put.status, 200, 'the missions row is written by the mission rules only');
  assert.equal((await w.call('GET', '/api/growth/missions')).body.missions.length, 1);
});
