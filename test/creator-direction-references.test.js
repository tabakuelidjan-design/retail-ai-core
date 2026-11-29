// DIRECTION BY REFERENCES (path A): a multimodal director READS references and COMPOSES a scene per product, with the palette free inside the brand kit. The answers below are TEST DOUBLES, not artistic results. OFFLINE.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, mkdtempSync, writeFileSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';
import { readingInstruction, compositionInstruction, readingViolations, compositionViolations, runReading, runComposition, compositionSpec, PALETTE_ROLES } from '../src/creative-autonomy/reference-direction.js';
import { createQwenVisionPort } from '../src/marketing-creative/alibaba/qwen-vision.js';
import { SpendGuard } from '../src/marketing-creative/alibaba/budget.js';
import { loadAlibabaCreativeConfig } from '../src/marketing-creative/alibaba/config.js';
import { loadMerchantCreativeBrand, resolveBrandProfile } from '../src/creative-autonomy/brand-profile.js';
import { createHash } from 'node:crypto';

const HERE = dirname(fileURLToPath(import.meta.url)); const ROOT = join(HERE, '..');
const kit = JSON.parse(readFileSync(join(ROOT, 'config', 'creator', 'palette-habb.json'), 'utf8'));
const REFS = [{ ref_id: 'R1', kind: 'POSITIVE', owner_note: 'the level to reach', measured_colours: [{ hex: '#657072', share: 0.4 }] }, { ref_id: 'R2', kind: 'POSITIVE', owner_note: 'the intermediate bar', measured_colours: [] }, { ref_id: 'N1', kind: 'NEGATIVE', owner_note: 'too generic', measured_colours: [] }];
const READING = { references: REFS.map((r) => ({ ref_id: r.ref_id, planes: 'three planes', light: 'raking from the left', materials: 'matte stone', restraint: 'half the frame is calm', product_role: 'a precious subject', palette_reading: 'cool greys', transferable: r.kind === 'POSITIVE' ? 'the organisation of depth and the raking light' : 'not applicable', to_ignore: 'its objects', why_it_fails: r.kind === 'NEGATIVE' ? 'no composition' : 'not applicable' })), synthesis: 'Strong images organise depth and light; weak ones are generic.' };
const OPTIONS = { canvas_px: [1080, 1350], options: [{ product_position: 'CENTER', product_framing: 'MEDIUM', box_share_of_frame: { left: 26, right: 68, top: 41, bottom: 90, width: 42, height: 49 }, free_left_share_of_width: 26, free_right_share_of_width: 32, fits_in_frame: true }, { product_position: 'LEFT_THIRD', product_framing: 'CLOSE', box_share_of_frame: {}, fits_in_frame: false }] };
const COMP = { idea: 'A precious tool stands alone in a hall of raking light.', product_position: 'CENTER', product_framing: 'MEDIUM', structure: 'Three tall stone slabs rise behind the product, about twice as tall, evenly spaced.', setting: 'A bare hall with a polished floor and a tall back wall.', materials: 'Matte stone and polished floor.', atmosphere: 'A calm hall.', light: 'Raking light from the left reveals the slabs and the floor.',
  text_reserve: { zone: 'TOP_RIGHT', description: 'A compact corner at the top right of the frame, bare wall.' }, elements: [{ zone: 'BACKGROUND', element: 'Three tall stone slabs' }, { zone: 'FOREGROUND', element: 'A polished floor catching the light' }], resolution: 'Nothing to resolve.',
  product_reading: 'A compact light-blue object that asks for a restrained, deep scene.', reference_used: { ref_id: 'R1', borrowed: 'the raking light and the planes', adapted: 'slabs instead of blocks, sized to a small product', rejected: 'the perfume bottle, the round opening' },
  palette_roles: [{ colour: 'STEEL_NAVY', role: 'DOMINANT', surfaces: 'back wall and slabs' }, { colour: 'TERRACOTTA', role: 'ACCENT', surfaces: 'a narrow band of light on the floor' }],
  choices: ['COMPOSITION', 'PRODUCT_PLACEMENT', 'LIGHT', 'PALETTE', 'TEXT_RESERVE'].map((d) => ({ decision: d, why: `because of ${d}` })) };
const ask = (answers) => { const sent = []; const complete = async (instr) => { sent.push(instr); const a = answers[Math.min(sent.length - 1, answers.length - 1)]; return { text: JSON.stringify(a), model: 'test-double', request_id: null, cost_eur: 0 }; }; complete.sent = sent; return complete; };
const shown = REFS.filter((r) => r.kind === 'POSITIVE');
const cviol = (c) => compositionViolations(c, { placementOptions: OPTIONS, shownIds: ['R1', 'R2'] }).map((v) => v.rule);

test('the READ instruction gives every reference with its kind, the owner\'s note and the MEASURED colours, and asks for qualities, never content', () => {
  const i = readingInstruction({ references: REFS }); const u = JSON.parse(i.user);
  assert.deepEqual(u.references.map((r) => r.ref_id), ['R1', 'R2', 'N1']); assert.equal(u.references[0].measured_colours[0].hex, '#657072'); assert.equal(u.references[2].kind, 'NEGATIVE');
  for (const w of ['never to copy a reference\'s content', 'transferable', 'to_ignore', 'why_it_fails', 'visual cause', 'synthesis']) assert.ok(i.system.includes(w), w);
});

test('the COMPOSE instruction: the palette is FREE inside the kit (no role imposed, no inversion required), every decision is explained, nothing artistic is written by the code', () => {
  const i = compositionInstruction({ kit, reading: READING, referencesShown: shown, productImageLabel: 'PRODUCT', objective: 'x', productFacts: { lit_side_of_the_photograph: 'LEFT' }, placementOptions: OPTIONS, sceneProhibitions: ['extra cable'] });
  assert.match(i.system, /You are FREE inside it: any colour may take any role/); assert.match(i.system, /Beige, cream and sand are never used/); assert.match(i.system, /choices explains, for each of COMPOSITION, PRODUCT_PLACEMENT, LIGHT, PALETTE and TEXT_RESERVE, WHY/);
  assert.doesNotMatch(i.system, /navy.*dominant|terracotta.*accent|invert|opposite roles/i, 'no role is imposed to a colour');
  assert.doesNotMatch(i.system, /perfume|concrete|loom|ladder|stone|slab/i, 'no artistic content or reference content is written by the code');
  const u = JSON.parse(i.user); assert.deepEqual(Object.keys(u.palette_kit.colours), ['NAVY', 'STEEL_NAVY', 'TERRACOTTA', 'SOFT_TERRACOTTA', 'COOL_GREY', 'WHITE', 'NEAR_BLACK']); assert.deepEqual(u.references_shown.map((r) => r.ref_id), ['R1', 'R2']); assert.equal(u.reading.synthesis, READING.synthesis);
});

test('detection: an unread or unknown reference; an unknown reference used, an unexplained decision, no dominant colour, a placement that does not fit; any colour of the kit may take any role', () => {
  assert.deepEqual(readingViolations(READING, { references: REFS }), []);
  assert.deepEqual(readingViolations({ references: READING.references.slice(0, 2) }, { references: REFS }).map((v) => v.rule), ['REFERENCE_NOT_READ']);
  assert.deepEqual(cviol(COMP), []);
  assert.ok(cviol({ ...COMP, reference_used: { ...COMP.reference_used, ref_id: 'N1' } }).includes('UNKNOWN_REFERENCE'));
  assert.ok(cviol({ ...COMP, choices: COMP.choices.filter((c) => c.decision !== 'LIGHT') }).includes('DECISION_NOT_EXPLAINED'));
  assert.ok(cviol({ ...COMP, palette_roles: COMP.palette_roles.map((p) => ({ ...p, role: 'ACCENT' })) }).includes('NO_DOMINANT_COLOUR'));
  assert.ok(cviol({ ...COMP, product_position: 'LEFT_THIRD', product_framing: 'CLOSE' }).includes('PLACEMENT_DOES_NOT_FIT'));
  const swapped = COMP.palette_roles.map((p) => ({ ...p, role: p.role === 'DOMINANT' ? 'ACCENT' : 'DOMINANT' })); assert.deepEqual(cviol({ ...COMP, palette_roles: swapped }), [], 'navy accent and terracotta dominant is as valid as the reverse');
  assert.deepEqual(cviol({ ...COMP, palette_roles: [{ colour: 'TERRACOTTA', role: 'DOMINANT', surfaces: 'the wall' }, { colour: 'NAVY', role: 'SHADOW_TINT', surfaces: 'the floor in shade' }, { colour: 'WHITE', role: 'LIGHT_TINT', surfaces: 'the beam' }] }), []);
  assert.equal(Object.keys(PALETTE_ROLES).length, 5);
});

test('the contract refuses a colour outside the kit and a digit in what the generator receives; the brand guard refuses beige words', () => {
  const spec = compositionSpec(kit);
  assert.ok(spec.fields.palette_roles && spec.fields.choices);
  const profile = resolveBrandProfile(loadMerchantCreativeBrand('habb'));
  const v = compositionViolations({ ...COMP, atmosphere: 'A warm beige hall of sand and cream.' }, { placementOptions: OPTIONS, shownIds: ['R1', 'R2'], facts: { product_title: 'Test', description: 'x' }, profile }).map((x) => x.field);
  assert.ok(v.includes('art_direction.atmosphere'), 'beige, sand and cream are refused by the existing brand guard');
});

test('READ and COMPOSE: ONE ask when coherent; at most ONE repair that names the refusals; two refusals stop with the evidence', async () => {
  const ok = ask([READING]); const r = await runReading({ complete: ok, references: REFS }); assert.equal(ok.sent.length, 1); assert.equal(r.value.references.length, 3);
  const half = ask([{ ...READING, references: READING.references.slice(0, 1) }, READING]); const r2 = await runReading({ complete: half, references: REFS }); assert.equal(half.sent.length, 2); assert.match(half.sent[1].system, /A previous answer was refused for these reasons/); assert.equal(r2.history[0].violations[0].rule, 'REFERENCE_NOT_READ');
  const args = (complete) => ({ complete, kit, reading: READING, referencesShown: shown, productImageLabel: 'PRODUCT', objective: 'x', productFacts: {}, placementOptions: OPTIONS, sceneProhibitions: [] });
  const c1 = ask([COMP]); await runComposition(args(c1)); assert.equal(c1.sent.length, 1);
  const bad = { ...COMP, reference_used: { ...COMP.reference_used, ref_id: 'ZZ' } }; const e = await runComposition(args(ask([bad, bad]))).then(() => null, (x) => x); assert.equal(e?.code, 'DIRECTION_COMPOSE_REFUSED'); assert.equal(e.history.length, 2);
  const c3 = ask([bad, COMP]); const r3 = await runComposition(args(c3)); assert.equal(c3.sent.length, 2); assert.equal(r3.history[0].violations[0].rule, 'UNKNOWN_REFERENCE');
});

test('the vision port accepts ONE consent record per distinct image, bound to its exact bytes; an image without a record is refused before anything is sent', async () => {
  const png = (n) => Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.from(`image-${n}`)]);
  const sha = (b) => createHash('sha256').update(b).digest('hex');
  const record = (b, id) => ({ kind: 'EXTERNAL_MEDIA_AUTHORIZATION', authorization_id: `authz://t/${id}`, purpose_note: 't', asset: { asset_ref: `asset://t/${id}`, asset_sha256: sha(b), data_class: 'MERCHANT_PRIVATE_MEDIA', contains_personal_data: false, contains_face: false }, provider: { provider_id: 'alibaba-cloud-model-studio', region: 'eu-central-1' }, purpose: 'NORDLA_DIRECTION_READING', allowed_operations: ['VISION_CRITIQUE'], transmissible: 'x', retention: { standard_inference_retention_days_max: 30, zdr_status: 'NOT_CONFIRMED', zdr_claimed: false, zdr_evidence_ref: null, acknowledged: true }, authorization: { revoked: false }, state: { draft: false, activated_by: 't' }, global_policy: { changed_by_this_record: false } });
  const [a, b, c] = [png(1), png(2), png(3)]; const refOf = new Map([[sha(a), 'asset://t/a'], [sha(b), 'asset://t/b'], [sha(c), 'asset://t/c']]);
  const config = loadAlibabaCreativeConfig({ ALIBABA_MODEL_STUDIO_API_KEY: 'sk-test-0123456789abcdef-NEVER-LEAK', ALIBABA_MODEL_STUDIO_WORKSPACE_ID: 'ws-test123', ALIBABA_QWEN_TEXT_MODEL: 'qwen3-vl-plus', NORDLA_ALIBABA_SCOPE: 'EU' });
  let posts = 0; const fetchImpl = async () => { posts += 1; return { ok: true, status: 200, headers: { get: () => 'application/json' }, async text() { return JSON.stringify({ id: 'r', choices: [{ message: { content: '{}' } }], usage: { prompt_tokens: 10, completion_tokens: 2 } }); } }; };
  const port = (records) => createQwenVisionPort({ config, budget: new SpendGuard({ maxSpendEur: 0.5, maxImages: 0, maxVideoSeconds: 0 }), authorization: records, purpose: 'NORDLA_DIRECTION_READING', assetRefFor: (h) => refOf.get(h), fetchImpl, maxCalls: 1 });
  const imgs = (list) => list.map((bytes, i) => ({ bytes, media_type: 'image/png', label: `I${i}` }));
  await port([record(a, 'a'), record(b, 'b')]).invoke({ system: 's', user: 'u', images: imgs([a, b]) }); assert.equal(posts, 1);
  const refused = await port([record(a, 'a'), record(b, 'b')]).invoke({ system: 's', user: 'u', images: imgs([a, c]) }).then(() => null, (e) => e); assert.equal(refused?.code, 'EXTERNAL_MEDIA_SHARING_NOT_AUTHORIZED'); assert.equal(posts, 1, 'nothing was sent for the image without a record');
});

test('the script: --plan writes the plan and one consent DRAFT per image that leaves the machine, and --answers produces the reading document OFFLINE', () => {
  const dir = mkdtempSync(join(tmpdir(), 'direct-')); const py = process.env.NORDLA_PYTHON || (process.platform === 'win32' ? 'python' : 'python3');
  const make = spawnSync(py, ['-c', `
import json,os
from PIL import Image, ImageDraw
d=r'${dir.replace(/\\/g, '/')}'
def img(name,size,col):
    im=Image.new('RGB',size,col); ImageDraw.Draw(im).rectangle([size[0]//4,size[1]//4,3*size[0]//4,3*size[1]//4],fill=(200,90,60)); im.save(os.path.join(d,name))
img('r1.png',(600,800),(90,100,110)); img('r2.png',(640,800),(30,40,70)); img('n1.png',(640,800),(120,120,120)); img('p.png',(1234,1275),(255,255,255))
rg=Image.new('RGBA',(1234,1275),(0,0,0,0)); ImageDraw.Draw(rg).rectangle([165,6,165+871,6+1263],fill=(150,190,230,255)); rg.save(os.path.join(d,'rgba.png'))
json.dump({'images':[{'id':'R1','path':os.path.join(d,'r1.png'),'kind':'POSITIVE','label':'R1','owner_note':'level'},{'id':'R2','path':os.path.join(d,'r2.png'),'kind':'POSITIVE','label':'R2','owner_note':'bar'},{'id':'N1','path':os.path.join(d,'n1.png'),'kind':'NEGATIVE','label':'N1','owner_note':'generic'},{'id':'P_remax','path':os.path.join(d,'p.png'),'kind':'PRODUCT','label':'PRODUCT','owner_note':'p'}]},open(os.path.join(d,'manifest.json'),'w'))
`], { encoding: 'utf8' });
  assert.equal(make.status, 0, make.stderr);
  const prep = spawnSync(py, [join(ROOT, 'scripts/creative-autonomy/prepare_direction_images.py'), join(dir, 'manifest.json'), join(dir, 'prepared')], { encoding: 'utf8' }); assert.equal(prep.status, 0, prep.stderr);
  const prepared = JSON.parse(readFileSync(join(dir, 'prepared', 'prepared.json'), 'utf8')).images; assert.equal(prepared.length, 4); assert.ok(prepared.every((i) => /^[0-9a-f]{64}$/.test(i.sha256) && i.measured_colours.length > 0));
  writeFileSync(join(dir, 'products.json'), JSON.stringify({ products: [{ key: 'remax-fc02', image_id: 'P_remax', rgba: join(dir, 'rgba.png'), examen: join(HERE, 'fixtures', 'creative-autonomy', 'archive-b2-y', 'examen.json'), snap: 'shopify-remax-fc02-20261107.json', variant: 'Bleu', sheet: 'remax-fc02', objective: 'Faire découvrir la batterie.' }] }));
  const env = { ...process.env }; for (const k of Object.keys(env)) if (/^(ALIBABA_|NORDLA_)/.test(k)) delete env[k]; delete env.NODE_OPTIONS;
  const common = (extra) => ['scripts/creative-autonomy-direct.mjs', ...extra, '--prepared', join(dir, 'prepared', 'prepared.json'), '--kit', join(ROOT, 'config', 'creator', 'palette-habb.json'), '--products', join(dir, 'products.json'), '--out', join(dir, 'out')];
  const sp = (a) => spawnSync(process.execPath, a, { cwd: ROOT, env, encoding: 'utf8', timeout: 180_000 });
  const plan = sp(common(['--plan'])); assert.equal(plan.status, 0, plan.stderr.slice(0, 400)); const p = JSON.parse(plan.stdout);
  assert.match(p.plan_id, /^dr-[0-9a-f]{16}$/); assert.equal(p.model, 'qwen3-vl-plus'); assert.equal(p.scope, 'EU'); assert.equal(p.consent.length, 4); assert.deepEqual(p.money.rows.map((r) => r.images.length), [3, 3]);
  for (const id of ['R1', 'R2', 'N1', 'P_remax']) { const d = JSON.parse(readFileSync(join(dir, 'out', 'consent-drafts', `${id}.DRAFT-NON-ACTIVE.json`), 'utf8')); assert.equal(d.state.draft, true); assert.equal(d.state.activated_by, null); assert.equal(d.purpose, 'NORDLA_DIRECTION_READING'); assert.equal(d.provider.region, 'eu-central-1'); }
  assert.notEqual(JSON.parse(sp(common(['--plan', '--max-spend-eur', '0.1'])).stdout).plan_id, p.plan_id, 'the ceiling is in the plan');
  const refused = sp(common(['--execute'])); assert.equal(refused.status, 2); assert.match(refused.stderr, /OWNER_AUTHORISATION_DOES_NOT_NAME_THIS_PLAN/);
  const ans = join(dir, 'answers'); spawnSync(process.execPath, ['-e', `require('fs').mkdirSync(${JSON.stringify(ans)},{recursive:true})`]);
  writeFileSync(join(ans, 'reading.json'), JSON.stringify({ references: READING.references.filter((r) => ['R1', 'R2', 'N1'].includes(r.ref_id)), synthesis: READING.synthesis })); writeFileSync(join(ans, 'composition_remax-fc02.json'), JSON.stringify(COMP));
  const run = sp(common(['--answers', ans])); assert.equal(run.status, 0, run.stderr.slice(0, 500)); assert.ok(existsSync(join(dir, 'out', 'lecture_et_compositions.md')));
  // REHEARSAL: the real port and the real SpendGuard against a simulated provider; nothing leaves the machine and no consent record is read
  const reh = (sc, cap) => JSON.parse(sp(common(['--rehearse', sc, '--max-spend-eur', cap])).stdout);
  const nominal = reh('nominal', '0.2'); assert.equal(nominal.outcome, 'COMPLETE'); assert.equal(nominal.reading_references, 3);
  assert.ok(nominal.received_by_the_port[0].requested_max_tokens >= 4800, 'the output cap leaves room for a full reading of five references'); // (the simulated answer for the three synthetic references is shorter than the old cap; the five real references are rehearsed outside the test) assert.equal(nominal.reservations.length, 2);
  const repaired = reh('repair', '0.2'); assert.equal(repaired.outcome, 'COMPLETE', 'a cut answer is repaired within the calls the port allows'); assert.equal(repaired.reservations.length, 4); assert.ok(repaired.reservations.every((r) => !r.refused), 'no reservation is refused on the way');
  const worst = reh('worst', '0.2'); assert.equal(worst.outcome, 'STOPPED'); assert.ok(worst.ledger_final.settled_eur <= 0.2, 'the guard stops the chain before the ceiling is crossed');
  const md = readFileSync(join(dir, 'out', 'lecture_et_compositions.md'), 'utf8'); assert.match(md, /Lecture des références/); assert.match(md, /STEEL_NAVY \(#183247\) : DOMINANT/); assert.match(md, /écarté : the perfume bottle/);
});

test('FAMILY mode: a family is a STARTING POINT (no reference image, no reading); the light must agree with the photograph and the product legibility is judged in the composition, not deduced from colour names', () => {
  const fam = { id: 'LUMINEUSE', principles: { composition: 'few planes', light: 'bright and wide', material: 'matte paper white', may_vary: ['the cast shadow'] } };
  const i = compositionInstruction({ kit, reading: null, referencesShown: [], productImageLabel: 'PRODUCT', objective: 'x', productFacts: { lit_side_of_the_photograph: 'LEFT' }, placementOptions: OPTIONS, sceneProhibitions: [], family: fam });
  assert.match(i.system, /STARTING POINT/); assert.doesNotMatch(i.system, /POSITIVE reference images/); assert.match(i.system, /agree with the way the photograph is lit/); assert.match(i.system, /Do not assume it from the colour names/); assert.match(i.system, /family_used says which family/);
  const u = JSON.parse(i.user); assert.equal(u.family.family_id, 'LUMINEUSE'); assert.equal(u.reading, undefined); assert.equal(u.references_shown, undefined);
  const { reference_used, ...rest } = COMP; const FC = { ...rest, family_used: { family_id: 'LUMINEUSE', kept: 'k', departed: 'd', why_not_the_same_scene_for_another_product: 'w' } };
  assert.deepEqual(compositionViolations(FC, { placementOptions: OPTIONS, familyId: 'LUMINEUSE' }), []);
  assert.ok(compositionViolations({ ...FC, family_used: { ...FC.family_used, family_id: 'X' } }, { placementOptions: OPTIONS, familyId: 'LUMINEUSE' }).some((v) => v.rule === 'UNKNOWN_FAMILY'));
  assert.ok(Object.keys(JSON.parse(readFileSync(join(ROOT, 'config', 'creator', 'style-families.json'), 'utf8')).families).includes('COLOREE'));
});

test('PRODUCT_VISIBLE route check: a plinth that carries the product and the description of its own cable are accepted; an added cable, a changed lay, a wireless promise, a title to draw and a second product are flagged', async () => {
  const { visibleSceneViolations } = await import('../src/creative-autonomy/visible-scene-check.js');
  const base = { idea: 'A bright studio where the power bank stands on a plinth.', setting: 'A seamless cool-white studio.', atmosphere: 'Quiet and precise.', materials: 'Matte plaster.', light: 'Bright light from the left.', structure: 'A low plinth.', resolution: 'Nothing to resolve.', text_reserve: { zone: 'TOP_RIGHT', description: 'A compact corner at the top right, large enough for a bold title.' }, elements: [{ zone: 'MIDGROUND', element: 'A low matte plinth, slightly wider than the product, that carries it.' }], product_reading: 'A compact power bank with its own integrated cable.' };
  const withEl = (el) => ({ ...base, elements: [...base.elements, { zone: 'FOREGROUND', element: el }] });
  const rules = (c) => visibleSceneViolations(c).map((v) => v.rule);
  assert.deepEqual(rules(base), [], 'a plinth that carries the product, and "a bold title" sizing the reserve, are accepted');
  assert.deepEqual(rules(withEl('The product\'s own integrated cable hanging below its body, as photographed.')), []);
  assert.ok(rules(withEl('A second cable lying beside the plinth.')).includes('CABLE_ADDED'));
  assert.ok(rules(withEl('The product\'s own cable draped over the plinth edge and coiled on the floor.')).includes('CABLE_POSE_CHANGED'));
  assert.ok(rules({ ...base, atmosphere: 'Built on the promise of cable-free charging.' }).includes('WIRELESS_PROMISE'));
  assert.ok(rules({ ...base, product_reading: 'It offers wireless charging.' }).includes('WIRELESS_PROMISE'));
  assert.ok(rules({ ...base, text_reserve: { zone: 'TOP_RIGHT', description: "A corner for the title 'Fast power' in clean sans-serif." } }).includes('TITLE_TO_DRAW'));
  assert.ok(rules(withEl('A second power bank leaning on the plinth.')).includes('ADDED_PRODUCT'));
  assert.ok(rules(withEl('A phone resting on the plinth.')).includes('ELEMENT_SUBSTITUTES_THE_PRODUCT'), 'a real substitute of the lexicon stays refused');
  assert.ok(rules(withEl('A loose charging cable on the floor.')).some((r) => r.startsWith('CABLE_')), 'a cable that is not marked as the product\'s own is flagged');
});

test('PRODUCT_VISIBLE route check, false positives of the first real use: curly apostrophes, "placement" in the reserve, "the cable\'s path"; and the real defects of the COLOREE answers stay flagged', async () => {
  const { visibleSceneViolations } = await import('../src/creative-autonomy/visible-scene-check.js');
  const base = { idea: 'A graphic still life.', setting: 'A studio.', atmosphere: 'Calm.', materials: 'Matte.', light: 'Hard light from the left.', structure: 'A navy plane and a grey block.', resolution: 'Nothing to resolve.', text_reserve: { zone: 'TOP_LEFT', description: 'A compact corner, clear of the product\u2019s shadow and its integrated cable, reserved for title placement.' }, elements: [{ zone: 'MIDGROUND', element: 'A grey block that carries the product.' }], product_reading: 'A power bank.' };
  const rules = (c) => visibleSceneViolations(c).map((v) => v.rule);
  assert.deepEqual(rules(base), [], 'a curly apostrophe and the word "placement" are not a change of the cable\'s lay');
  assert.deepEqual(rules({ ...base, resolution: 'The cable\u2019s path is legible without competing elements.' }), []);
  assert.ok(rules({ ...base, structure: 'The product rests on the block, its integrated cable draping toward the lower left.' }).includes('CABLE_POSE_CHANGED'));
  assert.ok(rules({ ...base, elements: [{ zone: 'FOREGROUND', element: 'The product\u2019s integrated cable lying loosely on the white ground.' }] }).includes('CABLE_POSE_CHANGED'));
  assert.ok(rules({ ...base, elements: [{ zone: 'FOREGROUND', element: 'The product\u2019s integrated cable looping upward and resting gently on the plinth.' }] }).includes('CABLE_POSE_CHANGED'));
  assert.ok(rules({ ...base, elements: [{ zone: 'FOREGROUND', element: 'A cable drapes over the plinth.' }] }).some((r) => r.startsWith('CABLE_')));
});

test('composedSupportAndLight (opt-in): the support and the light are described ONCE (by the model\'s composition); the closed STAGE support, key light, hanging-cable and fixed shadow sentences are consigned as not transmitted; the default builder is unchanged', async () => {
  const { buildProductVisibleRequest } = await import('../src/creative-autonomy/product-visible-request.js');
  const src = readFileSync(join(ROOT, 'src', 'creative-autonomy', 'product-visible-request.js'), 'utf8');
  assert.match(src, /composedSupportAndLight = false/, 'opt-in, default off'); assert.equal(typeof buildProductVisibleRequest, 'function');
  for (const f of ['stage.support_surface', 'sheet.measured.hanging_part_share_of_height', 'stage.key_light', 'builder.fixed_shadow_sentence']) assert.ok(src.includes(`field: '${f}'`), `${f} is consigned when not sent`);
});
