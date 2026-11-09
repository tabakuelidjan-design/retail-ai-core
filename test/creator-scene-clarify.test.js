// SCENE CLARIFICATION (A/B B2): the model completes the scene of the chosen concept; the code only detects what is plainly missing or contradictory, asks again ONCE, and never writes an artistic decision.
// The answers below are TEST DOUBLES (mechanical placeholders), not artistic results. OFFLINE.
import { materializeArchiveRun } from './helpers/archive-b2-y-run.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, mkdtempSync, writeFileSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';
import { sceneClarificationViolations, sceneClarificationInstruction, frameFactsOf, runClarification } from '../src/creative-autonomy/scene-clarify.js';
import { buildProductVisibleRequest, verifyTransmission } from '../src/creative-autonomy/product-visible-request.js';
import { buildProductSheet } from '../src/creative-autonomy/product-sheet.js';
import { loadMerchantCreativeBrand, resolveBrandProfile } from '../src/creative-autonomy/brand-profile.js';

const HERE = dirname(fileURLToPath(import.meta.url)); const FXD = new URL('./fixtures/creative-autonomy/archive-b2-y/', import.meta.url); const J = (f) => JSON.parse(readFileSync(new URL(f, FXD), 'utf8'));
const concept = J('concept.json'); const art = J('art_direction.json'); const stage = J('stage.json'); const FRAME = J('frame_y.json');
const GOOD = { setting: 'A bare artisan workshop under open air: a pale plaster floor running to a soft pale back plane, no ceiling.', structure: 'A row of five slender pale ash uprights, about twice as tall as the product and evenly spaced, stands behind the product on the right of the frame, joined by two horizontal bars at mid height.', materials: 'Pale ash wood with visible grain and a smooth pale plaster floor, nothing else.', calm_area: 'The whole left side of the frame stays calm: bare plaster floor and open air, nothing standing in it.', elements: [{ zone: 'BACKGROUND', element: 'Five slender pale ash uprights rising at the back' }, { zone: 'MIDGROUND', element: 'Two horizontal ash bars crossing between the uprights' }], resolution: 'The foreground cord is dropped: it would read as a second cable next to the product\'s own, so the foreground stays bare plaster.', rationale: 'The empty loom is kept as a structure behind the product; the foreground is left bare.' };
const sceneProhibitions = ['second product', 'extra cable'];
const facts = frameFactsOf(FRAME); const productFacts = { verified_references: ['20 000 mAh', '45W', 'FC-02'] };
const reply = (o) => ({ text: typeof o === 'string' ? o : JSON.stringify(o), model: 'test-double', request_id: null, cost_eur: 0 });
const ask = (answers) => { const sent = []; const complete = async (instr) => { sent.push(instr); return reply(answers[Math.min(sent.length - 1, answers.length - 1)]); }; complete.sent = sent; return complete; };
const run = (answers, over = {}) => { const complete = ask(answers); return { complete, promise: runClarification({ complete, concept, artDirection: art, stage, frameFacts: facts, productFacts, sceneProhibitions, ...over }) }; };

test('the facts of the frame are MEASURED from its planned box', () => {
  assert.deepEqual(facts.product_box_share_of_frame, { left: 47, right: 89, top: 41, bottom: 90, height: 49, width: 42 });
  assert.equal(facts.product_body_centre_x_share, 71); assert.equal(facts.product_body_foot_y_share, 84); assert.equal(facts.free_left_share_of_width, 47);
});

test('the instruction gives the model the concept, the art direction, the frame facts and the prohibitions, and asks for what the closed vocabulary could not say', () => {
  const i = sceneClarificationInstruction({ concept, artDirection: art, stage, frameFacts: facts, productFacts, sceneProhibitions });
  for (const w of ['setting', 'structure', 'calm_area', 'elements', 'resolution', 'extra cable', 'about twice as tall']) assert.ok(i.system.includes(w), w);
  const u = JSON.parse(i.user); assert.equal(u.concept.central_idea, concept.central_idea); assert.ok(u.art_direction.narrative_elements.length > 0); assert.deepEqual(u.scene_prohibitions, sceneProhibitions); assert.equal(u.frame_facts.free_left_share_of_width, 47);
  assert.equal(u.stage.text_placement, 'LEFT_COLUMN'); assert.equal(u.contradictions_to_resolve.length, 1); assert.match(u.contradictions_to_resolve[0].element, /woven cord/); assert.equal(u.contradictions_to_resolve[0].zone, 'FOREGROUND');
  assert.deepEqual(JSON.parse(sceneClarificationInstruction({ concept, artDirection: { ...art, narrative_elements: art.narrative_elements.filter((e) => !/cord/.test(e.element)) }, stage, frameFacts: facts, productFacts, sceneProhibitions }).user).contradictions_to_resolve, [], 'nothing to resolve when no element reads as a second cable'); assert.doesNotMatch(i.system, /ash|loom|oak|woven/i, 'no case-specific or artistic content is written by the code');
});

test('a coherent answer passes: no violation', () => { assert.deepEqual(sceneClarificationViolations(GOOD, { titleZone: 'LEFT_COLUMN' }), []); });

test('what is plainly wrong is DETECTED with a message that names the fix: cable-like object, missing scale or count, calm area on the wrong side, French', () => {
  const rules = (c) => sceneClarificationViolations(c, { titleZone: 'LEFT_COLUMN' }).map((v) => v.rule);
  assert.ok(rules({ ...GOOD, elements: [...GOOD.elements, { zone: 'FOREGROUND', element: 'A short length of woven cord on the lowest beam' }] }).includes('CABLE_LIKE_OBJECT_IN_SCENE'));
  assert.ok(rules({ ...GOOD, elements: [{ zone: 'FOREGROUND', element: 'A loose thread on the beam' }] }).includes('CABLE_LIKE_OBJECT_IN_SCENE'));
  assert.ok(rules({ ...GOOD, structure: 'A row of five slender uprights stands behind the product.' }).includes('STRUCTURE_SCALE_MISSING'));
  assert.ok(rules({ ...GOOD, structure: 'Slender uprights about twice as tall as the product stand behind it.' }).includes('STRUCTURE_COUNT_MISSING'));
  assert.ok(rules({ ...GOOD, calm_area: 'The right side of the frame stays calm.' }).includes('CALM_AREA_NOT_WHERE_THE_TITLE_GOES'));
  assert.ok(rules({ ...GOOD, setting: 'Un atelier vide où la lumière entre par le toit et éclaire le sol.' }).includes('NOT_ENGLISH'));
  assert.ok(rules({ ...GOOD, setting: 'A workshop with a plaster floor and a rope hung from the beams.' }).includes('CABLE_LIKE_OBJECT_IN_SCENE'));
  assert.ok(rules({ ...GOOD, materials: 'Pale ash wood, plaster floor and a matte woven cord on a beam.' }).includes('CABLE_LIKE_OBJECT_IN_SCENE'), 'the materials may not keep the dropped cord');
  assert.deepEqual(sceneClarificationViolations({ ...GOOD, calm_area: 'The right side stays calm.' }, { titleZone: null }).map((v) => v.rule), [], 'no title zone, no side rule');
});

test('ONE ask when the answer is coherent; at most ONE repair that names exactly what was refused; the model rewrites', async () => {
  const ok = run([GOOD]); const r = await ok.promise; assert.equal(ok.complete.sent.length, 1); assert.deepEqual(r.clarification.elements.length, 2);
  const bad = { ...GOOD, elements: [{ zone: 'FOREGROUND', element: 'A short length of woven cord on the lowest beam' }] };
  const fixed = run([bad, GOOD]); const r2 = await fixed.promise;
  assert.equal(fixed.complete.sent.length, 2); assert.equal(r2.history.length, 2); assert.equal(r2.history[0].violations[0].rule, 'CABLE_LIKE_OBJECT_IN_SCENE');
  assert.match(fixed.complete.sent[1].system, /A previous answer was refused for these reasons/); assert.match(fixed.complete.sent[1].system, /elements\[0\]\.element/); assert.doesNotMatch(fixed.complete.sent[0].system, /previous answer was refused/);
});

test('two refusals stop the run with the evidence; a digit is refused by the contract and goes through the same single repair', async () => {
  const bad = { ...GOOD, calm_area: 'The right side stays calm.' };
  const e = await run([bad, bad]).promise.then(() => null, (x) => x);
  assert.equal(e?.code, 'SCENE_CLARIFICATION_REFUSED'); assert.equal(e.history.length, 2); assert.match(e.message, /calm_area CALM_AREA_NOT_WHERE_THE_TITLE_GOES/);
  const withDigit = run([{ ...GOOD, structure: 'Five uprights, about 2 times as tall as the product, spaced evenly.' }, GOOD]); const r = await withDigit.promise;
  assert.equal(withDigit.complete.sent.length, 2); assert.match(r.history[0].violations[0].message, /digit/);
});

test('the builder uses the clarification: setting, layout, calm area and the elements as ONE list; the cord and the table sentences are superseded and recorded', () => {
  const sheet = buildProductSheet({ definition: J2('product-sheets/remax-fc02.json'), snapshots: { 'shopify-remax-fc02-20261107.json': J2('shopify-remax-fc02-20261107.json') }, exam: J('examen.json') });
  const r = buildProductVisibleRequest({ concept, artDirection: art, stage, sheet, frame: FRAME, brief: { format: 'INSTAGRAM_FEED_4_5' }, profile: resolveBrandProfile(loadMerchantCreativeBrand('habb')), freeDecisionsFirst: true, clarification: GOOD }); const p = r.prompt;
  assert.match(p, /Setting: A bare artisan workshop under open air/); assert.match(p, /Layout: A row of five slender pale ash uprights, about twice as tall as the product/); assert.match(p, /Calm area: The whole left side of the frame stays calm/);
  assert.match(p, /In the background: Five slender pale ash uprights/); assert.match(p, /Materials: Pale ash wood with visible grain and a smooth pale plaster floor, nothing else/); assert.match(p, /In the middle ground: Two horizontal ash bars/); assert.doesNotMatch(p, /woven cord|matte woven/); assert.doesNotMatch(p, /Setting: a wall meeting|plinth|paper white/i);
  assert.match(p, /The product is on the right third of the frame/);
  const nt = r.not_transmitted.map((x) => x.field); for (const f of ['stage.backdrop', 'art_direction.negative_space_strategy', 'art_direction.narrative_elements[0]', 'art_direction.narrative_elements[2]', 'art_direction.material_language']) assert.ok(nt.includes(f), f);
  assert.equal(verifyTransmission(r).ok, true); assert.ok(r.transmission.some((t) => t.field === 'scene_clarification.setting' && t.kind === 'VERBATIM'));
});
const J2 = (f) => JSON.parse(readFileSync(join(HERE, 'fixtures', 'creative-autonomy', f), 'utf8'));

test('the script: --plan binds the model, scope, instruction, decisions, frame and ceiling in the id; --answer rebuilds the request OFFLINE and writes the three outputs', () => {
  const base = join(HERE, 'fixtures', 'creative-autonomy', 'archive-b2-y'); const dir = mkdtempSync(join(tmpdir(), 'clarify-'));
  const png = join(dir, 'frame.png'); writeFileSync(png, Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3]));
  const env = { ...process.env }; for (const k of Object.keys(env)) if (/^(ALIBABA_|NORDLA_)/.test(k)) delete env[k]; delete env.NODE_OPTIONS;
  const common = (out, extra) => ['scripts/creative-autonomy-clarify.mjs', ...extra, '--run', materializeArchiveRun(base, dir), '--frame', png, '--frame-meta', join(base, 'frame_y.json'), '--examen', join(base, 'examen.json'), '--product', 'remax-fc02', '--out', out];
  const sp = (args, e = env) => spawnSync(process.execPath, args, { cwd: join(HERE, '..'), env: e, encoding: 'utf8', timeout: 120_000 });
  const p1 = JSON.parse(sp(common(join(dir, 'p1'), ['--plan'])).stdout); const p2 = JSON.parse(sp(common(join(dir, 'p2'), ['--plan', '--max-spend-eur', '0.10'])).stdout);
  const p3 = JSON.parse(sp(common(join(dir, 'p3'), ['--plan']), { ...env, ALIBABA_QWEN_TEXT_MODEL: 'qwen3.8-max', NORDLA_ALIBABA_SCOPE: 'GLOBAL' }).stdout);
  assert.match(p1.plan_id, /^cl-[0-9a-f]{16}$/); assert.notEqual(p1.plan_id, p2.plan_id, 'the ceiling is in the plan'); assert.notEqual(p1.plan_id, p3.plan_id, 'the model and scope are in the plan');
  assert.equal(p1.model, 'qwen3-vl-plus'); assert.equal(p3.model, 'qwen3.8-max'); assert.equal(p1.money.CEILING_application_eur, 0.2); assert.equal(p2.money.CEILING_application_eur, 0.1); assert.ok(p3.money.ESTIMATE_expected_eur_one_call > p1.money.ESTIMATE_expected_eur_one_call);
  const ans = join(dir, 'answer.json'); writeFileSync(ans, JSON.stringify(GOOD));
  const r = sp(common(join(dir, 'a'), ['--answer', ans])); assert.equal(r.status, 0, r.stderr.slice(0, 400)); const out = JSON.parse(r.stdout);
  assert.equal(out.status, 'CLARIFIED'); assert.equal(out.proof.ok, true); for (const f of ['clarification.json', 'b_request.json', 'prepared.json']) assert.ok(existsSync(join(dir, 'a', f)), f);
  const prepared = JSON.parse(readFileSync(join(dir, 'a', 'prepared.json'), 'utf8')); const req = JSON.parse(readFileSync(join(dir, 'a', 'b_request.json'), 'utf8')); assert.equal(prepared.final_prompt_sha256, req.prompt_sha256);
  const refused = sp(common(join(dir, 'x'), ['--execute'])); assert.equal(refused.status, 2); assert.match(refused.stderr, /OWNER_AUTHORISATION_DOES_NOT_NAME_THIS_PLAN/);
});
