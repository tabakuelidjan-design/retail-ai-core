// C1 (2026-11-06): the decisions of STAGE reach the final scene request, and nothing essential is removed in silence. OFFLINE: no image, no provider, no network, no Python.
// Cases: the ARCHIVED Remax decisions (run cr-91a98dda0c0e) as the "before", and the TEXT direction D1 "Le rebord" as the case under test; D3 is the second, compatible and distinct track.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildSceneRequest } from '../src/creative-autonomy/scene-engine.js';
import { buildProductEditPrompt } from '../src/marketing-creative/alibaba/qwen-image-edit.js';
import { assertArtDirectionGuard } from '../src/creative-autonomy/brand-guard.js';
import { collectArtViolations, repairRequest } from '../src/creative-autonomy/art-violations.js';
import { collectStageViolations } from '../src/creative-autonomy/stage-violations.js';
import { normalizeStage } from '../src/creative-autonomy/stage-contract.js';
import { normalizeArtDirection } from '../src/creative-brain/art-direction.js';
import { BrainError } from '../src/creative-brain/validation.js';
import { litSideOfRgba } from '../src/creative-autonomy/packshot-light.js';
import { sceneVocabularyProblems, screenedWordsIn } from '../src/creative-autonomy/product-free-screen.js';
import { loadMerchantCreativeBrand, resolveBrandProfile } from '../src/creative-autonomy/brand-profile.js';
import { D1, D3, D2_REFUSED_STAGE } from './fixtures/creator-c1/remax-directions.js';

const HERE = dirname(fileURLToPath(import.meta.url));
const FX = (name) => JSON.parse(readFileSync(join(HERE, 'fixtures', 'creator-c1', name), 'utf8'));
const HABB = resolveBrandProfile(loadMerchantCreativeBrand('habb'));
const facts = FX('remax-archived-facts.json');
const sent = FX('remax-archived-request-sent.json');
const archived = { concept: FX('remax-archived-concept.json'), art: FX('remax-archived-art-direction.json'), stage: JSON.parse(readFileSync(join(HERE, 'fixtures', 'creator-c1', 'remax-archived-stage.json'), 'utf8')) };
const zone = { canvas: sent.plate.canvas, box: sent.plate.box }; // the archived plate: the reserved area is the SAME for every case below
const request = (d, stage = d.stage) => buildSceneRequest({ concept: d.concept, artDirection: d.art, stage, width: 1080, height: 1350, n: 2, profile: HABB, productless: true, zone });
const stageCtx = (d, litSide) => ({ concept: d.concept, personalisation_offered: false, profile: HABB, packshot_lit_side: litSide });

test('BEFORE: the archived Remax idea names a cable, and the guard now refuses it at ART_DIRECT instead of removing it at render time', () => {
  const problems = sceneVocabularyProblems(archived.art);
  const detail = problems.find((p) => p.field === 'art_direction.narrative_elements[0].element');
  assert.ok(detail, 'the cable detail is found');
  assert.ok(detail.words.includes('câble'), `words: ${detail.words}`);
  // the guard stops at the FIRST field in document order (the lighting intent names the product too); the one repair is given ALL of them (collectArtViolations, below)
  assert.throws(() => assertArtDirectionGuard(archived.art, facts, HABB, { productless: true }), (e) => e instanceof BrainError && e.detail?.problem === 'SCENE_DETAIL_NAMES_THE_PRODUCT' && problems.some((p) => p.field === e.field));
  // the ONE repair names the field, the rule, the words and how to keep the idea
  const violations = collectArtViolations(JSON.stringify(archived.art), { concept: archived.concept, facts, profile: HABB, productless: true });
  const entry = violations.find((v) => v.field === 'art_direction.narrative_elements[0].element');
  assert.ok(entry?.issues.some((i) => i.rule === 'SCENE_VOCABULARY_PRODUCT'), JSON.stringify(entry));
  const text = repairRequest(violations, archived.concept);
  assert.match(text, /câble/); assert.match(text, /Keep the IDEA/);
  // the lighting intent of the archived answer named the product too (it used to lose a whole clause at render time)
  assert.ok(problems.some((p) => p.field === 'art_direction.lighting_intent'));
});

test('BEFORE: what the archived request sent is the empty room: no narrative element, the "plain middle" sentence, and the story filed under the wrong bucket', () => {
  assert.deepEqual(sent.execution.narrative_elements_requested, []);
  assert.match(sent.request_scene_sent, /Keep the middle of the frame plain/);
  assert.equal(sent.execution.people_or_hands_withheld.length, 2, 'the 2 narrative elements were filed as people/hands although they named a cable and a shadow of the product');
});

test('C1 on the archived decisions: nothing is removed in silence any more, each removal is recorded under its REAL reason, and the dark default is gone', () => {
  const req = request(archived);
  assert.doesNotMatch(req.scene, /Keep the middle of the frame plain/);
  assert.doesNotMatch(req.scene, /a dark tone/);
  assert.deepEqual(req.execution.people_or_hands_withheld, [], 'no person was in the narrative elements');
  assert.ok(req.execution.narrative_withheld_for_product_words.some((x) => /câble/i.test(x)), 'the cable idea is recorded as removed for PRODUCT WORDS');
});

test('D1 passes the whole ART_DIRECT contract and the guards (HABB profile, archived verified facts)', () => {
  assert.doesNotThrow(() => normalizeArtDirection(D1.art, { concept: D1.concept }));
  assert.doesNotThrow(() => assertArtDirectionGuard(D1.art, facts, HABB, { productless: true }));
  assert.deepEqual(sceneVocabularyProblems(D1.art), []);
  assert.deepEqual(collectArtViolations(JSON.stringify(D1.art), { concept: D1.concept, facts, profile: HABB, productless: true }), []);
});

test('outside the product-less mode (the model SEES the product) the ART_DIRECT answer is judged as before: nothing is refused for a cable or a hand, the request builder still records its own removal of people', () => {
  assert.doesNotThrow(() => assertArtDirectionGuard(archived.art, facts, HABB));
  assert.deepEqual(collectArtViolations(JSON.stringify(archived.art), { concept: archived.concept, facts, profile: HABB }).filter((v) => v.issues.some((i) => /^SCENE_VOCABULARY/.test(i.rule))), []);
});

test('D1 final request: the visual detail, the support, the framing and the light intention are in the scene text', () => {
  const req = request(D1);
  const { prompt, negative_prompt: negative } = buildProductEditPrompt(req);
  // DETAIL carrying the idea, without the title
  assert.match(prompt, /Une seule bande de lumière basse, en diagonale sur le dessus du rebord, qui s’arrête sur une arête d’ombre nette/);
  assert.match(prompt, /In the middle ground: Une seule bande/); // no "beside the object": the band runs across the support, the product does not exist yet
  // SUPPORT surface, drawn by the scene, with its straight front edge
  assert.match(prompt, /Support: a continuous low ledge; its top surface is a clean horizontal plane that runs under the reserved area and beyond it on both sides, its straight front edge just below the reserved area, and the face under that edge stays plain/);
  // FRAMING
  assert.match(prompt, /seen from slightly above, medium framing/);
  // LIGHT intention: the intent sentence, the key light kind, side, intensity, colour, and the accent
  assert.match(prompt, /Lumière basse et douce venue de la gauche/);
  assert.match(prompt, /the key light comes from the left, a soft, wide source, medium intensity, neutral in colour; an accent: a rim of light from the right, low intensity/);
  // the empty-room instructions of the old request are gone; the reserved area for the product stays (its narrowing is C3)
  assert.doesNotMatch(prompt, /Keep the middle of the frame plain/);
  assert.match(prompt, /Reserved area: an empty area on the top surface of the support where an object will stand later/); // LEDGE requested: the area no longer says "floor" (it contradicted the Support sentence)
  assert.doesNotMatch(prompt, /rests on the floor/);
  // nothing essential was removed
  assert.deepEqual(req.execution.people_or_hands_withheld, []); assert.deepEqual(req.execution.narrative_withheld_for_product_words, []); assert.deepEqual(req.execution.product_words_withheld, []);
  assert.deepEqual(req.execution.stage_transmitted.support, { surface: 'LEDGE' });
  assert.equal(req.execution.stage_transmitted.key_light.side, 'LEFT');
  // HABB's taste stays in the negative prompt only
  for (const w of ['beige', 'gold', 'foliage', 'marble']) { assert.ok(!prompt.toLowerCase().includes(w), `positive prompt names ${w}`); assert.ok(negative.includes(w), `negative prompt lacks ${w}`); }
});

test('D3 (second track: bright, coloured, graphic): same contract, same guards, a different idea and composition, the tone words come from the HABB palette', () => {
  assert.doesNotThrow(() => normalizeArtDirection(D3.art, { concept: D3.concept }));
  assert.doesNotThrow(() => assertArtDirectionGuard(D3.art, facts, HABB, { productless: true }));
  const { prompt } = buildProductEditPrompt(request(D3));
  assert.match(prompt, /Deux bandes de lumière parallèles, nettes, en diagonale sur le mur terracotta/);
  assert.match(prompt, /in terracotta/); assert.doesNotMatch(prompt, /dark/i);
  assert.match(prompt, /Support: a low bench/);
  assert.match(prompt, /an accent: a narrow strip of light from the left, high intensity/);
  // LIGHT COHERENCE (D3): the intention says what the two sources do, and the STAGE says the same: a SOFT key on the bench top (the product zone, like the soft packshot), a FRANK high accent strip that draws the bands on the wall
  assert.match(prompt, /Une lumière douce et égale venue de la gauche sur le dessus du banc\. une seconde source franche et haute, à travers une grille, trace deux bandes parallèles nettes sur le mur, loin du centre du banc/);
  assert.match(prompt, /the key light comes from the left, a soft, wide source, medium intensity/);
  assert.equal(D3.stage.key_light.kind, 'SOFTBOX'); assert.equal(D3.stage.accent_lights[0].kind, 'STRIP'); assert.equal(D3.stage.accent_lights[0].intensity, 'HIGH');
  assert.doesNotMatch(D3.art.lighting_intent, /franche et haute venue de la gauche/, 'the main source is no longer described as frank when the stage makes it soft');
  // D1 and D3 differ in idea, composition, support and tone (not only in palette)
  const a = request(D1).execution.stage_transmitted; const b = request(D3).execution.stage_transmitted;
  assert.notEqual(D1.stage.camera.product_position, D3.stage.camera.product_position); assert.notEqual(a.support.surface, b.support.surface);
  assert.notEqual(D1.stage.backdrop_tone, D3.stage.backdrop_tone); assert.notEqual(D1.art.narrative_elements[0].element, D3.art.narrative_elements[0].element);
});

test('the packshot light rule: a key light that contradicts the real photograph is refused at STAGE, before any image', () => {
  // LEFT-lit packshot (the archived Remax measures lr = +0.105): D1 and D3 (key from the left) pass, the "door ajar" draft (key from BEHIND) is refused
  assert.doesNotThrow(() => normalizeStage(D1.stage, stageCtx(D1, 'LEFT')));
  assert.doesNotThrow(() => normalizeStage(D3.stage, stageCtx(D3, 'LEFT')));
  assert.throws(() => normalizeStage(D2_REFUSED_STAGE, stageCtx(D1, 'LEFT')), (e) => e instanceof BrainError && e.detail?.problem === 'LIGHT_SIDE_DIFFERS_FROM_PHOTO' && e.field === 'stage.key_light.side');
  // the opposite key side is refused too; FRONT and TOP are always compatible
  assert.throws(() => normalizeStage({ ...D1.stage, key_light: { ...D1.stage.key_light, side: 'RIGHT' } }, stageCtx(D1, 'LEFT')), (e) => e.detail?.problem === 'LIGHT_SIDE_DIFFERS_FROM_PHOTO');
  assert.doesNotThrow(() => normalizeStage({ ...D1.stage, key_light: { ...D1.stage.key_light, side: 'FRONT' } }, stageCtx(D1, 'LEFT')));
  // an evenly lit packshot (no side), or no measure: the rule does not apply
  assert.doesNotThrow(() => normalizeStage(D2_REFUSED_STAGE, stageCtx(D1, null)));
  // the one repair names the field and the rule
  const v = collectStageViolations(JSON.stringify(D2_REFUSED_STAGE), { concept: D1.concept, facts, profile: HABB, packshotLitSide: 'LEFT' });
  assert.ok(v.some((x) => x.field === 'stage.key_light.side' && x.issues.some((i) => i.rule === 'LIGHT_SIDE_DIFFERS_FROM_PHOTO')), JSON.stringify(v));
  assert.deepEqual(collectStageViolations(JSON.stringify(D2_REFUSED_STAGE), { concept: D1.concept, facts, profile: HABB }).filter((x) => x.field === 'stage.key_light.side'), []);
});

test('a stage WITHOUT support_surface keeps the old behaviour (floor, no Support sentence): existing answers and replays are unchanged', () => {
  const { support_surface: _s, ...legacy } = D1.stage;
  assert.doesNotThrow(() => normalizeStage(legacy, stageCtx(D1, null)));
  const req = request(D1, legacy);
  assert.doesNotMatch(req.scene, /Support:/); assert.equal(req.execution.stage_transmitted.support, null);
});

test('measuring the side a packshot is lit from: left brighter = LEFT, right brighter = RIGHT, even or empty = no side', () => {
  const make = (lumLeft, lumRight, alpha = 255) => { const w = 40; const h = 20; const px = new Uint8Array(w * h * 4); for (let y = 0; y < h; y += 1) for (let x = 0; x < w; x += 1) { const i = (y * w + x) * 4; const v = x < w / 2 ? lumLeft : lumRight; px[i] = v; px[i + 1] = v; px[i + 2] = v; px[i + 3] = alpha; } return { width: w, height: h, pixels: px }; };
  assert.equal(litSideOfRgba(make(200, 150)).side, 'LEFT'); assert.ok(litSideOfRgba(make(200, 150)).lr > 0);
  assert.equal(litSideOfRgba(make(150, 200)).side, 'RIGHT');
  assert.equal(litSideOfRgba(make(180, 176)).side, null);
  assert.equal(litSideOfRgba(make(200, 150, 0)).side, null);
});

test('the screen is Unicode-aware and is the same words for ART_DIRECT and for the request', () => {
  assert.deepEqual(screenedWordsIn('sans écran ni téléphone').product.sort(), ['téléphone', 'écran'].sort());
  assert.deepEqual(screenedWordsIn('une bande de lumière sur un rebord de béton'), { product: [], people: [] });
  assert.deepEqual(screenedWordsIn('une main qui attrape').people, ['main']);
});

test('Support and reserved area never contradict each other (real run 2026-11-07: BENCH requested, area said "rests on the floor")', () => {
  const plateZone = { canvas: sent.plate.canvas, box: sent.plate.box, contact: sent.plate.contact_front };
  for (const surface of ['BENCH', 'LEDGE', 'STEP', 'TABLE']) {
    const { prompt } = buildProductEditPrompt(buildSceneRequest({ concept: D1.concept, artDirection: D1.art, stage: { ...D1.stage, support_surface: surface }, width: 1080, height: 1350, n: 2, profile: HABB, productless: true, zone: plateZone }));
    assert.match(prompt, /Support: a /); assert.match(prompt, /Reserved area: an empty area on the top surface of the support/, surface);
    assert.doesNotMatch(prompt, /rests on the floor|area of the floor/, `${surface}: the floor sentence contradicts the support`);
    assert.match(prompt, /base rests on the top surface of the support, just behind its straight front edge/, surface);
  }
  const floor = buildProductEditPrompt(buildSceneRequest({ concept: D1.concept, artDirection: D1.art, stage: { ...D1.stage, support_surface: 'FLOOR' }, width: 1080, height: 1350, n: 2, profile: HABB, productless: true, zone: plateZone })).prompt;
  assert.match(floor, /an empty area of the floor where an object will stand later/); assert.match(floor, /its lower edge rests on the floor/); // FLOOR keeps its wording exactly
});
