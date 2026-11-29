// SELECT's verdict is APPLIED in the decor-first route, FRAME leaves the set open, concepts state a composition and a value lever, local cuts are reported before generation (2026-11-07).
// OFFLINE, on the ARCHIVED decisions of the second preparation (test/fixtures/creative-autonomy/archive-remax-decor): the three generic concepts that were accepted automatically are no longer accepted.
// These tests prove the BEHAVIOUR OF THE SYSTEM. Whether a new idea is good stays to be judged on its content. The texts written by the doubles below are MECHANICAL placeholders of the test, not ideas.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { CRITERION, OUTCOME, decideConcept, DEFAULT_STRONG_CRITERIA, createConceptSelector, buildEvaluationInstruction } from '../src/creative-brain/concept-selection.js';
import { normalizeConceptSet } from '../src/creative-brain/concept.js';
import { runAutonomous, RUN_STATUS, ROUTE_STRONG_CRITERIA, resumeAdviceOf, selectorAdviceHint, lengthCutsOf } from '../src/creative-autonomy/run.js';
import { frameDecorProblems, assertFrameLeavesSetOpen, collectFrameViolations } from '../src/creative-autonomy/frame-intent.js';
import { collectConceptViolations } from '../src/creative-autonomy/concept-violations.js';
import { ENVIRONMENT_FIRST_FRAME_HINT } from '../src/creative-autonomy/route-executability.js';
import { buildFramerInstruction } from '../src/creative-brain/problem-frame.js';
import { createArtDirector } from '../src/creative-brain/art-direction.js';
import { buildSceneRequest } from '../src/creative-autonomy/scene-engine.js';
import { resolveBrandProfile, loadMerchantCreativeBrand } from '../src/creative-autonomy/brand-profile.js';
import { PROVIDER_STATE } from '../src/creative-autonomy/providers.js';

const HERE = dirname(fileURLToPath(import.meta.url));
const FXD = join(HERE, 'fixtures', 'creative-autonomy', 'archive-remax-decor');
const read = (f) => readFileSync(join(FXD, f), 'utf8');
const SNAP = JSON.parse(readFileSync(join(HERE, 'fixtures', 'creative-autonomy', 'shopify-remax-fc02-20261107.json'), 'utf8'));
const BRAND = loadMerchantCreativeBrand('habb'); const HABB = resolveBrandProfile(BRAND);
const ARCH_FRAME = JSON.parse(read('second-frame.fields.json')); // the second attempt's frame, as the model's fields
const ARCH_CONCEPTS = JSON.parse(read('second-concepts.normalized.json')).concepts; // the three concepts as Nordla normalised them (ids included): the ids the archived SELECT judged
const ARCH_SELECT = JSON.parse(read('second-evaluations.normalized.json')); // its judgments, as the selector normalised them
const facts = { product_title: 'Batterie externe 20 000 mAh 45W', variant: 'Bleu', description: 'x', price: '49,00', colours_available: ['Bleu', 'Noir'] };
const ROUTE = 'ENVIRONMENT_FIRST';
// the ARCHIVED judgments of the selector, through the real selector stage (the contract's local fit, then Nordla's own decision), with the bar asked for
const judged = async (strongCriteria) => createConceptSelector({ complete: async () => ({ text: JSON.stringify(ARCH_SELECT), model: 'ARCHIVE', request_id: null }) }).select({ frame: ARCH_FRAME, concepts: ARCH_CONCEPTS, ...(strongCriteria ? { strongCriteria } : {}) });

test('the archived frame chose the set (floor, wall, light quality); the guard refuses it with every field named, and a frame that states the intention and the photo constraints passes', () => {
  const problems = frameDecorProblems(ARCH_FRAME);
  assert.ok(problems.some((p) => p.field === 'frame.what_we_show' && p.words.includes('béton')), 'what_we_show chose the floor');
  assert.ok(problems.filter((p) => p.field.startsWith('frame.distinctive_levers')).length >= 2, 'its distinctive levers were the wall and the floor');
  assert.throws(() => assertFrameLeavesSetOpen(ARCH_FRAME, ROUTE), (e) => e.code === 'BRAIN_RULE_VIOLATION' && e.detail.problem === 'FRAME_PRESCRIBES_DECOR');
  assert.equal(assertFrameLeavesSetOpen(ARCH_FRAME, null), ARCH_FRAME, 'other routes are untouched');
  const v = collectFrameViolations(JSON.stringify(ARCH_FRAME), { route: ROUTE });
  assert.ok(v.length >= 3 && v.every((x) => x.issues[0].rule === 'FRAME_PRESCRIBES_DECOR'));
  const open = { ...ARCH_FRAME, what_we_show: 'Une batterie 20 000 mAh qui rend autonome, vue en 3/4 depuis le haut, éclairée par la gauche comme sur la photo, ses deux câbles dans leur pose fixe.', distinctive_levers: ['Deux câbles intégrés : rester autonome sans emporter de câbles séparés', 'Une capacité de 20 000 mAh vérifiée par la fiche'], felt: 'Une confiance calme', remembered: 'Une batterie qui libère des accessoires', understood_immediately: 'Elle recharge sans câbles séparés' };
  assert.deepEqual(frameDecorProblems(open), []);
  const instr = buildFramerInstruction({ observation: { x: 1 }, hints: [ENVIRONMENT_FIRST_FRAME_HINT] });
  assert.match(instr.system, /Leave the SET OPEN/); assert.doesNotMatch(buildFramerInstruction({ observation: { x: 1 } }).system, /Leave the SET OPEN/);
});

test('a concept without a composition and a value lever is refused in the route, and the contract keeps them optional for the other routes', () => {
  const raw = JSON.stringify({ concepts: ARCH_CONCEPTS });
  const v = collectConceptViolations(raw, { facts, profile: HABB, route: ROUTE }).map((x) => x.field);
  for (const i of [0, 1, 2]) { assert.ok(v.includes(`concepts[${i}].composition`)); assert.ok(v.includes(`concepts[${i}].value_lever`)); }
  assert.equal(collectConceptViolations(raw, { facts, profile: HABB, route: null }).length, 0, 'the other routes ask nothing more');
  const withBoth = ARCH_CONCEPTS.map((c, i) => ({ ...c, composition: `Une nappe de lumière rasante guide le regard vers l'emplacement vide, au bas d'un volume ouvert numéro ${i}`, value_lever: `La lumière révèle la matière et met le produit au centre de l'attention ${i}` }));
  assert.deepEqual(collectConceptViolations(JSON.stringify({ concepts: withBoth }), { facts, profile: HABB, route: ROUTE }).filter((x) => /composition|value_lever/.test(x.field)), []);
  assert.doesNotThrow(() => normalizeConceptSet(ARCH_CONCEPTS), 'old concepts, without the two fields, are still valid concepts');
  assert.doesNotThrow(() => normalizeConceptSet(withBoth.map(({ concept_id, ...rest }) => rest)), 'and a concept may carry them');
});

test('the archived verdict: every concept stays "to refine", and the raised bar of the route cannot select any of them (the new criteria were never judged)', async () => {
  const ids = ARCH_CONCEPTS.map((c) => c.concept_id);
  const normalized = await judged();
  assert.equal(normalized.selection.outcome, 'REFINE_CONCEPT'); assert.ok(normalized.selection.decisions.every((d) => d.decision === 'REFINE_CONCEPT'));
  assert.deepEqual(ids, ARCH_SELECT.evaluations.map((e) => e.concept_id));
  const routeBar = await judged(ROUTE_STRONG_CRITERIA);
  assert.equal(routeBar.selection.outcome, 'REFINE_CONCEPT');
  for (const e of routeBar.evaluations) for (const c of [CRITERION.COMPOSITION_STRENGTH, CRITERION.PERCEIVED_VALUE]) assert.equal(e.criteria.find((x) => x.criterion === c).outcome, OUTCOME.NOT_ASSESSED, 'the old selection never judged composition or perceived value');
  // the bar itself: a concept that meets the historical pair is SELECTed by default, but not in the route unless composition and value are met too
  const meets = (over = {}) => ({ concept_id: 'x', criteria: Object.values(CRITERION).map((criterion) => ({ criterion, outcome: over[criterion] ?? OUTCOME.MEETS, evidence: 'Concrete evidence that supports this judgment.', refinement: null })) });
  assert.equal(decideConcept(meets({ [CRITERION.COMPOSITION_STRENGTH]: OUTCOME.PARTIAL })), 'SELECT');
  assert.equal(decideConcept(meets({ [CRITERION.COMPOSITION_STRENGTH]: OUTCOME.PARTIAL }), ROUTE_STRONG_CRITERIA), 'REFINE_CONCEPT');
  assert.equal(decideConcept(meets({ [CRITERION.PERCEIVED_VALUE]: OUTCOME.NOT_ASSESSED }), ROUTE_STRONG_CRITERIA), 'REFINE_CONCEPT');
  assert.equal(decideConcept(meets(), ROUTE_STRONG_CRITERIA), 'SELECT'); assert.deepEqual([...DEFAULT_STRONG_CRITERIA], [CRITERION.CONCEPT_STRENGTH, CRITERION.DISTINCTIVENESS]);
  // the selector's instruction now carries the two criteria
  const system = buildEvaluationInstruction({ frame: {}, concepts: ARCH_CONCEPTS }).system;
  assert.match(system, /- COMPOSITION_STRENGTH:/); assert.match(system, /- PERCEIVED_VALUE:/);
});

test('in the pipeline: the generic concepts are no longer produced automatically. SELECT says "to refine", the run stops BEFORE art direction and images, and the advice is kept', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'bar-run-')); const photo = join(dir, 'p.jpg'); writeFileSync(photo, 'x');
  const calls = [];
  const withBoth = ARCH_CONCEPTS.map((c, i) => ({ ...c, composition: `Une nappe de lumière rasante guide le regard vers l'emplacement vide, au bas d'un volume ouvert numéro ${i}`, value_lever: `La lumière révèle la matière et met le produit au centre de l'attention ${i}` }));
  const complete = async (instruction) => {
    const refused = instruction.system.includes('was REFUSED by Nordla');
    const role = instruction.system.includes('problem framer') ? (refused ? 'FRAME_REPAIR' : 'FRAME') : instruction.system.includes('concept selector') ? 'SELECT' : instruction.system.includes('concept director') ? 'IDEATE' : instruction.system.includes('art director') ? 'ART_DIRECT' : 'OTHER';
    calls.push({ role, system: instruction.system, user: instruction.user });
    const ok = (text) => ({ text, model: 'ARCHIVE', request_id: null, cost_eur: 0 });
    if (role === 'FRAME') return ok(read('second-frame.fields.json'));
    if (role === 'FRAME_REPAIR') { const fields = [...new Set([...instruction.system.matchAll(/field (frame\.\w+(?:\[\d+\])?):/g)].map((m) => m[1]))]; return ok(JSON.stringify({ patches: fields.map((path) => ({ path, value: `Intention commerciale neutre du test pour ${path.replace(/\W+/g, ' ')}` })) })); }
    if (role === 'IDEATE') return ok(JSON.stringify({ concepts: withBoth.map(({ concept_id, ...rest }) => rest) }));
    if (role === 'SELECT') { // the ARCHIVED judgments, re-keyed to the ids of this round (the two fields added by the test change the content hash)
      const shown = JSON.parse(instruction.user).concepts;
      return ok(JSON.stringify({ evaluations: ARCH_SELECT.evaluations.map((e, i) => ({ ...e, concept_id: shown[i].concept_id })) }));
    }
    throw Object.assign(new Error('the run must not reach this stage'), { code: 'TEST_MUST_NOT_REACH' });
  };
  const engines = { productless: true, name: {}, examine: async () => ({ status: 'REJECTED', reasons: ['test'] }) };
  const input = { product: SNAP.product, variantTitle: 'Bleu', readAt: SNAP.read_at, objective: 'Faire découvrir la batterie externe Remax FC-02 bleue aux clients qui veulent recharger avec les câbles intégrés, sans emporter de câbles séparés.', brand: BRAND, format: 'INSTAGRAM_FEED_4_5', photoPath: photo,
    photoMeta: { media_type: 'image/jpeg', width_px: null, height_px: null, origin: 'MERCHANT_UPLOAD', rights_class: 'LICENSED' } };
  const r = await runAutonomous({ input, ports: { text: complete, vision: null, state: { text: PROVIDER_STATE.TEST_DOUBLE, vision: PROVIDER_STATE.NOT_CONNECTED } }, engines, workdir: join(dir, 'w'), produce: 'SELECTED', maxRepairCalls: 4, reservedRepairs: { STAGE: 1 }, repairsPerStage: { STAGE: 2 }, maxHeadlineCalls: 1 });
  assert.deepEqual(calls.map((c) => c.role), ['FRAME', 'FRAME_REPAIR', 'IDEATE', 'SELECT'], 'no art direction, no stage, no image: the verdict stops the run');
  assert.equal(r.status, RUN_STATUS.STOPPED_NO_CONCEPT_SELECTED);
  assert.equal(r.selection.selection.outcome, 'REFINE_CONCEPT'); assert.equal(r.selection_verdict_applied, true);
  assert.equal(r.proposals.length, 0);
  assert.ok(Array.isArray(r.resume_advice) && r.resume_advice.length === 3, 'the advice of SELECT is kept for each concept');
  const all = r.resume_advice.flatMap((a) => a.advice);
  assert.ok(all.some((x) => x.criterion === 'DISTINCTIVENESS' && /local|HABB|Namur/i.test(x.refinement ?? '')), 'the advice is the selector\'s own, word for word');
  assert.ok(r.trace.some((t) => t.step === 'PRODUCE' && t.outcome === 'NO_CONCEPT_SELECTED'));
  // the work is kept and the step to resume is said, in the result and in reprise.json next to the trace
  assert.equal(r.resume.next_step.step, 'IDEATE'); assert.equal(r.resume.next_step.input.resumeAdvice.length, 3); assert.equal(r.resume.kept.concepts.length, 3);
  assert.deepEqual(JSON.parse(readFileSync(join(dir, 'w', 'reprise.json'), 'utf8')).next_step.step, 'IDEATE');
});

test('the advice is not lost: a stopped round hands it to the next IDEATE, and a concept that passes hands its refinements to its art director', async () => {
  const { evaluations } = await judged();
  const advice = resumeAdviceOf({ evaluations }, ARCH_CONCEPTS);
  assert.equal(advice.length, 3); assert.ok(advice.every((a) => a.advice.length >= 1 && a.advice.length <= 4));
  const hint = selectorAdviceHint({ evaluations }, ARCH_CONCEPTS[0].concept_id);
  assert.match(hint, /refinement advice for THIS concept/); assert.match(hint, /DISTINCTIVENESS:/);
  assert.equal(selectorAdviceHint({ evaluations }, 'cnc_unknown'), null);
});

test('a cut that removes a decision is reported BEFORE generation: the archived 172-character element is cut, the cut and what it removed are in the request report', async () => {
  const D = JSON.parse(read('decisions.json'));
  const LONG = 'Une forme rectangulaire aux coins très arrondis, posée sur le sol, baignée d’une lumière venant de la gauche, dont la surface reflète une teinte bleue douce sans brillance.'; // 172 characters (limit 140)
  const { art_direction_id, concept_id, ...fields } = D.art_direction;
  const raw = JSON.stringify({ ...fields, forbidden_decorative_noise: ['Any representation of a device'], narrative_elements: [{ ...fields.narrative_elements[0], element: LONG }, fields.narrative_elements[1]] });
  const { concept, frame } = D;
  const r = await createArtDirector({ complete: async () => ({ text: raw, model: 'ARCHIVE', request_id: null }) }).direct({ frame, concept, hints: [] });
  const cuts = lengthCutsOf(r.meta, 'art_direction');
  assert.ok(cuts.some((c) => c.field === 'art_direction.narrative_elements[0].element' && c.removed && c.removed.length > 10), 'the cut and the removed text');
  const req = buildSceneRequest({ concept: D.concept, artDirection: D.art_direction, stage: D.stage, width: 1080, height: 1350, n: 2, profile: HABB, productless: true, zone: D.zone, cuts });
  const rep = req.execution.transmission_report;
  assert.ok(rep.cuts.some((c) => c.essential && c.field === 'art_direction.narrative_elements[0].element'));
  assert.ok(rep.essential_not_transmitted.some((x) => /^CUT_BEFORE_GENERATION/.test(x.reason) && x.removed), 'listed with the essential details that do not reach the generator');
  const none = buildSceneRequest({ concept: D.concept, artDirection: D.art_direction, stage: D.stage, width: 1080, height: 1350, n: 2, profile: HABB, productless: true, zone: D.zone });
  assert.deepEqual(none.execution.transmission_report.cuts, []);
});
