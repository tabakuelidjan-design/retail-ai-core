// Creative Production V1, premium path: the scene is generated AROUND the real product, then its authentic pixels are put back.
// End to end OFFLINE with the REAL local engines (examine_product.py, scene_plate.py, scene_check.py, compose_stage.py), the REAL edit lane
// (qwen-image-edit.js: clearance, spend guard, journal, output store) and a SIMULATED provider (a fetch double). No network, no cost.
import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, writeFileSync, readdirSync, statSync, existsSync, copyFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { runAutonomous, RUN_STATUS, localEngines } from '../src/creative-autonomy/run.js';
import { BRAIN_ERROR } from '../src/creative-brain/validation.js';
import { createSceneEngine, buildSceneRequest, SCENE_PURPOSE, SCENE_ERROR, SCENE_NEGATIVE } from '../src/creative-autonomy/scene-engine.js';

import { PROVIDER_STATE } from '../src/creative-autonomy/providers.js';
import { normalizeConceptSet } from '../src/creative-brain/concept.js';
import { loadAlibabaCreativeConfig } from '../src/marketing-creative/alibaba/config.js';
import { SpendGuard, ALIBABA_PRICE_USD } from '../src/marketing-creative/alibaba/budget.js';
import { MemoryOutputStore } from '../src/marketing-creative/alibaba/output-store.js';
import { buildProductEditPrompt } from '../src/marketing-creative/alibaba/qwen-image-edit.js';
import { frameAnswer, CONCEPTS, artDirectionAnswer, evaluationsAnswer } from './creative-brain-world.js';
import { loadMerchantCreativeBrand as __loadBrand, resolveBrandProfile as __resolveProfile, artDirectionHintFor as __hintFor } from '../src/creative-autonomy/brand-profile.js';
const HABB_BRAND = __loadBrand('habb'); // HABB is tenant configuration (config/merchants/habb/creative-brand.json)
const HABB = __resolveProfile(HABB_BRAND);

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = join(HERE, '..');
const PY = process.env.NORDLA_PYTHON || (process.platform === 'win32' ? 'python' : 'python3');
const FIX = join(HERE, 'helpers', 'scene_fixtures.py');
const sha = (b) => createHash('sha256').update(b).digest('hex');
const pythonReady = (() => { try { execFileSync(PY, ['-c', 'import numpy, PIL, scipy'], { stdio: 'ignore' }); return true; } catch { return false; } })();
const SKIP = !pythonReady && `the local engines need Python with numpy, Pillow and scipy (NORDLA_PYTHON=${PY})`;
const SLOW = { skip: SKIP, timeout: 300_000 };

const GOURDE = JSON.parse(readFileSync(new URL('./fixtures/creative-autonomy/shopify-gourde-tyeso.json', import.meta.url), 'utf8'));
const ENV = { ALIBABA_MODEL_STUDIO_API_KEY: 'sk-test-scene-0000000000', ALIBABA_MODEL_STUDIO_WORKSPACE_ID: 'ws-test-img-0001', ALIBABA_MODEL_STUDIO_REGION: 'eu-central-1' };

function syntheticPhoto() {
  const dir = mkdtempSync(join(tmpdir(), 'scene-photo-')); const p = join(dir, 'gourde.jpg');
  execFileSync(PY, [FIX, 'photo', p]);
  return { path: p, bytes: readFileSync(p) };
}
const mediaRecord = (photoSha, over = {}) => ({
  kind: 'EXTERNAL_MEDIA_AUTHORIZATION', authorization_id: 'authz://test/scene', purpose_note: 'offline scene test',
  asset: { asset_ref: 'asset://test/gourde', asset_sha256: photoSha, data_class: 'MERCHANT_PRIVATE_MEDIA', contains_personal_data: false, contains_face: false },
  provider: { provider_id: 'alibaba-cloud-model-studio', region: 'eu-central-1' }, purpose: SCENE_PURPOSE, allowed_operations: ['IMAGE_EDIT'],
  transmissible: 'THE_SOURCE_ASSET_AND_IMAGES_DERIVED_FROM_IT_FOR_THIS_PURPOSE_ONLY',
  retention: { standard_inference_retention_days_max: 30, zdr_status: 'NOT_CONFIRMED', zdr_claimed: false, zdr_evidence_ref: null, acknowledged: true },
  authorization: { revoked: false }, state: {}, global_policy: { changed_by_this_record: false }, ...over,
});

// the language port double: concept 2 is the only one that meets every criterion, so Nordla's SELECT picks it (never "the first of the list")
const stageAnswer = (c, over = {}) => ({
  backdrop: 'WALL_AND_FLOOR', backdrop_tone: 'CHARCOAL', floor_finish: 'MIRROR',
  key_light: { kind: 'STRIP', side: 'LEFT', intensity: 'MEDIUM', temperature: 'COOL', purpose: 'test double' }, accent_lights: [],
  camera: { height: 'PRODUCT_CENTER', framing: 'MEDIUM', product_position: 'LEFT_THIRD' },
  props: [{ shape: 'BLOCK', material: 'CONCRETE', placement: 'BESIDE_RIGHT', scale: 'LOW', reason: c.visual_metaphor }],
  headline: 'Le noir, sans détour', text_placement: 'RIGHT_COLUMN', show_price: 'YES', rationale: 'test double', ...over,
});
function textPort({ perConcept = [{ DISTINCTIVENESS: 'PARTIAL' }, {}, { CONCEPT_STRENGTH: 'PARTIAL' }], stageOver = {}, artOver = () => ({}), conceptsRaw: given = CONCEPTS, headline = null, recorded = null, composition = false } = {}) {
  // the decor-first route (productless) requires every concept to state its composition and its value lever (2026-11-07): the simulated model answers with them (mechanical placeholders, not ideas)
  const conceptsRaw = composition ? given.map((c, i) => ({ ...c, composition: `Simulated composition ${i + 1}: the weight sits low, the light leads the eye to the empty place of the product, depth recedes in three planes`, value_lever: `Simulated value lever ${i + 1}: the set stages the product and lets the light reveal its matter` })) : given;
  const calls = []; const used = {}; const systems = []; const caps = []; const concepts = normalizeConceptSet(conceptsRaw);
  const complete = async ({ system, user, max_output_tokens: cap }) => {
    systems.push(system); caps.push(cap ?? null);
    const stage = system.startsWith('You write ONE thing') ? 'HEADLINE' : system.includes('problem framer') ? 'FRAME' : system.includes('concept director') ? 'IDEATE' : system.includes('concept selector') ? 'SELECT' : system.includes('art director') ? 'ART_DIRECT' : system.includes('set designer') ? 'STAGE' : '?';
    calls.push(stage);
    let body;
    // REPLAY of real recorded answers (per stage, in order); an answer that was never recorded is never invented
    if (recorded?.[stage]) { const n = used[stage] ?? 0; used[stage] = n + 1; if (n >= recorded[stage].length) throw new Error(`no recorded answer left for ${stage} call ${n + 1}`); return { text: recorded[stage][n], model: 'RECORDED_REAL_ANSWER', request_id: `rec-${calls.length}`, cost_eur: 0 }; }
    if (stage === 'FRAME') body = frameAnswer();
    else if (stage === 'IDEATE') body = { concepts: conceptsRaw };
    else if (stage === 'SELECT') body = evaluationsAnswer(concepts, perConcept);
    else if (stage === 'ART_DIRECT') { const c = JSON.parse(user).concept; const { __reply, ...over } = artOver(c, calls.filter((x) => x === 'ART_DIRECT').length, system); body = artDirectionAnswer({ narrative_elements: [{ element: 'one element of the set', reason: c.visual_metaphor, zone: 'BACKGROUND' }, { element: 'a second element of the set', reason: c.story, zone: 'FOREGROUND' }], ...over }); if (__reply) body = __reply(system, body); }
    else if (stage === 'STAGE') { const c = JSON.parse(user).concept; body = stageAnswer(c, typeof stageOver === 'function' ? stageOver(c, calls.filter((x) => x === 'STAGE').length) : stageOver); }
    else if (stage === 'HEADLINE') { if (!headline) throw new Error('a headline call was not expected'); body = headline(calls.filter((x) => x === 'HEADLINE').length, JSON.parse(user), system); } else throw new Error('unknown stage');
    return { text: typeof body === 'string' ? body : JSON.stringify(body), model: 'TEST_DOUBLE', request_id: `td-${calls.length}`, cost_eur: 0 };
  };
  return { complete, calls, concepts, systems, caps };
}

/** The SIMULATED provider: it reads the plate Nordla really sent, builds scenes around it (helpers/scene_fixtures.py) and serves them like DashScope. */
function simulatedProvider({ workdir, answer = ['good', 'moved', 'double'], plan = null }) {
  const posts = []; const gets = []; const files = new Map(); const answerDefault = answer;
  const find = (dir) => { for (const e of readdirSync(dir)) { const p = join(dir, e); if (statSync(p).isDirectory()) { const f = find(p); if (f) return f; } else if (e === 'scene_plate.png.json') return p; } return null; };
  const fetchImpl = async (url, init = {}) => {
    if (init.method === 'POST' || init.body) {
      const body = JSON.parse(init.body); posts.push({ url, body });
      const step = plan?.[posts.length - 1] ?? null; // a scripted provider: the nth call may fail the way the real one does
      if (step?.abort) throw Object.assign(new Error('The operation was aborted'), { name: 'AbortError' });
      if (step?.status) return { ok: false, status: step.status, text: async () => JSON.stringify({ code: step.code ?? `HTTP_${step.status}`, request_id: 'req-scripted-failure' }) };
      const answer = step?.answer ?? answerDefault;
      const metaPath = find(workdir); const platePath = metaPath.replace(/\.json$/, '');
      const sent = Buffer.from(body.input.messages[0].content[0].image.split(',')[1], 'base64');
      assert.deepEqual(sent, readFileSync(platePath), 'the request carries exactly the plate (the authorised derived image), nothing else');
      const out = mkdtempSync(join(tmpdir(), 'scene-provider-'));
      execFileSync(PY, [FIX, JSON.parse(readFileSync(metaPath, 'utf8')).productless === true ? 'envs' : 'scenes', platePath, metaPath, out]);
      const urls = answer.map((name, i) => { const u = `https://dashscope-result-test.oss-eu-central-1.aliyuncs.com/scene/${i}-${name}.png`; files.set(u, readFileSync(join(out, `${name}.png`))); return u; });
      return { ok: true, status: 200, text: async () => JSON.stringify({ request_id: 'req-scene-sim-1', output: { choices: [{ finish_reason: 'stop', message: { role: 'assistant', content: urls.map((image) => ({ image })) } }] }, usage: { image_count: urls.length, width: 1080, height: 1350 } }) };
    }
    gets.push(url);
    const bytes = files.get(url); if (!bytes) return { ok: false, status: 404, headers: { get: () => null }, arrayBuffer: async () => new ArrayBuffer(0) };
    return { ok: true, status: 200, headers: { get: (h) => (h.toLowerCase() === 'content-type' ? 'image/png' : null) }, arrayBuffer: async () => bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) };
  };
  return { fetchImpl, posts, gets };
}

function setup({ answer, authorization, perConcept, stageOver, artOver, conceptsRaw, headline, recorded, inputOver = {}, variants = 3, injectDefects = null, exec = null, plan = null, limits = null, budget: givenBudget = null, sceneOpts = {}, photo: givenPhoto = null, workdir: givenWorkdir = null } = {}) {
  const photo = givenPhoto ?? syntheticPhoto();
  const workdir = givenWorkdir ?? mkdtempSync(join(tmpdir(), 'scene-run-'));
  const provider = simulatedProvider({ workdir, answer, plan });
  const budget = givenBudget ?? new SpendGuard({ maxSpendEur: limits?.maxSpendEur ?? 0.5, maxImages: limits?.maxImages ?? variants, maxVideoSeconds: 0 });
  const journal = { rows: [], append: async (e) => { journal.rows.push(e); } };
  const base = localEngines({ python: PY });
  // the REAL compositor; a test may add a defect to its report for a given round, to exercise the refinement rules
  let composed = 0;
  const baseEngines = injectDefects ? { ...base, compose: async (a) => { const rep = await base.compose(a); const extra = injectDefects[composed] ?? []; composed += 1; return { ...rep, technical: { ...rep.technical, defects: [...rep.technical.defects, ...extra] } }; } } : base;
  const engines = createSceneEngine({ profile: HABB,
    baseEngines, config: loadAlibabaCreativeConfig(ENV), authorization: authorization ?? mediaRecord(sha(photo.bytes)), photoSha256: sha(photo.bytes),
    budget, journal, outputStore: new MemoryOutputStore(), fetchImpl: provider.fetchImpl, variants, python: PY, ...(exec ? { exec } : {}), ...sceneOpts,
  });
  const port = textPort({ perConcept, stageOver, artOver, conceptsRaw, headline, recorded, composition: Boolean(sceneOpts?.productless || sceneOpts?.productVisible) });
  const input = { product: GOURDE.product, variantTitle: 'Noir', readAt: GOURDE.read_at, objective: 'Donner envie aux habitants de Namur de découvrir la gourde TYESO noire chez HABB', brand: HABB_BRAND, format: 'INSTAGRAM_FEED_4_5', photoPath: photo.path,
    photoMeta: { media_type: 'image/jpeg', width_px: null, height_px: null, origin: 'MERCHANT_UPLOAD', rights_class: 'LICENSED' }, ...inputOver };
  const ports = { text: port.complete, vision: null, state: { text: PROVIDER_STATE.TEST_DOUBLE, vision: PROVIDER_STATE.NOT_CONNECTED } };
  return { photo, workdir, provider, budget, journal, engines, port, input, ports };
}
const pngSize = (b) => ({ w: b.readUInt32BE(16), h: b.readUInt32BE(20) });

test('end to end: Nordla produces ITS selected concept as a finished image; the scene is built around the real product and its authentic pixels are restored', SLOW, async () => {
  const s = setup();
  const r = await runAutonomous({ input: s.input, ports: s.ports, engines: s.engines, workdir: s.workdir, produce: 'SELECTED' });
  assert.equal(r.status, RUN_STATUS.PROPOSALS_READY_FOR_OWNER, JSON.stringify(r.error ?? r.trace.filter((t) => t.outcome === 'ERROR')));
  // SELECT chose concept 2, and only concept 2 was art-directed, staged and produced
  const second = s.port.concepts[1].concept_id;
  assert.equal(r.selection.selection.concept_id, second);
  assert.equal(r.proposals.length, 1); assert.equal(r.proposals[0].concept.concept_id, second); assert.equal(r.proposals[0].selected_by_nordla, true);
  assert.deepEqual(s.port.calls, ['FRAME', 'IDEATE', 'SELECT', 'ART_DIRECT', 'STAGE'], 'one art direction and one stage: the selected concept only');
  // ONE provider call, n = 3 variants, prompt_extend off, the HABB exclusions only in the negative prompt
  assert.equal(s.provider.posts.length, 1);
  const { body, url } = s.provider.posts[0];
  assert.equal(url, 'https://ws-test-img-0001.eu-central-1.maas.aliyuncs.com/api/v1/services/aigc/multimodal-generation/generation');
  assert.equal(body.model, 'qwen-image-3.0-pro'); assert.equal(body.parameters.n, 3); assert.equal(body.parameters.prompt_extend, false); assert.equal(body.parameters.size, '1080*1350');
  const positive = body.input.messages[0].content[1].text;
  for (const w of ['a second copy of the product', 'gold', 'foliage', 'neon', 'beige', 'hearts']) { assert.ok(!positive.toLowerCase().includes(w), `"${w}" must not be named in the positive prompt`); assert.ok(body.parameters.negative_prompt.includes(w)); }
  assert.match(positive, /stays exactly where it stands in the reference image/);
  // each variant measured; the good one chosen, the moved and the duplicated ones refused for the right reason
  const sc = r.proposals[0].scene;
  assert.equal(sc.chosen_variant, 1);
  assert.deepEqual(sc.variants.map((v) => v.pass), [true, false, false]);
  assert.ok(sc.variants[1].rejections.includes('PRODUCT_MOVED_BEYOND_SEARCH'), JSON.stringify(sc.variants[1]));
  assert.ok(sc.variants[2].rejections.includes('DUPLICATE_PRODUCT_IN_SCENE'), JSON.stringify(sc.variants[2]));
  const v1 = sc.variants[0];
  assert.deepEqual([v1.alignment.dx, v1.alignment.dy, v1.alignment.scale], [3, -2, 1.02], 'the authentic pixels go back where the model drew the product');
  assert.equal(v1.contact_shadow.present, true); assert.equal(v1.reflection.present, true); assert.equal(v1.light.consistent, true);
  // the finished image: real file, exact format, product pixels = the photo's (fidelity proof), French text from the verified facts
  const img = readFileSync(r.proposals[0].image); assert.deepEqual(pngSize(img), { w: 1080, h: 1350 });
  const tq = r.proposals[0].technical_quality;
  assert.equal(tq.product_fidelity.pass, true, JSON.stringify(tq)); assert.ok(tq.product_fidelity.max_level_difference_after_removing_layers <= 2);
  assert.equal(r.proposals[0].text_for_owner_approval.facts_lines[1], '29,90 €');
  // money: 3 images + 1 reference image, reserved before sending and settled
  const snap = s.budget.snapshot();
  assert.equal(snap.images, 3); assert.equal(snap.reserved_eur, 0);
  assert.ok(Math.abs(snap.settled_eur - (3 * ALIBABA_PRICE_USD.image_1k + ALIBABA_PRICE_USD.image_input)) < 1e-9, JSON.stringify(snap));
  assert.equal(s.journal.rows.filter((e) => e.event === 'SUCCEEDED').length, 1);
  assert.ok(existsSync(join(dirname(r.proposals[0].image), 'scene_variants.json')));
  assert.equal(r.published, false);
  // keep the produced image for inspection when asked (never inside the repository)
  if (process.env.NORDLA_SCENE_TEST_OUT) copyFileSync(r.proposals[0].image, join(process.env.NORDLA_SCENE_TEST_OUT, 'scene-e2e-final.png'));
});

test('a text-placement refinement reuses the paid scene: no second provider call', SLOW, async () => {
  // the compositor reports the headline over the product: Nordla moves the text to the opposite column, the scene is reused, nothing is paid twice
  const s = setup({ stageOver: { text_placement: 'TOP_RIGHT' }, injectDefects: [['HEADLINE_OVERLAPS_PRODUCT']] });
  const r = await runAutonomous({ input: s.input, ports: s.ports, engines: s.engines, workdir: s.workdir, produce: 'SELECTED' });
  assert.equal(r.status, RUN_STATUS.PROPOSALS_READY_FOR_OWNER, JSON.stringify(r.error));
  const renders = r.trace.filter((t) => t.step === 'RENDER');
  const refine = r.trace.filter((t) => t.step === 'REFINE');
  assert.ok(refine.some((t) => t.outcome === 'FIXED_WITHIN_LIMITS' && t.detail.change.text_placement === 'RIGHT_COLUMN'), JSON.stringify(refine));
  assert.equal(renders.length, 2); assert.equal(renders[1].detail.reused_scene, true);
  assert.equal(s.provider.posts.length, 1, 'the scene is paid once');
  assert.equal(r.proposals[0].stage.text_placement, 'RIGHT_COLUMN');
  assert.equal(r.proposals[0].technical_quality.state, 'PASS');
});

test('a refinement that would change the framing is NOT applied in scene mode: reported to the owner, no new scene', SLOW, async () => {
  const s = setup({ injectDefects: [['PRODUCT_TOO_SMALL']] });
  const r = await runAutonomous({ input: s.input, ports: s.ports, engines: s.engines, workdir: s.workdir, produce: 'SELECTED' });
  assert.equal(r.status, RUN_STATUS.PROPOSALS_READY_FOR_OWNER, JSON.stringify(r.error));
  const refine = r.trace.filter((t) => t.step === 'REFINE');
  assert.equal(refine.length, 1); assert.equal(refine[0].outcome, 'REPORTED_TO_OWNER_NOT_APPLIED'); assert.equal(refine[0].detail.framing_change.framing, 'CLOSE');
  assert.equal(r.trace.filter((t) => t.step === 'RENDER').length, 1); assert.equal(s.provider.posts.length, 1);
  assert.equal(r.proposals[0].technical_quality.state, 'FAIL', 'the defect stays visible to the owner');
});

test('every variant refused: an honest stop with the evidence per variant, after ONE call, and nothing composed', SLOW, async () => {
  const s = setup({ answer: ['moved', 'double', 'ghost'] });
  const r = await runAutonomous({ input: s.input, ports: s.ports, engines: s.engines, workdir: s.workdir, produce: 'SELECTED' });
  assert.equal(r.status, RUN_STATUS.STOPPED_ERROR);
  assert.equal(r.error.code, SCENE_ERROR.NO_VARIANT_PASSED);
  const render = r.trace.find((t) => t.step === 'RENDER');
  assert.deepEqual(render.detail.evidence.variants.map((v) => v.pass), [false, false, false]);
  assert.ok(render.detail.evidence.variants[2].rejections.includes('GHOST_EDGE_AROUND_PRODUCT'));
  assert.equal(s.provider.posts.length, 1); assert.equal(r.proposals.length, 0);
});

test('no concept selected by Nordla: the run stops BEFORE any image call (nothing is picked in its place)', SLOW, async () => {
  const fails = { CONCEPT_STRENGTH: 'FAILS', DISTINCTIVENESS: 'FAILS' };
  const s = setup({ perConcept: [fails, fails, fails] });
  const r = await runAutonomous({ input: s.input, ports: s.ports, engines: s.engines, workdir: s.workdir, produce: 'SELECTED' });
  assert.equal(r.status, RUN_STATUS.STOPPED_NO_CONCEPT_SELECTED);
  assert.equal(s.provider.posts.length, 0); assert.equal(s.budget.snapshot().images, 0);
  assert.deepEqual(s.port.calls, ['FRAME', 'IDEATE', 'SELECT']);
});

test('a media record for ANOTHER photo: refused before any reservation and before any byte leaves', SLOW, async () => {
  const s = setup({ authorization: mediaRecord('0'.repeat(64)) });
  const r = await runAutonomous({ input: s.input, ports: s.ports, engines: s.engines, workdir: s.workdir, produce: 'SELECTED' });
  assert.equal(r.status, RUN_STATUS.STOPPED_ERROR);
  assert.match(r.error.message, /EXTERNAL_MEDIA_SHARING_NOT_AUTHORIZED/);
  assert.equal(s.provider.posts.length, 0); assert.deepEqual([s.budget.snapshot().images, s.budget.snapshot().reserved_eur, s.budget.snapshot().settled_eur], [0, 0, 0]);
});

test('the plate places the product exactly where the compositor restores it (same pixels, same box)', SLOW, () => {
  const photo = syntheticPhoto(); const d = mkdtempSync(join(tmpdir(), 'scene-plate-'));
  execFileSync(PY, [join(ROOT, 'scripts/creative-autonomy/examine_product.py'), photo.path, d]);
  const stage = stageAnswer({ visual_metaphor: 'x' });
  writeFileSync(join(d, 'stage.json'), JSON.stringify(stage));
  const plate = JSON.parse(execFileSync(PY, [join(ROOT, 'scripts/creative-autonomy/scene_plate.py'), join(d, 'examen.json'), join(d, 'produit_rgba.png'), join(d, 'stage.json'), '1080', '1350', join(d, 'plate.png')]).toString().trim().split('\n').pop());
  // the plate itself as the "scene", level 1, no synthetic shadow: the compositor must put every product pixel back on itself
  copyFileSync(join(d, 'plate.png'), join(d, 'set.png'));
  // The scene must ignore a requested relighting multiplier and preserve visible source RGB.
  writeFileSync(join(d, 'set.png.json'), JSON.stringify({ bottom_front: plate.bottom_front, top_front: plate.top_front, foreground_mask: null, slit_y: null, render_backend: 'SCENE_AROUND_PRODUCT', contact_shadow: false, product_level: 0.6 }));
  const facts = join(d, 'faits.json'); writeFileSync(facts, JSON.stringify({ product_title: 'Gourde de test', variant: 'Noir', price: '29,90 €', merchant: 'HABB, Namur' }));
  let report;
  try { report = JSON.parse(execFileSync(PY, [join(ROOT, 'scripts/creative-autonomy/compose_stage.py'), join(d, 'stage.json'), join(d, 'set.png'), join(d, 'produit_rgba.png'), join(d, 'examen.json'), facts, join(d, 'out.png')]).toString().trim().split('\n').pop()); } catch (e) { report = null; assert.fail(`compose failed: ${e.stderr?.toString().slice(-400)}`); }
  assert.equal(report.fidelity.max_level_difference_after_removing_layers, 0);
  assert.equal(report.fidelity.max_visible_level_difference, 0);
  assert.equal(report.fidelity.layers.scene_level_factor, 1, 'scene mode must never apply relighting');
  assert.ok(report.fidelity.checked_pixels >= report.fidelity.minimum_checked_pixels);
  // compare the product box pixel by pixel between the plate and the composed image
  const cmp = execFileSync(PY, ['-c', `import numpy as np,json,sys
from PIL import Image
a=np.asarray(Image.open(sys.argv[1]).convert('RGB')).astype(int); b=np.asarray(Image.open(sys.argv[2]).convert('RGB')).astype(int)
m=np.asarray(Image.open(sys.argv[3])).astype(float)/255>=0.999
print(json.dumps({'max':int(np.abs(a-b)[m].max()),'n':int(m.sum())}))`, join(d, 'plate.png'), join(d, 'out.png'), join(d, 'plate.png.mask.png')]).toString();
  const c = JSON.parse(cmp);
  assert.ok(c.n > 10000); assert.ok(c.max <= 1, `product pixels differ by ${c.max} levels between plate and composition`);
  // An entirely transparent product must not produce a false positive fidelity proof.
  const blank = join(d, 'blank.png');
  execFileSync(PY, ['-c', 'from PIL import Image; import sys; x=Image.open(sys.argv[1]); Image.new("RGBA", x.size, (0,0,0,0)).save(sys.argv[2])',
    join(d, 'produit_rgba.png'), blank]);
  const empty = JSON.parse(execFileSync(PY, [join(ROOT, 'scripts/creative-autonomy/compose_stage.py'),
    join(d, 'stage.json'), join(d, 'set.png'), blank, join(d, 'examen.json'), facts, join(d, 'blank-result.png')]).toString().trim().split('\n').pop());
  assert.equal(empty.fidelity.checked_pixels, 0);
  assert.equal(empty.fidelity.max_level_difference_after_removing_layers, null);
  assert.ok(empty.technical.defects.includes('PRODUCT_FIDELITY_NOT_MEASURABLE'));
});

test('the scene request: Nordla\'s decisions in the positive prompt, HABB\'s exclusions only in the negative one', () => {
  const concept = { central_idea: 'Une idée centrale de test sur la ville le soir', visual_metaphor: 'Une rue mouillée qui renvoie la lumière', story: 's' };
  const art = artDirectionAnswer();
  const req = buildSceneRequest({ concept, artDirection: art, stage: stageAnswer(concept), width: 1080, height: 1350, n: 3, profile: HABB }); // HABB's exclusions = its tenant profile
  assert.equal(req.capability, 'IMAGE_EDIT'); assert.equal(req.text_policy, 'NO_CRITICAL_TEXT'); assert.equal(req.purpose, SCENE_PURPOSE); assert.equal(req.n, 3);
  const { prompt, negative_prompt: negative } = buildProductEditPrompt(req);
  assert.match(prompt, /Une rue mouillée qui renvoie la lumière/); assert.match(prompt, /polished reflective surface/); assert.match(prompt, /from the left/);
  for (const w of ['a second copy of the product', 'another product', 'gold', 'foliage', 'neon', 'beige', 'hearts', 'marble', 'velvet', 'bokeh']) {
    assert.ok(!prompt.toLowerCase().includes(w), `positive prompt names "${w}"`); assert.ok(negative.includes(w), `negative prompt lacks "${w}"`);
  }
  assert.ok(SCENE_NEGATIVE.includes('a second copy of the product') && !SCENE_NEGATIVE.includes('beige'), 'the universal negatives hold no merchant taste');
});

test('trial --execute --scene end to end against a fetch double: gates, free checks, ONE image call, a finished image and the report', SLOW, async () => {
  const { spawnSync } = await import('node:child_process');
  const script = join(ROOT, 'scripts/creative-autonomy-trial.mjs');
  const preload = new URL('./fixtures/creative-autonomy/scene-fetch-double-preload.mjs', import.meta.url).href;
  const out = mkdtempSync(join(tmpdir(), 'scene-trial-'));
  const photo = syntheticPhoto();
  const log = join(out, 'fetch.log'); const registry = join(out, 'attempt-registry');
  const base = { ...process.env, ALIBABA_MODEL_STUDIO_API_KEY: 'sk-test-double-0000000000', ALIBABA_MODEL_STUDIO_WORKSPACE_ID: 'ws-test-text-eu', ALIBABA_MODEL_STUDIO_IMAGE_API_KEY: 'sk-test-image-0000000000', ALIBABA_MODEL_STUDIO_IMAGE_WORKSPACE_ID: 'ws-test-image-global',
    NORDLA_FETCH_DOUBLE_LOG: log, NORDLA_ATTEMPT_REGISTRY: registry, NORDLA_PHOTO_RIGHTS: 'OWNER_CONFIRMED', NORDLA_PYTHON: PY };
  delete base.NORDLA_MEDIA_AUTHORIZATION_FILE; delete base.NORDLA_SCENE_MEDIA_AUTHORIZATION_FILE; delete base.NODE_OPTIONS;
  const planDir = join(out, 'plan');
  const plan = JSON.parse(execFileSync(process.execPath, ['--import', preload, script, '--plan', '--scene', '--out', planDir, '--product', 'gourde-noire', '--photo', photo.path], { env: base }).toString());
  assert.equal(plan.limits.mode, 'SCENE_AROUND_PRODUCT'); assert.equal(plan.limits.image.scope, 'GLOBAL'); assert.equal(plan.limits.image.variants, 2); assert.equal(plan.limits.image.productless, true, 'ENVIRONMENT FIRST: the real product is never sent');
  assert.equal(plan.preflight.find((c) => c.name.includes('critique visuel multimodal')).pass, true);
  // A GLOBAL text/vision scope cannot masquerade as an EU-only critic simply because the endpoint is Frankfurt.
  const badScopePlan = JSON.parse(execFileSync(process.execPath,
    ['--import', preload, script, '--plan', '--scene', '--out', join(out, 'global-plan'), '--product', 'gourde-noire', '--photo', photo.path],
    { env: { ...base, NORDLA_ALIBABA_SCOPE: 'GLOBAL' } }).toString());
  assert.equal(badScopePlan.preflight.find((c) => c.name.includes('critique visuel multimodal')).pass, false);
  assert.equal(plan.money.CEILING_application_eur, 0.6); assert.equal(plan.money.CEILING_provable_max_fits, true);
  // the template is REVOKED: as written, it authorises nothing
  const templatePath = join(planDir, 'scene-media-authorization.TEMPLATE.json');
  const criticTemplatePath = join(planDir, 'scene-critic-authorization.TEMPLATE.json');
  assert.ok(existsSync(criticTemplatePath), 'the EU critic needs a separate revoked consent template');
  const run = (dir, env) => spawnSync(process.execPath, ['--import', preload, script, '--execute', '--scene', '--out', dir, '--product', 'gourde-noire', '--photo', photo.path], { env: { ...base, NORDLA_TRIAL_AUTHORIZATION: plan.plan_id, NORDLA_SCENE_DOUBLE_DIR: dir, ...env } });
  const revoked = run(join(out, 'revoked'), { NORDLA_SCENE_MEDIA_AUTHORIZATION_FILE: templatePath });
  assert.equal(revoked.status, 2, revoked.stderr.toString()); assert.match(revoked.stderr.toString(), /AUTHORIZATION_REVOKED/);
  assert.ok(!existsSync(log), 'nothing sent'); assert.ok(!existsSync(registry), 'no attempt consumed');
  // the owner's act: reads the record and sets revoked to false
  const granted = join(out, 'scene-media-authorization.json');
  const rec = JSON.parse(readFileSync(templatePath, 'utf8')); rec.authorization.revoked = false; writeFileSync(granted, JSON.stringify(rec));
  // A scene-media grant alone does not authorise a VISUAL CRITIQUE transmission.
  const withoutCritic = run(join(out, 'without-critic'), { NORDLA_SCENE_MEDIA_AUTHORIZATION_FILE: granted });
  assert.equal(withoutCritic.status, 2, withoutCritic.stderr.toString());
  assert.match(withoutCritic.stderr.toString(), /critique visuelle/);
  assert.ok(!existsSync(log), 'no network calls when critic consent is missing');
  const criticGranted = join(out, 'scene-critic-authorization.json');
  const criticRec = JSON.parse(readFileSync(criticTemplatePath, 'utf8'));
  assert.equal(criticRec.authorization.revoked, true);
  criticRec.authorization.revoked = false; writeFileSync(criticGranted, JSON.stringify(criticRec));
  // an image workspace that does not serve the model (an EU workspace answers 403): refused after the FREE check, attempt NOT consumed
  const forbidden = run(join(out, 'forbidden'), { NORDLA_SCENE_MEDIA_AUTHORIZATION_FILE: granted, NORDLA_MEDIA_AUTHORIZATION_FILE: criticGranted, NORDLA_SCENE_DOUBLE_IMAGE_LIST: 'FORBIDDEN' });
  assert.equal(forbidden.status, 3, forbidden.stderr.toString()); assert.match(forbidden.stderr.toString(), /IMAGE_MODEL_NOT_CONFIRMED_BY_PROVIDER/);
  // the catalogue lists the model but the workspace's service scope does not serve it (the real failure of 2026-11-03/04): refused by the FREE invocation probe, BEFORE the lock
  const unsupported = run(join(out, 'unsupported'), { NORDLA_SCENE_MEDIA_AUTHORIZATION_FILE: granted, NORDLA_MEDIA_AUTHORIZATION_FILE: criticGranted, NORDLA_SCENE_DOUBLE_IMAGE_SITE: 'UNSUPPORTED' });
  assert.equal(unsupported.status, 3, unsupported.stderr.toString()); assert.match(unsupported.stderr.toString(), /IMAGE_MODEL_NOT_INVOCABLE_IN_WORKSPACE/); assert.match(unsupported.stdout.toString(), /"invocable":false/);
  assert.ok(!existsSync(registry), 'the refused free check did not consume the attempt');
  const okDir = join(out, 'ok');
  const ok = run(okDir, { NORDLA_SCENE_MEDIA_AUTHORIZATION_FILE: granted, NORDLA_MEDIA_AUTHORIZATION_FILE: criticGranted });
  assert.equal(ok.status, 0, ok.stderr.toString());
  assert.match(ok.stdout.toString(), /"status": "PROPOSALS_READY_FOR_OWNER"/);
  const calls = readFileSync(log, 'utf8').trim().split('\n').map((l) => JSON.parse(l)).filter((c) => !c.host.startsWith('dashscope-result-test') || true);
  const okCalls = calls.slice(calls.findLastIndex((c) => c.path === '/api/v1/models' && c.query === '?model=qwen3-vl-plus'));
  assert.deepEqual(okCalls.slice(0, 2).map((c) => `${c.host} ${c.query}`), ['ws-test-text-eu.eu-central-1.maas.aliyuncs.com ?model=qwen3-vl-plus', 'ws-test-image-global.eu-central-1.maas.aliyuncs.com ?model=qwen-image-3.0-pro']);
  assert.equal(okCalls.filter((c) => c.path === '/compatible-mode/v1/chat/completions').length, 6, 'five text calls and one EU visual critique');
  const onImageEndpoint = okCalls.filter((c) => c.path === '/api/v1/services/aigc/multimodal-generation/generation');
  const probes = onImageEndpoint.filter((c) => c.n === 99); const edits = onImageEndpoint.filter((c) => c.n !== 99);
  assert.equal(probes.length, 1, 'ONE free invocation probe (invalid on purpose: n = 99, no image) before the lock'); assert.equal(probes[0].host, 'ws-test-image-global.eu-central-1.maas.aliyuncs.com');
  assert.equal(edits.length, 1); assert.equal(edits[0].host, 'ws-test-image-global.eu-central-1.maas.aliyuncs.com'); assert.equal(edits[0].n, 2);
  const props = JSON.parse(readFileSync(join(okDir, 'gourde-noire', 'propositions.json'), 'utf8'));
  assert.equal(props.length, 1); assert.equal(props[0].scene.chosen_variant, 1); assert.equal(props[0].technical_quality.product_fidelity.pass, true);
  assert.equal(props[0].creative_quality.state, 'CREATIVELY_SUFFICIENT_AWAITING_OWNER');
  assert.deepEqual(pngSize(readFileSync(props[0].image)), { w: 1080, h: 1350 });
  const result = JSON.parse(readFileSync(join(okDir, `${plan.plan_id}.result.json`), 'utf8'));
  assert.ok(result.money.CEILING_ledger.settled_eur <= 0.5); assert.equal(result.money.CEILING_ledger.images, 2);
  assert.ok(existsSync(join(okDir, 'gourde-noire', 'RAPPORT.md')));
  const journal = readFileSync(join(okDir, `${plan.plan_id}.calls.jsonl`), 'utf8');
  assert.ok(!journal.includes('sk-test') && !journal.includes('base64'), 'no key, no image bytes in the journal');
  // a second attempt of the same plan: refused before any request
  const before = readFileSync(log, 'utf8').trim().split('\n').length;
  const second = run(join(out, 'again'), { NORDLA_SCENE_MEDIA_AUTHORIZATION_FILE: granted, NORDLA_MEDIA_AUTHORIZATION_FILE: criticGranted });
  assert.equal(second.status, 2); assert.equal(readFileSync(log, 'utf8').trim().split('\n').length, before);
});

// ---- ART_DIRECT: every pre-image rule, ONE collective repair (trial-17dc8f264f54f107, trial-c22941c889c823b0, trial-e978153cba57d9ce)
// The double obeys a repair only for the fields the repair instruction NAMES, as a real model could only do; for a REASON it needs the concept words the instruction offers.
const FR_CONCEPTS = CONCEPTS.map((c, i) => (i !== 1 ? c : { ...c,
  central_idea: 'Le souvenir quitte l’écran et rejoint le quotidien : l’image que l’on regarde sans cesse devient un objet que l’on garde sur soi.',
  visual_metaphor: 'Une poignée de petits instants privés se rassemble en un objet tangible tenu dans une main ouverte.',
  story: 'Des instants vécus seulement sur une surface de verre sont rassemblés, pesés puis rendus à la personne à qui ils appartiennent.',
  emotional_intent: 'Une reconnaissance tendre de ce qui compte le plus.' }));
const setPath = (o, field, value) => {
  const tokens = field.replace(/^art_direction\./, '').split(/\.|\[(\d+)\]/).filter((t) => t !== undefined && t !== '').map((t) => (/^\d+$/.test(t) ? Number(t) : t));
  let x = o; tokens.slice(0, -1).forEach((t) => { x = x[t]; }); x[tokens.at(-1)] = value;
};
const anchorsIn = (system) => (/words of the concept: ([^\n|]+)/.exec(system)?.[1] ?? '').split(',').map((w) => w.trim()).filter(Boolean);
/** First ART_DIRECT call: `bad(c)`; later calls (the repair): each field named in the instruction is replaced by its fix. */
const scenario = ({ bad, fixes }) => (c, n, system) => {
  const answer = bad(c);
  if (n > 1) for (const [field, fix] of Object.entries(fixes)) if (system.includes(field)) { const v = fix(system, c); if (v !== undefined) setPath(answer, field, v); }
  return answer;
};
const el = (element, reason, zone) => ({ element, reason, zone });
const EN = (c) => c.visual_metaphor; // an English concept: its own metaphor is a valid reason
const FR_REASON_OK = 'Une main ouverte, tenue dans la lumière du soir';
const NE = 'narrative_elements'; const P = 'art_direction.';
const reasonFix = (system) => { const w = anchorsIn(system)[0]; return w ? `Fait écho à ${w} dans l’idée du concept` : undefined; };

const SCENARIOS = {
  // trial-17dc8f264f54f107: "... toward an out-of-frame device"
  attempt1: { concepts: undefined, art: scenario({
    bad: (c) => ({ [NE]: [el('A hand releasing the card from its holder in mid-motion', EN(c), 'FOREGROUND'), el('A faint arc of the cable unfurling toward an out-of-frame device', EN(c), 'MIDGROUND')] }),
    fixes: { [`${P}${NE}[1].element`]: () => 'A faint arc of thin cable extending mid-air toward the edge of the frame' } }) },
  // trial-c22941c889c823b0: casing + housing + sleeve (a coat sleeve is harmless, a protective sleeve is not)
  attempt2: { concepts: undefined, art: scenario({
    bad: (c) => ({ [NE]: [el('A hand mid-reach, fingers just contacting the battery casing', EN(c), 'FOREGROUND'), el('A lit display glowing at the instant of contact', EN(c), 'MIDGROUND'), el('Cable unfurling naturally from its housing due to motion', EN(c), 'BACKGROUND')],
      permitted_secondary_elements: ['Blurred pedestrian silhouettes suggesting urban flow', 'Soft edge of a coat sleeve implying active wear', 'a protective sleeve resting on a bench'] }),
    fixes: { [`${P}${NE}[0].element`]: () => 'A hand mid-reach, fingers closing around a suspended object', [`${P}${NE}[2].element`]: () => 'A thin cable arcing mid-air in a blur of motion', [`${P}permitted_secondary_elements[2]`]: () => 'a bench edge catching a little light' } }) },
  // trial-e978153cba57d9ce: "screen" in an element, and an English reason for a French concept (REASON_IN_THE_CONCEPT, latent behind the first refusal)
  attempt3: { concepts: FR_CONCEPTS, art: scenario({
    bad: () => ({ [NE]: [el('A slightly worn public bench with subtle grain', 'Grounds the scene in a real urban moment without travel clichés', 'FOREGROUND'), el('The hand mid-reach toward the object', FR_REASON_OK, 'MIDGROUND'), el('A faint reflection on the screen showing ambient light', FR_REASON_OK, 'BACKGROUND')] }),
    fixes: { [`${P}${NE}[0].reason`]: reasonFix, [`${P}${NE}[2].element`]: () => 'A faint reflection of ambient light on a wet pavement' } }) },
};
// ONE answer that breaks FOUR different rules in FOUR fields: product vocabulary, REASON_IN_THE_CONCEPT, the contract (a digit), the merchant's forbidden decor
const MIXED = {
  bad: () => ({ atmosphere: 'A calm street at 3 pm where movement is constant but not chaotic',
    [NE]: [el('A slightly worn public bench with subtle grain', 'Grounds the scene in a real urban moment without travel clichés', 'FOREGROUND'), el('The hand mid-reach toward the object', FR_REASON_OK, 'MIDGROUND'), el('A glowing screen resting on the bench', FR_REASON_OK, 'BACKGROUND')],
    permitted_secondary_elements: ['a coat sleeve brushing past', 'dry leaves on the pavement'] }),
  fixes: { [`${P}atmosphere`]: () => 'A calm street in the afternoon where movement is constant but not chaotic', [`${P}${NE}[0].reason`]: reasonFix, [`${P}${NE}[2].element`]: () => 'A bench edge catching a little light', [`${P}permitted_secondary_elements[1]`]: () => 'bare pavement after rain' },
};
const MIXED_FIELDS = [`${P}atmosphere`, `${P}${NE}[0].reason`, `${P}${NE}[2].element`, `${P}permitted_secondary_elements[1]`];
const runScenario = async (art, concepts, maxRepairCalls = 2) => {
  const s = setup({ artOver: art, conceptsRaw: concepts });
  const r = await runAutonomous({ input: s.input, ports: s.ports, engines: s.engines, workdir: s.workdir, produce: 'SELECTED', maxRepairCalls });
  return { s, r };
};
const reachedImage = ({ s, r }) => {
  assert.equal(r.status, RUN_STATUS.PROPOSALS_READY_FOR_OWNER, JSON.stringify(r.error ?? r.trace.filter((t) => t.outcome === 'ERROR')));
  assert.deepEqual(r.repairs, { used: 1, allowed: 2 }, 'exactly ONE repair');
  assert.equal(s.provider.posts.length, 1, 'the image provider was reached, once');
  const steps = r.trace.map((t) => t.step);
  assert.ok(steps.indexOf('ART_DIRECT_REPAIR') > steps.indexOf('ART_DIRECT') && steps.indexOf('STAGE') > steps.indexOf('ART_DIRECT_REPAIR'), steps.join(','));
  assert.deepEqual(pngSize(readFileSync(r.proposals[0].image)), { w: 1080, h: 1350 }, 'a finished image at the exact format');
  assert.equal(s.port.calls.filter((c) => c === 'ART_DIRECT').length, 2, 'one ART_DIRECT + exactly one repair');
};

for (const [name, sc] of Object.entries(SCENARIOS)) {
  test(`real failure reproduced (${name}): ONE repair, then the image provider is reached and a finished image comes out`, SLOW, async () => reachedImage(await runScenario(sc.art, sc.concepts)));
}

test('mixed rules (vocabulary + REASON_IN_THE_CONCEPT + contract + brand) in four fields: ONE repair names them all, the run reaches the image stage', SLOW, async () => {
  const x = await runScenario(scenario(MIXED), FR_CONCEPTS);
  reachedImage(x);
  const repair = x.r.trace.find((t) => t.step === 'ART_DIRECT_REPAIR');
  assert.deepEqual(repair.repair_scope.split(', ').sort(), [...MIXED_FIELDS].sort(), 'every violating field, and only those, were repaired (a coat sleeve is not one)');
});

test('mixed rules: a repair that leaves ONE violation (the merchant’s forbidden decor) stops safely: no image call, no second repair', SLOW, async () => {
  const { s, r } = await runScenario(scenario({ ...MIXED, fixes: { ...MIXED.fixes, [`${P}permitted_secondary_elements[1]`]: () => 'dry leaves on the pavement' } }), FR_CONCEPTS);
  assert.equal(r.status, RUN_STATUS.STOPPED_ERROR);
  assert.equal(r.error.code, BRAIN_ERROR.FORBIDDEN_CONTENT);
  assert.deepEqual(r.repairs, { used: 1, allowed: 2 });
  assert.equal(s.provider.posts.length, 0, 'nothing reaches the image provider'); assert.equal(s.budget.snapshot().images, 0);
});

test('mixed rules: a repair whose reason ignores the concept’s words stops safely (REASON_IN_THE_CONCEPT is never relaxed)', SLOW, async () => {
  const { s, r } = await runScenario(scenario({ ...MIXED, fixes: { ...MIXED.fixes, [`${P}${NE}[0].reason`]: () => 'Grounds the scene in a real urban moment without travel clichés' } }), FR_CONCEPTS);
  assert.equal(r.status, RUN_STATUS.STOPPED_ERROR);
  assert.equal(r.error.code, BRAIN_ERROR.RULE_VIOLATION);
  assert.equal(s.provider.posts.length, 0);
});

// ---- THE REPAIR CONTRACT (after trial-66252cf3e6c1cfdd): field patches, never a regenerated array merged by position
// 4 narrative elements, two of them refused for the product vocabulary ("screen", "phone"), optionally a third for REASON_IN_THE_CONCEPT. The double answers the repair in every
// way a real model did, or could: a faithful patch list, a whole answer with a deleted / reordered / duplicated / incomplete element, a malformed patch, a patch that fixes nothing.
const listedFields = (system) => [...(/EXACTLY one patch for each of these \d+ field\(s\): ([^]*?)\. /.exec(system)?.[1] ?? '').matchAll(/"([^"]+)"/g)].map((m) => m[1]);
const EL = { 1: 'A weathered railing catching a little light', 3: 'A soft glow resting against the chest', 5: 'A patch of damp pavement reflecting the sky' };
const bad4 = ({ reasonBad = false } = {}) => () => [
  el('A hand reaching toward a suspended object', FR_REASON_OK, 'FOREGROUND'),
  el('A glowing screen resting on the bench', FR_REASON_OK, 'MIDGROUND'),
  el('A thin cable arcing mid-air in a blur of motion', reasonBad ? 'Grounds the scene without travel clichés' : FR_REASON_OK, 'BACKGROUND'),
  el('A blurred phone held near the chest', FR_REASON_OK, 'FOREGROUND')];
const goodValue = (system, field) => (field.endsWith('.reason') ? (anchorsIn(system)[0] ? `Fait écho à ${anchorsIn(system)[0]} dans l’idée du concept` : undefined) : EL[/narrative_elements\[(\d)\]/.exec(field)?.[1]] ?? 'A quiet detail of the street');
const patchesOf = (system, over = (p) => p) => ({ patches: over(listedFields(system).map((f) => ({ path: f, value: goodValue(system, f) }))) });
const wholeOf = (mutate = () => {}) => (system, full) => {
  const out = structuredClone(full); const n = out.narrative_elements;
  for (const f of listedFields(system)) { const m = /narrative_elements\[(\d)\]\.(\w+)/.exec(f); if (m && n[m[1]]) n[m[1]][m[2]] = goodValue(system, f); }
  mutate(n, out); return out;
};
const MATRIX = [
  // [name, first-answer options, reply(system, full answer), expected: 'IMAGE' or the exact stop code]
  ['patch list, one patch per listed field', {}, (s) => patchesOf(s), 'IMAGE'],
  ['patch list inside a json code fence', {}, (s) => '```json\n' + JSON.stringify(patchesOf(s)) + '\n```', 'IMAGE'],
  ['patch list + the text sibling (reason) of a listed item', {}, (s) => patchesOf(s, (p) => [...p, { path: 'art_direction.narrative_elements[1].reason', value: 'Fait écho à la main ouverte et au geste tenu' }]), 'IMAGE'],
  ['three violations (vocabulary x2 + REASON) in patch form', { reasonBad: true }, (s) => patchesOf(s), 'IMAGE'],
  ['whole answer, same length, faithful (tolerated form)', {}, wholeOf(), 'IMAGE'],
  ['whole answer, same length, the model also rewrote another element (discarded, not applied)', {}, wholeOf((n) => { n[0].element = 'Something entirely different'; }), 'IMAGE'],
  ['REAL FAILURE 4: whole answer, element 3 deleted (4 -> 3)', {}, wholeOf((n) => { n.pop(); }), 'REPAIR_ARRAY_LENGTH_CHANGED'],
  ['whole answer, the middle element deleted', {}, wholeOf((n) => { n.splice(2, 1); }), 'REPAIR_ARRAY_LENGTH_CHANGED'],
  ['whole answer, an element ADDED (4 -> 5)', {}, wholeOf((n) => { n.push(el('Another detail of the street', FR_REASON_OK, 'BACKGROUND')); }), 'REPAIR_ARRAY_LENGTH_CHANGED'],
  ['whole answer, items 0 and 1 swapped (reordered)', {}, wholeOf((n) => { [n[0], n[1]] = [n[1], n[0]]; }), 'REPAIR_ITEM_IDENTITY_LOST'],
  ['whole answer, the refused item lacks its "element" key (incomplete object)', {}, wholeOf((n) => { delete n[3].element; }), 'REPAIR_MISSING_PATCH'],
  ['whole answer, the refused item replaced by null', {}, wholeOf((n) => { n[3] = null; }), 'REPAIR_ITEM_MISSING'],
  ['whole answer, narrative_elements is no longer a list', {}, wholeOf((n, out) => { out.narrative_elements = { a: 1 }; }), 'REPAIR_PATH_NOT_ADDRESSABLE'],
  ['whole answer, the fix duplicates a neighbour element', {}, wholeOf((n) => { n[3].element = n[0].element; }), 'REPAIR_DUPLICATED_ITEM'],
  ['patch list missing one of the two patches', {}, (s) => patchesOf(s, (p) => p.slice(0, 1)), 'REPAIR_MISSING_PATCH'],
  ['patch for a field that was not listed (zone of item 0)', {}, (s) => patchesOf(s, (p) => [...p, { path: 'art_direction.narrative_elements[0].zone', value: 'BACKGROUND' }]), 'REPAIR_UNEXPECTED_PATH'],
  ['patch for an unrelated top-level field', {}, (s) => patchesOf(s, (p) => [...p, { path: 'art_direction.atmosphere', value: 'A calm street in the afternoon' }]), 'REPAIR_UNEXPECTED_PATH'],
  ['patch for an item that does not exist (index 7)', {}, (s) => patchesOf(s, (p) => [...p, { path: 'art_direction.narrative_elements[7].element', value: 'A ghost' }]), 'REPAIR_UNEXPECTED_PATH'],
  ['the same path patched twice', {}, (s) => patchesOf(s, (p) => [...p, p[0]]), 'REPAIR_DUPLICATE_PATH'],
  ['empty replacement text', {}, (s) => patchesOf(s, (p) => [{ ...p[0], value: '  ' }, p[1]]), 'REPAIR_MALFORMED_PATCH'],
  ['null replacement', {}, (s) => patchesOf(s, (p) => [{ ...p[0], value: null }, p[1]]), 'REPAIR_MALFORMED_PATCH'],
  ['replacement of the wrong kind (object instead of text)', {}, (s) => patchesOf(s, (p) => [{ ...p[0], value: { element: 'x' } }, p[1]]), 'REPAIR_VALUE_KIND_CHANGED'],
  ['delete of an array item', {}, () => ({ patches: [{ path: 'art_direction.narrative_elements[3]', delete: true }, { path: 'art_direction.narrative_elements[1].element', value: EL[1] }] }), 'REPAIR_UNEXPECTED_PATH'],
  ['patch list with an extra top-level key', {}, (s) => ({ ...patchesOf(s), narrative_elements: [] }), 'REPAIR_ARRAY_LENGTH_CHANGED'],
  ['the patch copies a neighbour element', {}, (s) => patchesOf(s, (p) => [{ ...p[0], value: 'A hand reaching toward a suspended object' }, p[1]]), 'REPAIR_DUPLICATED_ITEM'],
  ['patch that leaves the refused word in (still refused by the unchanged contract)', {}, (s) => patchesOf(s, (p) => [{ ...p[0], value: 'A glowing screen resting on the bench again' }, p[1]]), BRAIN_ERROR.FORBIDDEN_CONTENT],
  ['patch of a REASON without any word of the concept (REASON_IN_THE_CONCEPT stays strict)', { reasonBad: true }, (s) => patchesOf(s, (p) => p.map((x) => (x.path.endsWith('.reason') ? { ...x, value: 'Grounds the scene without travel clichés' } : x))), BRAIN_ERROR.RULE_VIOLATION],
];
for (const [name, first, reply, expected] of MATRIX) {
  test(`repair contract: ${name} -> ${expected === 'IMAGE' ? 'the image stage is reached' : `safe stop ${expected}, no image call`}`, SLOW, async () => {
    const bad = bad4(first);
    const x = await runScenario((c, n) => (n === 1 ? { narrative_elements: bad(c) } : { narrative_elements: bad(c), __reply: (system, full) => reply(system, full) }), FR_CONCEPTS);
    if (expected === 'IMAGE') return reachedImage(x);
    assert.equal(x.r.status, RUN_STATUS.STOPPED_ERROR, `expected a stop with ${expected}`);
    assert.equal(x.r.error.code, expected, JSON.stringify(x.r.error));
    assert.equal(x.s.provider.posts.length, 0, 'nothing reaches the image provider'); assert.equal(x.s.budget.snapshot().images, 0);
  });
}

// ---- THE COMPLETE PIPELINE, END TO END, OFFLINE (after the fifth real attempt, trial-aeb232c41a2aec70, stopped at SELECT on a TIE between two eligible concepts)
// FRAME -> IDEATE -> SELECT (tie-break) -> ART_DIRECT -> STAGE -> scene production (the REAL local engines, the REAL edit lane, a SIMULATED provider) -> compose + fidelity proof -> critique -> owner package.
// Valid inputs must come out as finished 1080x1350 images; genuine safety or quality stops must stop BEFORE any image is bought.
import { CONCEPT_DIMENSIONS } from '../src/creative-brain/concept-critic.js';
import { execFile as __execFile } from 'node:child_process';
import { promisify as __promisify } from 'node:util';
const __run = __promisify(__execFile);

const idsOf = (s) => s.port.concepts.map((c) => c.concept_id);
const runPipe = async (opts = {}, runOpts = {}) => {
  const s = setup(opts);
  if (opts.visionFor) s.ports = { ...s.ports, visionFor: opts.visionFor };
  const r = await runAutonomous({ input: s.input, ports: s.ports, engines: s.engines, workdir: s.workdir, produce: 'SELECTED', maxRepairCalls: 2, ...runOpts });
  return { s, r };
};
/** A finished commercial image: exact format, authentic product pixels (fidelity proof), 3 variants bought once, nothing published. */
const finished = ({ s, r }) => {
  assert.equal(r.status, RUN_STATUS.PROPOSALS_READY_FOR_OWNER, JSON.stringify(r.error ?? r.trace.filter((t) => t.outcome === 'ERROR')));
  assert.equal(r.proposals.length, 1);
  const p = r.proposals[0];
  assert.deepEqual(pngSize(readFileSync(p.image)), { w: 1080, h: 1350 });
  assert.equal(p.technical_quality.product_fidelity.pass, true, JSON.stringify(p.technical_quality));
  assert.equal(s.provider.posts.length, 1); assert.equal(s.budget.snapshot().images, 3);
  assert.equal(r.published, false); assert.equal(p.status, 'PROPOSED_FOR_OWNER_VALIDATION');
  return p;
};
const stoppedBeforeAnyImage = ({ s, r }, code) => {
  assert.equal(r.status, RUN_STATUS.STOPPED_ERROR);
  if (code) assert.equal(r.error.code, code, JSON.stringify(r.error));
  assert.equal(s.provider.posts.length, 0, 'no request reached the image provider'); assert.equal(s.budget.snapshot().images, 0); assert.equal(r.proposals.length, 0);
};
const REJECT = { GENERIC_RISK: 'FAILS' };

// every shape of a valid round, including every kind of tie: the run must PRODUCE (never stop on a creative preference)
const VALID_ROUNDS = {
  'two eligible concepts, word for word equal (the exact shape of the real attempt 5)': [{}, {}, REJECT],
  'three equal eligible concepts': [{}, {}, {}],
  'trade-off, the first priority criterion (feasibility) decides': [{ FEASIBILITY: 'PARTIAL' }, { EMOTIONAL_RESONANCE: 'PARTIAL' }, REJECT],
  'trade-off, more criteria met decides': [{ EMOTIONAL_RESONANCE: 'PARTIAL' }, { NARRATIVE_COHESION: 'PARTIAL', GENERIC_RISK: 'PARTIAL' }, {}],
  'no concept clears the bar but two are promising and incomparable (REFINE group)': [{ CONCEPT_STRENGTH: 'PARTIAL', EMOTIONAL_RESONANCE: 'PARTIAL' }, { CONCEPT_STRENGTH: 'PARTIAL', NARRATIVE_COHESION: 'PARTIAL' }, REJECT],
  'brand and commercial criteria left unjudged (the selector cannot see them)': [{ BRAND_COMPATIBILITY: 'NOT_ASSESSED', COMMERCIAL_CLARITY: 'NOT_ASSESSED' }, { BRAND_COMPATIBILITY: 'NOT_ASSESSED', COMMERCIAL_CLARITY: 'NOT_ASSESSED' }, { BRAND_COMPATIBILITY: 'NOT_ASSESSED', COMMERCIAL_CLARITY: 'NOT_ASSESSED' }],
};
for (const [name, perConcept] of Object.entries(VALID_ROUNDS)) {
  test(`pipeline e2e, valid input, ${name}: a finished image comes out, the winner is chosen by the fixed rules and explained`, SLOW, async () => {
    const x = await runPipe({ perConcept });
    const p = finished(x);
    assert.deepEqual(x.s.port.calls, ['FRAME', 'IDEATE', 'SELECT', 'ART_DIRECT', 'STAGE'], 'one art direction and one stage: the winner only');
    const sel = x.r.selection.selection;
    assert.notEqual(sel.outcome, 'NO_CLEAR_WINNER'); assert.equal(sel.order[0], sel.concept_id); assert.equal(p.concept.concept_id, sel.concept_id); assert.equal(p.selected_by_nordla, true);
    const produce = x.r.trace.find((t) => t.step === 'PRODUCE');
    assert.equal(produce.outcome, 'SELECTED_CONCEPT_ONLY'); assert.deepEqual(produce.detail.tie_break, sel.tie_break);
  });
}

test('pipeline e2e, FALLBACK: the winner cannot be art-directed under the contract (forbidden vocabulary survives its one repair) -> the next ELIGIBLE concept is produced, before any image is bought', SLOW, async () => {
  let s0 = null;
  const winner = () => [...idsOf(s0).slice(0, 2)].sort()[0];
  const bad = (c) => ({ narrative_elements: [{ element: 'A glowing screen resting on the bench', reason: c.visual_metaphor, zone: 'BACKGROUND' }, { element: 'a second element of the set', reason: c.story, zone: 'FOREGROUND' }] });
  const s = setup({ perConcept: [{}, {}, REJECT], artOver: (c) => (c.concept_id === winner() ? bad(c) : {}) });
  s0 = s;
  const r = await runAutonomous({ input: s.input, ports: s.ports, engines: s.engines, workdir: s.workdir, produce: 'SELECTED', maxRepairCalls: 2 });
  const p = finished({ s, r });
  const [first, second] = idsOf(s).slice(0, 2).sort();
  assert.equal(r.selection.selection.concept_id, first);
  assert.equal(p.concept.concept_id, second, 'the runner-up of the SAME decision group is produced');
  assert.equal(p.selected_by_nordla, false);
  assert.deepEqual(p.fallback_from.map((f) => [f.concept_id, f.code]), [[first, BRAIN_ERROR.FORBIDDEN_CONTENT]]);
  const fb = r.trace.find((t) => t.step === 'FALLBACK');
  assert.equal(fb.detail.failed_concept, first); assert.equal(fb.detail.next_concept, second); assert.equal(fb.cost_eur, 0);
  assert.equal(r.trace.filter((t) => t.step === 'ART_DIRECT_REPAIR').length, 1, 'the winner had its ONE authorised repair first');
  assert.deepEqual(s.port.calls, ['FRAME', 'IDEATE', 'SELECT', 'ART_DIRECT', 'ART_DIRECT', 'ART_DIRECT', 'STAGE']);
});

test('pipeline e2e, FALLBACK exhausted: every eligible concept is refused by the contract -> an honest stop with the exact code, no image bought', SLOW, async () => {
  const bad = (c) => ({ narrative_elements: [{ element: 'A glowing screen resting on the bench', reason: c.visual_metaphor, zone: 'BACKGROUND' }, { element: 'a second element of the set', reason: c.story, zone: 'FOREGROUND' }] });
  const x = await runPipe({ perConcept: [{}, {}, REJECT], artOver: bad });
  stoppedBeforeAnyImage(x, BRAIN_ERROR.FORBIDDEN_CONTENT);
  assert.equal(x.r.trace.filter((t) => t.step === 'FALLBACK').length, 1);
});

test('pipeline e2e, the fallback never brings in a concept BELOW the bar: one eligible concept whose art direction fails -> stop (the REFINE concept is not substituted)', SLOW, async () => {
  const bad = (c) => ({ narrative_elements: [{ element: 'A glowing screen resting on the bench', reason: c.visual_metaphor, zone: 'BACKGROUND' }, { element: 'a second element of the set', reason: c.story, zone: 'FOREGROUND' }] });
  const x = await runPipe({ perConcept: [{}, { CONCEPT_STRENGTH: 'PARTIAL' }, REJECT], artOver: bad });
  stoppedBeforeAnyImage(x, BRAIN_ERROR.FORBIDDEN_CONTENT);
  assert.equal(x.r.trace.filter((t) => t.step === 'FALLBACK').length, 0);
  assert.equal(x.r.selection.selection.order.length, 1);
});

test('pipeline e2e, a PROVIDER failure is not a contract refusal: no fallback, the run stops with the port error', SLOW, async () => {
  const x = await runPipe({ perConcept: [{}, {}, REJECT], artOver: () => { throw new Error('upstream unavailable'); } });
  stoppedBeforeAnyImage(x, BRAIN_ERROR.PORT_FAILED);
  assert.equal(x.r.trace.filter((t) => t.step === 'FALLBACK').length, 0);
});

test('pipeline e2e, genuine STAGE violation (a figure in the headline) on every eligible concept: stops before any image, the guard applies unchanged to the fallback', SLOW, async () => {
  const x = await runPipe({ perConcept: [{}, {}, REJECT], stageOver: { headline: '3 raisons de craquer' } });
  stoppedBeforeAnyImage(x, BRAIN_ERROR.RULE_VIOLATION);
  assert.equal(x.r.trace.filter((t) => t.step === 'FALLBACK').length, 1);
});

const CRITIC_DIMS = (outcome) => JSON.stringify({ dimensions: CONCEPT_DIMENSIONS.map((dimension) => ({ dimension, outcome, evidence: 'The scene reads clearly around the product.', ...(outcome === 'PASS' ? {} : { revision_hint: 'Give the scene one memorable detail.' }) })) });
test('pipeline e2e, CRITIQUE cannot be built (clearance refused): the finished image is still delivered, flagged not measured, nothing was sent', SLOW, async () => {
  const x = await runPipe({ visionFor: () => { throw Object.assign(new Error('EXTERNAL_MEDIA_SHARING_NOT_AUTHORIZED'), { code: 'MEDIA_NOT_AUTHORIZED' }); } });
  const p = finished(x);
  const critic = x.r.trace.find((t) => t.step === 'CRITIC');
  assert.equal(critic.outcome, 'NOT_MEASURABLE'); assert.equal(critic.detail.critic_unavailable.code, 'MEDIA_NOT_AUTHORIZED');
  assert.equal(p.creative_quality.state, 'NOT_MEASURED');
});

test('pipeline e2e, CRITIQUE port down: the finished image is still delivered, flagged not measured', SLOW, async () => {
  const x = await runPipe({ visionFor: () => ({ invoke: async () => { throw Object.assign(new Error('vision down'), { code: 'PORT_DOWN' }); } }) });
  const p = finished(x);
  assert.equal(x.r.trace.find((t) => t.step === 'CRITIC').outcome, 'NOT_MEASURABLE');
  assert.equal(p.creative_quality.state, 'NOT_MEASURED');
});

test('pipeline e2e, CRITIQUE says the concept is weak (FAIL on every dimension): an opinion, not a gate -> delivered with the diagnosis, no second scene bought', SLOW, async () => {
  const x = await runPipe({ visionFor: () => ({ invoke: async () => ({ text: CRITIC_DIMS('FAIL'), model: 'TEST_VLM', request_id: 'vlm-1', usage: null, cost_eur: 0 }) }) });
  const p = finished(x);
  assert.equal(p.creative_quality.state, 'CREATIVELY_INSUFFICIENT');
  assert.equal(x.s.provider.posts.length, 1);
});

test('pipeline e2e, CRITIQUE says everything is fine: delivered, awaiting the owner (an opinion, never an approval)', SLOW, async () => {
  const x = await runPipe({ visionFor: () => ({ invoke: async () => ({ text: CRITIC_DIMS('PASS'), model: 'TEST_VLM', request_id: 'vlm-2', usage: null, cost_eur: 0 }) }) });
  const p = finished(x);
  assert.equal(p.creative_quality.state, 'CREATIVELY_SUFFICIENT_AWAITING_OWNER'); assert.equal(p.judgement.premium_quality_implied, false);
});

test('pipeline e2e, the LOCAL variant measure crashes as a whole (technical): each variant is measured again on its own, free, and the paid images are not lost', SLOW, async () => {
  const exec = (bin, args, opts) => (args.includes('--batch') ? Promise.reject(new Error('python crashed in the batch')) : __run(bin, args, opts));
  const x = await runPipe({ exec });
  const p = finished(x);
  assert.equal(p.scene.chosen_variant, 1); assert.deepEqual(p.scene.variants.map((v) => v.pass), [true, false, false]);
});

test('pipeline e2e, the LOCAL variant measure is unusable even one by one: FAIL CLOSED (nothing unmeasured is accepted), honest stop, one paid call', SLOW, async () => {
  const exec = (bin, args, opts) => (String(args[0]).endsWith('scene_check.py') ? Promise.reject(new Error('measure unavailable')) : __run(bin, args, opts));
  const x = await runPipe({ exec });
  assert.equal(x.r.status, RUN_STATUS.STOPPED_ERROR); assert.equal(x.r.error.code, SCENE_ERROR.NO_VARIANT_PASSED);
  const render = x.r.trace.find((t) => t.step === 'RENDER');
  assert.ok(render.detail.evidence.variants.every((v) => v.rejections.includes('SCENE_NOT_MEASURABLE')));
  assert.equal(x.s.provider.posts.length, 1); assert.equal(x.r.proposals.length, 0);
});

test('pipeline e2e, MANDATORY safety stops stay stops: every concept below the bar, product altered in every variant, photo not cleared -> nothing is produced', SLOW, async () => {
  const none = await runPipe({ perConcept: [{ DISTINCTIVENESS: 'FAILS' }, { GENERIC_RISK: 'FAILS' }, { FEASIBILITY: 'FAILS' }] });
  assert.equal(none.r.status, RUN_STATUS.STOPPED_NO_CONCEPT_SELECTED); assert.equal(none.s.provider.posts.length, 0); assert.deepEqual(none.r.selection.selection.order, []);
  const altered = await runPipe({ answer: ['moved', 'double', 'ghost'] });
  assert.equal(altered.r.error.code, SCENE_ERROR.NO_VARIANT_PASSED); assert.equal(altered.r.proposals.length, 0);
  const uncleared = await runPipe({ authorization: mediaRecord('0'.repeat(64)) });
  stoppedBeforeAnyImage(uncleared);
  assert.match(uncleared.r.error.message, /EXTERNAL_MEDIA_SHARING_NOT_AUTHORIZED/);
});

// ---- AFTER THE SIXTH REAL ATTEMPT (trial-76d4ba7f9cd903c9): avoidable text-format stops. A model cannot count characters; descriptive prose that is too long is cut back locally (journaled),
// customer copy (the headline) keeps its hard limit, and ONE repair names EVERY remaining violation of the stage.
const LONG_RATIONALE = 'Ce set incarne le concept de la mise en scène : le produit est présenté comme une évidence discrète, la lumière directionnelle met en valeur sa matière, tandis que le fond texturé et les ombres douces ancrent l’image dans une réalité crédible, sans décor superflu ni élément interdit par la marque, pour un résultat sobre, lisible et cohérent avec l’idée choisie.';

test('pipeline e2e, OVERSIZED descriptive prose in STAGE (the exact failure of attempt 6): cut back locally, NO repair spent, a finished image comes out', SLOW, async () => {
  assert.ok(LONG_RATIONALE.length > 300);
  const x = await runPipe({ stageOver: { rationale: LONG_RATIONALE, key_light: { kind: 'STRIP', side: 'LEFT', intensity: 'MEDIUM', temperature: 'COOL', purpose: `${'Lumière douce qui révèle la matière du produit, '.repeat(6)}fin.` }, wanted_but_not_available: ['a', 'b', 'c', 'd', 'e', 'f', 'g'].map((l) => `Un élément ${l} que le vocabulaire ne sait pas exprimer`) } });
  const p = finished(x);
  assert.deepEqual(x.s.port.calls, ['FRAME', 'IDEATE', 'SELECT', 'ART_DIRECT', 'STAGE'], 'no repair call was needed');
  assert.ok(p.stage.rationale.length <= 300 && LONG_RATIONALE.startsWith(p.stage.rationale.replace(/\.$/, '').replace(/[\s,;:]+$/, '')), p.stage.rationale);
  assert.ok(p.stage.key_light.purpose.length <= 160); assert.equal(p.stage.wanted_but_not_available.length, 5);
  const stageStep = x.r.trace.find((t) => t.step === 'STAGE');
  assert.equal(stageStep.outcome, 'STAGED'); assert.equal(x.r.repairs.used, 0);
});

test('pipeline e2e, STAGE headline too long AND a prop reason outside the concept: ONE repair names BOTH fields and the run completes', SLOW, async () => {
  const x = await runPipe({ stageOver: (c, n) => (n === 1 ? { headline: 'La batterie qui répond avant que vous ne demandiez', props: [{ shape: 'BLOCK', material: 'CONCRETE', placement: 'BESIDE_RIGHT', scale: 'LOW', reason: 'Zephyr quartz lantern plugh' }] } : {}) });
  finished(x);
  assert.deepEqual(x.s.port.calls, ['FRAME', 'IDEATE', 'SELECT', 'ART_DIRECT', 'STAGE', 'STAGE']);
  const repair = x.s.port.systems.at(-1);
  assert.match(repair, /stage\.headline/); assert.match(repair, /stage\.props\[0\]\.reason/); assert.match(repair, /at most eight words/);
  assert.equal(x.r.repairs.used, 1);
});

test('pipeline e2e, STAGE headline still too long after its ONE repair: an honest stop before any image (customer copy is never cut for the model)', SLOW, async () => {
  const x = await runPipe({ stageOver: { headline: 'La batterie qui répond avant que vous ne demandiez' } });
  stoppedBeforeAnyImage(x, BRAIN_ERROR.RULE_VIOLATION);
  assert.equal(x.r.error.field, 'stage.headline');
});

// ---- COMMERCIAL V1: billing-safe image retry, bounded regeneration, and the JOB LAYER around the REAL pipeline (real local engines, simulated provider, no network, no cost).
import { createJobService, createCreatorRunner } from '../src/creative-jobs/service.js';
import { createMemoryStore as __memStore } from '../src/creative-jobs/store.js';
import { createCreditLedger as __ledger } from '../src/creative-jobs/credits.js';
import { JOB_POLICY as __POLICY } from '../src/creative-jobs/policy.js';

const LIMITS = { maxSpendEur: 0.25, maxImages: 6 }; // the job envelope: EUR 0.25, two image calls of three variants
const RETRY = { retryTransient: true, regenerate: true, maxImageCalls: 2 };
const ALL_FAIL = ['moved', 'moved', 'double'];
const GOOD = ['good', 'moved', 'double'];
const stoppedAfter = ({ s, r }, posts, text) => {
  assert.equal(r.status, RUN_STATUS.STOPPED_ERROR); assert.equal(s.provider.posts.length, posts, `${posts} image request(s) reached the provider`);
  if (text) assert.match(JSON.stringify(r.error), text);
};

test('commercial V1, transient 429 THEN success: ONE billing-safe retry inside the EUR 0.25 envelope, a finished image', SLOW, async () => {
  const x = await runPipe({ plan: [{ status: 429, code: 'Throttling.RateQuota' }, { answer: GOOD }], limits: LIMITS, sceneOpts: RETRY });
  assert.equal(x.r.status, RUN_STATUS.PROPOSALS_READY_FOR_OWNER, JSON.stringify(x.r.error)); assert.equal(x.s.provider.posts.length, 2);
  const b = x.s.budget.snapshot(); assert.ok(b.reserved_eur + b.settled_eur <= 0.25, JSON.stringify(b)); assert.ok(b.reserved_eur > 0, 'the failed call stays counted (held) even though billing is unlikely');
  assert.deepEqual(pngSize(readFileSync(x.r.proposals[0].image)), { w: 1080, h: 1350 }); assert.equal(x.r.proposals[0].technical_quality.product_fidelity.pass, true);
});

test('commercial V1, retry is OFF unless enabled; and NEVER for a timeout, a 504, a dropped request or a quota/overdue 429 (generation may have been billed)', SLOW, async () => {
  stoppedAfter(await runPipe({ plan: [{ status: 429, code: 'Throttling.RateQuota' }], limits: LIMITS, sceneOpts: { maxImageCalls: 2 } }), 1, /Throttling\.RateQuota/);
  for (const [step, code] of [[{ abort: true }, /TIMEOUT/], [{ status: 504 }, /HTTP_504/], [{ status: 429, code: 'Throttling.AllocationQuota' }, /AllocationQuota/], [{ status: 429, code: 'PostpaidBillOverdue' }, /Overdue/]]) {
    stoppedAfter(await runPipe({ plan: [step, { answer: GOOD }], limits: LIMITS, sceneOpts: RETRY }), 1, code);
  }
});

test('commercial V1, a retry that fails again is not a loop: exactly two requests, then a stop', SLOW, async () => {
  stoppedAfter(await runPipe({ plan: [{ status: 503 }, { status: 503 }, { answer: GOOD }], limits: LIMITS, sceneOpts: RETRY }), 2, /HTTP_503/);
});

test('commercial V1, ALL variants rejected, budget allows: ONE regeneration (another seed, the SAME checks), a finished image', SLOW, async () => {
  const x = await runPipe({ plan: [{ answer: ALL_FAIL }, { answer: GOOD }], limits: LIMITS, sceneOpts: RETRY });
  assert.equal(x.r.status, RUN_STATUS.PROPOSALS_READY_FOR_OWNER, JSON.stringify(x.r.error)); assert.equal(x.s.provider.posts.length, 2);
  assert.notEqual(x.s.provider.posts[0].body.parameters.seed, x.s.provider.posts[1].body.parameters.seed, 'a fresh sample, not the same request again');
  const b = x.s.budget.snapshot(); assert.ok(b.reserved_eur + b.settled_eur <= 0.25 && b.images === 6, JSON.stringify(b));
  const p = x.r.proposals[0]; assert.equal(p.technical_quality.product_fidelity.pass, true);
  assert.ok(readdirSync(dirname(p.image)).some((n) => n.startsWith('regen1_scene_v')), 'the second round is kept on disk as evidence');
});

test('commercial V1, regeneration is bounded: both rounds rejected -> exactly TWO paid calls; budget too low -> no second call; local measure failure -> no purchase; default -> none', SLOW, async () => {
  stoppedAfter(await runPipe({ plan: [{ answer: ALL_FAIL }, { answer: ALL_FAIL }, { answer: GOOD }], limits: LIMITS, sceneOpts: RETRY }), 2, /SCENE_NO_VARIANT_PASSED/);
  stoppedAfter(await runPipe({ plan: [{ answer: ALL_FAIL }, { answer: GOOD }], limits: { maxSpendEur: 0.15, maxImages: 6 }, sceneOpts: RETRY }), 1, /BUDGET_EXCEEDED/);
  const exec = (bin, args, opts) => (String(args[0]).endsWith('scene_check.py') ? Promise.reject(new Error('measure unavailable')) : __run(bin, args, opts));
  stoppedAfter(await runPipe({ plan: [{ answer: GOOD }, { answer: GOOD }], limits: LIMITS, sceneOpts: RETRY, exec }), 1, /SCENE_NO_VARIANT_PASSED/);
  stoppedAfter(await runPipe({ plan: [{ answer: ALL_FAIL }, { answer: GOOD }], limits: LIMITS }), 1, /SCENE_NO_VARIANT_PASSED/);
});

// ---- the job layer around the real pipeline
function jobWorld(opts = {}) {
  const photo = syntheticPhoto(); const root = mkdtempSync(join(tmpdir(), 'job-root-')); const builds = [];
  const ledger = __ledger({ store: __memStore() });
  const runner = createCreatorRunner({ build: async ({ job, budget, workdir }) => { const s = setup({ photo, budget, workdir, ...opts }); builds.push(s); return { input: { ...s.input, photoPath: job.request.photo_path }, ports: s.ports, engines: s.engines }; } });
  const service = createJobService({ jobs: __memStore(), credits: ledger, runner, root });
  const request = (over = {}) => ({ category: 'TUMBLER', locale: 'fr', objective: 'Donner envie aux habitants de Namur de découvrir la gourde noire chez HABB', run_input: { product: GOURDE.product }, photo_path: photo.path, ...over });
  return { service, ledger, builds, request, submit: (key = 'k1', over = {}) => service.submit({ tenant: 'habb', idempotency_key: key, request: request(over) }) };
}
const deliveredJob = (j) => {
  assert.equal(j.state, 'DELIVERED', JSON.stringify(j.failure)); assert.equal(j.credit_state, 'COMMITTED'); assert.deepEqual([j.deliverable.width, j.deliverable.height], [1080, 1350]); assert.equal(j.deliverable.fidelity.pass, true);
  assert.deepEqual(pngSize(readFileSync(j.deliverable.image_path)), { w: 1080, h: 1350 }); assert.ok(j.cost.spent_eur <= __POLICY.max_cost_eur, `spent ${j.cost.spent_eur}`);
};

test('job e2e, completion: request -> durable job -> REAL pipeline -> compliant 1080x1350 deliverable -> credit committed once', SLOW, async () => {
  const w = jobWorld({ limits: LIMITS, sceneOpts: RETRY }); await w.ledger.grant('habb', 2);
  const job = await w.submit(); const done = await w.service.execute(job.job_id);
  deliveredJob(done); assert.deepEqual(await w.ledger.summary('habb'), { balance: 1, available: 1, held: 0 }); assert.equal(w.builds[0].provider.posts.length, 1);
  assert.ok(readFileSync(`${done.attempts[0].workdir}/trace.json`, 'utf8').includes('PROPOSALS_READY_FOR_OWNER'), 'the trace of the run is kept with the job');
});

test('job e2e, recovery: a transient provider error is retried once, all-variants-rejected is regenerated once; both deliver inside EUR 0.25 and charge one credit', SLOW, async () => {
  for (const plan of [[{ status: 429, code: 'Throttling.RateQuota' }, { answer: GOOD }], [{ answer: ALL_FAIL }, { answer: GOOD }]]) {
    const w = jobWorld({ plan, limits: LIMITS, sceneOpts: RETRY }); await w.ledger.grant('habb', 1);
    const done = await w.service.execute((await w.submit()).job_id);
    deliveredJob(done); assert.equal(done.attempts.length, 1); assert.equal(w.builds[0].provider.posts.length, 2); assert.equal((await w.ledger.summary('habb')).balance, 0);
  }
});

test('job e2e, failure: every variant rejected twice -> FAILED (quality), credit released, cost within EUR 0.25, no third paid call, no extra attempt, input kept', SLOW, async () => {
  const w = jobWorld({ plan: [{ answer: ALL_FAIL }, { answer: ALL_FAIL }], limits: LIMITS, sceneOpts: RETRY }); await w.ledger.grant('habb', 1);
  const failed = await w.service.execute((await w.submit()).job_id);
  assert.equal(failed.state, 'FAILED'); assert.equal(failed.failure.category, 'QUALITY'); assert.equal(failed.credit_state, 'RELEASED'); assert.deepEqual(await w.ledger.summary('habb'), { balance: 1, available: 1, held: 0 });
  assert.equal(w.builds.length, 1, 'the remaining budget cannot cover another attempt'); assert.equal(w.builds[0].provider.posts.length, 2); assert.ok(failed.cost.spent_eur > 0.2 && failed.cost.spent_eur <= 0.25, String(failed.cost.spent_eur));
  assert.match(failed.customer_message, /Aucun crédit/); assert.equal(readFileSync(failed.request.photo_path).length, failed.request.photo_bytes);
  await assert.rejects(w.service.retry(failed.job_id), (e) => e.code === 'JOB_BUDGET_EXHAUSTED');
});

test('job e2e, duplicates: ten identical submissions and five parallel executions of the real pipeline reach the image provider ONCE and charge ONE credit', SLOW, async () => {
  const w = jobWorld({ limits: LIMITS, sceneOpts: RETRY }); await w.ledger.grant('habb', 3);
  const jobs = await Promise.all(Array.from({ length: 10 }, () => w.submit('dup')));
  assert.equal(new Set(jobs.map((j) => j.job_id)).size, 1);
  const outs = await Promise.all(Array.from({ length: 5 }, () => w.service.execute(jobs[0].job_id)));
  outs.forEach(deliveredJob); assert.equal(w.builds.length, 1); assert.equal(w.builds[0].provider.posts.length, 1); assert.equal((await w.ledger.summary('habb')).balance, 2);
});

// ---- HEADLINE CANDIDATES through the real pipeline
test('pipeline e2e, HEADLINE CANDIDATES (the attempt-6 shape): a nine-word headline + a valid alternative -> NO repair, a finished image, the choice is in the trace', SLOW, async () => {
  const x = await runPipe({ stageOver: { headline: 'La batterie qui répond avant que vous ne demandiez', headline_alternatives: ['Le noir répond avant la demande', 'Une énergie qui attend'] } });
  const p = finished(x);
  assert.deepEqual(x.s.port.calls, ['FRAME', 'IDEATE', 'SELECT', 'ART_DIRECT', 'STAGE'], 'no repair call'); assert.equal(x.r.repairs.used, 0);
  assert.equal(p.stage.headline, 'Le noir répond avant la demande'); assert.equal('headline_alternatives' in p.stage, false);
  const step = x.r.trace.find((t) => t.step === 'STAGE'); assert.equal(step.detail.headline_selection.chosen_index, 1); assert.equal(step.detail.headline_selection.rejected[0].problem, 'HEADLINE_TOO_LONG');
});

test('pipeline e2e, HEADLINE CANDIDATES: alternatives that are all invalid change nothing: the ONE repair names the headline, exactly as before', SLOW, async () => {
  const x = await runPipe({ stageOver: (c, n) => (n === 1 ? { headline: 'La batterie qui répond avant que vous ne demandiez', headline_alternatives: ['Dès 19 euros', 'Le meilleur du noir', 'Titre de test'] } : {}) });
  finished(x);
  assert.deepEqual(x.s.port.calls, ['FRAME', 'IDEATE', 'SELECT', 'ART_DIRECT', 'STAGE', 'STAGE']); assert.equal(x.r.repairs.used, 1); assert.match(x.s.port.systems.at(-1), /stage\.headline/);
});

// ---- HEADLINE REPAIR through the real pipeline (the real answer of trial-aba27932ce35e581, 2026-11-03: a 65-character / 10-word headline and three alternatives over 60 characters)
const PLAN8_HEADLINE = { headline: 'La batterie noire devient un prolongement du corps en déplacement', headline_alternatives: ['Compacte, noire, toujours prête — elle suit votre déplacement', 'Le cordon tendu, l’écran allumé : une batterie qui devient vous', 'Pas de recherche, pas de stress — juste un geste actif et une recharge'] };
const headlineStep = (x, name) => x.r.trace.filter((t) => t.step === name);

test('HEADLINE REPAIR e2e: the headline and all its alternatives break the limits -> ONE tiny dedicated call, the shared repair pool is NOT spent, a finished image follows', SLOW, async () => {
  const x = await runPipe({ stageOver: PLAN8_HEADLINE, headline: () => ({ headlines: ['La batterie qui vous suit partout', 'Le noir, sans détour', 'Toujours prête, toujours là'] }) }, { maxHeadlineCalls: 2 });
  const p = finished(x);
  assert.deepEqual(x.s.port.calls, ['FRAME', 'IDEATE', 'SELECT', 'ART_DIRECT', 'STAGE', 'HEADLINE']);
  assert.equal(x.r.repairs.used, 0, 'the shared pool is untouched'); assert.deepEqual(x.r.headline_calls, { used: 1, allowed: 2 });
  assert.equal(p.stage.headline, 'La batterie qui vous suit partout', 'the model\'s own words, the first candidate that passes every rule');
  assert.equal(x.s.port.caps.at(-1), 400, 'the headline call carries its own small output cap'); assert.ok(x.s.port.caps.slice(0, 5).every((c) => c === null), 'ordinary stage calls keep the port cap');
  assert.match(x.s.port.systems.at(-1), /"La batterie noire devient un prolongement du corps en déplacement": 65 characters, 10 words/, 'the measured lengths are fed back');
  assert.match(x.s.port.systems.at(-1), /"Pas de recherche, pas de stress — juste un geste actif et une recharge": 70 characters, 14 words/);
  const found = headlineStep(x, 'HEADLINE_REPAIR'); assert.equal(found.length, 1); assert.equal(found[0].outcome, 'HEADLINE_FOUND');
  assert.equal(headlineStep(x, 'STAGE_HEADLINE_APPLIED')[0].outcome, 'STAGED'); assert.equal(headlineStep(x, 'STAGE')[0].outcome, 'ERROR', 'the refusal stays visible in the trace');
});

test('HEADLINE REPAIR e2e: it works with an EMPTY repair pool (the exact starvation of the real trial), where the old behaviour stopped the run', SLOW, async () => {
  const before = await runPipe({ stageOver: PLAN8_HEADLINE }, { maxRepairCalls: 0 });
  stoppedBeforeAnyImage(before, BRAIN_ERROR.TEXT_INVALID); assert.equal(before.r.error.field, 'stage.headline'); // the code of the real trial: 65 characters is over the 60 of the spec
  const after = await runPipe({ stageOver: PLAN8_HEADLINE, headline: () => ({ headlines: ['Le noir, sans détour'] }) }, { maxRepairCalls: 0, maxHeadlineCalls: 2 });
  assert.equal(finished(after).stage.headline, 'Le noir, sans détour'); assert.equal(after.r.repairs.used, 0);
});

test('HEADLINE REPAIR e2e: a first answer that is garbage, then a second call that is fed the rejects of the first and succeeds', SLOW, async () => {
  const x = await runPipe({ stageOver: PLAN8_HEADLINE, headline: (n) => (n === 1 ? 'je ne sais pas écrire du json' : { headlines: ['Un titre bien trop long pour tenir dans la limite des huit mots', 'Silence, énergie, noir'] }) }, { maxRepairCalls: 0, maxHeadlineCalls: 2 });
  assert.equal(finished(x).stage.headline, 'Silence, énergie, noir');
  assert.deepEqual(x.s.port.calls.slice(-2), ['HEADLINE', 'HEADLINE']); assert.deepEqual(x.r.headline_calls, { used: 2, allowed: 2 });
  assert.deepEqual(headlineStep(x, 'HEADLINE_REPAIR').map((t) => t.outcome), ['NO_VALID_HEADLINE', 'HEADLINE_FOUND']);
});

test('HEADLINE REPAIR e2e: no valid candidate within the allowance -> the usual honest stop before any image; the customer copy was never cut or rewritten', SLOW, async () => {
  const x = await runPipe({ stageOver: PLAN8_HEADLINE, headline: () => ({ headlines: ['Dès 19 euros', 'Le meilleur du noir', 'Titre de test'] }) }, { maxRepairCalls: 0, maxHeadlineCalls: 2 });
  stoppedBeforeAnyImage(x, BRAIN_ERROR.TEXT_INVALID); assert.equal(x.r.error.field, 'stage.headline');
  assert.deepEqual(x.s.port.calls.filter((c) => c === 'HEADLINE'), ['HEADLINE', 'HEADLINE'], 'never more than the allowance'); assert.equal(headlineStep(x, 'STAGE_HEADLINE_APPLIED').length, 0);
});

test('HEADLINE REPAIR e2e: when the pool still has a repair and the dedicated call finds nothing, the usual shared repair still applies afterwards', SLOW, async () => {
  const x = await runPipe({ stageOver: (c, n) => (n === 1 ? PLAN8_HEADLINE : {}), headline: () => ({ headlines: ['Dès 19 euros'] }) }, { maxRepairCalls: 2, maxHeadlineCalls: 1 });
  finished(x); assert.deepEqual(x.s.port.calls, ['FRAME', 'IDEATE', 'SELECT', 'ART_DIRECT', 'STAGE', 'HEADLINE', 'STAGE']); assert.equal(x.r.repairs.used, 1);
});

test('HEADLINE REPAIR e2e: a valid headline does not rescue another violation of the stage: the rest of the stage is validated again, nothing is let through', SLOW, async () => {
  const bad = { ...PLAN8_HEADLINE, props: [{ shape: 'BLOCK', material: 'CONCRETE', placement: 'BESIDE_RIGHT', scale: 'LOW', reason: 'Zephyr quartz lantern plugh' }] };
  const x = await runPipe({ stageOver: bad, headline: () => ({ headlines: ['Le noir, sans détour'] }) }, { maxRepairCalls: 0, maxHeadlineCalls: 2 });
  stoppedBeforeAnyImage(x); assert.equal(headlineStep(x, 'STAGE_HEADLINE_APPLIED')[0].outcome, 'ERROR', JSON.stringify(headlineStep(x, 'STAGE_HEADLINE_APPLIED')[0].detail));
});

test('HEADLINE REPAIR e2e: a valid headline is never touched: no dedicated call is made when the model\'s own answer passes', SLOW, async () => {
  const x = await runPipe({ headline: () => { throw new Error('must not be called'); } }, { maxHeadlineCalls: 2 });
  finished(x); assert.deepEqual(x.s.port.calls, ['FRAME', 'IDEATE', 'SELECT', 'ART_DIRECT', 'STAGE']); assert.deepEqual(x.r.headline_calls, { used: 0, allowed: 2 });
});

test('HEADLINE REPAIR e2e: a provider failure inside the dedicated call still stops the run (no silent retry), before any image', SLOW, async () => {
  const x = await runPipe({ stageOver: PLAN8_HEADLINE, headline: () => { throw Object.assign(new Error('provider down'), { code: 'PROVIDER_DOWN' }); } }, { maxRepairCalls: 2, maxHeadlineCalls: 2 });
  assert.equal(x.r.status, RUN_STATUS.STOPPED_ERROR); assert.equal(x.s.provider.posts.length, 0, 'no image was bought'); assert.equal(x.s.port.calls.filter((c) => c === 'HEADLINE').length, 1);
});

// ---- THE REAL ANSWERS of trial-aba27932ce35e581 (2026-11-03) replayed through the whole pipeline: real local engines, simulated image provider, the real battery product facts.
// Free and offline. A stage whose recorded answers are used up is NOT invented: the replay throws, like the real trial's call cap did.
const RECORDED_DIR = new URL('./fixtures/creative-autonomy/recorded-trial-aba27932/', import.meta.url);
const rec = (name) => readFileSync(new URL(name, RECORDED_DIR), 'utf8');
const RECORDED = { FRAME: [rec('01-FRAME.txt')], IDEATE: [rec('02-IDEATE.txt'), rec('03-IDEATE_REPAIR.txt')], SELECT: [rec('04-SELECT.txt')], ART_DIRECT: [rec('05-ART_DIRECT.txt'), rec('06-ART_DIRECT_REPAIR.txt')], STAGE: [rec('07-STAGE.txt')] };
const BATTERIE = JSON.parse(readFileSync(new URL('./fixtures/creative-autonomy/shopify-batterie-mini-noir.json', import.meta.url), 'utf8'));
const REAL_BATTERY = { recorded: RECORDED, inputOver: { product: BATTERIE.product, variantTitle: 'Noir / 10000mAh', readAt: BATTERIE.read_at, objective: 'Faire découvrir la batterie Mini noire aux clients qui voyagent et passent la journée dehors' } };

test('REAL ANSWERS replayed, as the real trial ran them (no dedicated headline call): the failure of 2026-11-03 is reproduced offline, field and code included', SLOW, async () => {
  const x = await runPipe({ ...REAL_BATTERY }, { maxRepairCalls: 2 });
  assert.equal(x.r.status, RUN_STATUS.STOPPED_ERROR); assert.equal(x.s.provider.posts.length, 0, 'no image was bought');
  const stage = headlineStep(x, 'STAGE')[0]; assert.equal(stage.outcome, 'ERROR'); assert.equal(stage.detail.code, BRAIN_ERROR.TEXT_INVALID); assert.equal(stage.detail.field, 'stage.headline');
  assert.deepEqual(x.s.port.calls.slice(0, 7), ['FRAME', 'IDEATE', 'IDEATE', 'SELECT', 'ART_DIRECT', 'ART_DIRECT', 'STAGE'], 'the same seven calls as the real trial'); assert.equal(x.r.repairs.used, 2, 'the shared pool was spent before STAGE');
  assert.equal(headlineStep(x, 'FALLBACK')[0].outcome, 'NEXT_ELIGIBLE_CONCEPT', 'and the fallback found nothing left to call, as in the real trial');
});

test('REAL ANSWERS replayed with the dedicated headline call: the same seven recorded calls, ONE small headline call, and a finished image of the real product concept', SLOW, async () => {
  const x = await runPipe({ ...REAL_BATTERY, headline: () => ({ headlines: ['Le geste qui recharge', 'Toujours à portée de main', 'Prête quand vous l’êtes'] }) }, { maxRepairCalls: 2, maxHeadlineCalls: 1 });
  const p = finished(x);
  assert.deepEqual(x.s.port.calls, ['FRAME', 'IDEATE', 'IDEATE', 'SELECT', 'ART_DIRECT', 'ART_DIRECT', 'STAGE', 'HEADLINE']); assert.equal(x.s.port.calls.length, 8, 'exactly the 8 text calls of the plan');
  assert.equal(x.r.repairs.used, 2); assert.deepEqual(x.r.headline_calls, { used: 1, allowed: 1 });
  assert.equal(p.stage.headline, 'Le geste qui recharge'); assert.equal(p.concept.concept_id, 'cnc_13e32ed918bb5562293d5db3e13db97b', 'the concept the real model and Nordla chose');
  const real = JSON.parse(rec('07-STAGE.txt')); assert.equal(p.stage.backdrop, real.backdrop); assert.equal(p.stage.key_light.purpose, real.key_light.purpose); assert.deepEqual(p.stage.props.map((q) => q.reason), real.props.map((q) => q.reason), 'everything but the headline is the real model\'s own stage');
  assert.match(x.s.port.systems.at(-1), /65 characters, 10 words/, 'the real measured lengths are what the model is told');
  assert.equal(x.s.port.caps.at(-1), 400);
});

// ---- A REPAIR RESERVED FOR THE STAGE. In the last two real runs the shared pool (2) was spent by IDEATE and ART_DIRECT, leaving STAGE with nothing. `reservedRepairs: { STAGE: 1 }` keeps
// that slot for the stage: no other stage (nor a protocol re-ask) can take it, and the stage can always use it. Total allowance unchanged: maxRepairCalls.
const ONE_ELIGIBLE = [{}, REJECT, REJECT]; // a single eligible concept: no fallback hides what a refusal does
const artBadOnce = (c, n) => (n === 1 ? { narrative_elements: [{ element: 'A glowing screen resting on the bench', reason: c.visual_metaphor, zone: 'BACKGROUND' }, { element: 'a second element of the set', reason: c.story, zone: 'FOREGROUND' }] } : {});
const stageBadOnce = (c, n) => (n === 1 ? { headline: 'La batterie qui répond avant que vous ne demandiez' } : {});

test('RESERVED REPAIR e2e: the contrast. Without a reservation ART_DIRECT takes the only repair and the stage that needs one is refused; with one reserved for the stage, both are served', SLOW, async () => {
  const before = await runPipe({ perConcept: ONE_ELIGIBLE, artOver: artBadOnce, stageOver: stageBadOnce }, { maxRepairCalls: 1 });
  stoppedBeforeAnyImage(before, BRAIN_ERROR.RULE_VIOLATION); assert.equal(before.r.error.field, 'stage.headline'); assert.equal(before.r.repairs.used, 1, 'the only repair went to ART_DIRECT');
  const after = await runPipe({ perConcept: ONE_ELIGIBLE, artOver: artBadOnce, stageOver: stageBadOnce }, { maxRepairCalls: 2, reservedRepairs: { STAGE: 1 } });
  finished(after); assert.equal(after.r.repairs.used, 2); assert.deepEqual(after.r.repairs.reserved, { STAGE: 1 });
  assert.deepEqual(after.s.port.calls, ['FRAME', 'IDEATE', 'SELECT', 'ART_DIRECT', 'ART_DIRECT', 'STAGE', 'STAGE']);
});

test('RESERVED REPAIR e2e: another stage can NEVER take the reserved slot (ART_DIRECT is refused with the whole pool reserved), and nothing was spent', SLOW, async () => {
  const x = await runPipe({ perConcept: ONE_ELIGIBLE, artOver: artBadOnce }, { maxRepairCalls: 1, reservedRepairs: { STAGE: 1 } });
  stoppedBeforeAnyImage(x, BRAIN_ERROR.FORBIDDEN_CONTENT); assert.equal(x.r.repairs.used, 0, 'the reserved repair is still there');
  assert.equal(x.r.trace.filter((t) => t.step === 'ART_DIRECT_REPAIR').length, 0); assert.deepEqual(x.s.port.calls, ['FRAME', 'IDEATE', 'SELECT', 'ART_DIRECT']);
});

test('RESERVED REPAIR e2e: the stage CAN use its reserved slot when the rest of the pool is gone', SLOW, async () => {
  const x = await runPipe({ perConcept: ONE_ELIGIBLE, stageOver: stageBadOnce }, { maxRepairCalls: 1, reservedRepairs: { STAGE: 1 } });
  finished(x); assert.equal(x.r.repairs.used, 1); assert.deepEqual(x.s.port.calls, ['FRAME', 'IDEATE', 'SELECT', 'ART_DIRECT', 'STAGE', 'STAGE']);
});

test('RESERVED REPAIR e2e: a protocol re-ask (malformed JSON) is a repair too and cannot take the reserved slot either; with one more slot it is served', SLOW, async () => {
  const recorded = { FRAME: ['this is not json at all', JSON.stringify(frameAnswer())] };
  const refused = await runPipe({ recorded, perConcept: ONE_ELIGIBLE }, { maxRepairCalls: 1, reservedRepairs: { STAGE: 1 } });
  assert.equal(refused.r.status, RUN_STATUS.STOPPED_ERROR); assert.equal(refused.r.error.code, 'BRAIN_PORT_FAILED'); assert.deepEqual(refused.s.port.calls, ['FRAME'], 'the re-ask was refused BEFORE being sent'); assert.equal(refused.r.repairs.used, 0); assert.equal(refused.s.provider.posts.length, 0);
  const served = await runPipe({ recorded, perConcept: ONE_ELIGIBLE }, { maxRepairCalls: 2, reservedRepairs: { STAGE: 1 } });
  finished(served); assert.equal(served.r.repairs.used, 1);
});

test('RESERVED REPAIR e2e: the REAL answers of the failed trial, with 3 repairs and 1 reserved for the stage: the two early repairs are served and the reserved one is still there', SLOW, async () => {
  const x = await runPipe({ ...REAL_BATTERY, headline: () => ({ headlines: ['Le geste qui recharge'] }) }, { maxRepairCalls: 3, reservedRepairs: { STAGE: 1 }, maxHeadlineCalls: 1 });
  finished(x); assert.equal(x.r.repairs.used, 2); assert.deepEqual(x.r.repairs, { used: 2, allowed: 3, reserved: { STAGE: 1 } });
});

test('RESERVED REPAIR: a reservation that cannot exist is refused before anything runs (negative, fractional, unknown stage, more than the pool)', async () => {
  for (const bad of [{ STAGE: -1 }, { STAGE: 1.5 }, { NOT_A_STAGE: 1 }, { STAGE: 3 }, { STAGE: 1, ART_DIRECT: 1, IDEATE: 1 }, 'STAGE', []]) {
    const s = setup(); await assert.rejects(() => runAutonomous({ input: s.input, ports: s.ports, engines: s.engines, workdir: s.workdir, produce: 'SELECTED', maxRepairCalls: 2, reservedRepairs: bad }), TypeError, JSON.stringify(bad));
  }
});

test('n = 1 (the trial plan): ONE provider call carrying n = 1, the plate and the same model, endpoint and size; one image + the reference image reserved and settled', SLOW, async () => {
  const s = setup({ variants: 1, answer: ['good'] });
  const r = await runAutonomous({ input: s.input, ports: s.ports, engines: s.engines, workdir: s.workdir, produce: 'SELECTED' });
  assert.equal(r.status, RUN_STATUS.PROPOSALS_READY_FOR_OWNER, JSON.stringify(r.error ?? r.trace.filter((t) => t.outcome === 'ERROR')));
  assert.equal(s.provider.posts.length, 1);
  const { body, url } = s.provider.posts[0];
  assert.equal(url, 'https://ws-test-img-0001.eu-central-1.maas.aliyuncs.com/api/v1/services/aigc/multimodal-generation/generation');
  assert.equal(body.model, 'qwen-image-3.0-pro'); assert.equal(body.parameters.n, 1); assert.equal(body.parameters.size, '1080*1350');
  assert.equal(body.parameters.prompt_extend, false); assert.equal(body.parameters.watermark, false);
  assert.equal(body.input.messages[0].content.length, 2, 'exactly one reference image and one text part');
  assert.match(body.input.messages[0].content[0].image, /^data:image\/png;base64,/);
  const snap = s.budget.snapshot();
  assert.equal(snap.images, 1); assert.equal(snap.reserved_eur, 0);
  assert.ok(Math.abs(snap.settled_eur - (ALIBABA_PRICE_USD.image_1k + ALIBABA_PRICE_USD.image_input)) < 1e-9, JSON.stringify(snap));
  assert.equal(r.proposals[0].scene.variants.length, 1); assert.equal(r.proposals[0].scene.chosen_variant, 1);
  assert.equal(r.published, false);
});

// ---- REAL FAILURE OF 2026-11-05 (plan trial-e6bc58f0c58bb717): the STAGE answer put a BLOCK beneath (plinth rule), the single repair made it a PLINTH but wrote the prop reason in English,
// without a word of the French concept (PROP_REASON_IN_THE_CONCEPT) and the run stopped before the image call. With the plan's SECOND stage repair the run goes on; if that one also fails it stops safely.
const PLINTH_REPAIR = (c, n, reason2) => (n === 1 ? { props: [{ shape: 'CYLINDER', material: 'CONCRETE', placement: 'BENEATH', scale: 'LOW', reason: c.visual_metaphor }] }
  : { props: [{ shape: 'PLINTH', material: 'CONCRETE', placement: 'BENEATH', scale: 'LOW', reason: n === 2 ? 'A low concrete plinth grounds the product physically and visually' : reason2(c) }] });
const runStage = async (reason2, { allowTwo = true } = {}) => {
  const s = setup({ conceptsRaw: FR_CONCEPTS, stageOver: (c, n) => PLINTH_REPAIR(c, n, reason2) });
  const r = await runAutonomous({ input: s.input, ports: s.ports, engines: s.engines, workdir: s.workdir, produce: 'SELECTED', maxRepairCalls: 3,
    ...(allowTwo ? { reservedRepairs: { STAGE: 2 }, repairsPerStage: { STAGE: 2 } } : { reservedRepairs: { STAGE: 1 } }) });
  return { s, r };
};

test('2026-11-05 failure reproduced, ONE repair only (the old plan): the English prop reason stops the run at STAGE_REPAIR, no image is bought', SLOW, async () => {
  const { s, r } = await runStage((c) => c.visual_metaphor, { allowTwo: false });
  assert.equal(r.status, RUN_STATUS.STOPPED_ERROR); assert.equal(r.error.code, BRAIN_ERROR.RULE_VIOLATION); assert.match(r.error.reason ?? r.error.message ?? '', /no reason in the concept/);
  assert.equal(s.provider.posts.length, 0); assert.equal(s.budget.snapshot().images, 0);
  assert.equal(r.trace.filter((t) => t.step === 'STAGE_REPAIR').length, 1);
});

test('2026-11-05 failure, SECOND stage repair (the new plan): the second repair is anchored on the French concept, the run reaches the image stage and buys exactly one image call', SLOW, async () => {
  const { s, r } = await runStage((c) => c.visual_metaphor);
  assert.equal(r.status, RUN_STATUS.PROPOSALS_READY_FOR_OWNER, JSON.stringify(r.error ?? r.trace.filter((t) => t.outcome === 'ERROR')));
  assert.equal(r.trace.filter((t) => t.step === 'STAGE_REPAIR').length, 2); assert.equal(r.repairs.used, 2); assert.ok(r.repairs.used <= r.repairs.allowed && r.repairs.allowed === 3);
  assert.equal(s.provider.posts.length, 1, 'ONE image provider call'); assert.equal(s.budget.snapshot().images, s.provider.posts[0].body.parameters.n, 'the images bought are the images asked for in the ONE call');
  assert.deepEqual(pngSize(readFileSync(r.proposals[0].image)), { w: 1080, h: 1350 });
  assert.equal(r.proposals[0].technical_quality.product_fidelity.pass, true, 'the product-fidelity proof still applies to the finished image');
});

test('2026-11-05 failure, the SECOND repair ALSO fails: the run stops safely at STAGE_REPAIR, never a third call, no image bought, no money for an image', SLOW, async () => {
  const { s, r } = await runStage(() => 'Another English reason with no word of the concept at all');
  assert.equal(r.status, RUN_STATUS.STOPPED_ERROR); assert.equal(r.error.code, BRAIN_ERROR.RULE_VIOLATION);
  assert.equal(r.trace.filter((t) => t.step === 'STAGE_REPAIR').length, 2, 'exactly two repairs');
  assert.equal(s.port.calls.filter((c) => c === 'STAGE').length, 3, '1 stage call + 2 repairs, never a third');
  assert.equal(s.provider.posts.length, 0); assert.equal(s.budget.snapshot().images, 0); assert.equal(s.budget.snapshot().reserved_eur, 0);
});

// ---- ENVIRONMENT FIRST (V1 product-fidelity fix, 2026-11-05): the model never sees the product; Nordla composites the authentic pixels at the position the STAGE decided
import { buildProductEditPrompt as __buildPrompt } from '../src/marketing-creative/alibaba/qwen-image-edit.js';
const envScene = async ({ answer = ['clean', 'occupied'], stageOver = {}, artOver } = {}) => {
  const s = setup({ variants: 2, answer, stageOver, ...(artOver ? { artOver } : {}), sceneOpts: { productless: true } });
  const r = await runAutonomous({ input: s.input, ports: s.ports, engines: s.engines, workdir: s.workdir, produce: 'SELECTED', maxRepairCalls: 2 });
  return { s, r };
};

test('ENVIRONMENT FIRST: the plate has NO product pixel (a flat neutral frame) and the same geometry as the plate with the product', SLOW, () => {
  const photo = syntheticPhoto(); const d = mkdtempSync(join(tmpdir(), 'scene-empty-'));
  execFileSync(PY, [join(ROOT, 'scripts/creative-autonomy/examine_product.py'), photo.path, d]);
  const stage = stageAnswer({ visual_metaphor: 'x' }); writeFileSync(join(d, 'stage.json'), JSON.stringify(stage));
  const args = (out, extra = []) => [join(ROOT, 'scripts/creative-autonomy/scene_plate.py'), join(d, 'examen.json'), join(d, 'produit_rgba.png'), join(d, 'stage.json'), '1080', '1350', join(d, out), ...extra];
  const full = JSON.parse(execFileSync(PY, args('plate_full.png')).toString()); const empty = JSON.parse(execFileSync(PY, args('plate_empty.png', ['--empty'])).toString());
  assert.deepEqual([empty.bottom_front, empty.top_front, empty.box], [full.bottom_front, full.top_front, full.box], 'the reserved area is exactly where the product would have been');
  assert.equal(empty.productless, true); assert.equal(full.productless, undefined);
  const flat = execFileSync(PY, ['-c', `import sys,numpy as np
from PIL import Image
a=np.asarray(Image.open(sys.argv[1]).convert('RGB'));print(int(a.min()),int(a.max()))`, join(d, 'plate_empty.png')]).toString().trim();
  assert.equal(flat, `${empty.plate_grey} ${empty.plate_grey}`, 'every pixel of the frame sent to the provider is the same neutral grey: no product pixel');
});

test('ENVIRONMENT FIRST: the provider prompt asks for an environment with a clear reserved area, never "keep the real product", and carries no product', () => {
  const req = buildSceneRequest({ concept: CONCEPTS[0], artDirection: JSON.parse(JSON.stringify({ atmosphere: 'calm', material_language: 'concrete', lighting_intent: 'window light', depth_model: 'LAYERED_DEPTH', negative_space_strategy: 'SURROUNDING_REST', narrative_elements: [{ element: 'a worn concrete step', reason: 'x', zone: 'FOREGROUND' }, { element: 'a hand reaching toward the cable', reason: 'x', zone: 'MIDGROUND' }], realism: 'PHOTOREALISTIC', forbidden_decorative_noise: [] })),
    stage: { camera: { height: 'PRODUCT_CENTER', framing: 'MEDIUM', product_position: 'LEFT_THIRD' }, key_light: { side: 'LEFT', temperature: 'COOL' }, backdrop: 'WALL_AND_FLOOR', backdrop_tone: 'CHARCOAL', floor_finish: 'MATTE' }, width: 1080, height: 1350, n: 2, productless: true,
    zone: { canvas: [1080, 1350], box: { x0: 150, y0: 689, w: 330, h: 445 } } });
  assert.equal(req.kind, 'ENVIRONMENT'); assert.equal(req.execution.product_in_reference, false);
  const { prompt, negative_prompt: negative } = __buildPrompt(req);
  assert.match(prompt, /empty neutral frame/); assert.match(prompt, /Reserved area: an empty area of the floor where an object will stand later, between 14% and 44% of the frame width/);
  assert.doesNotMatch(prompt, /real product|keep the real/i); assert.doesNotMatch(prompt, /reaching toward the cable/, 'a narrative element with a hand is never sent');
  assert.deepEqual(req.execution.people_or_hands_withheld, ['a hand reaching toward the cable'], 'V1: no hand touches or crowds the product; the withheld element is recorded');
  assert.match(negative, /hand/); assert.match(negative, /product/);
});

test('ENVIRONMENT FIRST end to end: the model draws a room (no product), the calm one is chosen, the AUTHENTIC pixels are composited at the decided place and survive unchanged, with a contact shadow', SLOW, async () => {
  const { s, r } = await envScene();
  assert.equal(r.status, RUN_STATUS.PROPOSALS_READY_FOR_OWNER, JSON.stringify(r.error ?? r.trace.filter((t) => t.outcome === 'ERROR')));
  assert.equal(s.provider.posts.length, 1); const { body } = s.provider.posts[0];
  assert.equal(body.parameters.n, 2);
  const sent = Buffer.from(body.input.messages[0].content[0].image.split(',')[1], 'base64');
  const pixels = execFileSync(PY, ['-c', `import sys,io,numpy as np
from PIL import Image
a=np.asarray(Image.open(io.BytesIO(sys.stdin.buffer.read())).convert('RGB'));print(int(a.min()),int(a.max()))`], { input: sent }).toString().trim().split(' ');
  assert.equal(pixels[0], pixels[1], 'the frame sent to the provider is flat: not one product pixel');
  assert.doesNotMatch(body.input.messages[0].content[1].text, /real product/i);
  const sc = r.proposals[0].scene;
  assert.equal(sc.chosen_variant, 1); assert.deepEqual(sc.variants.map((v) => v.pass), [true, false]);
  // C3: the room with a compact object in the reserved area is refused with the SPECIFIC reason (it can no longer slide away from the object); PRODUCT_ZONE_NOT_EMPTY stays for non-object structure
  assert.ok(sc.variants[1].rejections.includes('PARASITE_OBJECT_NEAR_PRODUCT'), JSON.stringify(sc.variants[1]));
  assert.deepEqual([sc.variants[0].alignment.dx, sc.variants[0].alignment.dy, sc.variants[0].alignment.scale], [0, 0, 1], 'no search: the product goes exactly where Nordla decided');
  // THE PIXEL PROOF: the authentic product pixels of the finished image equal the photo's, at the plate geometry
  const tq = r.proposals[0].technical_quality;
  assert.equal(tq.product_fidelity.pass, true, JSON.stringify(tq)); assert.ok(tq.product_fidelity.max_level_difference_after_removing_layers <= 2);
  assert.equal(r.proposals[0].scene.source_photo_transmitted ?? 'NONE_EMPTY_FRAME_ONLY', 'NONE_EMPTY_FRAME_ONLY');
  assert.deepEqual(pngSize(readFileSync(r.proposals[0].image)), { w: 1080, h: 1350 });
  const snap = s.budget.snapshot(); assert.equal(snap.images, 2); assert.ok(Math.abs(snap.settled_eur - (2 * ALIBABA_PRICE_USD.image_1k + ALIBABA_PRICE_USD.image_input)) < 1e-9, JSON.stringify(snap));
  // C4: the run leaves the manual review pack beside the proposal (optional, never a gate): composite without title, crops, two separate facts, empty manual verdicts
  const rv = r.proposals[0].review; assert.ok(rv && rv.kind === 'REVIEW_PACK_C4', JSON.stringify(rv));
  assert.notEqual(rv.ancrage_boitier.status, 'NON_MESURE', 'the run carries the body anchoring from the plate to the decor meta (the review pack measures it)'); assert.notEqual(rv.contact_decor.status, 'NON_MESURE');
  assert.equal(rv.automatic_ranking, false); assert.equal(rv.verdicts.impact_visuel.jugement, null); assert.equal(rv.verdicts.decision_publication.decision, null);
  assert.ok([rv.ancrage_boitier.FACT, rv.contact_decor.FACT].every(Boolean) && rv.ancrage_boitier.FACT !== rv.contact_decor.FACT);
  assert.equal(rv.contact_decor.verified_in_image, rv.contact_decor.status === 'SUPPORT_CONFIRMED', 'verified only when the MEASURE on the decor confirms it, never because the request described it');
  assert.ok(existsSync(join(dirname(r.proposals[0].image), 'revue', '1-sans-titre.png')) && existsSync(join(dirname(r.proposals[0].image), 'revue', 'revue.html')));
  assert.equal(r.published, false);
});

test('ENVIRONMENT FIRST: when every room has an object in the reserved area, the run stops safely (nothing composited over clutter, no second paid call)', SLOW, async () => {
  const { s, r } = await envScene({ answer: ['occupied', 'occupied'] });
  assert.equal(r.status, RUN_STATUS.STOPPED_ERROR); assert.match(String(r.error?.message ?? r.error?.reason ?? ''), /NO_VARIANT_PASSED|PRODUCT_ZONE_NOT_EMPTY/);
  assert.equal(s.provider.posts.length, 1, 'ONE paid call, never another');
});

test('ENVIRONMENT FIRST (real run 2026-11-05): the sentences written by a model that KNEW the product never reach the image model, in English or French: no casing, display, device, cord, hand, battery; rooms, light and materials stay', () => {
  const { prompt } = __buildPrompt(buildSceneRequest({ concept: { central_idea: 'La batterie dans la main, l’écran affiche 100%', visual_metaphor: 'Un cordon tendu comme une corde de sauvetage' },
    artDirection: { atmosphere: 'A moment of decisive departure. A single fluid motion bridges intention and action.', material_language: 'Raw concrete and unfinished wood provide tactile grounding; the matte black casing reads as engineered minimalism; the digital display offers the only luminous interruption.',
      lighting_intent: 'Directional side light reveals the contour of the hand and the subtle relief of the device; it also keeps the wall dark.', depth_model: 'LAYERED_DEPTH', negative_space_strategy: 'DIRECTIONAL_LEAD', realism: 'PHOTOREALISTIC',
      narrative_elements: [{ element: 'The digital display lit with a clear numerical value', zone: 'MIDGROUND' }, { element: 'A band of grey light on the concrete wall', zone: 'BACKGROUND' }, { element: 'Une main qui saisit un cordon tour de cou', zone: 'FOREGROUND' }], forbidden_decorative_noise: [] },
    stage: { camera: { height: 'PRODUCT_CENTER', framing: 'MEDIUM', product_position: 'LEFT_THIRD' }, key_light: { side: 'LEFT', temperature: 'COOL' }, backdrop: 'WALL_AND_FLOOR', backdrop_tone: 'DEEP_BLACK', floor_finish: 'MATTE',
      wanted_but_not_available: ['Une main réelle en mouvement capturée en ralenti', 'Un cordon tour de cou en pleine oscillation'] }, width: 1080, height: 1350, n: 2, productless: true, zone: { canvas: [1080, 1350], box: { x0: 150, y0: 689, w: 330, h: 445 } } }));
  assert.doesNotMatch(prompt, /(casing|display|screen|device|batter|cord|cordon|lanyard|numerical|digital|écran)/i);
  // the only mentions of a hand / person / object are in the instruction to keep the reserved area clear
  const outsideClearance = prompt.replace(/Reserved area:[^]*?overlaps it\./, '').replace(/Do not add any text[^]*$/, '');
  assert.doesNotMatch(outsideClearance, /(hand|hands|person|people|object|casing|display|device|battery|cord)/i, outsideClearance);
  assert.match(prompt, /concrete/); assert.match(prompt, /wood/); assert.match(prompt, /wall/); assert.match(prompt, /side light|key light comes from the left/);
});

// ---------------------------------------------------------------------------------------------------------------------------------------------------------------
// LOT B (2026-11-07): the "produit visible" mode in Creator's NORMAL path (runAutonomous + createSceneEngine). Same real local engines, same simulated provider.
const PV_FX = (f) => JSON.parse(readFileSync(new URL(`./fixtures/creative-autonomy/${f}`, import.meta.url), 'utf8'));
const pvOption = () => ({ productVisible: { definition: PV_FX('product-sheets/gourde-tyeso.json'), snapshots: { 'shopify-gourde-tyeso.json': PV_FX('shopify-gourde-tyeso.json') } } });

test('lot B: the normal path in PRODUCT_VISIBLE mode: decisions transmitted with proof, the model SEES the product, readability flagged in the review, one paid call', SLOW, async () => {
  const s = setup({ sceneOpts: pvOption(), stageOver: { key_light: { kind: 'STRIP', side: 'FRONT', intensity: 'MEDIUM', temperature: 'COOL', purpose: 'test double' } } });
  const r = await runAutonomous({ input: s.input, ports: s.ports, engines: s.engines, workdir: s.workdir, produce: 'SELECTED' });
  assert.equal(r.status, RUN_STATUS.PROPOSALS_READY_FOR_OWNER, JSON.stringify(r.error ?? r.trace.filter((t) => t.outcome === 'ERROR')));
  // ART_DIRECT was asked in the product-visible mode, with the measured facts of the product
  const artSystem = s.port.systems.find((x) => x.includes('art director')) ?? '';
  assert.match(artSystem, /generator will SEE the real product/);
  // ONE paid call; the prompt is the product-visible one and carries the readability sentence; the brand's bare "text/logo" negatives became a targeted ban
  assert.equal(s.provider.posts.length, 1);
  const { body } = s.provider.posts[0]; const positive = body.input.messages[0].content[1].text;
  assert.match(positive, /image 1/); assert.match(positive, /Keep the outline of the product in image 1 clearly distinct/);
  assert.match(body.parameters.negative_prompt, /added text/); assert.equal(body.parameters.prompt_extend, false);
  // the proof of transmission travels with the proposal and the trace: every excerpt re-read from the prompt
  const pv = r.proposals[0].product_visible;
  assert.equal(pv.mode, 'PRODUCT_VISIBLE'); assert.equal(pv.transmission_ok, true); assert.ok(pv.transmission_checked >= 10, `checked ${pv.transmission_checked}`);
  const written = JSON.parse(readFileSync(join(dirname(r.proposals[0].image), 'product_visible_request.json'), 'utf8'));
  for (const e of written.transmission) assert.equal(written.prompt.slice(e.span[0], e.span[1]), e.prompt_excerpt, `${e.field} is where the record says it is`);
  assert.ok(r.trace.find((t) => t.step === 'RENDER').detail.product_visible, 'the trace says the mode');
  // the authentic pixels are restored and the review carries the readability row (a flag for the owner, never a rejection)
  assert.equal(r.proposals[0].technical_quality.product_fidelity.pass, true);
  const lis = r.proposals[0].review?.lisibilite_contour ?? null;
  assert.ok(lis, 'the review pack has the readability row'); assert.equal(lis.rejects, false); assert.notEqual(lis.status, 'Non mesurée', JSON.stringify(lis).slice(0, 300));
});

test('lot B: a scene element that names the product is refused BEFORE any paid call', SLOW, async () => {
  const s = setup({ sceneOpts: pvOption(), artOver: () => ({ narrative_elements: [{ element: 'a second bottle standing at the back of the bench', reason: 'elle prolonge la ligne du banc', zone: 'BACKGROUND' }] }) }); // generator-bound text in English (PRODUCT_VISIBLE mode); the reason keeps the language of the concept
  const r = await runAutonomous({ input: s.input, ports: s.ports, engines: s.engines, workdir: s.workdir, produce: 'SELECTED' });
  assert.equal(r.status, RUN_STATUS.STOPPED_ERROR); assert.equal(s.provider.posts.length, 0, 'nothing was sent');
  assert.equal(s.budget.snapshot().images, 0);
});

test('lot B: a decision that depicts a HELD claim of the product sheet stops the run before the paid call', SLOW, async () => {
  const held = 'low bluish raking light'; // a wording the owner has not confirmed (held in the sheet; any wording works for the mechanism)
  const opt = pvOption(); opt.productVisible.definition = { ...opt.productVisible.definition, held_wordings: [...(opt.productVisible.definition.held_wordings ?? []), held] };
  const s = setup({ sceneOpts: opt, artOver: () => ({ atmosphere: 'A low bluish raking light on the bench, calm and sharp' }) });
  const r = await runAutonomous({ input: s.input, ports: s.ports, engines: s.engines, workdir: s.workdir, produce: 'SELECTED' });
  assert.equal(r.status, RUN_STATUS.STOPPED_ERROR); assert.equal(r.error.code, 'HELD_CLAIM_DEPICTED', JSON.stringify(r.error)); assert.equal(s.provider.posts.length, 0, 'nothing was sent'); assert.equal(s.budget.snapshot().images, 0);
});

// ---- SUPPORT CHECK wired into the engine (2026-11-08): the surface the decor DREW must lie under the planned point of the base
const supportExec = (outcome, extra = {}) => (bin, args, opts) => (String(args[0]).endsWith('support_check.py') ? Promise.resolve({ stdout: `${JSON.stringify({ outcome, reason: outcome === 'INCOMPATIBLE' ? 'BASE_BELOW_THE_FRONT_EDGE' : 'DIAGONAL_EDGE', detail: 'test double', ...extra })}\n`, stderr: '' }) : __run(bin, args, opts));
const supportScene = async (exec) => {
  const s = setup({ variants: 2, answer: ['clean', 'clean'], exec, sceneOpts: { productless: true } });
  const r = await runAutonomous({ input: s.input, ports: s.ports, engines: s.engines, workdir: s.workdir, produce: 'SELECTED', maxRepairCalls: 2 });
  return { s, r };
};

test('SUPPORT CHECK: a variant measured SUPPORT_INCOMPATIBLE is refused by the engine BEFORE composition; the run stops with the evidence, nothing is proposed as ready', SLOW, async () => {
  const { s, r } = await supportScene(supportExec('INCOMPATIBLE', { gap_px: 202 }));
  assert.equal(r.status, RUN_STATUS.STOPPED_ERROR); assert.equal(r.error.code, SCENE_ERROR.NO_VARIANT_PASSED);
  const render = r.trace.find((t) => t.step === 'RENDER');
  assert.ok(render.detail.evidence.variants.every((v) => v.rejections.includes('SUPPORT_INCOMPATIBLE') && v.support_check.gap_px === 202), 'the refusal and its measure are in the evidence');
  assert.equal(r.trace.some((t) => t.step === 'COMPOSE+CHECK'), false, 'nothing was composed on a refused decor');
  assert.equal(r.proposals.length, 0); assert.equal(s.provider.posts.length, 1);
});

test('SUPPORT CHECK: an UNCERTAIN measure keeps the variant but reaches the owner review (json and html), flagged', SLOW, async () => {
  const { r } = await supportScene(supportExec('UNCERTAIN'));
  assert.equal(r.status, RUN_STATUS.PROPOSALS_READY_FOR_OWNER);
  const p = r.proposals[0];
  assert.ok(p.scene.variants.some((v) => v.warnings.includes('SUPPORT_UNCERTAIN')));
  assert.equal(p.review.support_dessine.outcome, 'UNCERTAIN'); assert.equal(p.review.support_dessine.flagged, true);
  const html = readFileSync(join(dirname(p.image), 'revue', 'revue.html'), 'utf8');
  assert.match(html, /Appui dessiné par le décor/); assert.match(html, /À vérifier par le propriétaire/);
});

test('SUPPORT CHECK: a COMPATIBLE measure is shown as compatible, not as a warning', SLOW, async () => {
  const { r } = await supportScene(supportExec('COMPATIBLE', { reason: 'BASE_ON_THE_EDGE' }));
  assert.equal(r.status, RUN_STATUS.PROPOSALS_READY_FOR_OWNER);
  assert.equal(r.proposals[0].review.support_dessine.flagged, false);
  assert.ok(!r.proposals[0].scene.variants.some((v) => v.warnings.includes('SUPPORT_UNCERTAIN')));
});
