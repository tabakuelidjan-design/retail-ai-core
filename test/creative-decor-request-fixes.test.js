// Decor request corrections (2026-11-07), proven OFFLINE on the ARCHIVED decisions of the second preparation (test/fixtures/creative-autonomy/archive-remax-decor): no text call, no network, no image.
// What the first request lost or got wrong: the set pieces and the optional details never reached the generator; the camera was at mid height although the product is photographed from above;
// a wall crack was in the foreground; the negatives held lists of product words cut in the middle; a 32-character excess cost the concept its place.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildSceneRequest, verifySceneTransmission, cleanNoiseTerms } from '../src/creative-autonomy/scene-engine.js';
import { buildProductEditPrompt } from '../src/marketing-creative/alibaba/qwen-image-edit.js';
import { photoCameraHeight, cameraFollowsPhoto, perspectiveHint } from '../src/creative-autonomy/photo-perspective.js';
import { buildStageInstruction } from '../src/creative-autonomy/stage-contract.js';
import { createArtDirector } from '../src/creative-brain/art-direction.js';
import { assertArtDirectionGuard } from '../src/creative-autonomy/brand-guard.js';
import { resolveBrandProfile, loadMerchantCreativeBrand } from '../src/creative-autonomy/brand-profile.js';

const HERE = dirname(fileURLToPath(import.meta.url));
const FX = (f) => JSON.parse(readFileSync(join(HERE, 'fixtures', 'creative-autonomy', 'archive-remax-decor', f), 'utf8'));
const HABB = resolveBrandProfile(loadMerchantCreativeBrand('habb'));
const REMAX = 'gid://shopify/Product/15500511084892';
const D = FX('decisions.json');
const build = (stage = D.stage) => buildSceneRequest({ concept: D.concept, artDirection: D.art_direction, stage, width: 1080, height: 1350, n: 2, profile: HABB, productless: true, zone: D.zone });

test('the camera follows the photograph: the Remax is photographed from above, the stage chose mid height, Nordla puts it back and records it', () => {
  assert.equal(photoCameraHeight(HABB, REMAX), 'HIGH');
  assert.equal(photoCameraHeight(HABB, 'gid://shopify/Product/15500510986588'), 'PRODUCT_CENTER', 'the Mini is photographed almost from the front');
  assert.equal(photoCameraHeight({ product_appearance: { 1: { appearance: 'x' } } }, 'gid://shopify/Product/1'), null, 'a sheet that states none imposes nothing');
  assert.equal(photoCameraHeight(HABB, 'gid://shopify/Product/1'), null);
  assert.equal(D.stage.camera.height, 'PRODUCT_CENTER', 'the archived stage');
  const f = cameraFollowsPhoto(D.stage, 'HIGH');
  assert.equal(f.stage.camera.height, 'HIGH'); assert.equal(f.normalization.kind, 'CAMERA_FOLLOWS_PHOTO'); assert.equal(f.stage.nordla_normalizations.length, 1);
  assert.equal(f.stage.camera.framing, D.stage.camera.framing, 'nothing else of the stage is touched'); assert.equal(f.stage.key_light, D.stage.key_light);
  assert.equal(cameraFollowsPhoto(D.stage, null).stage, D.stage); assert.equal(cameraFollowsPhoto(f.stage, 'HIGH').normalization, null);
  assert.match(build(f.stage).scene, /seen from slightly above/); assert.match(build().scene, /seen at mid height/);
  const withHint = buildStageInstruction({ frame: D.frame, concept: D.concept, artDirection: D.art_direction, facts: { product_title: 'x' }, profile: HABB, packshotCameraHeight: 'HIGH' });
  assert.ok(withHint.system.includes(perspectiveHint('HIGH'))); assert.equal(JSON.parse(withHint.user).packshot_camera_height, 'HIGH');
  const without = buildStageInstruction({ frame: D.frame, concept: D.concept, artDirection: D.art_direction, facts: { product_title: 'x' }, profile: HABB });
  assert.ok(!without.system.includes('MUST be')); assert.equal(JSON.parse(without.user).packshot_camera_height, undefined);
});

test('the set pieces, the optional details and the wishes reach the generator; what cannot is reported with its reason', () => {
  const stage = cameraFollowsPhoto(D.stage, 'HIGH').stage; const r = build(stage); const rep = r.execution.transmission_report;
  assert.match(r.scene, /Set pieces: a tall matte black panel behind the reserved area/);
  assert.match(r.scene, /Optional fine details: A single dust mote caught in the left-side light beam; A faint seam where two plaster panels meet vertically/);
  assert.match(r.scene, /Also wanted in this set: Un vrai mur en plâtre fissuré avec patine naturelle; Une légère poussière visible sur le sol/);
  assert.doesNotMatch(r.scene, /le système ne permet|ne permet que/, 'the remark of the director about the vocabulary is not part of the picture');
  assert.doesNotMatch(r.scene, /souligner sa présence|câble/i, 'a wish that names a part of the product is dropped WHOLE, no orphan clause');
  assert.ok(rep.dropped.some((x) => x.field === 'stage.wanted_but_not_available[2]'));
  // a wish that speaks of an object or of the product is dropped whole, never said as "the reserved area"
  const objectWish = build({ ...D.stage, wanted_but_not_available: ['Ombre portée dynamique générée par un objet hors champ en mouvement', 'Un léger reflet courbé sur la surface du produit', 'Une poussière visible sur le sol'] });
  assert.ok(!/reserved area hors|surface du the|the reserved area hors/.test(objectWish.scene));
  assert.match(objectWish.scene, /Also wanted in this set: Une poussière visible sur le sol/);
  assert.equal(objectWish.execution.transmission_report.dropped.filter((x) => x.field.startsWith('stage.wanted')).length, 2);
  // the plinth the stage asked for is the SUPPORT: a surface the product stands on, whose top runs under the reserved area; it is said as the support, not lost
  assert.match(r.scene, /Support: a continuous low concrete plinth; its top surface is a clean horizontal plane that runs under the reserved area/);
  assert.ok(rep.transmitted.some((x) => x.field === 'stage.props[0]' && x.excerpt === 'a continuous low concrete plinth'));
  assert.ok(!rep.not_transmittable.some((x) => x.field === 'stage.props[0]'), 'nothing of the support is lost');
  assert.ok(verifySceneTransmission(r).ok); assert.ok(rep.transmitted.some((x) => x.field === 'stage.props[1]'));
});

test('an element attached to a wall belongs to the background, and the correction is reported', () => {
  assert.equal(D.art_direction.narrative_elements[1].zone, 'FOREGROUND', 'the archived plane');
  const r = build(); const rep = r.execution.transmission_report;
  assert.deepEqual(rep.zone_corrected.map((x) => [x.field, x.from, x.to]), [['art_direction.narrative_elements[1]', 'FOREGROUND', 'BACKGROUND']]);
  assert.doesNotMatch(r.scene, /In the foreground/); assert.match(r.scene, /In the background: Fine hairline cracks across a plaster wall; A fine vertical crack/);
  assert.deepEqual(r.execution.narrative_elements_requested.map((e) => e.zone), ['BACKGROUND', 'BACKGROUND']);
});

test('the negatives are whole terms, the tenant exclusions all stay, the words of the product come before the generic list', () => {
  assert.deepEqual(cleanNoiseTerms(['Any representation of a device, screen, cable', 'battery, batterie, power bank, display,', 'a substitute for the product']), ['screen', 'cable', 'battery', 'batterie', 'power bank', 'display']);
  const r = build(); const built = buildProductEditPrompt(r); const terms = built.negative_prompt.split(', ');
  assert.ok(built.negative_prompt.length <= 500);
  for (const t of terms) assert.ok(t.length <= 40 && !/,$/.test(t), `whole term: ${t}`);
  for (const t of HABB.scene_negative_terms) assert.ok(terms.includes(t), `tenant exclusion kept: ${t}`);
  for (const t of ['screen', 'battery', 'power bank']) assert.ok(terms.includes(t), `product word kept: ${t}`);
  assert.ok(terms.indexOf('battery') < terms.indexOf('cartoon'), 'the words of the product come before the generic effects');
  const rep = r.execution.transmission_report;
  assert.ok(rep.negatives_not_sent.length >= 2 && rep.negatives_not_sent.every((x) => x.reason === 'A_SENTENCE_NOT_A_TERM'));
  assert.ok(Array.isArray(built.negative_dropped), 'what the 500 characters cut is returned, never silent');
  assert.ok(!r.forbid.some((t) => t.length > 40));
});

test('a length overrun no longer costs the concept: the archived repaired answer (an element of 172 characters) is cut back locally, recorded, and the concept is kept', async () => {
  // the repaired answer of the first-selected concept had a narrative element of 172 characters (limit 140); the art direction of the prepared concept (decisions.json) stands for the rest of the answer
  const LONG = 'Une forme rectangulaire aux coins très arrondis, posée sur le sol, baignée d’une lumière venant de la gauche, dont la surface reflète une teinte bleue douce sans brillance.';
  const { art_direction_id, concept_id, ...fields } = D.art_direction;
  const raw = JSON.stringify({ ...fields, forbidden_decorative_noise: ['Any representation of a device'], narrative_elements: [{ ...fields.narrative_elements[0], element: LONG }, fields.narrative_elements[1]] });
  assert.equal(LONG.length, 172);
  const { concept, frame } = D;
  const r = await createArtDirector({ complete: async () => ({ text: raw, model: 'ARCHIVE', request_id: null }) }).direct({ frame, concept, hints: [] });
  const el = r.art_direction.narrative_elements[0].element;
  assert.ok(el.length <= 140 && el.length > 60, `cut back to ${el.length}`);
  assert.ok((r.meta?.repairs ?? []).some((x) => x.kind === 'LENGTH_FIT' && /narrative_elements\[0\]\.element/.test(x.path)), 'the cut is recorded');
  assert.doesNotThrow(() => assertArtDirectionGuard(r.art_direction, { product_title: 'Batterie externe', variant: 'Bleu', description: 'x', price: '49' }, HABB, { productless: true }));
});

// ---- 2026-11-08: the generic nouns ("objet", "produit") in the light, in their context (real run, TYESO gourde, refused twice)
import { resolveGenericMentions, sceneVocabularyProblems, sceneVocabularyHint } from '../src/creative-autonomy/product-free-screen.js';
const ARCHIVED_LIGHT = 'Une lumière directionnelle unique, venant d’une fente haute et étroite, crée une ombre portée précise en forme de poignée relevée, sans éclats ni reflets sur les surfaces mates, pour renforcer la lisibilité du geste sans altérer la texture réelle du produit.';
const ARCHIVED_REPAIRED_LIGHT = 'Une lumière oblique unique, filtrée par une fente haute, sculpte une ombre nette en forme de poignée relevée sur une surface brute, évoquant le geste fluide sans montrer aucun acteur ni objet.';

test('a generic noun in its context: a NEGATED mention is dropped (the image model is never told about it), a positive one is said as the reserved area, a part of the product stays refused', () => {
  const a = resolveGenericMentions(ARCHIVED_LIGHT);
  assert.deepEqual(a.dropped, ['pour renforcer la lisibilité du geste sans altérer la texture réelle du produit']); assert.doesNotMatch(a.text, /produit/);
  const b = resolveGenericMentions(ARCHIVED_REPAIRED_LIGHT);
  assert.deepEqual(b.dropped, ['évoquant le geste fluide sans montrer aucun acteur ni objet']); assert.match(b.text, /^Une lumière oblique unique/);
  const c = resolveGenericMentions('Light falls softly on the product and the floor');
  assert.equal(c.text, 'Light falls softly on the reserved area and the floor'); assert.equal(c.reformulated.length, 1); assert.equal(c.dropped.length, 0);
  const art = (lighting_intent, element = 'a calm wall') => ({ atmosphere: 'calm', material_language: 'raw stone', lighting_intent, narrative_elements: [{ element, zone: 'BACKGROUND' }] });
  assert.deepEqual(sceneVocabularyProblems(art(ARCHIVED_LIGHT)), [], 'the archived first answer');
  assert.deepEqual(sceneVocabularyProblems(art(ARCHIVED_REPAIRED_LIGHT)), [], 'the archived repaired answer');
  assert.deepEqual(sceneVocabularyProblems(art('La lumière frappe la batterie')).map((p) => p.words), [['batterie']], 'a part of the product is still refused');
  assert.deepEqual(sceneVocabularyProblems(art('calm light', 'un objet posé au sol')).map((p) => p.field), ['art_direction.narrative_elements[0].element'], 'a narrative element that names an object keeps the strict screen');
  assert.match(sceneVocabularyHint(), /generic "object" or "product" in the atmosphere, the materials or the light is not refused/);
});

test('in the request: the dropped negated clause and the reformulation are REPORTED, nothing is silent', () => {
  const art = { ...D.art_direction, lighting_intent: ARCHIVED_LIGHT };
  const r = buildSceneRequest({ concept: D.concept, artDirection: art, stage: D.stage, width: 1080, height: 1350, n: 2, profile: HABB, productless: true, zone: D.zone });
  assert.doesNotMatch(r.scene, /produit|objet/i);
  const rep = r.execution.transmission_report;
  assert.ok(rep.dropped.some((x) => x.field === 'art_direction.lighting_intent' && x.clauses.some((c) => /negated mention/.test(c))));
});
