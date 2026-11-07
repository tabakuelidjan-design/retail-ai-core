// SCENE AROUND THE REAL PRODUCT (Creative Production V1, premium path). It replaces ONLY the background renderer of the Creative Autonomy route.
//
//   Nordla's STAGE (framing, position)  ->  PLATE: the real cut-out placed on a neutral canvas, exactly where the compositor will put it   (scene_plate.py, local)
//   -> ONE image edit, n variants: the model SEES the product and builds the concept's scene around it                                      (qwen-image-edit.js, existing lane)
//   -> per variant: where did the model really draw the product, a ghost edge, a second product, contact shadow, reflection, light side       (scene_check.py, local)
//   -> the best passing variant becomes the scene; the compositor puts the AUTHENTIC pixels back at the measured place, the text layer on top (compose_stage.py)
//
// What is reused, unchanged in its guarantees: the edit lane (Frankfurt only, one model, no retry, prompt_extend off, scoped clearance from the real bytes BEFORE any
// reservation, spend guard, journal, private output store), the owner's media authorisation record (deriveCandidateAuthorization: the plate is an image derived from
// the authorised photo), the compositor and its fidelity proof, the environment structure measure (environment-suitability.js).
// What this module adds is the wiring and the per-variant decision. Nothing is generated into the product pixels that reach the owner.
import { createHash } from 'node:crypto';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { readFileSync, writeFileSync, copyFileSync } from 'node:fs';
import { join, dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { editProductImage, IMAGE_EDIT_MODEL, IMAGE_EDIT_PROVIDER_ID } from '../marketing-creative/alibaba/qwen-image-edit.js';
import { deriveCandidateAuthorization } from '../marketing-creative/alibaba/qwen-vision.js';
import { decodePng } from '../creative-intelligence/png-pixels.js';
import { zoneObjectStructure, assessEnvironment, SUITABILITY } from '../creative-runtime/environment-suitability.js';
import { chooseFootprint, loadMask } from './footprint-zone.js';
import { resolveBrandProfile } from './brand-profile.js';
import { substituteWordsIn } from '../creative-brain/substitutes.js';
import { clip, PEOPLE_RE, PRODUCT_FREE_RE, productFree, productFreeWords } from './product-free-screen.js';

const run$ = promisify(execFile);
const HERE = dirname(fileURLToPath(import.meta.url));
const SCRIPTS = resolve(HERE, '../../scripts/creative-autonomy');
const sha = (b) => createHash('sha256').update(b).digest('hex');

export const SCENE_PURPOSE = 'NORDLA_SCENE_PRODUCTION';
export const SCENE_BACKEND = 'SCENE_AROUND_PRODUCT';
export const SCENE_DEFAULTS = Object.freeze({ variants: 3, image_calls: 1 });

// BILLING FACT (Alibaba Model Studio image FAQ, checked 2026-11-03): only successfully GENERATED images are billed; a failed request is not. A retry is therefore safe only when
// the provider ANSWERED with a definitive failure BEFORE generating: an HTTP 429 rate throttle, or a 500 / 502 / 503 error response. NEVER retried (generation may have completed and be
// billed): a client timeout, a 504, a dropped connection, any failure after the response (download, validation, storage), and the 429 codes that are not throttles (free quota
// exhausted, overdue bill, invalid key).
const NOT_A_THROTTLE = /(AllocationQuota|Overdue|InvalidApiKey|AccessDenied|Arrearage|Unauthorized)/i;
export function isRetrySafeImageError(error) {
  if (error?.name !== 'AlibabaProviderError') return false;
  const status = error.status;
  if (status === 429) return !NOT_A_THROTTLE.test(String(error.code ?? ''));
  return status === 500 || status === 502 || status === 503;
}
export const SCENE_ERROR = Object.freeze({
  NO_VARIANT_PASSED: 'SCENE_NO_VARIANT_PASSED',
  GEOMETRY_CHANGED: 'SCENE_GEOMETRY_CHANGED_NEEDS_NEW_SCENE',
  CALL_LIMIT: 'SCENE_IMAGE_CALL_LIMIT',
});

// ---- the words of the request: Nordla's decisions, translated. The tenant's exclusions go ONLY to the negative prompt: a positive prompt never names what must
// not appear (lesson of the 2026-10-10 live run: "no phone" in the positive prompt, a phone in the image). BRAND_* tones are the TENANT's palette words.
const TONE_WORDS = { DEEP_BLACK: 'near-black', CHARCOAL: 'charcoal grey', COOL_GREY: 'cool grey', WHITE: 'white' };
const DEPTH_WORDS = { FLAT_FIELD: 'a shallow, graphic space', SHALLOW_LAYERS: 'two close layers of depth', LAYERED_DEPTH: 'a clear foreground, middle ground and background', DEEP_SPACE: 'deep space receding behind the object' };
const SPACE_WORDS = { SURROUNDING_REST: 'quiet space all around the object', DIRECTIONAL_LEAD: 'the composition leads the eye towards the object', GROUP_SEPARATION: 'the story elements kept apart from the object', ASYMMETRIC_RESERVE: 'a large calm area on one side' };
const ZONE_WORDS = { FOREGROUND: 'In the foreground', MIDGROUND: 'In the middle ground, beside the object', BACKGROUND: 'In the background' };
const BACKDROP_WORDS = { SEAMLESS_SWEEP: 'a seamless sweep', INFINITE_DARK: 'a deep space without a visible horizon', WALL_AND_FLOOR: 'a wall meeting the floor behind it' };
const FLOOR_WORDS = { MATTE: 'a matte surface', SATIN: 'a satin surface with a soft sheen', MIRROR: 'a polished reflective surface' };
const SIDE_WORDS = { LEFT: 'from the left', RIGHT: 'from the right', FRONT: 'from the front', BACK: 'from behind, as a rim', TOP: 'from above' };
const HEIGHT_WORDS = { LOW: 'seen from slightly below', PRODUCT_CENTER: 'seen at the object\'s mid height', HIGH: 'seen from slightly above' };
const FRAMING_WORDS = { WIDE: 'wide framing', MEDIUM: 'medium framing', CLOSE: 'close framing' };
const LIGHT_KIND_WORDS = { SOFTBOX: 'a soft, wide source', STRIP: 'a narrow strip of light', SLIT_SHEET: 'a thin slit of light', SPOT: 'a hard, focused spot', RIM: 'a rim of light' };
const LEVEL_WORDS = { LOW: 'low intensity', MEDIUM: 'medium intensity', HIGH: 'high intensity' };
// SUPPORT (C1): the surface the real product will stand on is DRAWN BY THE SCENE (never a block added afterwards). Its front edge is a plain straight line, so that whatever hangs from the product has a real edge to hang over.
const SUPPORT_WORDS = { FLOOR: 'a continuous floor', LEDGE: 'a continuous low ledge', STEP: 'a single broad step', BENCH: 'a low bench', TABLE: 'a table top' };
// UNIVERSAL negatives (every tenant): no second product, no people, no stray text, no generic AI effects. The tenant adds its own (profile.scene_negative_terms).
export const SCENE_NEGATIVE = Object.freeze([
  'a second copy of the product', 'another product', 'duplicate object', 'people', 'hands', 'face', 'logos', 'letters', 'words', 'numbers', 'watermark', 'signage',
  'neon', 'artificial glow', 'lens flare', 'cartoon', 'illustration', '3d render look', 'plastic look', 'distorted perspective',
]);
// ENVIRONMENT FIRST (real run 2026-11-05, plan trial-5ad42d1224fae431): the art direction and the stage were written by a model that KNEW the product, so their sentences name it ("the matte black casing", "the digital display",
// "the contour of the hand and the relief of the device", "a lanyard"). Sent to an image model that is NOT shown the product, they made it DRAW one: both rooms held a power bank, one held by a hand. In product-less mode every
// sentence that names the product, a device part, a cable or a person is dropped (English and French) and the concept's own story is not sent; only rooms, light and materials go.
// sentence by sentence, then CLAUSE by clause (a clause that names the product is dropped, the rest of its sentence stays), screened BEFORE it is shortened
// The screen itself (PRODUCT_FREE_RE, PEOPLE_RE, productFree) is product-free-screen.js: ONE list for ART_DIRECT and for this request, so nothing essential is removed here in silence (C1, 2026-11-06).
/** Where the real product will stand, in plain words, from the plate's own geometry (the same numbers the compositor uses): the model is asked to keep that area clear. */
export function reservedAreaWords(zone, stage) {
  if (!zone?.canvas || !zone?.box) return 'an empty floor area where an object will stand later: keep it completely clear';
  const [W, H] = zone.canvas; const b = zone.box; const pct = (v, of) => Math.round((v / of) * 100);
  const x0 = pct(b.x0, W); const x1 = pct(b.x0 + b.w, W); const y0 = pct(b.y0, H); const y1 = pct(b.y0 + b.h, H);
  const raised = stage?.support_surface && stage.support_surface !== 'FLOOR'; // the Support sentence says where the base rests: this one must not say the opposite (real run 2026-11-07: "bench front edge" versus "rests on the floor")
  const where = raised ? 'on the top surface of the support' : 'of the floor';
  const rests = raised ? 'its base rests on the top surface of the support, just behind its straight front edge, and the plain face of the support stays visible below it' : 'its lower edge rests on the floor';
  return `an empty area ${where} where an object will stand later, between ${x0}% and ${x1}% of the frame width and between ${y0}% and ${y1}% of the frame height (${rests}); nothing stands, lies, leans or hangs there or in front of it, and no window, lamp or bright source is placed there`;
}

// no silent default: a tone without words is named by its own name, never turned into a dark one (it used to fall back on 'a dark tone')
const toneName = (tone) => String(tone ?? 'neutral').toLowerCase().replace(/_/g, ' ');
const accentWords = (stage) => (stage.accent_lights ?? []).slice(0, 3).map((l) => `; an accent: ${LIGHT_KIND_WORDS[l.kind] ?? 'a light'} ${SIDE_WORDS[l.side] ?? 'from the side'}, ${LEVEL_WORDS[l.intensity] ?? 'low intensity'}`).join('');

/** The structured edit request (qwen-image-edit.js builds the provider prompt from it). Exported for review and tests: no hidden wording. */
export function buildSceneRequest({ concept, artDirection: art, stage, width, height, n, purpose = SCENE_PURPOSE, profile = resolveBrandProfile({}), productless = false, zone = null }) {
  if (!concept || !art || !stage?.camera || !stage?.key_light) throw new TypeError('concept, art direction and stage are required');
  const withheld = [];
  const ideaLines = productless ? [] : [concept.central_idea, concept.visual_metaphor].filter((s) => { const w = substituteWordsIn(s); if (w.length) withheld.push(...w); return !w.length; }).map((s) => clip(s, 260));
  const realism = art.realism === 'EDITORIAL_STYLISED' ? 'an editorial commercial photograph' : 'a photorealistic commercial photograph, real materials, real optics';
  const scene = [
    `${realism}, ${productless ? String(HEIGHT_WORDS[stage.camera.height] ?? '').replace(/the object's mid height/, 'mid height') : (HEIGHT_WORDS[stage.camera.height] ?? '')}${FRAMING_WORDS[stage.camera.framing] ? `, ${FRAMING_WORDS[stage.camera.framing]}` : ''}`,
    // the concept's own sentences go to the image model ONLY if they name no device, product substitute or text (the negative prompt forbids
    // those: a positive prompt that names them contradicts it; the story is then carried by the art direction's planes, never dropped silently)
    ...(ideaLines.length ? [`The image tells this idea: ${ideaLines.join('; ')}`] : []),
    ...(productless ? [productFree(art.atmosphere, 260) && `Atmosphere: ${productFree(art.atmosphere, 260)}`, productFree(art.material_language, 220) && `Materials: ${productFree(art.material_language, 220)}`].filter(Boolean)
      : [`Atmosphere: ${clip(art.atmosphere, 260)}`, `Materials: ${clip(art.material_language, 220)}`]),
    `Light: ${(productless ? productFree(art.lighting_intent, 220) : clip(art.lighting_intent, 220)) ? `${productless ? productFree(art.lighting_intent, 220) : clip(art.lighting_intent, 220)}; ` : ''}the key light comes ${SIDE_WORDS[stage.key_light.side] ?? 'from the side'}, ${LIGHT_KIND_WORDS[stage.key_light.kind] ?? 'a soft source'}, ${LEVEL_WORDS[stage.key_light.intensity] ?? 'medium intensity'}, ${String(stage.key_light.temperature ?? 'NEUTRAL').toLowerCase()} in colour${accentWords(stage)}`,
    `Setting: ${BACKDROP_WORDS[stage.backdrop] ?? 'a set'} in ${profile.tone_words?.[stage.backdrop_tone] ?? TONE_WORDS[stage.backdrop_tone] ?? toneName(stage.backdrop_tone)}, ${productless ? 'a floor of' : 'the object standing on'} ${FLOOR_WORDS[stage.floor_finish] ?? 'a surface'}`,
    ...(stage.support_surface ? [`Support: ${SUPPORT_WORDS[stage.support_surface] ?? 'a continuous floor'}; its top surface is a clean horizontal plane that runs under the reserved area and beyond it on both sides, its straight front edge ${zone?.contact ? `at about ${Math.round((zone.contact[1] / zone.canvas[1]) * 100)}% of the frame height, where the base of the object will rest` : 'just below the reserved area'}, and the face under that edge stays plain${zone?.contact && zone?.box && zone.box.y0 + zone.box.h > zone.contact[1] + 4 ? ' down to the bottom of the reserved area' : ''}`] : []),
    // THE STORY IN SPACE: the art direction's narrative elements, each in its plane, and the depth and space strategy (they used to stop at the art direction)
    ...(art.depth_model ? [`Depth: ${DEPTH_WORDS[art.depth_model] ?? ''}; ${productless ? String(SPACE_WORDS[art.negative_space_strategy] ?? '').replace(/\bthe object\b/g, 'the reserved area') : (SPACE_WORDS[art.negative_space_strategy] ?? '')}`] : []),
    ...['FOREGROUND', 'MIDGROUND', 'BACKGROUND'].flatMap((z) => { const es = (art.narrative_elements ?? []).filter((e) => e.zone === z && !PEOPLE_RE.test(e.element ?? '') && !(productless && PRODUCT_FREE_RE.test(e.element ?? ''))).map((e) => clip(e.element, 120)); return es.length ? [`${productless && z === 'MIDGROUND' ? 'In the middle ground' : ZONE_WORDS[z]}: ${es.join('; ')}`] : []; }),
    ...(!productless && stage.wanted_but_not_available?.length ? [`The scene also needs: ${stage.wanted_but_not_available.map((w) => clip(w, 90)).join('; ')}`] : []),
    `Leave calm space on the side opposite the ${productless ? 'reserved area' : 'object'}, for a headline added later`,
  ].join('. ');
  const narrative = (art.narrative_elements ?? []).filter((e) => !PEOPLE_RE.test(e.element ?? '') && !(productless && PRODUCT_FREE_RE.test(e.element ?? ''))).map((e) => ({ element: e.element, zone: e.zone }));
  const withheldPeople = (art.narrative_elements ?? []).filter((e) => PEOPLE_RE.test(e.element ?? '')).map((e) => clip(e.element, 90));
  const withheldProductNarrative = (art.narrative_elements ?? []).filter((e) => !PEOPLE_RE.test(e.element ?? '') && productless && PRODUCT_FREE_RE.test(e.element ?? '')).map((e) => clip(e.element, 90));
  const withheldProductWords = productless ? [...new Set([art.atmosphere, art.material_language, art.lighting_intent, concept.central_idea, concept.visual_metaphor, ...(stage.wanted_but_not_available ?? [])].flatMap(productFreeWords))].slice(0, 12) : [];
  return Object.freeze({
    request_id: `scene-${sha(scene).slice(0, 12)}`,
    capability: 'IMAGE_EDIT', text_policy: 'NO_CRITICAL_TEXT', purpose, size: `${width}*${height}`, n,
    ...(productless ? { kind: 'ENVIRONMENT' } : {}),
    scene,
    product_role: productless ? reservedAreaWords(zone, stage)
      : 'it stays exactly where it stands in the reference image, at the same size, upright and resting on the surface, with a natural contact shadow under it'
      + (stage.floor_finish === 'MIRROR' ? ' and its reflection directly below it' : '') + ', lit by the same light as the scene',
    preserve: productless ? ['the frame and its proportions'] : ['its position and size in the frame', 'its outline and proportions', 'its lid, clip and every printed mark', 'its colour and finish'],
    forbid: [...new Set([...SCENE_NEGATIVE, ...(profile.scene_negative_terms ?? []), ...(art.forbidden_decorative_noise ?? []).map((x) => clip(x, 40)).filter(Boolean)])],
    // what the concept asked for and what was REQUESTED from the image model (requested, not proven drawn: the critic and the owner judge the image)
    execution: { narrative_elements_requested: narrative, wanted_requested: [...(stage.wanted_but_not_available ?? [])], concept_text_withheld_for: [...new Set(withheld)], people_or_hands_withheld: withheldPeople, ...(productless ? { product_words_withheld: withheldProductWords, narrative_withheld_for_product_words: withheldProductNarrative } : {}),
      stage_transmitted: { support: stage.support_surface ? { surface: stage.support_surface } : null, camera: { height: stage.camera.height, framing: stage.camera.framing }, key_light: { kind: stage.key_light.kind, side: stage.key_light.side, intensity: stage.key_light.intensity, temperature: stage.key_light.temperature }, accent_lights: (stage.accent_lights ?? []).length }, product_in_reference: !productless, verified_in_image: false },
  });
}

/** Side zones next to the restored product (the environment-suitability structure measure): clutter that competes with the product. Evidence, not a gate. */
export function integrationZones(png, meta) {
  const img = decodePng(png);
  const [bx, by] = meta.bottom_front; const ty = meta.top_front[1]; const h = by - ty; const w = Math.max(8, Math.round(h * 0.3));
  const zones = { left: { x: bx - 1.6 * w, y: ty, width: w, height: h }, right: { x: bx + 0.6 * w, y: ty, width: w, height: h } };
  const out = {};
  for (const [k, z] of Object.entries(zones)) {
    if (z.x < 0 || z.x + z.width > img.width) { out[k] = null; continue; }
    const m = zoneObjectStructure(img, z); out[k] = m.structure_share == null ? null : Math.round(m.structure_share * 10000) / 10000;
  }
  const busy = Object.values(out).some((v) => v != null && v > SUITABILITY.max_structure_share * 4);
  return { structure_share: out, busy, limit_for_warning: SUITABILITY.max_structure_share * 4 };
}

/**
 * @param {object} o
 *  baseEngines   localEngines() of run.js: examine and compose stay the real local engines
 *  config        the IMAGE workspace config (loadAlibabaCreativeConfig): Frankfurt, qwen-image-3.0-pro
 *  authorization the owner's EXTERNAL_MEDIA_AUTHORIZATION for the product photo, purpose NORDLA_SCENE_PRODUCTION, IMAGE_EDIT, derived images transmissible
 *  photoSha256   the SHA-256 of the authorised photo (the plate must be derived from it)
 *  budget, journal, outputStore, fetchImpl   as for the edit lane
 *  variants      images in the ONE call (default 3)        maxImageCalls  default 1
 */
export function createSceneEngine({ baseEngines, config, authorization, photoSha256, budget, journal = null, outputStore, fetchImpl = globalThis.fetch, profile = resolveBrandProfile({}),
  variants = SCENE_DEFAULTS.variants, maxImageCalls = SCENE_DEFAULTS.image_calls, productless = false, edit = editProductImage, retryTransient = false, regenerate = false, isRetrySafe = isRetrySafeImageError,
  python = process.env.NORDLA_PYTHON || (process.platform === 'win32' ? 'python' : 'python3'), exec = run$ } = {}) {
  if (typeof baseEngines?.examine !== 'function' || typeof baseEngines?.compose !== 'function') throw new TypeError('the real local examination and compositor are required');
  if (config?.imageModel !== IMAGE_EDIT_MODEL || config?.region !== 'eu-central-1') throw new Error('the scene engine runs qwen-image-3.0-pro in Frankfurt only');
  if (authorization?.purpose !== SCENE_PURPOSE || !authorization?.allowed_operations?.includes('IMAGE_EDIT')) throw new Error('EXTERNAL_MEDIA_SHARING_NOT_AUTHORIZED: a NORDLA_SCENE_PRODUCTION / IMAGE_EDIT record is required');
  if (!/^[0-9a-f]{64}$/.test(photoSha256 ?? '')) throw new TypeError('photoSha256 is required');
  if (!budget?.reserveImages) throw new TypeError('SpendGuard is required');
  if (!outputStore?.readBytes || !outputStore?.storeUrl) throw new TypeError('a readable private output store is required');
  if (!Number.isInteger(variants) || variants < 1 || variants > 6) throw new RangeError('variants: 1 to 6');
  const py = async (script, args) => JSON.parse((await exec(python, [join(SCRIPTS, script), ...args], { maxBuffer: 1 << 24, timeout: 300_000 })).stdout.trim().split('\n').pop());
  let calls = 0; let cache = null;

  async function render({ stage, concept, artDirection, canvas, stagePath, examPath, rgbaPath, outPath }) {
    const W = canvas.width; const H = canvas.height;
    const key = JSON.stringify({ W, H, camera: stage.camera });
    if (cache) {
      // a refinement that keeps the geometry (text placement only) reuses the scene: no new paid call
      if (cache.key !== key) throw Object.assign(new Error(`${SCENE_ERROR.GEOMETRY_CHANGED}: a new framing or position needs a new paid scene, which this plan does not authorise`), { code: SCENE_ERROR.GEOMETRY_CHANGED });
      copyFileSync(cache.scenePath, outPath); copyFileSync(`${cache.scenePath}.json`, `${outPath}.json`);
      return Object.freeze({ ...cache.info, reused_scene: true, image_cost_eur: 0 });
    }
    if (calls >= maxImageCalls) throw Object.assign(new Error(`${SCENE_ERROR.CALL_LIMIT}: ${maxImageCalls} image call(s) authorised`), { code: SCENE_ERROR.CALL_LIMIT });
    const dir = dirname(outPath);
    const platePath = join(dir, 'scene_plate.png');
    const plate = await py('scene_plate.py', [examPath, rgbaPath, stagePath, String(W), String(H), platePath, ...(productless ? ['--empty'] : [])]);
    const plateBytes = readFileSync(platePath);
    const plateSha = sha(plateBytes);
    // the plate is an image DERIVED from the authorised photo: its clearance is the owner's record, bound to the plate's own bytes (refused otherwise)
    const clearance = deriveCandidateAuthorization({ authorization, source_asset_sha256: photoSha256, candidate_ref: `scene-plate://${plateSha}`, candidate_sha256: plateSha });
    const baseRequest = buildSceneRequest({ concept, artDirection, stage, width: W, height: H, n: variants, profile, productless, zone: productless ? { canvas: plate.canvas, box: plate.box, contact: plate.contact_front ?? null } : null });
    let retried = false;
    // ROUND 0 is the authorised scene. A further round exists only when the owner's plan allows more image calls AND `regenerate` is on: it is a FRESH generation (another seed) judged
    // by exactly the same checks; no threshold is ever relaxed. The spend guard refuses any call the remaining budget cannot cover.
    for (let round = 0; ; round += 1) {
    const request = round === 0 ? baseRequest : { ...baseRequest, seed: 7000 + round };
    const tag = round === 0 ? '' : `regen${round}_`;
    let result;
    for (;;) {
      calls += 1; // counted BEFORE the call: a failed call still consumed the authorised call
      try {
        result = await edit({ config, authorization: clearance, asset: { ref: `scene-plate://${plateSha}`, bytes: plateBytes, media_type: 'image/png' }, request, budget, journal, outputStore, fetchImpl });
        break;
      } catch (error) {
        if (!(retryTransient && !retried && calls < maxImageCalls && isRetrySafe(error))) throw error; // ONE retry, only when billing can be ruled out
        retried = true;
      }
    }
    const outputs = result.outputs ?? [result.output];
    const reports = []; const jobs = []; const providerSha = [];
    for (let i = 0; i < outputs.length; i += 1) {
      const bytes = await outputStore.readBytes(outputs[i]);
      const ext = result.output_infos?.[i]?.media_type === 'image/jpeg' ? 'jpg' : 'png';
      const rawPath = join(dir, `${tag}scene_v${i + 1}.provider.${ext}`); writeFileSync(rawPath, bytes);
      providerSha.push(sha(bytes));
      jobs.push([rawPath, `${platePath}.json`, rgbaPath, examPath, stagePath, join(dir, `${tag}scene_v${i + 1}.png`)]);
    }
    // ALL variants checked in ONE Python process (measured: 3 sequential processes 7.2-8.3 s -> 3.7-3.9 s, reports byte-identical)
    const jobsPath = join(dir, `${tag}scene_check_jobs.json`); writeFileSync(jobsPath, JSON.stringify(jobs));
    let batch;
    try { batch = await py('scene_check.py', ['--batch', jobsPath]); } catch (batchError) {
      // the LOCAL measure crashed or timed out as a whole (a technical failure, not a verdict on the images, which are already paid for): measure each variant again ON ITS OWN, locally and at no cost,
      // before declaring it not measurable. A variant that still cannot be measured is refused (fail closed), never accepted unmeasured.
      batch = [];
      for (const job of jobs) {
        try { batch.push(await py('scene_check.py', job)); } catch (error) { batch.push({ pass: false, rejections: ['SCENE_NOT_MEASURABLE'], warnings: [], error: String(error.message ?? batchError.message).slice(0, 200) }); }
      }
    }
    for (let i = 0; i < jobs.length; i += 1) {
      const normPath = jobs[i][5]; const rep = batch[i] ?? { pass: false, rejections: ['SCENE_NOT_MEASURABLE'], warnings: [] };
      if (rep.compose_meta) {
        try { rep.integration_zone = integrationZones(readFileSync(normPath), rep.compose_meta); if (rep.integration_zone.busy) rep.warnings.push('BUSY_INTEGRATION_ZONE'); } catch { rep.integration_zone = null; }
      }
      if (productless && rep.pass) {
        // ENVIRONMENT FIRST: the real product goes where the plate says; the scene must be CALM there (the calibrated structure measure of environment-suitability.js): an object, a hand or a prop in the zone refuses the variant
        try {
          const decor = readFileSync(normPath);
          if (plate.body_anchor && plate.contact_front && plate.mask) {
            // C3: the zone is the USEFUL FOOTPRINT (body columns + support strip); architecture crossing the hanging part is compatible, a compact object near the product refuses WHATEVER the move,
            // and a move (at most 5 % of the width) is kept only if the support, the cable and the title space are preserved (footprint-zone.js).
            const fp = chooseFootprint({ decorPng: decor, mask: loadMask(readFileSync(plate.mask)), plate, stage });
            const chosenCheck = fp.checks.chosen ?? fp.checks.tried[0];
            rep.zone_suitability = { suitable: fp.admissible, mode: 'FOOTPRINT', structure_share: chosenCheck?.core.structure_share ?? null, limit: chosenCheck?.core.limit ?? SUITABILITY.max_structure_share, repositioned_dx_px: fp.dx || undefined, reasons: fp.reasons, swept_objects: fp.checks.swept_objects?.length ?? 0 };
            if (!fp.admissible) { rep.pass = false; rep.rejections.push(fp.rejection); } else if (fp.dx) {
              const metaPath = `${normPath}.json`; const meta = JSON.parse(readFileSync(metaPath, 'utf8'));
              meta.bottom_front = [meta.bottom_front[0] + fp.dx, meta.bottom_front[1]]; meta.top_front = [meta.top_front[0] + fp.dx, meta.top_front[1]];
              if (meta.contact_front) meta.contact_front = [meta.contact_front[0] + fp.dx, meta.contact_front[1]];
              if (meta.body_anchor) meta.body_anchor = { ...meta.body_anchor, x: meta.body_anchor.x + fp.dx };
              meta.repositioned_dx_px = fp.dx; writeFileSync(metaPath, JSON.stringify(meta));
            }
          } else {
            // a plate without the C2 geometry (older archive): the rectangle measure, no move
            const verdict = assessEnvironment({ environment: decodePng(decor), productBox: { x: plate.box.x0, y: plate.box.y0, width: plate.box.w, height: plate.box.h }, ignoreHorizon: true });
            rep.zone_suitability = { suitable: verdict.suitable, mode: 'RECTANGLE', structure_share: verdict.measured.structure_share ?? null, structure_share_raw: verdict.measured.structure_share_raw ?? null, horizon_blocks_removed: verdict.measured.horizon_blocks_removed ?? 0, limit: verdict.limit.max_structure_share };
            if (!verdict.suitable) { rep.pass = false; rep.rejections.push('PRODUCT_ZONE_NOT_EMPTY'); }
          }
        } catch { rep.pass = false; rep.rejections.push('SCENE_NOT_MEASURABLE'); }
      }
      reports.push({ variant: i + 1, provider_sha256: providerSha[i], path: normPath, ...rep });
    }
    const summary = reports.map(({ variant, pass, rejections, warnings, alignment, ghost, duplicate, contact_shadow: shadow, reflection, light, product_level: level, integration_zone: zone, zone_suitability: zoneSuit, provider_sha256: psha }) => ({
      variant, pass, rejections, warnings, provider_sha256: psha, ...(zoneSuit ? { zone_suitability: zoneSuit } : {}),
      alignment: alignment && { dx: alignment.dx, dy: alignment.dy, scale: alignment.scale, edge_ncc: alignment.edge_ncc }, ghost, duplicate, contact_shadow: shadow, reflection, light, product_level: level, integration_zone: zone,
    }));
    writeFileSync(join(dir, `${tag}scene_variants.json`), JSON.stringify({ request: { ...request, prompt_note: 'the provider prompt is built from this request by qwen-image-edit.js#buildProductEditPrompt' }, plate: { ...plate, sha256: plateSha }, model: result.model, negative_dropped: result.negative_dropped ?? [], request_id: result.request_id, cost_eur: result.cost_eur_estimated, variants: summary }, null, 1));
    const passing = reports.filter((r) => r.pass);
    if (!passing.length) {
      const measurable = reports.some((r) => r.rejections.some((x) => x !== 'SCENE_NOT_MEASURABLE')); // a purely local measuring failure is not a reason to buy again
      if (regenerate && measurable && calls < maxImageCalls) continue;
      throw Object.assign(new Error(`${SCENE_ERROR.NO_VARIANT_PASSED}: ${summary.map((v) => `v${v.variant} ${v.rejections.join('+')}`).join('; ')}`), { code: SCENE_ERROR.NO_VARIANT_PASSED, evidence: { variants: summary } });
    }
    // the best passing variant: the product where the model drew it, no ghost, then fewer realism warnings, then a measured contact shadow
    const score = (r) => (productless ? 0 : r.alignment.edge_ncc - (r.ghost?.share ?? 0) + (r.contact_shadow?.present ? 0.05 : 0)) - 0.05 * r.warnings.length;
    const chosen = passing.reduce((a, b) => (score(b) > score(a) ? b : a));
    copyFileSync(chosen.path, outPath); copyFileSync(`${chosen.path}.json`, `${outPath}.json`);
    if (productless && plate.contact_front) {
      // C4: the compositor and the review pack read the body anchoring from the decor's meta; the normalized meta of the scene check does not carry it, so it is copied from the plate (shifted by the retained move, if any)
      const mp = `${outPath}.json`; const m = JSON.parse(readFileSync(mp, 'utf8')); const dx = m.repositioned_dx_px ?? 0;
      m.contact_front = [plate.contact_front[0] + dx, plate.contact_front[1]]; if (plate.body_anchor) m.body_anchor = { ...plate.body_anchor, x: plate.body_anchor.x + dx };
      writeFileSync(mp, JSON.stringify(m));
    }
    const info = Object.freeze({
      resolution: [W, H], foreground_props: 0, render_backend: SCENE_BACKEND, model: result.model, request_id: result.request_id ?? null,
      image_sha256: chosen.provider_sha256, image_cost_eur: result.cost_eur_estimated ?? null, images_billed: outputs.length,
      source_photo_transmitted: productless ? 'NONE_EMPTY_FRAME_ONLY' : 'PLATE_DERIVED_FROM_THE_AUTHORISED_PHOTO', productless, clearance_id: result.clearance_id ?? null, plate_sha256: plateSha,
      chosen_variant: chosen.variant, variants: summary, reused_scene: false,
    });
    cache = { key, scenePath: chosen.path, info };
    return info;
    }
  }

  return Object.freeze({
    ...baseEngines,
    name: Object.freeze({ ...baseEngines.name, render: `scène générée autour du produit réel (${IMAGE_EDIT_MODEL}, édition, ${variants} variantes)`, renderProvider: IMAGE_EDIT_PROVIDER_ID }),
    sceneMode: true,
    productless: Boolean(productless), // run.js applies the product-less ART_DIRECT screen (C1) only in this mode
    // what this engine may transmit and the ONLY source it is bound to (checked by the Shopify entrypoint before any run)
    binding: Object.freeze({ transmits_source_media: true, source_sha256: photoSha256, authorization_id: authorization.authorization_id ?? null, journal_id: journal?.id ?? null }),
    render,
    spendGuard: budget, // the run's ONE application spend guard (checked by the Shopify entrypoint against the critic's)
    stats: () => ({ image_calls: calls, scene_cached: Boolean(cache) }),
  });
}
