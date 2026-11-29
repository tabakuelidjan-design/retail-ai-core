// Decor-first route, IDEATE and SELECT (2026-11-07). OFFLINE: no provider, no network, no image. The REAL answers of the first preparation attempt (test/fixtures/creative-autonomy/archive-remax-ideate) are the evidence:
//   - a word of the product only TRIGGERS a verification of the ACTION asked; an idea that moves a cable or draws a device is incompatible with the route; light, architecture and materials can carry the benefit;
//   - every defect of every concept is collected in ONE pass and stays attached to ITS concept; the repair touches only the flagged fields, the other fields and concepts stay byte for byte;
//   - the brief no longer contradicts itself, the director knows the Remax's verified appearance and fixed cable pose, SELECT's feasibility question is the route's, and the repair limits are unchanged.
// The texts written by the repair double below are MECHANICAL placeholders of the test (they only have to pass the rules): they are not ideas.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { examineConceptRoute, examineConceptSetRoute, ENVIRONMENT_FIRST_ROUTE_REQUIREMENT, ENVIRONMENT_FIRST_COMPOSITION_REQUIREMENT } from '../src/creative-autonomy/route-executability.js';
import { collectConceptViolations, routeNotesForSelection } from '../src/creative-autonomy/concept-violations.js';
import { repairRequest } from '../src/creative-autonomy/art-violations.js';
import { scopedMerge, runAutonomous, RUN_STATUS } from '../src/creative-autonomy/run.js';
import { buildEvaluationInstruction, CRITERION_QUESTIONS } from '../src/creative-brain/concept-selection.js';
import { commercialBrief, commercialBriefNote } from '../src/creative-autonomy/brand-guard.js';
import { loadMerchantCreativeBrand, resolveBrandProfile } from '../src/creative-autonomy/brand-profile.js';
import { PROVIDER_STATE } from '../src/creative-autonomy/providers.js';

const HERE = dirname(fileURLToPath(import.meta.url));
const ARCHIVE = (f) => readFileSync(join(HERE, 'fixtures', 'creative-autonomy', 'archive-remax-ideate', f), 'utf8'); // normalised decisions of the first attempt (the raw answers are never kept in the repository)
const SNAP = JSON.parse(readFileSync(join(HERE, 'fixtures', 'creative-autonomy', 'shopify-remax-fc02-20261107.json'), 'utf8'));
const BRAND = loadMerchantCreativeBrand('habb'); const HABB = resolveBrandProfile(BRAND);
const facts = { product_title: 'Batterie externe 20 000 mAh 45W', variant: 'Bleu', description: 'x', price: '49,00', colours_available: ['Bleu', 'Noir'] };
const ROUTE = 'ENVIRONMENT_FIRST';
const IDEATE_RAW = JSON.stringify({ concepts: JSON.parse(ARCHIVE('first-attempt-concepts.normalized.json')).concepts.map(({ concept_id, ...rest }) => rest) });
const concepts = JSON.parse(IDEATE_RAW).concepts;

test('a product word only triggers a verification of the ACTION: moving a cable or drawing a device is incompatible, the benefit carried by light, architecture or materials can work', () => {
  const state = (text) => examineConceptRoute({ central_idea: text }).state;
  // incompatible with the route: an action on the product's own cables, an extra device, a contact with the product
  assert.equal(state('Les câbles intégrés déployés en V sur le béton'), 'INCOMPATIBLE');
  assert.equal(state('Two cables stretched across the floor'), 'INCOMPATIBLE');
  assert.equal(state('Un second appareil branché à côté, qui se recharge'), 'INCOMPATIBLE');
  assert.equal(state('La lumière entoure le produit comme un halo'), 'VERIFY', 'a contact is only to verify (the selector judges it, the clause quoted), never a refusal');
  // a NEGATED action asks nothing (real run 2026-11-08): "without a cable to unfold" is not a cable to unfold
  assert.equal(state('Posée sur une surface lisse, elle apparaît comme un objet complet, sans câble à déplier ni accessoire à chercher'), 'VERIFY');
  assert.equal(state('Two cables, never stretched, as photographed'), 'VERIFY');
  assert.equal(state('Deux câbles à déplier sur la surface'), 'INCOMPATIBLE', 'the same verb, not negated, is still an action');
  assert.equal(state('Le creux où la batterie bleue sera posée, seule, sans reflet ni ombre collée'), 'VERIFY', 'a negated contact asks nothing (real run 2026-11-08)');
  assert.equal(state('La batterie sans second produit à côté, un seul objet'), 'VERIFY');
  assert.equal(state('The wet surface reflecting ambient daylight, not the battery, on a stone step'), 'VERIFY', 'real run 2026-11-08: refused by mistake');
  // the NOUN is not the action ("la disposition des câbles est fixe" states a fact), the VERB is
  assert.equal(state('La disposition des câbles est fixe, comme sur la photo'), 'VERIFY'); assert.equal(state('Un alignement de lumière sur les câbles intégrés'), 'VERIFY');
  assert.equal(state('Les câbles sont disposés en éventail'), 'INCOMPATIBLE'); assert.equal(state('Des câbles alignés sur la dalle'), 'INCOMPATIBLE');
  // a word is present, no incompatible action: VERIFY, never a condemnation
  assert.equal(state('Une recharge sans câbles à chercher, dans la lumière rasante d\'une halle de béton'), 'VERIFY');
  assert.equal(state('The battery is the quiet fixed point of a hall of raw concrete'), 'VERIFY');
  // no product word: executable
  assert.equal(state('Un faisceau de lumière traverse une halle de béton brut'), 'EXECUTABLE');
  // the verified clause is kept for SELECT, with its field
  const r = examineConceptRoute({ central_idea: 'Une recharge sans câbles à chercher, dans la lumière rasante' });
  assert.equal(r.findings.length, 0); assert.equal(r.to_verify[0].field, 'central_idea'); assert.match(r.to_verify[0].clause, /sans câbles/);
});

test('on the archived Remax concepts: every defect of every concept is collected at once, attached to its concept, and a clause without an action is only to verify', () => {
  const rows = examineConceptSetRoute(concepts);
  assert.deepEqual(rows.map((r) => r.state), ['INCOMPATIBLE', 'INCOMPATIBLE', 'INCOMPATIBLE'], 'all three ask something of the cables');
  for (const r of rows) assert.ok(r.findings.every((f) => f.rule === 'ROUTE_PRODUCT_PART_ACTION'));
  assert.ok(rows[0].to_verify.some((x) => x.field === 'visual_metaphor'), 'a clause that names the cables without an action is left to the verification, not condemned');
  const v = collectConceptViolations(IDEATE_RAW, { facts, profile: HABB, route: ROUTE });
  const fields = v.map((x) => x.field);
  assert.ok(fields.includes('concepts[1].distinctiveness_reason'), 'the forbidden word of the real run is in the same pass');
  for (const i of [0, 1, 2]) assert.ok(fields.some((f) => f.startsWith(`concepts[${i}].`)), `concept ${i} carries its own defects`);
  assert.equal(v.length, 16, 'ten defects of route and brand, plus the composition and the value lever missing from each of the three concepts');
  assert.ok(fields.includes('concepts[0].composition') && fields.includes('concepts[2].value_lever'));
  assert.deepEqual(collectConceptViolations(IDEATE_RAW, { facts, profile: HABB, route: null }).map((x) => x.field), ['concepts[1].distinctiveness_reason'], 'without the route only the brand rule applies');
  const text = repairRequest(v, null);
  assert.match(text, /not even to say that it is avoided/);
  assert.match(text, /moved, laid out, shaped or connected/);
  assert.equal((text.match(/field concepts\[/g) ?? []).length, 16);
});

test('one concept is corrected without touching the others: the scoped merge keeps every other field byte for byte, and the defects stay attached to their concept', () => {
  const v = collectConceptViolations(IDEATE_RAW, { facts, profile: HABB, route: ROUTE });
  const one = v.filter((x) => x.field.startsWith('concepts[1].')).map((x) => x.field);
  const patches = one.map((path) => ({ path, value: 'Une halle de béton brut où une longue nappe de lumière glisse sur un sol poli et dessine des ombres nettes' }));
  const merged = scopedMerge(IDEATE_RAW, JSON.stringify({ patches }), one);
  assert.equal(merged.applied, true); assert.equal(merged.form, 'PATCHES');
  const after = JSON.parse(merged.text).concepts;
  assert.deepEqual(after[0], concepts[0], 'concept 0 is identical'); assert.deepEqual(after[2], concepts[2], 'concept 2 is identical');
  for (const k of Object.keys(concepts[1])) if (!one.some((f) => f.endsWith(`.${k}`))) assert.deepEqual(after[1][k], concepts[1][k], `concepts[1].${k} is untouched`);
  const again = collectConceptViolations(merged.text, { facts, profile: HABB, route: ROUTE }).map((x) => x.field);
  assert.ok(!again.some((f) => f.startsWith('concepts[1].')), 'the corrected concept is clean');
  assert.ok(again.some((f) => f.startsWith('concepts[0].')) && again.some((f) => f.startsWith('concepts[2].')), 'the others still carry THEIR defects: nothing was lost or hidden');
});

test('the brief no longer contradicts itself and the director knows the Remax: verified appearance, perspective and the fixed pose of its cables', () => {
  const requirements = HABB.creative_requirements.join('\n');
  assert.doesNotMatch(requirements, /l'histoire se passe AUTOUR de lui/);
  assert.match(requirements, /le décor existe pour le rendre désirable/);
  assert.match(requirements, /dans la pose de sa photo/);
  assert.match(requirements, /aucun câble déplacé, déployé ou relié/);
  assert.match(requirements, /Évoquer le bénéfice du produit par la lumière, l'architecture ou les matières est attendu/);
  const remaxFacts = { product_title: 'Batterie externe 20 000 mAh – 45W', variant: 'Bleu', description: 'd', price: '49,00 €', colours_available: ['Bleu', 'Noir'], source: { product_id: 'gid://shopify/Product/15500511084892' } };
  const without = commercialBrief(remaxFacts, HABB); const withRoute = commercialBrief(remaxFacts, { ...HABB, route: ROUTE });
  const sheet = without.verified_selling_points.join('\n');
  for (const part of ['vue 3/4 d\'en haut, depuis la gauche', 'pose FIXE, celle de la photo', 'boucle au-dessus du boîtier', 'embout USB-C', 'ne sont jamais déplacés, dépliés, tendus ni reliés']) assert.ok(sheet.includes(part), part);
  assert.match(sheet, /NON visible sur la photo/);
  assert.ok(!without.creative_requirements.includes(ENVIRONMENT_FIRST_ROUTE_REQUIREMENT), 'no route, no route line: the other runs are unchanged');
  assert.deepEqual(withRoute.creative_requirements.slice(-2), [ENVIRONMENT_FIRST_ROUTE_REQUIREMENT, ENVIRONMENT_FIRST_COMPOSITION_REQUIREMENT]);
  assert.match(commercialBriefNote(withRoute), /ROUTE OF THIS IMAGE: the set is generated FIRST, empty/);
});

test('SELECT: the feasibility question is the route\'s and the clauses to verify are given as data; without a route the instruction is unchanged', () => {
  const frame = { frame_id: 'f' };
  const notes = routeNotesForSelection(concepts, ROUTE);
  assert.equal(notes.length, 3); assert.ok(notes.every((n) => ['EXECUTABLE', 'VERIFY', 'INCOMPATIBLE'].includes(n.state)));
  const plain = buildEvaluationInstruction({ frame, concepts });
  assert.ok(plain.system.includes(`- FEASIBILITY: ${CRITERION_QUESTIONS.FEASIBILITY}`)); assert.ok(!JSON.parse(plain.user).route_notes);
  const route = buildEvaluationInstruction({ frame, concepts, feasibility: 'ROUTE QUESTION', routeNotes: notes });
  assert.ok(route.system.includes('- FEASIBILITY: ROUTE QUESTION')); assert.equal(JSON.parse(route.user).route_notes.length, 3);
  assert.equal(routeNotesForSelection(concepts, null), null);
});

test('in the pipeline: ONE repair names every defect of every concept, the repair limits are unchanged, and SELECT receives the route question and the notes', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'route-run-')); const photo = join(dir, 'p.jpg'); writeFileSync(photo, 'x');
  const calls = []; let selectInstruction = null;
  const complete = async (instruction) => {
    const refused = instruction.system.includes('was REFUSED by Nordla');
    const role = instruction.system.includes('problem framer') ? (refused ? 'FRAME_REPAIR' : 'FRAME') : instruction.system.includes('concept selector') ? 'SELECT' : instruction.system.includes('concept director') ? (refused ? 'IDEATE_REPAIR' : 'IDEATE') : 'OTHER';
    calls.push({ role, system: instruction.system, user: instruction.user });
    if (role === 'FRAME') return { text: ARCHIVE('first-attempt-frame.fields.json'), model: 'ARCHIVE', request_id: null, cost_eur: 0 };
    if (role === 'FRAME_REPAIR') { // the archived frame chose the floor, the wall and the light: the guard names those fields, the double answers with neutral placeholders (mechanical, not ideas)
      const fields = [...new Set([...instruction.system.matchAll(/field (frame\.\w+(?:\[\d+\])?):/g)].map((m) => m[1]))];
      return { text: JSON.stringify({ patches: fields.map((path) => ({ path, value: `Intention commerciale neutre du test pour ${path.replace(/\W+/g, ' ')}` })) }), model: 'ARCHIVE', request_id: null, cost_eur: 0 };
    }
    if (role === 'IDEATE') return { text: IDEATE_RAW, model: 'ARCHIVE', request_id: null, cost_eur: 0 };
    if (role === 'IDEATE_REPAIR') {
      const listed = [...instruction.system.matchAll(/field (concepts\[\d\]\.\w+):/g)].map((m) => m[1]);
      const text = JSON.stringify({ patches: [...new Set(listed)].map((path) => ({ path, value: `Test ${path.replace(/\W+/g, ' ')} : une halle de béton brut, une nappe de lumière rasante, un sol poli, des ombres nettes ${path.length}` })) });
      return { text, model: 'ARCHIVE', request_id: null, cost_eur: 0 };
    }
    selectInstruction = instruction; throw Object.assign(new Error('the test stops at SELECT: nothing is invented here'), { code: 'TEST_STOP' });
  };
  const engines = { productless: true, name: {}, examine: async () => ({ status: 'REJECTED', reasons: ['test'] }) };
  const input = { product: SNAP.product, variantTitle: 'Bleu', readAt: SNAP.read_at, objective: 'Faire découvrir la batterie externe Remax FC-02 bleue aux clients qui veulent recharger avec les câbles intégrés, sans emporter de câbles séparés.', brand: BRAND, format: 'INSTAGRAM_FEED_4_5', photoPath: photo,
    photoMeta: { media_type: 'image/jpeg', width_px: null, height_px: null, origin: 'MERCHANT_UPLOAD', rights_class: 'LICENSED' } };
  const r = await runAutonomous({ input, ports: { text: complete, vision: null, state: { text: PROVIDER_STATE.TEST_DOUBLE, vision: PROVIDER_STATE.NOT_CONNECTED } }, engines, workdir: join(dir, 'w'), produce: 'SELECTED', maxRepairCalls: 4, reservedRepairs: { STAGE: 1 }, repairsPerStage: { STAGE: 2 }, maxHeadlineCalls: 1 });
  assert.deepEqual(calls.map((c) => c.role), ['FRAME', 'FRAME_REPAIR', 'IDEATE', 'IDEATE_REPAIR', 'SELECT'], 'one repair of FRAME (the archived frame chose the set), one repair of IDEATE, then SELECT: one repair per stage, as in the plan');
  const frameUser = calls[0].user; assert.match(frameUser, /ROUTE OF THIS IMAGE/); assert.match(frameUser, /pose FIXE, celle de la photo/); assert.match(frameUser, /COMPOSITION AND VALUE OF THE CONCEPT/);
  assert.match(calls[0].system, /FRAME FOR THIS ROUTE: state the COMMERCIAL INTENTION/);
  const frameRepair = r.trace.find((t) => t.step === 'FRAME_REPAIR');
  assert.ok(frameRepair.repair_scope.includes('frame.what_we_show'), 'the guard names the fields of the frame that chose the set');
  const repairStep = r.trace.find((t) => t.step === 'IDEATE_REPAIR');
  assert.equal(repairStep.repair_scope.split(', ').length, 16, 'the ONE repair names the sixteen defects of the three concepts: ten of route and brand, six of composition and value');
  assert.equal(r.repairs.used, 2);
  // the concepts after the repair: the fields that carried no defect are the model's own, unchanged
  assert.equal(r.concepts.length, 3);
  const flagged = new Set(repairStep.repair_scope.split(', '));
  r.concepts.forEach((c, i) => { for (const k of ['visual_metaphor', 'emotional_intent', 'product_role', 'message_role']) if (!flagged.has(`concepts[${i}].${k}`)) assert.deepEqual(c[k], concepts[i][k], `concepts[${i}].${k}`); });
  assert.match(selectInstruction.system, /THIS route: the set is generated first and empty/);
  const notes = JSON.parse(selectInstruction.user).route_notes; assert.equal(notes.length, 3);
  assert.notEqual(r.status, RUN_STATUS.PROPOSALS_READY_FOR_OWNER);
});
