// AD route: the pure pieces (request from the composition, records for the pipeline, product registry). OFFLINE, no Python, no network.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildCompositionRequest } from '../src/creative-autonomy/composition-request.js';
import { verifyTransmission } from '../src/creative-autonomy/product-visible-request.js';
import { decisionRecordsOf, conceptOf, conceptIdOf, verifiedFactsOf, adBriefOf } from '../src/creative-autonomy/ad-route.js';
import { buildProductSheet } from '../src/creative-autonomy/product-sheet.js';
import { loadAdProducts } from '../src/creative-autonomy/ad-products.js';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const KIT = JSON.parse(readFileSync(join(ROOT, 'config', 'creator', 'palette-habb.json'), 'utf8'));
const COMP = { idea: 'Quiet planes echo the height of the object.', setting: 'A calm studio of matte planes.', structure: 'Two broad planes meet behind a low support.', materials: 'Matte plaster and smooth ceramic.', atmosphere: 'Calm.', light: 'A wide soft light from the left.',
  text_reserve: { zone: 'TOP_RIGHT', description: 'A calm matte slate surface in the upper right corner.' }, elements: [{ zone: 'BACKGROUND', element: 'A tall matte plane' }, { zone: 'MIDGROUND', element: 'A low support' }],
  palette_roles: [{ colour: 'STEEL_NAVY', role: 'DOMINANT', surfaces: 'the broad plane' }], headline: 'Le noir, sans détour', headline_role: 'x', intention: 'An intention that stays internal.', visible_link: 'A visible link that stays internal.', reason_to_care: 'A reason that stays internal.', product_position: 'LEFT_THIRD', product_framing: 'MEDIUM', placement_why: 'because', concept_conserve: 'CONSERVED' };
const FRAME = { canvas: [1080, 1350], planned_body_lowest_point_y: 1000, planned_body_center_x: 300, placement: { h: 620 } };

test('ADR-1 the request is built from the composition itself: every decision is sent verbatim and PROVED; reasoning and the headline are not sent; nothing artistic is written by the code', () => {
  const entry = loadAdProducts().find('gid://shopify/Product/15514012254556');
  const sheet = buildProductSheet({ definition: entry.definition, snapshots: entry.snapshots, exam: null });
  const req = buildCompositionRequest({ composition: COMP, sheet, kit: KIT, profile: { merchant_display: 'HABB, Namur' }, brief: { format: 'INSTAGRAM_FEED_4_5' }, frame: FRAME });
  const proof = verifyTransmission(req); assert.equal(proof.ok, true); assert.ok(proof.checked >= 9);
  for (const t of [COMP.idea, COMP.setting, COMP.structure, COMP.materials, COMP.atmosphere, COMP.light, COMP.text_reserve.description, 'A tall matte plane', 'A low support']) assert.ok(req.prompt.includes(t.replace(/[.\s]+$/, '')), t);
  assert.ok(!req.prompt.includes(COMP.headline) && !req.prompt.includes(COMP.intention));
  assert.match(req.prompt, /the product is about 46% of the frame height, on the left third of the frame, its lowest point at about 74%/, 'the geometry is MEASURED from the frame');
  assert.match(req.prompt, /Palette: darker, bluer-grey navy \(dominant\) on the broad plane/);
  assert.ok(req.not_transmitted.some((x) => x.field === 'composition.headline') && req.not_transmitted.some((x) => x.field === 'composition.intention'));
  assert.doesNotMatch(req.prompt, /Depth:|Mood:|rests firmly|photorealistic image/, 'no default depth, mood, relationship or realism sentence is written by the code');
  // a decision altered after the request was built is caught by the proof
  const tampered = { ...req, prompt: req.prompt.replace('Quiet planes', 'Loud planes') }; assert.equal(verifyTransmission(tampered).ok, false);
});

test('ADR-2 the pipeline records carry the composition\'s own words; the camera is the placement Nordla chose, the light side is the photograph\'s', () => {
  const { art, stage } = decisionRecordsOf(COMP, { litSide: 'RIGHT', sceneProhibitions: ['hands'] });
  assert.equal(stage.camera.product_position, 'LEFT_THIRD'); assert.equal(stage.camera.framing, 'MEDIUM'); assert.equal(stage.headline, COMP.headline); assert.equal(stage.text_placement, 'TOP_RIGHT'); assert.equal(stage.key_light.side, 'RIGHT');
  assert.equal(art.atmosphere, COMP.atmosphere); assert.equal(art.narrative_elements[0].element, 'A tall matte plane'); assert.equal(art.records_only_not_sent_to_the_generator, true);
  const p = { name: 'Nom', idea: 'Idée', link_to_product: 'Lien', speaks_to_the_public: 'Public', headline: 'Titre', starting_point: 'BENEFIT', supported_by: ['capacity'], from_rapprochement: 'Domaine' };
  const c = conceptOf(p); assert.equal(c.central_idea, 'Idée'); assert.equal(c.concept_id, conceptIdOf(p)); assert.equal(c.source, 'AD_V1'); assert.deepEqual(c.supported_by, ['capacity']);
});

test('ADR-3 the registry lists the three validated products; the facts offered to the text calls are the verified ones; a missing audience stays null', () => {
  const reg = loadAdProducts(); assert.deepEqual(reg.list().map((x) => x.key), ['remax-fc02', 'gourde-tyeso', 'mini-noire']);
  for (const e of reg.list()) { const x = reg.find(e.shopify_product_id); const sheet = buildProductSheet({ definition: x.definition, snapshots: x.snapshots, exam: null }); assert.ok(verifiedFactsOf(sheet).length >= 1, e.key); }
  assert.equal(reg.has('gid://shopify/Product/1'), false);
  assert.equal(adBriefOf({ public_facts: { merchant: 'HABB', objective: 'o' } }).audience, null);
});

test('ADR-4 a direction that would be LOST before the render is signalled before payment: a person or a hand asked in the scene, a prohibition cut by the length limit', () => {
  const entry = loadAdProducts().find('gid://shopify/Product/15514012254556'); const sheet = buildProductSheet({ definition: entry.definition, snapshots: entry.snapshots, exam: null });
  const withHand = { ...COMP, elements: [{ zone: 'FOREGROUND', element: 'A hand resting on a low support' }] };
  const req = buildCompositionRequest({ composition: withHand, sheet, kit: KIT, profile: { merchant_display: 'HABB, Namur' }, brief: {}, frame: FRAME });
  assert.ok(req.warnings.some((w) => w.code === 'PERSON_OR_HAND_IN_ELEMENT' && /hand/i.test(w.wording)), JSON.stringify(req.warnings));
  assert.equal(buildCompositionRequest({ composition: COMP, sheet, kit: KIT, profile: {}, brief: {}, frame: FRAME }).warnings.length, 0, 'a clean composition has no warning');
  const many = { scene_negative_terms: Array.from({ length: 40 }, (_, i) => `forbidden item ${i}`) };
  const cut = buildCompositionRequest({ composition: COMP, sheet, kit: KIT, profile: many, brief: {}, frame: FRAME });
  assert.ok(cut.negative_dropped.length > 0 && cut.not_transmitted.some((x) => x.field === 'negative_prompt' && /cut by the 500-character limit/.test(x.reason)), 'a cut prohibition is listed as not sent');
});

test('ADR-5 concept_changes may be empty when the concept is CONSERVED; with ADAPTED an explanation stays mandatory', async () => {
  const { adSpec, adViolations } = await import('../src/creative-autonomy/ad-composition.js');
  const { validateSpec, renderContract } = await import('../src/creative-brain/contract.js');
  const spec = adSpec(KIT, [], { concept: true }); const field = spec.fields.concept_changes;
  assert.equal(validateSpec(field, '', 'concept_changes'), '', 'an empty text is accepted for this field');
  assert.throws(() => validateSpec(spec.fields.intention, '', 'intention'), /intention/, 'every other text field still refuses an empty text');
  const rule = (c) => adViolations(c, { placementOptions: [] }).filter((v) => v.rule === 'ADAPTED_WITHOUT_EXPLANATION');
  assert.equal(rule({ concept_conserve: 'CONSERVED', concept_changes: '' }).length, 0);
  assert.equal(rule({ concept_conserve: 'ADAPTED', concept_changes: '' }).length, 1);
  assert.equal(rule({ concept_conserve: 'ADAPTED', concept_changes: '   ' }).length, 1);
  assert.equal(rule({ concept_conserve: 'ADAPTED', concept_changes: 'The headline was shortened.' }).length, 0);
  // the words of the instruction for this field are unchanged ("at most 400 characters"): a stored answer stays replayable byte for byte
  assert.match(renderContract(spec, 'answer').join('\n'), /concept_changes[^\n]*ONE line of plain text, at most 400 characters/);
});

test('ADR-6 the AD route does not demand the side of the reserve in its text (the request writes it), names the product-as-element at once with the other defects, and a repair carries the refused answer', async () => {
  const { adViolations, adInstruction } = await import('../src/creative-autonomy/ad-composition.js');
  const { sceneGlobalViolations } = await import('../src/creative-autonomy/scene-clarify.js');
  const { ask } = await import('../src/creative-autonomy/reference-direction.js');
  const { obj, text } = await import('../src/creative-brain/contract.js');
  const entry = loadAdProducts().find('gid://shopify/Product/15500511084892');
  const sheet = buildProductSheet({ definition: entry.definition, snapshots: entry.snapshots, exam: null });
  const c = { ...COMP, text_reserve: { zone: 'RIGHT_COLUMN', description: 'A smooth calm band of matte fabric, quiet and uniform.' },
    elements: [{ zone: 'MIDGROUND', element: 'A blue power bank resting on the fabric' }], materials: 'Matte fabric, avec des textes en français.' };
  const rules = adViolations(c, { placementOptions: null, sheet }).map((v) => v.rule);
  assert.ok(!rules.includes('RESERVE_NOT_ON_ITS_OWN_SIDE'), 'the side comes from the zone, written by the request');
  assert.ok(rules.includes('NOT_ENGLISH') && rules.includes('ELEMENT_NAMES_THE_PRODUCT'), `both defects are named in ONE pass: ${rules}`);
  assert.ok(sceneGlobalViolations(c, {}).some((v) => v.rule === 'RESERVE_NOT_ON_ITS_OWN_SIDE'), 'the other routes keep the rule');
  const base = { kit: KIT, brief: {}, productFacts: {}, verifiedFacts: [], placementOptions: null, concept: { name: 'x' } };
  assert.ok(!('previous_answer' in JSON.parse(adInstruction({ ...base }).user)), 'a first call carries no previous answer');
  const rep = adInstruction({ ...base, hints: ['idea: not English'], previous: { idea: 'une idée' } });
  assert.deepEqual(JSON.parse(rep.user).previous_answer, { idea: 'une idée' }); assert.match(rep.system, /THIS IS A CORRECTION, NOT A NEW COMPOSITION/);
  const seen = []; let n = 0;
  await ask({ complete: async () => ({ text: JSON.stringify({ a: 'first' }) }), stage: 'T', spec: obj({ a: text() }), maxRepairs: 1,
    build: (hints, previous) => { seen.push({ hints, previous }); return { system: 's', user: 'u', max_output_tokens: 100 }; }, violationsOf: () => (n++ ? [] : [{ field: 'a', rule: 'R', message: 'm' }]) });
  assert.equal(seen[0].previous, null); assert.deepEqual(seen[1].previous, { a: 'first' });
});

test('ADR-7 a replay world never reserves budget for a call that cannot leave the process: a miss stops before the port', async () => {
  const { createTextReplay } = await import('../src/creative-autonomy/creator/live-world.js');
  const { mkdtempSync } = await import('node:fs'); const { tmpdir } = await import('node:os');
  let reached = 0; const port = Object.assign(async () => { reached += 1; return { text: '{}' }; }, { calls: 0, max_calls: 1 });
  const blocked = createTextReplay({ dir: mkdtempSync(join(tmpdir(), 'rp-')), blockOnMiss: true })(port);
  await assert.rejects(() => blocked({ system: 'a', user: 'b' }), (e) => e.code === 'REPLAY_NO_NETWORK'); assert.equal(reached, 0);
  const open = createTextReplay({ dir: mkdtempSync(join(tmpdir(), 'rp-')) })(port); await open({ system: 'a', user: 'b' }); assert.equal(reached, 1, 'a real world still reaches its port');
});

test('ADR-8 a repair may change only what was refused: checked on the two archived Remax answers (first answer, then the model\'s own repair that also changed framing, palette and reserve; the repair is now applied as a patch to the refused fields only)', async () => {
  const { runAdComposition, adViolations } = await import('../src/creative-autonomy/ad-composition.js');
  const { unrefusedChanges } = await import('../src/creative-autonomy/repair-integrity.js');
  const dir = join(ROOT, 'test', 'fixtures', 'creative-autonomy', 'ad-compose-archive');
  const first = readFileSync(join(dir, 'remax-01-first-answer-french.json'), 'utf8'); const repair = readFileSync(join(dir, 'remax-02-model-repair-english.json'), 'utf8');
  const a = JSON.parse(first); const b = JSON.parse(repair);
  const entry = loadAdProducts().find('gid://shopify/Product/15500511084892'); const sheet = buildProductSheet({ definition: entry.definition, snapshots: entry.snapshots, exam: null });
  const facts = [{ id: 'capacity' }, { id: 'power' }, { id: 'integrated_cables' }, { id: 'digital_display' }];
  const args = { kit: KIT, brief: {}, productFacts: {}, verifiedFacts: facts, placementOptions: null, sceneProhibitions: [], concept: { name: 'x' }, sheet, maxRepairs: 1 };
  const refused = adViolations(a, { placementOptions: null, sheet }).map((v) => v.field);
  assert.ok(refused.includes('materials') && refused.includes('idea') && refused.includes('elements'), 'the first answer is refused on these fields');
  const moved = unrefusedChanges(a, b, refused);
  for (const f of ['product_framing', 'palette_roles[0].colour', 'choices[0].why', 'intention']) assert.ok(moved.includes(f), `the model's repair moved ${f} without being asked`);
  assert.ok(!moved.includes('headline') && !moved.includes('product_position'), 'what it kept is not reported');
  // the delivered path (patch repair, 2026-11-14): the first answer is refused; the model's repair is applied ONLY to the refused fields, so what it also rewrote (framing, palette, reserve) is discarded and the first answer's fields stay
  const seq = (...texts) => { let i = 0; return async () => ({ text: texts[i++] }); };
  const ok = await runAdComposition({ ...args, complete: seq(first, repair) });
  assert.equal(ok.history.length, 2); assert.ok(ok.history[0].violations.length > 0 && ok.history[1].violations.length === 0);
  for (const f of ['product_position', 'product_framing', 'headline', 'intention']) assert.deepEqual(ok.value[f], a[f], `${f} was not refused: conserved word for word`);
  assert.deepEqual(ok.value.palette_roles, a.palette_roles, 'the palette the model changed in its repair is NOT applied'); assert.deepEqual(ok.value.choices, a.choices);
  assert.equal(ok.value.materials, b.materials, 'a refused field takes the repaired text');
  // a repair that follows neither the patch form nor an answer is rejected as a whole, never half applied
  await assert.rejects(() => runAdComposition({ ...args, complete: seq(first, '{"nonsense": 1}') }), (e) => e.code === 'DIRECTION_AD_REFUSED' && e.history.length === 2 && /REPAIR_/.test(e.history[1].violations[0].rule));
});

test('ADR-9 the composition instruction states that the measured box is fixed and that the described support must agree with it', async () => {
  const { adInstruction } = await import('../src/creative-autonomy/ad-composition.js');
  const s = adInstruction({ kit: KIT, brief: {}, productFacts: {}, verifiedFacts: [], placementOptions: null, concept: { name: 'x' } }).system;
  assert.match(s, /The measured box is FIXED/); assert.match(s, /body_foot_y_share/); assert.match(s, /never describe an edge, a fold, a horizon or a step at a height that contradicts it/i);
});
