// PRODUCT_VISIBLE art direction: the product's VERIFIED references (model number, verified characteristics) are the only figures the advertising idea may carry; every other figure stays refused. OFFLINE.
// Born from the stopped run of 2026-11-08: the idea sentence ("rationale") named the product ("Remax FC-02") and quoted its capacity ("20 000 mAh"), and the generic "no digit" rule refused both, twice.
import test from 'node:test';
import assert from 'node:assert/strict';
import { figureSpansOf, figureKey, splitFigures, validateSpec } from '../src/creative-brain/contract.js';
import { artSpecVisible, ART_SPEC_VISIBLE, buildArtDirectionInstruction, normalizeArtDirection } from '../src/creative-brain/art-direction.js';
import { verifiedReferencesOf } from '../src/creative-autonomy/verified-references.js';
import { collectArtViolations } from '../src/creative-autonomy/art-violations.js';
import { resolveBrandProfile, loadMerchantCreativeBrand } from '../src/creative-autonomy/brand-profile.js';
import { D3 } from './fixtures/creator-c1/remax-directions.js';

const VERIFIED = 'Batterie externe 20 000 mAh – 45W, coloris Bleu. Avec 20 000 mAh, une sortie jusqu’à 45W et deux câbles intégrés, la Remax FC-02 est conçue pour rester autonome. . 45 W';
const refs = verifiedReferencesOf(VERIFIED); const keys = refs.map((r) => r.key);

test('figure references: found as written, compared without case, spaces or thousands separators', () => {
  assert.deepEqual(figureSpansOf('The Remax FC-02 with 20 000 mAh and 45W, in 2 steps and 38% of it, #ff8800').map(figureKey), ['fc-02', '20000mah', '45w', '2', '38%', '8800']);
  assert.equal(figureKey('20 000 mAh'), figureKey('20000mAh')); assert.equal(figureKey('20,000 mAh'), figureKey('20 000 mAh')); assert.equal(figureKey('45 W'), figureKey('45W'));
  assert.deepEqual(refs.map((r) => r.display), ['20 000 mAh', '45W', 'FC-02'], 'once each, in order of appearance; "45 W" is the same reference as "45W"');
  assert.deepEqual(verifiedReferencesOf('no figure here'), []);
});

test('the spec lets the idea carry a VERIFIED reference and refuses every other figure, with a message that names it', () => {
  const rationale = artSpecVisible(keys).fields.rationale;
  for (const ok of ['The Remax FC-02 rests alone in a beam of light.', 'Its 20 000 mAh feel calm, never advertised.', 'It carries 20000mAh and 45 W without a word.', 'The power bank rests alone.']) assert.equal(validateSpec(rationale, ok, 'art_direction.rationale'), ok);
  for (const [bad, shown] of [['The product fills 38% of the frame.', '38%'], ['The Remax FC-03 rests alone.', 'FC-03'], ['It holds 25 000 mAh of calm.', '25 000 mAh'], ['A glow of #ff8800 around it.', '8800'], ['It rests on 2 steps of stone.', '2']]) {
    assert.throws(() => validateSpec(rationale, bad, 'art_direction.rationale'), (e) => e.detail?.problem === 'FIGURE_NOT_A_VERIFIED_REFERENCE' && e.message.includes(shown) && /verified_references/.test(e.message), bad);
  }
});

test('the default contract is unchanged: no figure at all, and the other fields stay figure-free even in this mode', () => {
  assert.throws(() => validateSpec(ART_SPEC_VISIBLE.fields.rationale, 'The Remax FC-02 rests alone.', 'art_direction.rationale'), /holds a digit, a colour code or a unit/);
  const spec = artSpecVisible(keys);
  assert.throws(() => validateSpec(spec.fields.atmosphere, 'A calm stage for the 20 000 mAh power bank.', 'art_direction.atmosphere'), /holds a digit, a colour code or a unit/);
  assert.throws(() => validateSpec(spec.fields.lighting_intent, 'A light at 45W.', 'art_direction.lighting_intent'), /holds a digit/);
});

test('nothing is rewritten: the verified reference stays in the answer exactly as the model wrote it', () => {
  const art = { atmosphere: 'A calm stage.', depth_model: 'SHALLOW_LAYERS', material_language: 'Matte stone.', lighting_intent: 'Soft light from the left.', visual_rhythm: 'STILL', product_relationship: 'GROUNDED_IN_SCENE', text_image_relationship: 'TEXT_IN_CALM_ZONES', realism: 'PHOTOREALISTIC', emotional_temperature: 'NEUTRAL', visual_tension: 'LOW', negative_space_strategy: 'SURROUNDING_REST',
    narrative_elements: [], permitted_secondary_elements: [], forbidden_decorative_noise: ['hands'], rationale: 'The Remax FC-02 and its 20 000 mAh rest in a calm beam.' };
  const out = normalizeArtDirection(art, { concept: D3.concept, spec: artSpecVisible(keys) });
  assert.equal(out.rationale, art.rationale);
});

test('the collector names the unverified figure so ONE repair can fix it; a verified reference raises nothing; the default collector is unchanged', () => {
  const profile = resolveBrandProfile(loadMerchantCreativeBrand('habb'));
  const answer = { ...D3.art, rationale: 'The Remax FC-02 holds 20 000 mAh in a beam, 38% of the frame.' };
  const spec = artSpecVisible(keys);
  const fieldsOf = (g) => g.filter((x) => x.issues.some((i) => i.rule === 'FIGURE_NOT_A_VERIFIED_REFERENCE')).map((x) => x.field);
  assert.deepEqual(fieldsOf(collectArtViolations(JSON.stringify(answer), { concept: D3.concept, profile, productVisible: true, spec })), ['art_direction.rationale']);
  assert.deepEqual(fieldsOf(collectArtViolations(JSON.stringify({ ...answer, rationale: 'The Remax FC-02 holds 20 000 mAh in a beam.' }), { concept: D3.concept, profile, productVisible: true, spec })), []);
  assert.ok(collectArtViolations(JSON.stringify({ ...answer, rationale: 'The Remax FC-02 rests.' }), { concept: D3.concept, profile }).some((x) => x.field === 'art_direction.rationale'), 'without the verified spec the generic digit rule still refuses it');
});

test('the art director is TOLD the same rule it is held to: the FIGURES paragraph and the list of verified references', () => {
  const ins = buildArtDirectionInstruction({ frame: {}, concept: { central_idea: 'x' }, mode: 'PRODUCT_VISIBLE', productFacts: { verified_references: refs.map((r) => r.display) } });
  assert.match(ins.system, /FIGURES: the only digits Nordla accepts/); assert.deepEqual(JSON.parse(ins.user).product_facts.verified_references, ['20 000 mAh', '45W', 'FC-02']);
  assert.doesNotMatch(buildArtDirectionInstruction({ frame: {}, concept: { central_idea: 'x' }, mode: 'PRODUCTLESS' }).system, /FIGURES: the only digits/);
  assert.equal(splitFigures('a 20 000 mAh b', keys).masked.includes('20'), false);
});
