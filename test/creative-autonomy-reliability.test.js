// Reliability after the first real trial (trial-61e7eeb84a2de902, 2026-11-01): 5 real answers, then STAGE refused with BRAIN_TEXT_INVALID on stage.rationale
// (over the 300-character limit: the recorded text is 351 characters as the validator counts them; "361" was the figure first reported, never measured on
// the file), and the real ART_DIRECT answer contained leaves and foliage, which HABB forbids.
// The contract is NOT weakened: the limit stays 300. The prompt now asks for 180-220 characters, HABB's rules bind ART_DIRECT, and a bounded, AUTHORISED repair
// (one more call of the same stage, with the exact violation) can recover a well-formed answer that broke one rule. Without that authorisation: no extra call.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync, readFileSync, existsSync, readdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { runAutonomous, RUN_STATUS, REPAIRABLE } from '../src/creative-autonomy/run.js';
import { repairRequest } from '../src/creative-autonomy/art-violations.js';
import { conceptAnchorWords } from '../src/creative-brain/art-direction.js';
import { normalizeStage as __normalizeStage, buildStageInstruction, STAGE_SPEC, assertArtDirectionBrandRules as __assertArtDirectionBrandRules, hasForbidden as __hasForbidden, createStageDirector } from '../src/creative-autonomy/stage-contract.js';

import { normalizeConceptSet } from '../src/creative-brain/concept.js';
import { BRAIN_ERROR } from '../src/creative-brain/validation.js';
import { frameAnswer, CONCEPTS, artDirectionAnswer, evaluationsAnswer } from './creative-brain-world.js';

// A nine-word headline (customer copy: the one STAGE text that is NEVER cut back for the model, so it stays a real contract violation). Since attempt 6 a too-long RATIONALE is cut back locally, see creative-length-fit.test.js.
const H9 = 'Le noir qui répond avant que vous ne demandiez';
// SYNTHETIC (labelled): a rationale of exactly 361 characters, a boundary case well over the limit. It is NOT the real text and NOT its length (the real
// recorded rationale is 351 characters); the REAL text is tested below, read-only, when its file is provided.
const R361 = 'Un décor sombre et calme où la lumière rasante dessine la gourde comme un objet de quartier que l’on croise sans le chercher, avec un socle mat qui la pose au niveau du regard, une lame de lumière froide qui découpe sa silhouette, un fond profond qui laisse respirer le titre à droite et une matière brute qui rappelle la ville, pour que l’envie de la découvrir naisse sur place.'.padEnd(361, '.').slice(0, 361);
const snap = JSON.parse(readFileSync(new URL('./fixtures/creative-autonomy/shopify-gourde-tyeso.json', import.meta.url), 'utf8'));
const [CONCEPT] = normalizeConceptSet(CONCEPTS);
const baseStage = (c, over = {}) => ({ backdrop: 'SEAMLESS_SWEEP', backdrop_tone: 'CHARCOAL', floor_finish: 'SATIN', key_light: { kind: 'STRIP', side: 'LEFT', intensity: 'MEDIUM', temperature: 'NEUTRAL', purpose: 'double' }, accent_lights: [], camera: { height: 'PRODUCT_CENTER', framing: 'MEDIUM', product_position: 'LEFT_THIRD' }, props: [{ shape: 'BLOCK', material: 'CONCRETE', placement: 'BESIDE_RIGHT', scale: 'LOW', reason: c.visual_metaphor }], headline: 'Le noir, sans détour', text_placement: 'RIGHT_COLUMN', show_price: 'YES', rationale: 'double', ...over });

/** TEST_DOUBLE language port with per-call scripted deviations. */
function port({ stage = () => ({}), art = () => ({}), fail = () => null, ideate = () => null } = {}) {
  const calls = [];
  const complete = async ({ system, user }) => {
    const kind = system.includes('problem framer') ? 'FRAME' : system.includes('concept director') ? 'IDEATE' : system.includes('concept selector') ? 'SELECT' : system.includes('art director') ? 'ART_DIRECT' : 'STAGE';
    calls.push({ kind, system, user });
    const n = calls.filter((c) => c.kind === kind).length;
    const f = fail(kind, n); if (f) throw f;
    let body;
    if (kind === 'FRAME') body = frameAnswer();
    else if (kind === 'IDEATE') body = ideate(n) ?? { concepts: CONCEPTS };
    else if (kind === 'SELECT') body = evaluationsAnswer(normalizeConceptSet(CONCEPTS), []);
    else if (kind === 'ART_DIRECT') { const c = JSON.parse(user).concept; body = artDirectionAnswer({ narrative_elements: [{ element: 'one element of the set', reason: c.visual_metaphor, zone: 'BACKGROUND' }, { element: 'a second element', reason: c.story, zone: 'FOREGROUND' }], ...art(c, n) }); }
    else { const c = JSON.parse(user).concept; body = baseStage(c, stage(c, n)); }
    return { text: JSON.stringify(body), model: 'TEST_DOUBLE', request_id: `td-${calls.length}`, cost_eur: 0 };
  };
  return { complete, calls };
}
const run = (p, maxRepairCalls = 0, extra = {}) => runAutonomous({ mode: 'IDEATION_ONLY', maxRepairCalls, ...extra, input: { product: snap.product, variantTitle: 'Noir', readAt: snap.read_at, objective: 'Donner envie aux habitants de Namur de découvrir la gourde TYESO noire chez HABB', brand: HABB_BRAND, format: 'INSTAGRAM_FEED_4_5', photoPath: null }, ports: { text: p.complete, visionFor: null, state: { text: 'TEST_DOUBLE', vision: 'NOT_CONNECTED' } }, engines: {}, workdir: mkdtempSync(join(tmpdir(), 'rel-')) });

// ---------------- 1. rationale: target in the prompt, hard limit unchanged
test('STAGE prompt asks for ONE concise rationale of 180 to 220 characters; the contract limit stays 300', () => {
  const { system } = buildStageInstruction({ frame: {}, concept: CONCEPT, artDirection: {}, facts: {} });
  assert.match(system, /rationale: ONE concise sentence of about 180 to 220 characters \(the limit is 300; a longer text is cut back to its last whole clause/);
  assert.equal(STAGE_SPEC.fields.rationale.max, 300);
});

test('a 361-character rationale is refused with BRAIN_TEXT_INVALID on stage.rationale (synthetic boundary case); 300 passes, 301 does not', () => {
  assert.equal(R361.length, 361);
  assert.throws(() => normalizeStage(baseStage(CONCEPT, { rationale: R361 }), { concept: CONCEPT, personalisation_offered: false }), (e) => e.code === BRAIN_ERROR.TEXT_INVALID && e.field === 'stage.rationale');
  assert.ok(normalizeStage(baseStage(CONCEPT, { rationale: 'x'.repeat(300) }), { concept: CONCEPT, personalisation_offered: false }));
  assert.throws(() => normalizeStage(baseStage(CONCEPT, { rationale: 'x'.repeat(301) }), { concept: CONCEPT, personalisation_offered: false }), /TEXT_INVALID|rationale/);
});

// the REAL answers of trial-61e7eeb84a2de902 stay PRIVATE: they are never copied into the repository. The two tests below read them, read-only, from the folder
// named by NORDLA_REAL_TRIAL_CALLS (for example the replay's copy: <diag>\\brain-calls-copy). Without it they are skipped.
const REAL = process.env.NORDLA_REAL_TRIAL_CALLS || '';
const realFile = (re) => (REAL && existsSync(REAL) ? readdirSync(REAL).find((f) => re.test(f)) : null);
const SKIP_REAL = 'set NORDLA_REAL_TRIAL_CALLS to a COPY of the real brain-calls folder (outside the repository)';
/**
 * The PRODUCTION path of a STAGE answer: createStageDirector -> askAndNormalize (near-miss normalisation of the closed contract, e.g. an empty optional
 * field removed) -> normalizeStage. The port is a replay that returns the recorded text unchanged: no network, one call, nothing rewritten.
 */
async function stageThroughTheBrain(recordedText, { concept, artDirection = {}, frame = {}, facts = {} }) {
  const calls = [];
  const complete = async (instruction) => { calls.push(instruction); return { text: recordedText, model: 'REPLAY_OF_RECORDED_ANSWER', request_id: null }; };
  try { const { stage } = await createStageDirector({ complete }).stage({ frame, concept, artDirection, facts }); return { stage, error: null, calls }; } catch (error) { return { stage: null, error, calls }; }
}
const validatorLength = (t) => t.normalize('NFC').trim().replace(/ {2,}/g, ' ').length; // exactly how oneLine() measures

test('REAL trial answer: the recorded STAGE response, through the Brain\'s own path, is refused on stage.rationale (over the contract limit)', { skip: !realFile(/^\d+-STAGE-.*\.response\.txt$/) && SKIP_REAL }, async () => {
  const recordedText = readFileSync(join(REAL, realFile(/^\d+-STAGE-.*\.response\.txt$/)), 'utf8'); // read-only, passed on byte for byte
  const req = JSON.parse(readFileSync(join(REAL, realFile(/^\d+-STAGE-.*\.request\.json$/)), 'utf8'));
  const user = JSON.parse(req.user);
  const max = STAGE_SPEC.fields.rationale.max;
  const measured = validatorLength(JSON.parse(recordedText).rationale);
  assert.ok(measured > max, `the real rationale (${measured} characters) is over the ${max}-character limit`);
  const { error, calls } = await stageThroughTheBrain(recordedText, { concept: user.concept, artDirection: user.art_direction, frame: user.problem_frame, facts: user.verified_facts ?? {} });
  assert.equal(calls.length, 1, 'one replayed answer, no protocol re-ask');
  assert.ok(error, 'the recorded answer is refused');
  assert.equal(error.code, BRAIN_ERROR.TEXT_INVALID);
  assert.equal(error.field, 'stage.rationale');
  assert.deepEqual({ length: error.detail?.length, limit: error.detail?.limit }, { length: measured, limit: max });
});

test('local fixture (synthetic): an EMPTY optional props[].word is removed by the Brain\'s path, as in production; normalizeStage alone would refuse it', async () => {
  const [concept] = normalizeConceptSet(CONCEPTS);
  const withEmptyWord = (rationale) => JSON.stringify(baseStage(concept, { rationale, props: [{ shape: 'BLOCK', material: 'CONCRETE', placement: 'BESIDE_RIGHT', scale: 'LOW', reason: concept.visual_metaphor, word: '' }] }));
  const long = `${'é'.repeat(10)}${'x'.repeat(341)}`; // 351 characters, like the recorded one; not its text
  // the shortcut the earlier test took: the empty optional field fails first
  assert.throws(() => normalizeStage(JSON.parse(withEmptyWord(long)), { concept, personalisation_offered: false }), (e) => e.code === BRAIN_ERROR.TEXT_INVALID && e.field === 'stage.props[0].word');
  // the production path: the empty optional field is normalised away, the real violation is reported
  const refused = await stageThroughTheBrain(withEmptyWord(long), { concept });
  assert.equal(refused.error?.code, BRAIN_ERROR.TEXT_INVALID);
  assert.equal(refused.error?.field, 'stage.rationale');
  assert.deepEqual({ length: refused.error.detail.length, limit: refused.error.detail.limit }, { length: 351, limit: STAGE_SPEC.fields.rationale.max });
  // and with a rationale within the limit the same answer is ACCEPTED, the empty optional word removed (not invented, not kept empty)
  const accepted = await stageThroughTheBrain(withEmptyWord('Un socle mat pour poser la gourde au niveau du regard.'), { concept });
  assert.equal(accepted.error, null, String(accepted.error));
  assert.equal('word' in accepted.stage.props[0], false);
  // a NON-empty word that breaks the contract is still refused (normalisation removes only EMPTY optional fields)
  const badWord = await stageThroughTheBrain(JSON.stringify(baseStage(concept, { props: [{ shape: 'BLOCK', material: 'CONCRETE', placement: 'BESIDE_RIGHT', scale: 'LOW', reason: concept.visual_metaphor, word: 'MOTBEAUCOUPTROPLONG' }] })), { concept });
  assert.equal(badWord.error?.code, BRAIN_ERROR.TEXT_INVALID);
  assert.equal(badWord.error?.field, 'stage.props[0].word');
});

test('REAL trial answer: the recorded ART_DIRECT response is refused by HABB\'s rules (leaves / foliage)', { skip: !realFile(/^\d+-ART_DIRECT-.*\.response\.txt$/) && SKIP_REAL }, () => {
  const raw = JSON.parse(readFileSync(join(REAL, realFile(/^\d+-ART_DIRECT-.*\.response\.txt$/)), 'utf8'));
  assert.throws(() => assertArtDirectionHabbRules(raw), (e) => e.code === BRAIN_ERROR.FORBIDDEN_CONTENT && /leaves|leaf|foliage|feuill/.test(e.message));
});
test('privacy: no recorded model answer and no brain-calls folder is inside the repository', () => {
  const root = fileURLToPath(new URL('..', import.meta.url));
  const found = [];
  const PRIVATE_DIRS = /^(brain-calls|brain-calls-copy|real-trial-.*|nordla-essais|nordla-diagnostics|\.nordla)$/;
  const PRIVATE_FILES = /(\.response\.txt|\.calls\.jsonl|^RAPPORT\.md|^REPLAY\.md|^replay\.json|^propositions\.json|^trace\.json|^trial-[0-9a-f]{16}\.(lock|plan\.json|result\.json))$/;
  const walk = (d) => { for (const e of readdirSync(d, { withFileTypes: true })) { if (['node_modules', '.git'].includes(e.name)) continue; const p = join(d, e.name); if (e.isDirectory()) { if (PRIVATE_DIRS.test(e.name)) found.push(p); else walk(p); } else if (PRIVATE_FILES.test(e.name) || (e.name.endsWith('.request.json') && /\d+-(FRAME|IDEATE|SELECT|ART_DIRECT|STAGE)/.test(e.name))) found.push(p); } };
  walk(root);
  assert.deepEqual(found, []);
});

// ---------------- 2. bounded, authorised repair
test('no repair authorised (default): a nine-word headline (customer copy, never cut for the model) stops the run at STAGE, with no extra call', async () => {
  const p = port({ stage: (c, n) => (n === 1 ? { headline: H9 } : {}) });
  const r = await run(p, 0);
  assert.equal(r.status, RUN_STATUS.STOPPED_ERROR);
  assert.equal(r.error.code, BRAIN_ERROR.RULE_VIOLATION);
  assert.equal(p.calls.filter((c) => c.kind === 'STAGE').length, 1);
  assert.deepEqual(r.repairs, { used: 0, allowed: 0 });
});

test('one repair authorised: STAGE is asked ONCE more with the exact violation, the run completes, the refused answer stays in the trace', async () => {
  const p = port({ stage: (c, n) => (n === 1 ? { headline: H9 } : {}) });
  const r = await run(p, 1);
  assert.equal(r.status, RUN_STATUS.IDEATION_ONLY_NOT_A_VISUAL, JSON.stringify(r.error ?? null));
  const steps = r.trace.map((t) => `${t.step}:${t.outcome}`);
  assert.ok(steps.includes('STAGE:ERROR') && steps.includes('STAGE_REPAIR:STAGED'));
  const failed = r.trace.find((t) => t.step === 'STAGE' && t.outcome === 'ERROR');
  assert.equal(failed.detail.code, BRAIN_ERROR.RULE_VIOLATION);
  const repairCall = p.calls.filter((c) => c.kind === 'STAGE')[1];
  assert.match(repairCall.system, /REFUSED by Nordla's contract: BRAIN_RULE_VIOLATION at stage\.headline/);
  assert.deepEqual(r.repairs, { used: 1, allowed: 1 });
  assert.equal(p.calls.length, 10, '9 planned calls + 1 authorised repair');
});

test('the repair budget is for the whole run: a second violation stops the run (no unbounded retry)', async () => {
  const p = port({ stage: (c, n) => (n === 1 || n === 3 ? { headline: H9 } : {}) });
  const r = await run(p, 1);
  assert.equal(r.status, RUN_STATUS.STOPPED_ERROR);
  assert.deepEqual(r.repairs, { used: 1, allowed: 1 });
});

test('a repair that fails again stops the run (never two repairs for one stage call)', async () => {
  const p = port({ stage: (c, n) => (n <= 2 ? { headline: H9 } : {}) });
  const r = await run(p, 5);
  assert.equal(r.status, RUN_STATUS.STOPPED_ERROR);
  assert.equal(p.calls.filter((c) => c.kind === 'STAGE').length, 2);
});

test('a provider failure is never "repaired" (no retry policy): only contract violations are repairable', async () => {
  const portFailure = Object.assign(new Error('HTTP 500'), { code: 'HTTP_500' });
  const p = port({ fail: (kind, n) => (kind === 'STAGE' && n === 1 ? portFailure : null) });
  const r = await run(p, 3);
  assert.equal(r.status, RUN_STATUS.STOPPED_ERROR);
  assert.equal(r.error.code, BRAIN_ERROR.PORT_FAILED);
  assert.equal(p.calls.filter((c) => c.kind === 'STAGE').length, 1);
  assert.equal(REPAIRABLE.has(BRAIN_ERROR.PORT_FAILED), false);
  assert.equal(REPAIRABLE.has(BRAIN_ERROR.MALFORMED), false, 'malformed JSON keeps its own single protocol repair inside the port');
});

// ---------------- 3. HABB's forbidden visual elements from ART_DIRECT on
test('ART_DIRECT receives HABB\'s hard rules from its FIRST call', async () => {
  const p = port();
  await run(p, 0);
  const firstArt = p.calls.find((c) => c.kind === 'ART_DIRECT');
  assert.ok(firstArt.system.includes(HABB_ART_DIRECTION_HINT));
});

test('foliage in the art direction is refused (no repair authorised: the run stops before STAGE)', async () => {
  const p = port({ art: () => ({ material_language: 'Matte stone, soft foliage shadows and brushed metal.' }) });
  const r = await run(p, 0);
  assert.equal(r.status, RUN_STATUS.STOPPED_ERROR);
  assert.equal(r.error.code, BRAIN_ERROR.FORBIDDEN_CONTENT);
  assert.match(r.error.message, /art_direction\.material_language.*foliage/);
  assert.equal(p.calls.filter((c) => c.kind === 'STAGE').length, 0);
});

test('foliage with one authorised repair: ART_DIRECT is asked again with the exact violation and the run completes', async () => {
  const p = port({ art: (c, n) => (n === 1 ? { narrative_elements: [{ element: 'dry leaves on the stone', reason: c.visual_metaphor, zone: 'FOREGROUND' }] } : { narrative_elements: [{ element: 'bare stone steps', reason: c.visual_metaphor, zone: 'FOREGROUND' }] }) });
  const r = await run(p, 1);
  assert.equal(r.status, RUN_STATUS.IDEATION_ONLY_NOT_A_VISUAL, JSON.stringify(r.error ?? null));
  assert.match(p.calls.filter((c) => c.kind === 'ART_DIRECT')[1].system, /HABB forbids: leaves/);
});

test('HABB rules: naming them in forbidden_decorative_noise is allowed; the verb "leaves" and "feuille de papier" are not foliage', () => {
  const ok = { atmosphere: 'calm', material_language: 'une feuille de papier blanc, acier brossé', lighting_intent: 'the light leaves the frame on the right', rationale: 'r', narrative_elements: [{ element: 'a step', reason: 'it leaves room for the product' }], permitted_secondary_elements: [], forbidden_decorative_noise: ['leaves', 'foliage', 'beige', 'gold'] };
  assert.doesNotThrow(() => assertArtDirectionHabbRules(ok));
  for (const bad of ['green leaves on the table', 'des feuilles mortes', 'soft foliage', 'a golden glow', 'beige linen', 'botanical shadows']) assert.ok(hasForbidden(bad), bad);
  assert.throws(() => assertArtDirectionHabbRules({ ...ok, permitted_secondary_elements: ['eucalyptus sprig'] }), /permitted_secondary_elements\[0\].*eucalyptus/);
});

// ---------------- 4. offline replay of recorded answers: read-only on the trial folder, lock untouched, no network
test('replay: the recorded answers are judged against the current contracts offline; the trial folder and its lock are untouched', { timeout: 60_000 }, async () => {
  const { spawnSync } = await import('node:child_process');
  // a trial folder shaped like the real one: FRAME, IDEATE, SELECT, ART_DIRECT (with foliage, accepted at the time), STAGE (rationale over the limit: the synthetic 361-character text)
  const trial = mkdtempSync(join(tmpdir(), 'trial-copy-'));
  const p = port({ stage: (c, n) => (n === 1 ? { headline: H9 } : {}) });
  await runAutonomous({ mode: 'IDEATION_ONLY', input: { product: snap.product, variantTitle: 'Noir', readAt: snap.read_at, objective: 'o', brand: HABB_BRAND, format: 'INSTAGRAM_FEED_4_5', photoPath: null }, ports: { text: p.complete, visionFor: null, state: { text: 'TEST_DOUBLE', vision: 'NOT_CONNECTED' } }, engines: {}, workdir: join(trial, 'gourde-noire') });
  const calls = join(trial, 'gourde-noire', 'brain-calls');
  const artFile = readdirSync(calls).find((f) => /-ART_DIRECT-.*\.response\.txt$/.test(f));
  const art = JSON.parse(readFileSync(join(calls, artFile), 'utf8')); art.material_language = 'Wet stone, soft foliage and brushed steel.';
  writeFileSync(join(calls, artFile), JSON.stringify(art));
  writeFileSync(join(trial, 'trial-test.lock'), '{"started_at":"x"}');
  writeFileSync(join(trial, 'trial-test.calls.jsonl'), '{"event":"SUCCEEDED"}\n');
  assert.equal(readdirSync(calls).filter((f) => f.endsWith('.response.txt')).length, 5);

  const diag = join(mkdtempSync(join(tmpdir(), 'diag-')), 'replay');
  const script = fileURLToPath(new URL('../scripts/creative-autonomy-replay.mjs', import.meta.url));
  const res = spawnSync(process.execPath, [script, '--trial', trial, '--product', 'gourde-noire', '--diag', diag]);
  assert.equal(res.status, 0, res.stderr.toString());
  const report = JSON.parse(readFileSync(join(diag, 'replay.json'), 'utf8'));
  assert.equal(report.network_calls, 0); assert.equal(report.trial_dir_read_only.read_only_respected, true);
  assert.deepEqual(report.trial_dir_read_only.locks_found, ['trial-test.lock']);
  assert.ok(existsSync(join(trial, 'trial-test.lock')));
  const by = Object.fromEntries(report.results.map((r) => [r.stage, r]));
  assert.equal(by.FRAME.current_contract, 'ACCEPTED'); assert.equal(by.IDEATE.current_contract, 'ACCEPTED'); assert.equal(by.SELECT.current_contract, 'ACCEPTED');
  assert.equal(by.ART_DIRECT.current_contract, 'REFUSED'); assert.equal(by.ART_DIRECT.refusal.code, BRAIN_ERROR.FORBIDDEN_CONTENT);
  assert.equal(by.STAGE.current_contract, 'REFUSED'); assert.equal(by.STAGE.refusal.field, 'stage.headline');
  assert.match(readFileSync(join(diag, 'REPLAY.md'), 'utf8'), /intact : \*\*oui\*\*/);
  assert.ok(!res.stdout.toString().includes(H9.slice(0, 20)) && !res.stdout.toString().includes('foliage'), 'the console shows statuses, never the model\'s text');
  // refused: a diagnostic folder inside the trial folder
  assert.notEqual(spawnSync(process.execPath, [script, '--trial', trial, '--product', 'gourde-noire', '--diag', join(trial, 'diag')]).status, 0);
});

test('replay: an authorised repair answer (STAGE_REPAIR) is judged by its stage\'s contract', { timeout: 60_000 }, async () => {
  const { spawnSync } = await import('node:child_process');
  const trial = mkdtempSync(join(tmpdir(), 'trial-rep-'));
  const p = port({ stage: (c, n) => (n === 1 ? { headline: H9 } : {}) });
  await runAutonomous({ mode: 'IDEATION_ONLY', maxRepairCalls: 1, input: { product: snap.product, variantTitle: 'Noir', readAt: snap.read_at, objective: 'o', brand: HABB_BRAND, format: 'INSTAGRAM_FEED_4_5', photoPath: null }, ports: { text: p.complete, visionFor: null, state: { text: 'TEST_DOUBLE', vision: 'NOT_CONNECTED' } }, engines: {}, workdir: join(trial, 'gourde-noire') });
  const diag = join(mkdtempSync(join(tmpdir(), 'diag-')), 'r');
  const res = spawnSync(process.execPath, [fileURLToPath(new URL('../scripts/creative-autonomy-replay.mjs', import.meta.url)), '--trial', trial, '--product', 'gourde-noire', '--diag', diag]);
  assert.equal(res.status, 0, res.stderr.toString());
  const rows = JSON.parse(readFileSync(join(diag, 'replay.json'), 'utf8')).results;
  const repair = rows.find((r) => r.repair);
  assert.equal(repair.stage, 'STAGE'); assert.equal(repair.current_contract, 'ACCEPTED');
  assert.equal(rows.filter((r) => r.stage === 'STAGE' && r.current_contract === 'REFUSED').length, 1);
});

// ---------------- hard limits on the REAL lane objects (Qwen port, SpendGuard), with a fetch double: no network
import { connectProviders } from '../src/creative-autonomy/providers.js';
import { SpendGuard } from '../src/marketing-creative/alibaba/budget.js';
import { loadMerchantCreativeBrand as __loadBrand, resolveBrandProfile as __resolveProfile, artDirectionHintFor as __hintFor } from '../src/creative-autonomy/brand-profile.js';
const HABB_BRAND = __loadBrand('habb'); // HABB is tenant configuration (config/merchants/habb/creative-brand.json)
const HABB = __resolveProfile(HABB_BRAND);
const normalizeStage = (raw, ctx) => __normalizeStage(raw, { profile: HABB, ...ctx }); // HABB's stage rules = its tenant profile
const assertArtDirectionHabbRules = (x) => __assertArtDirectionBrandRules(x, HABB);
const hasForbidden = (s) => __hasForbidden(s, HABB.forbidden_decor); // HABB's rules = its tenant profile
const HABB_ART_DIRECTION_HINT = __hintFor(HABB);
const LANE_ENV = { ALIBABA_MODEL_STUDIO_API_KEY: 'sk-test-limits-00000000', ALIBABA_MODEL_STUDIO_WORKSPACE_ID: 'ws-test-limits', ALIBABA_QWEN_TEXT_MODEL: 'qwen3-vl-plus', NORDLA_ALIBABA_SCOPE: 'EU' };
function laneFetch({ stageHeadline = () => 'Le noir, sans détour' } = {}) {
  const sent = [];
  const fetchImpl = async (url, init) => {
    const body = JSON.parse(init.body); const system = body.messages[0].content; const user = body.messages[1].content;
    const kind = system.includes('problem framer') ? 'FRAME' : system.includes('concept director') ? 'IDEATE' : system.includes('concept selector') ? 'SELECT' : system.includes('art director') ? 'ART_DIRECT' : 'STAGE';
    sent.push(kind); const n = sent.filter((k) => k === kind).length;
    let a;
    if (kind === 'FRAME') a = frameAnswer(); else if (kind === 'IDEATE') a = { concepts: CONCEPTS }; else if (kind === 'SELECT') a = evaluationsAnswer(normalizeConceptSet(CONCEPTS), []);
    else if (kind === 'ART_DIRECT') { const c = JSON.parse(user).concept; a = artDirectionAnswer({ narrative_elements: [{ element: 'one element of the set', reason: c.visual_metaphor, zone: 'BACKGROUND' }, { element: 'a second element', reason: c.story, zone: 'FOREGROUND' }] }); }
    else { const c = JSON.parse(user).concept; a = baseStage(c, { headline: stageHeadline(n) }); }
    return new Response(JSON.stringify({ id: `r${sent.length}`, model: body.model, choices: [{ message: { content: JSON.stringify(a) } }], usage: { prompt_tokens: 3000, completion_tokens: 800 } }), { status: 200 });
  };
  return { fetchImpl, sent };
}
const runLane = (ports, maxRepairCalls) => runAutonomous({ mode: 'IDEATION_ONLY', maxRepairCalls, input: { product: snap.product, variantTitle: 'Noir', readAt: snap.read_at, objective: 'o', brand: HABB_BRAND, format: 'INSTAGRAM_FEED_4_5', photoPath: null }, ports: { ...ports, visionFor: null }, engines: {}, workdir: mkdtempSync(join(tmpdir(), 'lane-')) });

test('call cap: the Qwen port refuses the call past its cap BEFORE sending it; an invalid answer cannot loop', async () => {
  const f = laneFetch({ stageHeadline: () => H9 }); // every STAGE answer is invalid
  const ports = connectProviders({ env: LANE_ENV, trialAuthorized: true, fetchImpl: f.fetchImpl, maxTextCalls: 6 });
  const r = await runLane(ports, 2);
  assert.equal(r.status, RUN_STATUS.STOPPED_ERROR);
  assert.ok(f.sent.length <= 6, `sent ${f.sent.length}`);
  assert.equal(f.sent.filter((k) => k === 'STAGE').length, 2, 'one STAGE + exactly one repair, then stop');
});

test('two-repair limit for the whole run: three invalid answers end the run after exactly 2 repairs', async () => {
  const f = laneFetch({ stageHeadline: (n) => ([1, 3, 5].includes(n) ? H9 : 'Le noir, sans détour') }); // concept 1: bad, repaired; concept 2: bad, repaired; concept 3: bad, no repair left
  const ports = connectProviders({ env: LANE_ENV, trialAuthorized: true, fetchImpl: f.fetchImpl, maxTextCalls: 14 });
  const r = await runLane(ports, 2);
  assert.deepEqual(r.repairs, { used: 2, allowed: 2 });
  assert.equal(r.status, RUN_STATUS.STOPPED_ERROR);
  assert.equal(f.sent.filter((k) => k === 'STAGE').length, 5, '3 STAGE calls + 2 repairs, none more');
});

test('budget: when the next call\'s worst case would cross the ceiling, it is refused before being sent', async () => {
  const f = laneFetch();
  const budget = new SpendGuard({ maxSpendEur: 0.03, maxImages: 0, maxVideoSeconds: 0 });
  const ports = connectProviders({ env: LANE_ENV, trialAuthorized: true, fetchImpl: f.fetchImpl, maxTextCalls: 14, budget });
  const r = await runLane(ports, 2);
  assert.equal(r.status, RUN_STATUS.STOPPED_ERROR);
  const snapBudget = budget.snapshot();
  assert.ok(snapBudget.settled_eur + snapBudget.reserved_eur <= 0.03 + 1e-9, JSON.stringify(snapBudget));
  assert.ok(f.sent.length < 9, `only ${f.sent.length} calls fitted under the ceiling`);
});

test('no authorisation, no call: a configured key without the trial authorisation sends nothing', async () => {
  const f = laneFetch();
  const ports = connectProviders({ env: LANE_ENV, fetchImpl: f.fetchImpl });
  const r = await runLane(ports, 2);
  assert.equal(r.status, RUN_STATUS.STOPPED_PROVIDER_NOT_CONNECTED);
  assert.equal(f.sent.length, 0);
});

// ---- A SECOND repair for the STAGE, only when the authorised plan says so (real run 2026-11-05: the single repair fixed the plinth but wrote the prop's reason in the wrong language)
const PLINTH_FIRST = (c, n, reason2) => (n === 1 ? { props: [{ shape: 'CYLINDER', material: 'CONCRETE', placement: 'BENEATH', scale: 'LOW', reason: c.visual_metaphor }] } // a CYLINDER beneath: refused by the plinth rule, NOT corrected by Nordla (only a BLOCK is)
  : n === 2 ? { props: [{ shape: 'PLINTH', material: 'CONCRETE', placement: 'BENEATH', scale: 'LOW', reason: 'A low concrete plinth grounds the product physically and visually' }] }
  : { props: [{ shape: 'PLINTH', material: 'CONCRETE', placement: 'BENEATH', scale: 'LOW', reason: reason2(c) }] });
const TWO = { repairsPerStage: { STAGE: 2 }, reservedRepairs: { STAGE: 2 } };

test('DEFAULT (one repair per stage): the repair that fixes the plinth but writes an English reason stops the run, as before', async () => {
  const p = port({ stage: (c, n) => PLINTH_FIRST(c, n, (x) => x.visual_metaphor) });
  const r = await run(p, 2, { reservedRepairs: { STAGE: 1 } });
  assert.equal(r.status, RUN_STATUS.STOPPED_ERROR); assert.equal(r.error.code, BRAIN_ERROR.RULE_VIOLATION);
  assert.equal(p.calls.filter((c) => c.kind === 'STAGE').length, 2, 'one stage call + ONE repair');
});

test('SECOND STAGE REPAIR (plan allows 2): the first repair breaks the reason rule, the second is told exactly that and the run completes', async () => {
  const p = port({ stage: (c, n) => PLINTH_FIRST(c, n, (x) => x.visual_metaphor) });
  const r = await run(p, 2, TWO);
  assert.equal(r.status, RUN_STATUS.IDEATION_ONLY_NOT_A_VISUAL, JSON.stringify(r.error ?? null));
  assert.deepEqual(r.repairs.used, 2); assert.equal(p.calls.filter((c) => c.kind === 'STAGE').length, 5, 'the first concept: 1 stage call + 2 repairs; the two other concepts: 1 call each');
  const second = p.calls.filter((c) => c.kind === 'STAGE')[2];
  assert.match(second.system, /stage\.props\[0\]\.reason/, 'the second repair names the field the first repair broke');
  assert.match(second.system, /SAME language as the concept and include at least one of these words/);
  assert.equal(r.trace.filter((t) => t.step === 'STAGE_REPAIR').length, 2);
});

test('SECOND STAGE REPAIR: never a third call for the stage, and the shared pool still bounds everything', async () => {
  const p = port({ stage: (c, n) => (n <= 3 ? { headline: H9 } : {}) });
  const r = await run(p, 3, TWO);
  assert.equal(r.status, RUN_STATUS.STOPPED_ERROR);
  assert.equal(p.calls.filter((c) => c.kind === 'STAGE').length, 3, 'one stage call + at most TWO repairs');
  const tight = port({ stage: (c, n) => (n <= 3 ? { headline: H9 } : {}) });
  const r1 = await run(tight, 1, { repairsPerStage: { STAGE: 2 } });
  assert.equal(r1.status, RUN_STATUS.STOPPED_ERROR); assert.equal(tight.calls.filter((c) => c.kind === 'STAGE').length, 2, 'a pool of 1 allows ONE repair even when the stage may have two');
});

test('repairsPerStage is validated: known stages, 1 or 2', async () => {
  const p = port();
  for (const bad of [{ NOPE: 2 }, { STAGE: 3 }, { STAGE: 0 }, [], null]) await assert.rejects(run(p, 2, { repairsPerStage: bad }), /repairsPerStage/);
});

test('the repair request reminds a rewritten PROP to keep its reason in the language of the concept, with the concept words', () => {
  const text = repairRequest([{ field: 'stage.props[0]', issues: [{ rule: 'PLINTH_PLACEMENT', message: 'a plinth goes beneath, and only a plinth' }] }], CONCEPT);
  assert.match(text, /Whenever you change a prop, write its reason in the SAME language as the concept/); assert.match(text, /\(prop 0\)/);
  assert.doesNotMatch(repairRequest([{ field: 'stage.headline', issues: [{ rule: 'X', message: 'm' }] }], CONCEPT), /Whenever you change a prop/);
});

test('the SECOND repair receives the original concept, the exact rules (the first violation AND what the first repair broke) and the concept vocabulary', async () => {
  const p = port({ stage: (c, n) => PLINTH_FIRST(c, n, (x) => x.visual_metaphor) });
  const r = await run(p, 2, TWO);
  assert.equal(r.status, RUN_STATUS.IDEATION_ONLY_NOT_A_VISUAL, JSON.stringify(r.error ?? null));
  const [first, repair1, repair2] = p.calls.filter((c) => c.kind === 'STAGE');
  const concept1 = JSON.parse(first.user).concept;
  // the concept (in the concept's own language) is what the second repair is shown, unchanged
  assert.deepEqual(JSON.parse(repair2.user).concept, concept1); assert.deepEqual(JSON.parse(repair1.user).concept, concept1);
  // the exact rules: the original refusal and the rule the first repair broke, each with its field
  assert.match(repair2.system, /field stage\.props\[0\]: rule PLINTH_PLACEMENT \(a plinth goes beneath, and only a plinth\)/);
  assert.match(repair2.system, /field stage\.props\[0\]\.reason: rule PROP_WITHOUT_REASON \(prop 0 has no reason in the concept\) -> write this reason in the SAME language/);
  assert.match(repair2.system, /REFUSED by Nordla's contract: BRAIN_RULE_VIOLATION at stage\.props\[0\]\.reason/, 'the header names what the FIRST repair broke');
  // the vocabulary: every anchor word of the concept is listed
  const anchors = conceptAnchorWords(CONCEPT); assert.ok(anchors.length >= 3, 'the concept offers anchor words');
  for (const w of anchors) assert.ok(repair2.system.includes(w), `anchor word "${w}" is in the second repair`);
  assert.match(repair2.system, /SAME language as the concept/);
});

test('the SECOND repair is judged by the SAME contract: it cannot change another field, and a text that breaks a rule (the merchant forbidden decor) is refused again', async () => {
  // (a) a second repair that also rewrites the headline into a refused nine-word one: the change OUTSIDE the listed field is never applied, so the run completes
  const sneaky = port({ stage: (c, n) => (n === 3 ? { headline: H9, props: [{ shape: 'PLINTH', material: 'CONCRETE', placement: 'BENEATH', scale: 'LOW', reason: c.visual_metaphor }] } : PLINTH_FIRST(c, n, (x) => x.visual_metaphor)) });
  const ok = await run(sneaky, 2, TWO);
  assert.equal(ok.status, RUN_STATUS.IDEATION_ONLY_NOT_A_VISUAL, JSON.stringify(ok.error ?? null));
  const repaired = ok.trace.find((t) => t.step === 'STAGE_REPAIR' && t.outcome === 'STAGED');
  assert.notEqual(repaired.detail.headline, H9, 'the headline outside the repaired field was not taken from the repair');
  // (b) a second repair whose reason has the concept words but names the merchant's forbidden decor: the brand guard still refuses it
  const decor = port({ stage: (c, n) => PLINTH_FIRST(c, n, (x) => `${x.visual_metaphor} dry leaves on the pavement`) });
  const bad = await run(decor, 2, TWO);
  assert.equal(bad.status, RUN_STATUS.STOPPED_ERROR, 'a repair never relaxes the merchant rules');
  assert.equal(decor.calls.filter((c) => c.kind === 'STAGE').length, 3);
});

test('a SECOND repair that still fails stops safely: exactly three stage calls, the pool is never exceeded, nothing after the stage runs', async () => {
  const p = port({ stage: (c, n) => PLINTH_FIRST(c, n, () => 'A low concrete plinth grounds the product physically and visually') }); // both repairs keep the English reason
  const r = await run(p, 3, TWO);
  assert.equal(r.status, RUN_STATUS.STOPPED_ERROR); assert.equal(r.error.code, BRAIN_ERROR.RULE_VIOLATION);
  assert.equal(p.calls.filter((c) => c.kind === 'STAGE').length, 3, '1 stage call + exactly 2 repairs, never a third');
  assert.equal(r.repairs.used, 2); assert.ok(r.repairs.used <= r.repairs.allowed);
  assert.equal(r.trace.filter((t) => t.step === 'STAGE_REPAIR').length, 2);
  assert.ok(!r.trace.some((t) => /RENDER|COMPOSE/.test(t.step)), 'no later step ran');
});

test('GLOBAL caps stay: the pool of three is shared by every stage, the reserved stage repairs must fit in it, and the total of model calls is bounded', async () => {
  await assert.rejects(run(port(), 1, { reservedRepairs: { STAGE: 2 }, repairsPerStage: { STAGE: 2 } }), /reservedRepairs/, 'two reserved repairs cannot fit a pool of one');
  // art direction AND stage both fail every time: the whole run stays within 3 repairs
  const p = port({ art: (c, n) => ({ atmosphere: 'leaves and foliage everywhere' }), stage: (c, n) => ({ headline: H9 }) });
  const r = await run(p, 3, TWO);
  assert.equal(r.status, RUN_STATUS.STOPPED_ERROR);
  assert.ok(r.repairs.used <= 3, `repairs used ${r.repairs.used}`);
  const planned = 9; assert.ok(p.calls.length <= planned + 3, `${p.calls.length} calls`);
  // an all-failing STAGE with the art direction fine: still at most 1 + 2 stage calls for the first concept
  const q = port({ stage: () => ({ headline: H9 }) });
  const r2 = await run(q, 3, TWO); assert.equal(r2.status, RUN_STATUS.STOPPED_ERROR); assert.equal(q.calls.filter((c) => c.kind === 'STAGE').length, 3);
});

// ---- POOL OF FOUR, shared dynamically (V1 plan): every stage may repair once, the STAGE twice, one repair is always kept for the STAGE, the pool is never exceeded
const POOL4 = { reservedRepairs: { STAGE: 1 }, repairsPerStage: { STAGE: 2 } };
const BAD_ART = { atmosphere: 'leaves and foliage everywhere' };
const BAD_IDEATE = (n) => (n === 1 ? { concepts: [CONCEPTS[0]] } : null); // one concept only: refused, repairable

test('POOL OF FOUR, the real 2026-11-05 sequence: IDEATE needs a repair, ART_DIRECT needs a repair, the STAGE needs TWO: all four are granted and the run completes', async () => {
  const p = port({ ideate: BAD_IDEATE, art: (c, n) => (n === 1 ? BAD_ART : {}), stage: (c, n) => (n <= 2 ? { headline: H9 } : {}) });
  const r = await run(p, 4, POOL4);
  assert.equal(r.status, RUN_STATUS.IDEATION_ONLY_NOT_A_VISUAL, JSON.stringify(r.error ?? null));
  assert.equal(r.repairs.used, 4); assert.equal(r.repairs.allowed, 4);
  const steps = r.trace.map((t) => t.step);
  for (const st of ['IDEATE_REPAIR', 'ART_DIRECT_REPAIR']) assert.ok(steps.includes(st), st);
  assert.equal(steps.filter((x) => x === 'STAGE_REPAIR').length, 2);
});

test('POOL OF FOUR: the old pool of 3 with TWO reserved for the stage starved ART_DIRECT after one IDEATE repair; with the pool of four and one kept, ART_DIRECT still gets its repair', async () => {
  const starved = port({ ideate: BAD_IDEATE, art: (c, n) => (n === 1 ? BAD_ART : {}) });
  const bad = await run(starved, 3, { reservedRepairs: { STAGE: 2 }, repairsPerStage: { STAGE: 2 } });
  assert.equal(bad.status, RUN_STATUS.STOPPED_ERROR, 'the old allocation (pool 3, 2 reserved) stops at ART_DIRECT, as in the real run');
  assert.deepEqual(bad.repairs.used, 1);
  const ok = port({ ideate: BAD_IDEATE, art: (c, n) => (n === 1 ? BAD_ART : {}) });
  const good = await run(ok, 4, POOL4);
  assert.equal(good.status, RUN_STATUS.IDEATION_ONLY_NOT_A_VISUAL, JSON.stringify(good.error ?? null)); assert.equal(good.repairs.used, 2);
});

test('POOL OF FOUR: the earlier stages can never take the repair kept for the STAGE; the pool is never exceeded and the stage repairs stay bounded', async () => {
  // IDEATE + ART_DIRECT of three concepts all need a repair: IDEATE (1), ART c1 (2), ART c2 (3); ART c3 would be the 4th, but it is the one KEPT for the stage: refused
  const p = port({ ideate: BAD_IDEATE, art: (c, n) => (n % 2 === 1 ? BAD_ART : {}) });
  const r = await run(p, 4, POOL4);
  assert.equal(r.status, RUN_STATUS.STOPPED_ERROR); assert.equal(r.repairs.used, 3, 'three used by the earlier stages, the fourth is kept for the stage');
  // the stage fails three times in a row after an IDEATE and an ART_DIRECT repair: exactly two stage repairs (pool 4 = 1 + 1 + 2), never a fifth repair or a third stage repair
  const q = port({ ideate: BAD_IDEATE, art: (c, n) => (n === 1 ? BAD_ART : {}), stage: (c, n) => (n <= 3 ? { headline: H9 } : {}) });
  const r2 = await run(q, 4, POOL4);
  assert.equal(r2.status, RUN_STATUS.STOPPED_ERROR); assert.equal(r2.repairs.used, 4); assert.equal(q.calls.filter((c) => c.kind === 'STAGE').length, 3);
  assert.ok(q.calls.length <= 5 + 4 + 1 + 3, 'model calls stay within the planned calls + the pool');
});

// ---- V1 PLINTH FIX: a BLOCK placed BENEATH the product is the support it stands on = a PLINTH. ONE deterministic, logged correction; every other prop is left to the rules.
const prop = (shape, placement, c) => ({ shape, material: 'CONCRETE', placement, scale: 'LOW', reason: c.visual_metaphor });
import { collectStageViolations } from '../src/creative-autonomy/stage-violations.js';

test('PLINTH FIX: BLOCK + BENEATH is made a PLINTH by Nordla BEFORE validation (no repair spent), the correction is recorded, and the other props are untouched', async () => {
  const p = port({ stage: (c) => ({ props: [prop('BLOCK', 'BENEATH', c), prop('BLOCK', 'BESIDE_RIGHT', c), prop('CYLINDER', 'FOREGROUND_LEFT', c)] }) });
  const r = await run(p, 0);
  assert.equal(r.status, RUN_STATUS.IDEATION_ONLY_NOT_A_VISUAL, JSON.stringify(r.error ?? null));
  assert.equal(r.repairs.used, 0, 'no model repair was needed');
  const staged = r.trace.find((t) => t.step === 'STAGE' && t.outcome === 'STAGED');
  assert.deepEqual(staged.detail.nordla_normalizations.map((n) => [n.kind, n.path, n.from, n.to]), [['SUPPORT_AS_PLINTH', 'STAGE.props[0].shape', 'BLOCK (placed BENEATH the product)', 'PLINTH (the support the product stands on)']]);
  assert.deepEqual(staged.detail.props.map((x) => [x.shape, x.placement]), [['PLINTH', 'BENEATH'], ['BLOCK', 'BESIDE_RIGHT'], ['CYLINDER', 'FOREGROUND_LEFT']], 'only the support beneath the product changed');
  // the violation collector (used by a repair) does not report what Nordla corrects itself
  const concept = CONCEPT; const answer = JSON.stringify(baseStage(concept, { props: [prop('BLOCK', 'BENEATH', concept)] }));
  assert.deepEqual(collectStageViolations(answer, { concept, facts: {}, profile: HABB_BRAND }).filter((v) => /props\[0\]/.test(v.field)), []);
});

test('PLINTH FIX: the rule still judges everything else (another shape BENEATH, a PLINTH elsewhere), and the stage prompt states the rule up front', async () => {
  for (const [shape, placement] of [['CYLINDER', 'BENEATH'], ['PLINTH', 'BESIDE_LEFT'], ['PANEL', 'BENEATH']]) {
    const p = port({ stage: (c) => ({ props: [prop(shape, placement, c)] }) });
    const r = await run(p, 0);
    assert.equal(r.status, RUN_STATUS.STOPPED_ERROR, `${shape} ${placement} is not a support block: the rule refuses it`);
    assert.equal(r.error.code, BRAIN_ERROR.RULE_VIOLATION); assert.match(String(r.error.message ?? r.error.reason ?? ''), /plinth goes beneath/);
  }
  const { system } = buildStageInstruction({ frame: {}, concept: CONCEPT, artDirection: {}, facts: {} });
  assert.match(system, /PROPS UNDER THE PRODUCT: a surface the product stands on has the shape PLINTH and the placement BENEATH/);
  assert.match(system, /a BLOCK or a CYLINDER is never BENEATH/);
});
// ---- A REJECTED repair (it deleted an item) no longer ends the run when the plan authorised a second repair (real run 2026-11-05: the first repair dropped a prop)
const TWO_PROPS = (c, reason1) => [{ shape: 'PLINTH', material: 'CONCRETE', placement: 'BENEATH', scale: 'LOW', reason: c.visual_metaphor }, { shape: 'BLOCK', material: 'MATTE_BLACK', placement: 'BEHIND', scale: 'MEDIUM', reason: reason1 }];
const BAD_REASON = 'A small matte block anchors the negative space'; // no word of the concept: REASON_IN_THE_CONCEPT refuses it
const DELETES = (c) => [TWO_PROPS(c, '')[0]]; // a "repair" that fixes nothing and DELETES the second prop

test('REJECTED first repair (it deleted a prop): the SECOND repair is told exactly that and completes; nothing was ever deleted', async () => {
  const p = port({ stage: (c, n) => (n === 1 ? { props: TWO_PROPS(c, BAD_REASON) } : n === 2 ? { props: DELETES(c) } : { props: TWO_PROPS(c, c.visual_metaphor) }) });
  const r = await run(p, 2, TWO);
  assert.equal(r.status, RUN_STATUS.IDEATION_ONLY_NOT_A_VISUAL, JSON.stringify(r.error ?? null));
  const steps = r.trace.filter((t) => t.step === 'STAGE_REPAIR').map((t) => t.outcome);
  assert.deepEqual(steps, ['REPAIR_REJECTED', 'STAGED']);
  assert.equal(r.repairs.used, 2); assert.ok(r.repairs.used <= r.repairs.allowed); // the other concepts of the round are staged by their own calls; repairs are counted in the shared pool
  const second = p.calls.filter((c) => c.kind === 'STAGE')[2];
  assert.match(second.system, /REPAIR_ARRAY_LENGTH_CHANGED|length|deleted|rejected/i, 'the second repair is told what the first one broke');
  assert.equal(r.trace.find((t) => t.step === 'STAGE_REPAIR' && t.outcome === 'STAGED').detail.props.length, 2, 'both props are still there');
});
test('two repairs that both DELETE a prop: the run stops, exactly three stage calls, nothing is applied and nothing after the stage runs', async () => {
  const p = port({ stage: (c, n) => (n === 1 ? { props: TWO_PROPS(c, BAD_REASON) } : { props: DELETES(c) }) });
  const r = await run(p, 4, TWO);
  assert.equal(r.status, RUN_STATUS.STOPPED_ERROR); assert.equal(r.error.code, 'REPAIR_ARRAY_LENGTH_CHANGED');
  assert.equal(p.calls.filter((c) => c.kind === 'STAGE').length, 3, 'the per-stage cap (2) is never exceeded even with a pool of 4');
  assert.deepEqual(r.trace.filter((t) => t.step === 'STAGE_REPAIR').map((t) => t.outcome), ['REPAIR_REJECTED', 'REPAIR_REJECTED']);
  assert.ok(!r.trace.some((t) => /RENDER|COMPOSE/.test(t.step)));
});
test('default plan (ONE repair per stage): a rejected repair still stops the run, exactly as before', async () => {
  const p = port({ stage: (c, n) => (n === 1 ? { props: TWO_PROPS(c, BAD_REASON) } : { props: DELETES(c) }) });
  const r = await run(p, 2, { reservedRepairs: { STAGE: 1 } });
  assert.equal(r.status, RUN_STATUS.STOPPED_ERROR); assert.equal(p.calls.filter((c) => c.kind === 'STAGE').length, 2);
});
test('a second repair that has the right LENGTH but breaks the merchant rules is refused by the unchanged contract (the rejected-repair path never relaxes a rule)', async () => {
  const p = port({ stage: (c, n) => (n === 1 ? { props: TWO_PROPS(c, BAD_REASON) } : n === 2 ? { props: DELETES(c) } : { props: TWO_PROPS(c, `${c.visual_metaphor} dry leaves on the pavement`) }) });
  const r = await run(p, 2, TWO);
  assert.equal(r.status, RUN_STATUS.STOPPED_ERROR, 'forbidden decor in the second repair is refused');
});
