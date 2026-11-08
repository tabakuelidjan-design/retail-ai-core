// PRODUCT_VISIBLE mode: the texts written for the image generator are English, written by the model; Nordla only DETECTS a plainly non-English text so that the repair circuit asks the model again. OFFLINE.
import test from 'node:test';
import assert from 'node:assert/strict';
import { frenchEvidence, nonEnglishProblems } from '../src/creative-autonomy/generator-language.js';
import { assertArtDirectionGuard, collectArtDirectionGuard } from '../src/creative-autonomy/brand-guard.js';
import { collectArtViolations } from '../src/creative-autonomy/art-violations.js';
import { buildArtDirectionInstruction } from '../src/creative-brain/art-direction.js';
import { resolveBrandProfile, loadMerchantCreativeBrand } from '../src/creative-autonomy/brand-profile.js';

const profile = resolveBrandProfile(loadMerchantCreativeBrand('habb'));
const EN = { atmosphere: 'A calm stage where one soft beam of light carries the picture.', material_language: 'Matte graphite stone and brushed steel.', lighting_intent: 'One wide soft source from the left, a little haze, the wall behind kept darker.', rationale: 'The product stands alone in a beam of light, calm and precise.', narrative_elements: [{ element: 'a long streak of light on the floor', reason: 'la lumière guide le regard', zone: 'FOREGROUND' }], permitted_secondary_elements: ['a faint haze'] };

test('detection: plainly French is found, English and a proper noun are not', () => {
  assert.equal(frenchEvidence('Une lumière douce traverse la pièce et éclaire le socle').french, true);
  assert.equal(frenchEvidence('A soft beam crosses the room and lights the plinth, shot in Namur for HABB.').french, false);
  assert.equal(frenchEvidence('Matte stone with a cafe-like warmth').french, false);
  assert.deepEqual(nonEnglishProblems(EN), []);
  const mixed = nonEnglishProblems({ ...EN, atmosphere: 'Une scène calme où la lumière porte tout' });
  assert.deepEqual(mixed.map((p) => p.field), ['art_direction.atmosphere']);
});

test('the reason of a narrative element stays in the language of the concept (not checked); the element itself must be English', () => {
  assert.deepEqual(nonEnglishProblems(EN), []);
  assert.equal(nonEnglishProblems({ ...EN, narrative_elements: [{ element: 'une longue traînée de lumière sur le sol', reason: 'x', zone: 'FOREGROUND' }] })[0].field, 'art_direction.narrative_elements[0].element');
});

test('the guard refuses French generator texts ONLY in PRODUCT_VISIBLE mode; the collector names every field so ONE repair can ask the model to write them again', () => {
  const fr = { ...EN, atmosphere: 'Une scène calme où la lumière porte tout', rationale: 'Le produit est seul dans un faisceau de lumière' };
  assert.doesNotThrow(() => assertArtDirectionGuard(fr, {}, profile, { productless: false }));
  assert.throws(() => assertArtDirectionGuard(fr, {}, profile, { productVisible: true }), (e) => e.detail?.problem === 'GENERATOR_TEXT_NOT_ENGLISH');
  assert.doesNotThrow(() => assertArtDirectionGuard(EN, {}, profile, { productVisible: true }));
  const fields = collectArtDirectionGuard(fr, {}, profile, { productVisible: true }).filter((v) => v.detail?.problem === 'GENERATOR_TEXT_NOT_ENGLISH').map((v) => v.field);
  assert.deepEqual(fields.sort(), ['art_direction.atmosphere', 'art_direction.rationale']);
  const grouped = collectArtViolations(JSON.stringify(fr), { profile, productVisible: true });
  assert.ok(grouped.some((g) => g.issues.some((i) => i.rule === 'GENERATOR_TEXT_NOT_ENGLISH')));
  assert.ok(!collectArtViolations(JSON.stringify(fr), { profile }).some((g) => g.issues.some((i) => i.rule === 'GENERATOR_TEXT_NOT_ENGLISH')), 'default mode unchanged');
});

test('the instruction asks the MODEL for English in PRODUCT_VISIBLE mode only', () => {
  const ins = (mode) => buildArtDirectionInstruction({ frame: {}, concept: { central_idea: 'x' }, mode }).system;
  assert.match(ins('PRODUCT_VISIBLE'), /write them in ENGLISH yourself/); assert.match(ins('PRODUCT_VISIBLE'), /rationale is the ADVERTISING IDEA/);
  assert.doesNotMatch(ins('PRODUCTLESS'), /ENGLISH yourself/);
});
