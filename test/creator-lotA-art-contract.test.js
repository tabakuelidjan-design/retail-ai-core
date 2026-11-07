// Lot A, subject 3: the reduced ART_DIRECT contract is OPT-IN (PRODUCT_VISIBLE). The default mode stays what it was; the new mode widens three text limits, replaces ONE paragraph and adds guidance. No field is added. OFFLINE, free.
import test from 'node:test';
import assert from 'node:assert/strict';
import { ART_LIMITS, ART_LIMITS_VISIBLE, ART_SPEC, ART_SPEC_VISIBLE, buildArtDirectionInstruction, createArtDirector, normalizeArtDirection, productFactsForArtDirector } from '../src/creative-brain/art-direction.js';
import { renderContract } from '../src/creative-brain/contract.js';
import { readFileSync } from 'node:fs';
import { buildProductVisibleRequest } from '../src/creative-autonomy/product-visible-request.js';
import { buildProductSheet } from '../src/creative-autonomy/product-sheet.js';
import { D3 } from './fixtures/creator-c1/remax-directions.js';

const FRAME = { what_we_show: 'x' };
const rawOf = (art, over = {}) => { const { art_direction_id, concept_id, ...raw } = JSON.parse(JSON.stringify(art)); return { ...raw, ...over }; };
const LONG_LIGHT = 'Une lumière basse venue de la gauche, voilée par l\'air, qui rase la matière et révèle le grain du mur ; la zone derrière l\'objet reste dans l\'ombre pour que son contour se détache, et une seule tache claire tombe au sol, loin du centre, sans jamais éclairer le fond de face. Le reste de la scène reste calme, sans second foyer, et la lumière ne change jamais de côté d\'une zone à l\'autre de l\'image entière.';

test('limits: default 300 characters (unchanged), PRODUCT_VISIBLE 600, same fields, same keys', () => {
  assert.equal(ART_LIMITS.text_max, 300); assert.equal(ART_LIMITS_VISIBLE.text_max, 600);
  const line = (spec, f) => renderContract(spec, 'answer').find((l) => l.startsWith(`answer.${f}:`));
  for (const f of ['atmosphere', 'material_language', 'lighting_intent']) { assert.match(line(ART_SPEC, f), /at most 300 characters/); assert.match(line(ART_SPEC_VISIBLE, f), /at most 600 characters/); }
  assert.match(line(ART_SPEC_VISIBLE, 'rationale'), /at most 300 characters/, 'the rationale is not widened');
  assert.deepEqual(Object.keys(ART_SPEC.fields), Object.keys(ART_SPEC_VISIBLE.fields), 'no field is added');
});

test('a 400-character lighting intent: the default mode cannot keep it as written, PRODUCT_VISIBLE keeps it VERBATIM', () => {
  assert.ok(LONG_LIGHT.length > 300 && LONG_LIGHT.length < 600, `${LONG_LIGHT.length}`);
  const visible = normalizeArtDirection(rawOf(D3.art, { lighting_intent: LONG_LIGHT }), { concept: D3.concept, spec: ART_SPEC_VISIBLE });
  assert.equal(visible.lighting_intent, LONG_LIGHT, 'kept verbatim');
  let kept = null; try { kept = normalizeArtDirection(rawOf(D3.art, { lighting_intent: LONG_LIGHT }), { concept: D3.concept }).lighting_intent; } catch { kept = 'REFUSED'; }
  assert.notEqual(kept, LONG_LIGHT, 'the default contract does not keep it as written');
  // the contract still refuses a figure (geometry belongs elsewhere) in the wider fields
  assert.throws(() => normalizeArtDirection(rawOf(D3.art, { lighting_intent: `${LONG_LIGHT} 45 degrés` }), { concept: D3.concept, spec: ART_SPEC_VISIBLE }));
});

test('the instruction: default mode is the same as before (productless paragraph); PRODUCT_VISIBLE replaces ONLY that paragraph and adds the guidance and the measured facts', () => {
  const concept = D3.concept; const def = buildArtDirectionInstruction({ frame: FRAME, concept, hints: [] }); const explicit = buildArtDirectionInstruction({ frame: FRAME, concept, hints: [], mode: 'PRODUCTLESS' });
  assert.deepEqual(def, explicit); assert.match(def.system, /may never contain, show or describe the product/); assert.ok(!def.user.includes('product_facts'));
  const facts = productFactsForArtDirector({ lit_side: { side: 'LEFT' }, tonal_class: 'CLAIR', hanging_part_share_of_height: 0.1655 });
  const vis = buildArtDirectionInstruction({ frame: FRAME, concept, hints: [], mode: 'PRODUCT_VISIBLE', productFacts: facts });
  assert.ok(!/may never contain, show or describe the product/.test(vis.system)); assert.match(vis.system, /generator will SEE the real product/);
  assert.match(vis.system, /Depth, materials and negative space are decisions of the CONCEPT: justify each by the concept/); assert.match(vis.system, /There is no minimum/);
  assert.match(vis.system, /any palette is open \(bright, coloured or dark\)/); assert.match(vis.system, /substitute for the product or a competing hero object/);
  const u = JSON.parse(vis.user); assert.equal(u.product_facts.lit_side_of_the_photograph, 'LEFT'); assert.equal(u.product_facts.tonality_of_the_product, 'CLAIR'); assert.match(u.product_facts.requirement_on_the_result, /a bright, coloured or dark setting are all open/);
  // everything else of the instruction is the same text: the substitute lexicon, the rules, the principles
  const strip = (t) => t.split('\n').filter((l) => !/answer\.(atmosphere|material_language|lighting_intent):/.test(l)).join('\n');
  for (const marker of ['Nordla REFUSES the whole answer', 'REASON_IN_THE_CONCEPT', 'Reason with these principles of art direction']) assert.ok(def.system.includes(marker) && vis.system.includes(marker), marker);
  assert.ok(strip(vis.system).length > strip(def.system).length - 400);
});

test('PRODUCT_VISIBLE does not weaken the product rules: a scene ELEMENT that names the product or its kind, or a device, is still refused; the director may still speak of the product elsewhere', () => {
  const sheet = buildProductSheet({ definition: JSON.parse(readFileSync(new URL('./fixtures/creative-autonomy/product-sheets/remax-fc02.json', import.meta.url), 'utf8')), snapshots: { 'shopify-remax-fc02-20261107.json': JSON.parse(readFileSync(new URL('./fixtures/creative-autonomy/shopify-remax-fc02-20261107.json', import.meta.url), 'utf8')) } });
  const frame = { canvas: [1080, 1350], planned_body_lowest_point_y: 837, placement: { h: 513 } };
  const withElement = (element) => ({ ...D3.art, narrative_elements: [...D3.art.narrative_elements.slice(0, 1), { element, reason: D3.art.narrative_elements[0].reason, zone: 'BACKGROUND' }] });
  const build = (art) => buildProductVisibleRequest({ concept: D3.concept, artDirection: art, stage: D3.stage, sheet, frame, profile: {} });
  for (const el of ['a power bank leaning on the wall', 'une batterie externe posée sur le mur', 'a charger on a shelf']) assert.throws(() => build(withElement(el)), (e) => e.code === 'ELEMENT_NAMES_THE_PRODUCT', el);
  assert.throws(() => build(withElement('a phone on a shelf')), (e) => e.code === 'BRAIN_FORBIDDEN_CONTENT', 'a device is refused by composeScene (reused)');
  assert.throws(() => build({ ...D3.art, permitted_secondary_elements: ['a second power bank'] }), (e) => e.code === 'ELEMENT_NAMES_THE_PRODUCT');
  // the same words in the LIGHT of the director are fine: it may say what the light does to the product
  assert.ok(build({ ...D3.art, lighting_intent: `${D3.art.lighting_intent.replace(/[.\s]+$/, '')} ; elle frôle la batterie par la gauche` }).prompt.includes('elle frôle la batterie'));
});

test('the director in PRODUCT_VISIBLE mode accepts the long answer from a model, the default director does not return it as written', async () => {
  const answer = JSON.stringify(rawOf(D3.art, { lighting_intent: LONG_LIGHT }));
  const complete = async () => ({ text: answer, model: 'fake', request_id: 'r', cost_eur: 0 });
  const out = await createArtDirector({ complete, mode: 'PRODUCT_VISIBLE' }).direct({ frame: FRAME, concept: D3.concept, productFacts: productFactsForArtDirector({ lit_side: { side: 'LEFT' }, tonal_class: 'CLAIR' }) });
  assert.equal(out.art_direction.lighting_intent, LONG_LIGHT);
  const def = await createArtDirector({ complete }).direct({ frame: FRAME, concept: D3.concept }).then((r) => r.art_direction.lighting_intent, () => 'REFUSED');
  assert.notEqual(def, LONG_LIGHT);
});
