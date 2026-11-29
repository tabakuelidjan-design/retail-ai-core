// LIVE_LOCAL Creator (owner decision 2026-11-05, NDR-D02 lifted for this mode only). Fast tests over doubles: nothing real is ever contacted, nothing is spent.
// They prove the guarantees that matter: NOTHING runs on open/preview, every paid phase is shown and must be authorised for EXACTLY the displayed ceiling, the image call waits for the
// second authorisation, a cancel stops everything, an uploaded photo reaches the hub only through the live world, and hosted/demo servers can never be live.
import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { createCreatorApp } from '../src/creative-autonomy/creator/app.js';
import { createIntegration } from '../src/integration/index.js';

const PID = 'gid://shopify/Product/1'; const V1 = 'gid://shopify/ProductVariant/11';
const catalog = async () => [{ product_id: PID, title: 'TEST produit', variants: [{ variant_id: V1, title: 'Noir', price: '19,90 €' }] }];
const PNG = Buffer.from('89504e470d0a1a0a', 'hex');
const actor = { id: 'admin-1', role: 'OWNER' };
const CAPS = { concept_eur: 0.075, attempt_eur: 0.6 };

/** A live world double: the same surface as createLiveWorld().live, with a hub double that waits at the image gate exactly like the real scene engine does. */
function liveWorld() {
  const state = { spent: 0, hooks: null, hubCalls: [], conceptSpend: 0.02, imageSpend: 0.09, ended: [], uploads: [], preflight: async () => ({ ok: true, status: 'CUT_OUT', reasons: [], sha256_prefix: 'abababababab' }), preflights: 0 };
  const live = {
    caps: CAPS, spent: () => state.spent, preflight: async (a) => { state.preflights += 1; return state.preflight(a); },
    estimate: (phase, { spent_eur = 0 } = {}) => phase === 'CONCEPT'
      ? { phase, label: 'Concept', expected_eur: 0.02, max_eur: CAPS.concept_eur, attempt_cap_eur: CAPS.attempt_eur, spent_eur: 0 }
      : { phase, label: 'Image', expected_eur: 0.09, max_eur: Math.round((CAPS.attempt_eur - spent_eur) * 10000) / 10000, attempt_cap_eur: CAPS.attempt_eur, spent_eur },
    begin: (id, hooks) => { state.hooks = hooks; state.spent = 0; }, end: (id) => state.ended.push(id),
    stageUpload: ({ bytes, facts }) => {
      if (!bytes?.length) throw new Error('empty file'); state.uploads.push(facts);
      return { sha256: 'ab'.repeat(32), photoMeta: { width_px: 800, height_px: 900 }, identity: { product_id: 'upload://abababababababab', variant_id: 'upload://abababababababab', variant_title: null },
        snapshot: { product: { title: facts.title, variants: { nodes: [{ price: String(facts.price).replace(',', '.') + (String(facts.price).includes('.') ? '' : '.00') }] } } } };
    },
  };
  const integration = { async call(module, command, args) {
    state.hubCalls.push({ command, args });
    state.spent = state.conceptSpend;                       // the concept phase (text) is spent
    await state.hooks.requestImageAuthorization({ stage: { headline: 'Votre énergie, partout avec vous', text_placement: 'TOP_LEFT', show_price: 'YES' }, concept: { central_idea: 'Une idée', story: 'Une histoire' }, artDirection: { atmosphere: 'Un quai la nuit' } });
    state.spent = state.conceptSpend + state.imageSpend;    // the image phase is spent only after its authorisation
    return { ok: true, result: { run_id: args.run_id, published: false, live_provider: true, media_id: 'm', source_sha256: 'a'.repeat(64), policy_version: 1, withheld: 0,
      results: [{ image: `/private/${args.run_id}.png`, technical: 'PASS' }], reservation: { status: 'RESERVED', ceiling_eur: 0.6, closing: { status: 'SETTLED', settled_eur: 0.11 } } } };
  } };
  return { state, live, integration };
}
async function serve(handler) {
  const s = http.createServer(handler); await new Promise((r) => s.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${s.address().port}`;
  const req = async (path, body) => { const r = await fetch(base + path, body ? { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) } : {}); const t = await r.text(); let j = null; try { j = JSON.parse(t); } catch { /* binary */ } return { status: r.status, json: j, text: t }; };
  return { req, close: () => new Promise((r) => s.close(r)) };
}
const until = async (fn, ms = 4000) => { const t0 = Date.now(); for (;;) { const v = await fn(); if (v) return v; if (Date.now() - t0 > ms) throw new Error('timeout'); await new Promise((r) => setTimeout(r, 25)); } };
const mk = (w, extra = {}) => createCreatorApp({ integration: w.integration, catalog, mode: 'LIVE_LOCAL', live: w.live, actor, readImage: async () => PNG, ...extra });

test('LIVE_LOCAL is refused without the live world, in demo, and any non-live server can never receive a live world', () => {
  const w = liveWorld();
  assert.throws(() => createCreatorApp({ integration: w.integration, catalog, mode: 'LIVE_LOCAL', actor }), /NDR-D02/);
  assert.throws(() => createCreatorApp({ integration: w.integration, catalog, mode: 'LIVE_LOCAL', live: w.live, actor, demo: true }), /NDR-D02/);
  assert.throws(() => createCreatorApp({ integration: w.integration, catalog, mode: 'SIMULATED', live: w.live, actor }), /NDR-D02/);
  assert.throws(() => createCreatorApp({ integration: w.integration, catalog, mode: 'LIVE', actor }), /NDR-D02/);
});

test('opening the screen, listing products, creating a creation and previewing it call NO provider and spend nothing', async () => {
  const w = liveWorld(); const s = await serve(mk(w));
  assert.equal((await s.req('/')).status, 200); assert.equal((await s.req('/api/creator/status')).json.live_local, true); assert.equal((await s.req('/api/creator/products')).status, 200);
  const c = await s.req('/api/creator/creations', { product_id: PID, variant_id: V1, objective: 'Faire découvrir ce produit' });
  assert.equal(c.status, 202); assert.equal(c.json.status, 'AWAITING_AUTHORIZATION'); assert.equal(c.json.estimate.phase, 'CONCEPT'); assert.equal(c.json.estimate.max_eur, 0.075);
  await new Promise((r) => setTimeout(r, 100));
  assert.equal(w.state.hubCalls.length, 0, 'the hub (and so any provider) was not called');
  assert.equal((await s.req(`/api/creator/creations/${c.json.creation_id}`)).json.status, 'AWAITING_AUTHORIZATION');
  await s.close();
});

test('the concept phase must be authorised for EXACTLY the displayed ceiling, then the image waits for a SECOND authorisation within the same 0,60 EUR attempt', async () => {
  const w = liveWorld(); const s = await serve(mk(w));
  const c = (await s.req('/api/creator/creations', { product_id: PID, variant_id: V1, objective: 'obj' })).json; const id = c.creation_id;
  assert.equal((await s.req(`/api/creator/creations/${id}/authorize`, { phase: 'CONCEPT', ceiling_eur: 0.6 })).status, 409, 'a larger ceiling than displayed is refused');
  assert.equal((await s.req(`/api/creator/creations/${id}/authorize`, { phase: 'IMAGE', ceiling_eur: 0.525 })).status, 409, 'the image phase cannot be authorised before its turn');
  assert.equal(w.state.hubCalls.length, 0);
  assert.equal((await s.req(`/api/creator/creations/${id}/authorize`, { phase: 'CONCEPT', ceiling_eur: 0.075 })).status, 200);
  const waiting = await until(async () => { const v = (await s.req(`/api/creator/creations/${id}`)).json; return v.status === 'AWAITING_IMAGE_AUTHORIZATION' ? v : null; });
  assert.equal(waiting.concept.headline, 'Votre énergie, partout avec vous'); assert.equal(waiting.concept.central_idea, 'Une idée');
  assert.equal(waiting.estimate.phase, 'IMAGE'); assert.equal(waiting.spend.spent_eur, 0.02);
  assert.equal(waiting.estimate.max_eur, 0.58, 'what remains of the 0,60 EUR attempt after the concept phase');
  assert.equal(w.state.spent, 0.02, 'the image has not been spent');
  assert.equal((await s.req(`/api/creator/creations/${id}/authorize`, { phase: 'IMAGE', ceiling_eur: 0.6 })).status, 409, 'cannot authorise more than the attempt has left');
  assert.equal((await s.req(`/api/creator/creations/${id}/authorize`, { phase: 'IMAGE', ceiling_eur: 0.58 })).status, 200);
  const ready = await until(async () => { const v = (await s.req(`/api/creator/creations/${id}`)).json; return v.status === 'READY' ? v : null; });
  assert.equal(ready.live_local, true); assert.equal(ready.simulated, false); assert.equal(ready.published, false); assert.equal(ready.authorizations.length, 2);
  assert.deepEqual(ready.exports, []); // not exportable before the decision
  assert.equal((await s.req(`/api/creator/creations/${id}/decision`, { decision: 'ACCEPT' })).json.creation.exports.length, 1);
  assert.equal((await s.req(`/api/creator/creations/${id}/export/0.png`)).status, 200);
  await s.close();
});

test('cancel at the concept gate: no image phase, the creation ends CANCELLED and the run is ended', async () => {
  const w = liveWorld(); const s = await serve(mk(w));
  const id = (await s.req('/api/creator/creations', { product_id: PID, variant_id: V1, objective: 'obj' })).json.creation_id;
  await s.req(`/api/creator/creations/${id}/authorize`, { phase: 'CONCEPT', ceiling_eur: 0.075 });
  await until(async () => (await s.req(`/api/creator/creations/${id}`)).json.status === 'AWAITING_IMAGE_AUTHORIZATION');
  // the double's hub call is blocked at the gate; cancelling rejects it
  w.integration.call = async () => { await w.state.hooks.requestImageAuthorization({}); return { ok: true }; };
  assert.equal((await s.req(`/api/creator/creations/${id}/cancel`, {})).status, 200);
  const v = await until(async () => { const x = (await s.req(`/api/creator/creations/${id}`)).json; return x.status === 'CANCELLED' || x.status === 'FAILED' ? x : null; });
  assert.ok(['CANCELLED', 'FAILED'].includes(v.status)); assert.ok(w.state.ended.includes(id));
  assert.equal((await s.req(`/api/creator/creations/${id}/authorize`, { phase: 'IMAGE', ceiling_eur: 0.58 })).status, 409, 'nothing left to authorise');
  await s.close();
});

test('cancel before any authorisation: nothing was started, nothing was spent', async () => {
  const w = liveWorld(); const s = await serve(mk(w));
  const id = (await s.req('/api/creator/creations', { product_id: PID, variant_id: V1, objective: 'obj' })).json.creation_id;
  const r = await s.req(`/api/creator/creations/${id}/cancel`, {});
  assert.equal(r.json.status, 'CANCELLED'); assert.equal(w.state.hubCalls.length, 0); await s.close();
});

test('an uploaded photo goes through the live world only; the creation waits for authorisation like any other, and the hub receives the staged photo', async () => {
  const w = liveWorld(); const s = await serve(mk(w));
  const bad = await s.req('/api/creator/uploads', { data_base64: '', title: 'x', price: '10' }); assert.equal(bad.status, 422);
  const up = await s.req('/api/creator/uploads', { data_base64: PNG.toString('base64'), title: 'Gobelet Tyeso 500 ml', price: '24,90', features: ['500 ml'] });
  assert.equal(up.status, 201); assert.match(up.json.upload_id, /^up-[0-9a-f]{12}$/);
  const c = await s.req('/api/creator/creations', { upload_id: up.json.upload_id, objective: 'obj' });
  assert.equal(c.json.status, 'AWAITING_AUTHORIZATION'); assert.equal(c.json.upload.title, 'Gobelet Tyeso 500 ml'); assert.equal(w.state.hubCalls.length, 0);
  await s.req(`/api/creator/creations/${c.json.creation_id}/authorize`, { phase: 'CONCEPT', ceiling_eur: 0.075 });
  await until(() => w.state.hubCalls.length === 1);
  assert.ok(w.state.hubCalls[0].args.staged_media, 'the staged upload is handed to the hub'); assert.equal(w.state.hubCalls[0].args.staged_media.snapshot.product.title, 'Gobelet Tyeso 500 ml');
  assert.equal((await s.req('/api/creator/creations', { upload_id: 'up-000000000000', objective: 'obj' })).status, 404);
  await s.close();
});

test('uploads are not a route of the demo/hosted flavour of the same app', async () => {
  const s = await serve(createCreatorApp({ integration: { call: async () => ({ ok: false }) }, catalog, actor }));
  assert.equal((await s.req('/api/creator/uploads', { data_base64: 'AAAA', title: 'x', price: '1' })).status, 404); await s.close();
});

test('a revision that needs a NEW paid scene is never started from LIVE_LOCAL: it must be a new, separately authorised creation', async () => {
  const w = liveWorld();
  const revisions = { plan: () => ({ plan: { method: 'NEW_SCENE_GENERATION', understood: { kind: 'SCENE' }, executable: true, estimated_cost_eur: 0.1, worst_case_eur: 0.5, needs_confirmation: true, changes: [], preserves: [], refusals: [], provider_calls: 1 } }) };
  const s = await serve(mk(w, { revisions }));
  const id = (await s.req('/api/creator/creations', { product_id: PID, variant_id: V1, objective: 'obj' })).json.creation_id;
  await s.req(`/api/creator/creations/${id}/authorize`, { phase: 'CONCEPT', ceiling_eur: 0.075 });
  await until(async () => (await s.req(`/api/creator/creations/${id}`)).json.status === 'AWAITING_IMAGE_AUTHORIZATION');
  await s.req(`/api/creator/creations/${id}/authorize`, { phase: 'IMAGE', ceiling_eur: 0.58 });
  await until(async () => (await s.req(`/api/creator/creations/${id}`)).json.status === 'READY');
  const r = await s.req(`/api/creator/creations/${id}/decision`, { decision: 'REVISE', note: 'Change la scène complètement' });
  assert.equal(r.status, 422); assert.equal(r.json.error.code, 'REVISION_NEEDS_A_NEW_AUTHORISED_CREATION'); assert.equal(w.state.hubCalls.length, 1, 'no second run');
  await s.close();
});

test('the hub: real providers are refused unless BOTH the world and its providers declare LIVE_LOCAL; an uploaded photo is refused outside it', async () => {
  const mkHub = (cp) => createIntegration({ tenant_id: 't1', creativeProduction: { shopify: {}, ledger: {}, policyId: 'p', runCeilingEur: 0.6, brand: {}, workdirFor: () => '/tmp/x', ...cp } });
  const call = (hub, args = {}) => hub.call('CREATIVE', 'produce_product_visual', { product_id: 'p', variant_id: 'v', objective: 'o', run_id: 'cr-000000000001', ...args }, { workflow_id: 'w', initiated_by: { kind: 'HUMAN', id: 'u', role: 'OWNER' } });
  for (const cp of [{ providers: {} }, { providers: { live_local: true } }, { live_local: true, providers: {} }, { providers: { simulated: false } }]) {
    const r = await call(mkHub(cp)); assert.equal(r.ok, false); assert.match(r.reason ?? r.code ?? '', /NDR-D02|PROVIDER_CALL_REFUSED/, JSON.stringify(cp));
  }
  const r2 = await call(mkHub({ providers: { simulated: true } }), { staged_media: { x: 1 } }); assert.equal(r2.ok, false); assert.match(r2.reason ?? '', /LIVE_LOCAL/);
});
test('FREE preflight: a photo that cannot be cut out, or that has no verified source, is REFUSED at creation: no estimate, no paid phase is ever offered', async () => {
  const w = liveWorld(); const s = await serve(mk(w));
  w.state.preflight = async () => ({ ok: false, status: 'NEEDS_CLEAN_ASSET', reasons: ['BACKGROUND_NOT_PLAIN_OR_GRADIENT'] });
  const c = (await s.req('/api/creator/creations', { product_id: PID, variant_id: V1, objective: 'obj' })).json;
  assert.equal(c.status, 'REFUSED'); assert.equal(c.error.code, 'PHOTO_NOT_USABLE'); assert.match(c.error.reason, /NEEDS_CLEAN_ASSET/); assert.equal(c.estimate, null);
  assert.equal((await s.req(`/api/creator/creations/${c.creation_id}/authorize`, { phase: 'CONCEPT', ceiling_eur: 0.075 })).status, 409, 'nothing can be authorised');
  w.state.preflight = async () => { throw Object.assign(new Error('NO_VERIFIED_SOURCE_IMAGE: no unambiguous image'), { code: 'NO_VERIFIED_SOURCE_IMAGE' }); };
  const d = (await s.req('/api/creator/creations', { product_id: PID, variant_id: V1, objective: 'obj' })).json;
  assert.equal(d.status, 'REFUSED'); assert.equal(d.error.code, 'NO_VERIFIED_SOURCE_IMAGE');
  assert.equal(w.state.hubCalls.length, 0, 'the hub and every provider stayed untouched'); assert.equal(w.state.preflights, 2); await s.close();
});
