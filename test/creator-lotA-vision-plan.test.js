// Lot A: the invariants vision plan (cost, stable id, what is checked and what is only listed). OFFLINE, nothing is sent, no key.
import test from 'node:test';
import assert from 'node:assert/strict';
import { buildInvariantsPlan, buildInvariantsRequest, VISION_INVARIANTS } from '../src/creative-autonomy/invariants-vision-request.js';
import { worstCaseCallEur } from '../src/creative-autonomy/providers.js';

const png = (w, h, tail = 'x') => { const b = Buffer.alloc(33); Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]).copy(b, 0); b.writeUInt32BE(13, 8); b.write('IHDR', 12); b.writeUInt32BE(w, 16); b.writeUInt32BE(h, 20); return Buffer.concat([b, Buffer.from(tail)]); };

test('the request lists what is VISIBLE and CHECKS claims; a claim is never asserted', () => {
  const r = buildInvariantsRequest({ claims: ['trois sorties', 'affichage LED'] });
  assert.match(r.system, /describe only what you can SEE/); assert.match(r.system, /never invent/); assert.match(r.system, /copy the text exactly/); assert.match(r.system, /NOT_VISIBLE/);
  assert.deepEqual(JSON.parse(r.user).claims_to_check, ['trois sorties', 'affichage LED']); assert.ok(!/trois sorties/.test(r.system), 'a claim only travels as a claim to check');
  assert.equal(r.temperature, 0); assert.equal(r.max_tokens, 1200);
});

test('plan: priced with the repository\'s own worst-case function, under the ceiling, stable id that follows every input', () => {
  const img = png(1234, 1275); const claims = ['trois sorties'];
  const plan = buildInvariantsPlan({ imageBytes: img, claims, builderSha256: 'b'.repeat(64) });
  const worst = worstCaseCallEur({ texts: [plan.request.system, plan.request.user], images: [img], maxOutputTokens: 1200, usdToEur: 1 });
  assert.equal(plan.money.MAX_authorised_eur_ledger_basis, Math.round(worst.eur * 1e4) / 1e4); assert.ok(plan.money.CEILING_fits && plan.money.MAX_authorised_eur_ledger_basis < 0.03);
  assert.equal(plan.money.vision_calls, 1); assert.equal(plan.money.text_calls, 0); assert.equal(plan.identity.region, 'eu-central-1'); assert.equal(plan.identity.scope, 'EU'); assert.equal(plan.identity.purpose, 'NORDLA_PRODUCT_EXAMINATION');
  assert.match(plan.plan_id, /^v1-[0-9a-f]{16}$/); assert.equal(buildInvariantsPlan({ imageBytes: img, claims, builderSha256: 'b'.repeat(64) }).plan_id, plan.plan_id);
  assert.notEqual(buildInvariantsPlan({ imageBytes: png(1234, 1275, 'y'), claims, builderSha256: 'b'.repeat(64) }).plan_id, plan.plan_id, 'the photograph');
  assert.notEqual(buildInvariantsPlan({ imageBytes: img, claims: [...claims, 'x'], builderSha256: 'b'.repeat(64) }).plan_id, plan.plan_id, 'the claims');
  assert.notEqual(buildInvariantsPlan({ imageBytes: img, claims, builderSha256: 'c'.repeat(64) }).plan_id, plan.plan_id, 'the builder');
  assert.match(plan.executor, /NOT BUILT/); assert.ok(VISION_INVARIANTS.purpose !== 'NORDLA_CREATIVE_CRITIQUE', 'a new purpose: the critic authorisation does not cover reading a photograph for invariants');
});
