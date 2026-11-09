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
import { clip, PEOPLE_RE, PRODUCT_FREE_RE, productFree, productFreeWords, reformulateProductMentions, resolveGenericMentions } from './product-free-screen.js';
import { buildProductVisibleRequest, verifyTransmission } from './product-visible-request.js';
import { buildProductSheet } from './product-sheet.js';
import { buildCompositionRequest } from './composition-request.js';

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

// ENVIRONMENT FIRST, free choices (2026-11-07): the art director's free sentences (atmosphere, materials, light, scene elements) reach the generator whole, with a larger room than before, and what does not is REPORTED.
const FREE_LIMITS = Object.freeze({ atmosphere: 420, materials: 320, light: 320, element: 200, detail: 160 });
// A set element attached to a WALL belongs to the background, whatever plane the art director wrote (real run 2026-11-07: "a fine vertical crack in the plaster wall" in the FOREGROUND). Corrected on the request, and reported.
const WALL_RE = /(?<![\p{L}])(walls?|murs?|plaster|pl[âa]tre|bricks?|briques?|cloisons?|parois?|wallpaper)(?![\p{L}])/iu;
// the stage's set pieces, said to an image model that draws the set around an EMPTY reserved area (a piece placed BENEATH the product is the support: it cannot be drawn in an empty area)
const GENERATOR_BOUND = (f) => ['art_direction.atmosphere', 'art_direction.material_language', 'art_direction.lighting_intent'].includes(f) || (f.startsWith('art_direction.narrative_elements[') && f.endsWith('.element')) || f.startsWith('art_direction.permitted_secondary_elements[') || f.startsWith('art_direction.forbidden_decorative_noise[');
const PIECE_SHAPE = { BLOCK: 'block', CYLINDER: 'cylinder', SPHERE: 'sphere', ARCH: 'arch', PLINTH: 'plinth', PANEL: 'panel' };
const PIECE_MATERIAL = { MATTE_BLACK: 'matte black', BRAND_NAVY: 'navy', BRAND_TERRACOTTA: 'terracotta', CONCRETE: 'concrete', BRUSHED_STEEL: 'brushed steel', FROSTED_GLASS: 'frosted glass', PAPER_WHITE: 'paper white' };
const PIECE_SCALE = { LOW: 'low', MEDIUM: 'medium-sized', HIGH: 'tall' };
const PIECE_PLACE = { BEHIND: 'behind the reserved area', BESIDE_LEFT: 'to the left of the reserved area, outside it', BESIDE_RIGHT: 'to the right of the reserved area, outside it', FOREGROUND_LEFT: 'in the foreground on the left, outside the reserved area', FOREGROUND_RIGHT: 'in the foreground on the right, outside the reserved area' };
/** The art director's list of what must NOT appear, as TERMS: split at commas, short whole terms only. A sentence or a list cut in the middle ("battery, batterie, power bank, display,") is not a negative prompt (real run 2026-11-07). */
export function cleanNoiseTerms(items, notSent = []) {
  const out = [];
  for (const item of items ?? []) for (const piece of String(item ?? '').split(',')) {
    const term = piece.trim().replace(/^(?:or|and|any|a|an|the)\s+/i, '').replace(/[.;:]+$/, '').trim();
    if (!term) continue;
    if (term.length > 40 || term.split(/\s+/).length > 3 || / of /i.test(term)) { notSent.push({ term: clip(term, 60), reason: 'A_SENTENCE_NOT_A_TERM' }); continue; }
    out.push(term);
  }
  return out;
}
// the universal negatives that fight a light effect the art director DECIDED (haze, shafts of light, glow...): dropped from the negative list when the decided light or atmosphere names such an effect
const LIGHT_EFFECT_RE = /(?<![\p{L}])(glow\w*|haz(?:e|y)|fog\w*|mist\w*|smok\w*|shafts?|rays?|beams?|volumetric|bloom\w*|halo\w*|flare\w*|lueurs?|brume\w*|brouillard\w*|fum[ée]es?|faisceaux?|rayons?|n[ée]on\w*)(?![\p{L}])/iu;
const LIGHT_FIGHTING_NEGATIVES = Object.freeze(['artificial glow', 'lens flare']);
const whole = (term) => new RegExp(`(?<![\\p{L}])${term.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?![\\p{L}])`, 'iu');

/** Re-reads the scene text and checks that every free decision reported as transmitted is in it, whole. */
export function verifySceneTransmission(request) {
  const failures = (request.execution?.transmission_report?.transmitted ?? []).filter((e) => !String(request.scene).includes(e.excerpt)).map((e) => ({ field: e.field, problem: 'EXCERPT_NOT_IN_SCENE' }));
  return { ok: failures.length === 0, checked: request.execution?.transmission_report?.transmitted?.length ?? 0, failures };
}

/** The structured edit request (qwen-image-edit.js builds the provider prompt from it). Exported for review and tests: no hidden wording. */
export function buildSceneRequest({ concept, artDirection: art, stage, width, height, n, purpose = SCENE_PURPOSE, profile = resolveBrandProfile({}), productless = false, zone = null, cuts = [] }) {
  if (!concept || !art || !stage?.camera || !stage?.key_light) throw new TypeError('concept, art direction and stage are required');
  const withheld = [];
  const ideaLines = productless ? [] : [concept.central_idea, concept.visual_metaphor].filter((s) => { const w = substituteWordsIn(s); if (w.length) withheld.push(...w); return !w.length; }).map((s) => clip(s, 260));
  const realism = art.realism === 'EDITORIAL_STYLISED' ? 'an editorial commercial photograph' : 'a photorealistic commercial photograph, real materials, real optics';
  const report = { transmitted: [], reformulated: [], dropped: [], truncated: [], people_withheld: [], negatives_dropped_for_light: [], zone_corrected: [], not_transmittable: [], negatives_not_sent: [], cuts: [] };
  // every local cut-back of a decision is reported BEFORE generation; a cut of a text that reaches the generator can remove something essential
  for (const c of cuts ?? []) report.cuts.push({ ...c, essential: GENERATOR_BOUND(String(c.field ?? '')) });
  // a free sentence of the art director, as it reaches the generator: generic product nouns said as the reserved area, clauses naming a part of the product or a person dropped (reported), room enlarged, anything cut reported
  const free = (field, text, max) => {
    if (!productless) return clip(text, max);
    const resolved = resolveGenericMentions(text); const re = resolved.text; // generic mentions in context: reformulated as the reserved area, or the clause dropped when it only says what is NOT there
    if (re !== String(text ?? '')) report.reformulated.push({ field, from: clip(text, 200), to: clip(re, 200) });
    if (resolved.dropped.length) report.dropped.push({ field, clauses: resolved.dropped.map((c) => `(negated mention) ${c}`) });
    const lost = productFreeWords(re); if (lost.length) report.dropped.push({ field, clauses: lost });
    const full = productFree(re, 100000); const sent = clip(full, max);
    if (full.length > sent.length) report.truncated.push({ field, lost: full.slice(sent.length).trim().slice(0, 200) });
    if (sent) report.transmitted.push({ field, excerpt: sent });
    return sent;
  };
  const atmosphereText = productless ? free('art_direction.atmosphere', art.atmosphere, FREE_LIMITS.atmosphere) : clip(art.atmosphere, 260);
  const materialsText = productless ? free('art_direction.material_language', art.material_language, FREE_LIMITS.materials) : clip(art.material_language, 220);
  const lightText = productless ? free('art_direction.lighting_intent', art.lighting_intent, FREE_LIMITS.light) : clip(art.lighting_intent, 220);
  const elementLimit = productless ? FREE_LIMITS.element : 120;
  const elements = (art.narrative_elements ?? []).map((e, i) => ({ zone: e.zone, field: `art_direction.narrative_elements[${i}]`, original: e.element ?? '', text: productless ? reformulateProductMentions(e.element) : (e.element ?? '') }))
    .filter((e) => { if (PEOPLE_RE.test(e.original)) { report.people_withheld.push({ field: e.field, element: clip(e.original, 120) }); return false; } return true; })
    .filter((e) => { if (productless && PRODUCT_FREE_RE.test(e.text)) { report.dropped.push({ field: e.field, clauses: [clip(e.original, 120)] }); return false; } return true; })
    .map((e) => { if (productless && e.text !== e.original) report.reformulated.push({ field: e.field, from: clip(e.original, 200), to: clip(e.text, 200) }); const sent = clip(e.text, elementLimit); if (productless) { if (e.text.length > sent.length + 1) report.truncated.push({ field: e.field, lost: e.text.slice(sent.length).trim().slice(0, 200) }); report.transmitted.push({ field: e.field, excerpt: sent }); } return { ...e, sent }; });
  // the plane of an element attached to a wall is the background; set pieces, optional details and wishes reach the generator too (they used to stop at the stage)
  const pieceLines = []; const detailLines = []; const wishLines = [];
  // THE PLINTH THE STAGE ASKED FOR IS THE SUPPORT: a surface the product stands on, whose flat top runs under the reserved area (the plate does not change); it is said as the support, not lost as a piece "beneath" an empty area
  const plinthIndex = productless ? (stage.props ?? []).findIndex((p) => p.shape === 'PLINTH' && p.placement === 'BENEATH') : -1;
  const plinthAsSupport = plinthIndex >= 0 && (!stage.support_surface || stage.support_surface === 'FLOOR');
  const supportWords = plinthAsSupport ? `a continuous ${PIECE_SCALE[stage.props[plinthIndex].scale] ?? 'low'} ${PIECE_MATERIAL[stage.props[plinthIndex].material] ?? ''} plinth`.replace(/ +/g, ' ') : (SUPPORT_WORDS[stage.support_surface] ?? 'a continuous floor');
  if (productless) {
    for (const e of elements) if (WALL_RE.test(e.text) && e.zone !== 'BACKGROUND') { report.zone_corrected.push({ field: e.field, from: e.zone, to: 'BACKGROUND', why: 'the element is attached to the wall' }); e.zone = 'BACKGROUND'; }
    (stage.props ?? []).forEach((p, i) => {
      const field = `stage.props[${i}]`;
      if (p.placement === 'BENEATH' && plinthAsSupport && i === plinthIndex) { report.transmitted.push({ field, excerpt: supportWords }); return; }
      if (p.placement === 'BENEATH') { report.not_transmittable.push({ field, what: `${PIECE_SCALE[p.scale] ?? ''} ${PIECE_MATERIAL[p.material] ?? ''} ${PIECE_SHAPE[p.shape] ?? 'piece'} beneath the product`.replace(/\s+/g, ' ').trim(), reason: 'BENEATH_THE_RESERVED_AREA: the product already stands on a raised support; a second piece under it cannot be drawn in an empty reserved area' }); return; }
      if (!PIECE_SHAPE[p.shape] || p.word) { report.not_transmittable.push({ field, what: `${p.shape ?? 'piece'}${p.word ? ` carrying a word` : ''}`, reason: 'TEXT_OR_UNKNOWN_SHAPE' }); return; }
      const words = `a ${PIECE_SCALE[p.scale] ?? 'medium-sized'} ${PIECE_MATERIAL[p.material] ?? ''} ${PIECE_SHAPE[p.shape]} ${PIECE_PLACE[p.placement] ?? 'in the set'}`.replace(/\s+/g, ' ');
      pieceLines.push(words); report.transmitted.push({ field, excerpt: words });
    });
    (art.permitted_secondary_elements ?? []).forEach((d, i) => { const sent = free(`art_direction.permitted_secondary_elements[${i}]`, d, FREE_LIMITS.detail); if (sent) detailLines.push(sent); });
    // a wish is the director's remark about the vocabulary ("(le système ne permet que…)"): its parentheses are not part of the picture, and a wish that names a part of the product is dropped WHOLE (never an orphan clause), reported
    (stage.wanted_but_not_available ?? []).forEach((w, i) => {
      const field = `stage.wanted_but_not_available[${i}]`; const clean = String(w ?? '').replace(/\s*\([^)]*\)/g, '').trim();
      // a wish that speaks of the product or of an object is dropped WHOLE: saying it as "the reserved area" made nonsense ("a shadow cast by the reserved area", "a reflection on the surface of the reserved area", real run 2026-11-08)
      if (productFreeWords(clean).length) { report.dropped.push({ field, clauses: [clip(w, 120)] }); return; }
      const sent = free(field, clean, FREE_LIMITS.detail); if (sent) wishLines.push(sent);
    });
  }
  const scene = [
    `${realism}, ${productless ? String(HEIGHT_WORDS[stage.camera.height] ?? '').replace(/the object's mid height/, 'mid height') : (HEIGHT_WORDS[stage.camera.height] ?? '')}${FRAMING_WORDS[stage.camera.framing] ? `, ${FRAMING_WORDS[stage.camera.framing]}` : ''}`,
    // the concept's own sentences go to the image model ONLY if they name no device, product substitute or text (the negative prompt forbids
    // those: a positive prompt that names them contradicts it; the story is then carried by the art direction's planes, never dropped silently)
    ...(ideaLines.length ? [`The image tells this idea: ${ideaLines.join('; ')}`] : []),
    ...(productless ? [atmosphereText && `Atmosphere: ${atmosphereText}`, materialsText && `Materials: ${materialsText}`].filter(Boolean)
      : [`Atmosphere: ${atmosphereText}`, `Materials: ${materialsText}`]),
    `Light: ${lightText ? `${lightText}; ` : ''}the key light comes ${SIDE_WORDS[stage.key_light.side] ?? 'from the side'}, ${LIGHT_KIND_WORDS[stage.key_light.kind] ?? 'a soft source'}, ${LEVEL_WORDS[stage.key_light.intensity] ?? 'medium intensity'}, ${String(stage.key_light.temperature ?? 'NEUTRAL').toLowerCase()} in colour${accentWords(stage)}`,
    `Setting: ${BACKDROP_WORDS[stage.backdrop] ?? 'a set'} in ${profile.tone_words?.[stage.backdrop_tone] ?? TONE_WORDS[stage.backdrop_tone] ?? toneName(stage.backdrop_tone)}, ${productless ? 'a floor of' : 'the object standing on'} ${FLOOR_WORDS[stage.floor_finish] ?? 'a surface'}`,
    ...((stage.support_surface || plinthAsSupport) ? [`Support: ${supportWords}; its top surface is a clean horizontal plane that runs under the reserved area and beyond it on both sides, its straight front edge ${zone?.contact ? `at about ${Math.round((zone.contact[1] / zone.canvas[1]) * 100)}% of the frame height, where the base of the object will rest` : 'just below the reserved area'}, and the face under that edge stays plain${zone?.contact && zone?.box && zone.box.y0 + zone.box.h > zone.contact[1] + 4 ? ' down to the bottom of the reserved area' : ''}`] : []),
    // THE STORY IN SPACE: the art direction's narrative elements, each in its plane, and the depth and space strategy (they used to stop at the art direction)
    ...(art.depth_model ? [`Depth: ${DEPTH_WORDS[art.depth_model] ?? ''}; ${productless ? String(SPACE_WORDS[art.negative_space_strategy] ?? '').replace(/\bthe object\b/g, 'the reserved area') : (SPACE_WORDS[art.negative_space_strategy] ?? '')}`] : []),
    ...['FOREGROUND', 'MIDGROUND', 'BACKGROUND'].flatMap((z) => { const es = elements.filter((e) => e.zone === z).map((e) => e.sent); return es.length ? [`${productless && z === 'MIDGROUND' ? 'In the middle ground' : ZONE_WORDS[z]}: ${es.join('; ')}`] : []; }),
    ...(pieceLines.length ? [`Set pieces: ${pieceLines.join('; ')}`] : []),
    ...(detailLines.length ? [`Optional fine details: ${detailLines.join('; ')}`] : []),
    ...(wishLines.length ? [`Also wanted in this set: ${wishLines.join('; ')}`] : []),
    ...(!productless && stage.wanted_but_not_available?.length ? [`The scene also needs: ${stage.wanted_but_not_available.map((w) => clip(w, 90)).join('; ')}`] : []),
    `Leave calm space on the side opposite the ${productless ? 'reserved area' : 'object'}, for a headline added later`,
  ].join('. ');
  const narrative = elements.map((e) => ({ element: e.sent, zone: e.zone }));
  const withheldPeople = (art.narrative_elements ?? []).filter((e) => PEOPLE_RE.test(e.element ?? '')).map((e) => clip(e.element, 90));
  const withheldProductNarrative = (art.narrative_elements ?? []).filter((e) => !PEOPLE_RE.test(e.element ?? '') && productless && PRODUCT_FREE_RE.test(e.element ?? '')).map((e) => clip(e.element, 90));
  const withheldProductWords = productless ? [...new Set([art.atmosphere, art.material_language, art.lighting_intent, concept.central_idea, concept.visual_metaphor, ...(stage.wanted_but_not_available ?? [])].flatMap(productFreeWords))].slice(0, 12) : [];
  // NEGATIVES COMPATIBLE WITH THE DECIDED LIGHT: a universal negative that fights a light effect the art director decided ("artificial glow" against haze and shafts of light) or that appears in a sentence that is sent is dropped, and reported.
  // The tenant's own exclusions (profile.scene_negative_terms) are never dropped.
  const tenantTerms = new Set((profile.scene_negative_terms ?? []).map((t) => String(t).toLowerCase()));
  const decidedText = [atmosphereText, materialsText, lightText, ...elements.map((e) => e.sent)].join(' . ');
  const lightEffectDecided = productless && LIGHT_EFFECT_RE.test(`${lightText} ${atmosphereText}`);
  // The provider keeps 500 characters of negatives. ENVIRONMENT FIRST: the tenant's exclusions first, then the words of the product (what the model must not draw in an empty frame: the failure of 2026-11-05), then the universal list; what does not fit is reported (negative_dropped)
  const artTerms = productless ? cleanNoiseTerms(art.forbidden_decorative_noise, report.negatives_not_sent) : (art.forbidden_decorative_noise ?? []).map((x) => clip(x, 40)).filter(Boolean);
  const orderedNegatives = productless
    ? [...(profile.scene_negative_terms ?? []), ...[...new Map(artTerms.filter((t) => PRODUCT_FREE_RE.test(t)).map((t) => [t.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase(), t])).values()].slice(0, 8), ...SCENE_NEGATIVE, ...artTerms.filter((t) => !PRODUCT_FREE_RE.test(t))]
    : [...SCENE_NEGATIVE, ...(profile.scene_negative_terms ?? []), ...artTerms];
  const forbid = [...new Set(orderedNegatives)].filter((t) => {
    if (!productless || tenantTerms.has(String(t).toLowerCase())) return true;
    if (lightEffectDecided && LIGHT_FIGHTING_NEGATIVES.includes(String(t).toLowerCase())) { report.negatives_dropped_for_light.push({ term: t, why: 'the decided light or atmosphere asks for this effect' }); return false; }
    if (whole(String(t)).test(decidedText)) { report.negatives_dropped_for_light.push({ term: t, why: 'the term appears in a decision that is sent' }); return false; }
    return true;
  });
  return Object.freeze({
    request_id: `scene-${sha(scene).slice(0, 12)}`,
    capability: 'IMAGE_EDIT', text_policy: 'NO_CRITICAL_TEXT', purpose, size: `${width}*${height}`, n,
    ...(productless ? { kind: 'ENVIRONMENT' } : {}),
    scene,
    product_role: productless ? reservedAreaWords(zone, stage)
      : 'it stays exactly where it stands in the reference image, at the same size, upright and resting on the surface, with a natural contact shadow under it'
      + (stage.floor_finish === 'MIRROR' ? ' and its reflection directly below it' : '') + ', lit by the same light as the scene',
    preserve: productless ? ['the frame and its proportions'] : ['its position and size in the frame', 'its outline and proportions', 'its lid, clip and every printed mark', 'its colour and finish'],
    forbid,
    // what the concept asked for and what was REQUESTED from the image model (requested, not proven drawn: the critic and the owner judge the image)
    execution: { ...(productless ? { transmission_report: { ...report, essential_not_transmitted: [...report.not_transmittable.map((x) => ({ ...x })), ...report.cuts.filter((x) => x.essential && x.removed).map((x) => ({ field: x.field, removed: x.removed, reason: 'CUT_BEFORE_GENERATION: the text was longer than its limit and was cut back locally; what follows was removed' })), ...report.truncated.map((x) => ({ ...x, reason: 'TRUNCATED_BY_THE_ROOM_ALLOWED' })), ...report.dropped.map((x) => ({ ...x, reason: 'NAMES_A_PART_OF_THE_PRODUCT_OR_A_PERSON' })), ...report.people_withheld.map((x) => ({ ...x, reason: 'NAMES_A_PERSON' }))], prompt_chars: scene.length } } : {}), narrative_elements_requested: narrative, wanted_requested: [...(stage.wanted_but_not_available ?? [])], concept_text_withheld_for: [...new Set(withheld)], people_or_hands_withheld: withheldPeople, ...(productless ? { product_words_withheld: withheldProductWords, narrative_withheld_for_product_words: withheldProductNarrative } : {}),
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
  variants = SCENE_DEFAULTS.variants, maxImageCalls = SCENE_DEFAULTS.image_calls, productless = false, productVisible = null, kit = null, edit = editProductImage, retryTransient = false, regenerate = false, isRetrySafe = isRetrySafeImageError,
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

  async function render({ stage, concept, artDirection, canvas, stagePath, examPath, rgbaPath, outPath, cuts = [], composition = null, seed = null }) {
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
    let baseRequest = buildSceneRequest({ concept, artDirection, stage, width: W, height: H, n: variants, profile, productless, cuts, zone: productless ? { canvas: plate.canvas, box: plate.box, contact: plate.contact_front ?? null } : null });
    // PRODUCT VISIBLE (lot B): the model SEES the authentic product on the plate; the request is built from Nordla's decisions with a proof of what was transmitted. Every refusal below happens BEFORE the paid call.
    let productVisibleRecord = null;
    const poseArgs = productVisible && !productless ? ['--pose-wide'] : []; // the model redraws the visible product at its own scale: wider pose search (scene_check.py)
    if (productVisible && !productless) {
      const sheet = buildProductSheet({ definition: productVisible.definition, snapshots: productVisible.snapshots, exam: JSON.parse(readFileSync(examPath, 'utf8')) });
      // AD ROUTE: when Nordla's composition is given, the request is built from the composition itself (composition-request.js), with the same proof of transmission; otherwise the art direction + STAGE projection
      const pv = composition
        ? buildCompositionRequest({ composition, sheet, kit, profile, brief: { format: 'INSTAGRAM_FEED_4_5' }, frame: { canvas: [W, H], planned_body_lowest_point_y: plate.bottom_front[1], planned_body_center_x: plate.bottom_front[0], placement: { h: plate.box.h } } })
        : buildProductVisibleRequest({ concept, artDirection, stage, sheet, profile, frame: { canvas: [W, H], planned_body_lowest_point_y: plate.bottom_front[1], placement: { h: plate.box.h } } });
      const proof = verifyTransmission(pv);
      if (!proof.ok) throw Object.assign(new Error(`PRODUCT_VISIBLE_TRANSMISSION_NOT_PROVEN: ${proof.failures.length} excerpt(s) not found in the prompt`), { code: 'PRODUCT_VISIBLE_TRANSMISSION_NOT_PROVEN', failures: proof.failures });
      const held = pv.warnings.filter((x) => x.code === 'HELD_WORDING_IN_DECISION');
      if (held.length) throw Object.assign(new Error(`HELD_CLAIM_DEPICTED: a decision depicts an uncertain claim of the product sheet (${[...new Set(held.map((x) => x.wording))].join(', ')}); the owner has not confirmed it`), { code: 'HELD_CLAIM_DEPICTED', warnings: held });
      baseRequest = Object.freeze({ kind: 'PRODUCT_IN_SCENE', request_id: `pv-${pv.prompt_sha256.slice(0, 12)}`, capability: 'IMAGE_EDIT', text_policy: 'NO_CRITICAL_TEXT', purpose: SCENE_PURPOSE, size: `${W}*${H}`, n: variants, prompt: pv.prompt, negative_prompt: pv.negative_prompt, ...(Number.isInteger(seed) ? { seed } : {}) });
      productVisibleRecord = Object.freeze({ mode: 'PRODUCT_VISIBLE', request_id: baseRequest.request_id, prompt_sha256: pv.prompt_sha256, transmission_checked: proof.checked, transmission_ok: proof.ok, warnings: pv.warnings,
        unconfirmed_invariants: pv.unconfirmed_invariants, held_wordings: pv.held_wordings, not_transmitted: pv.not_transmitted, light_side_measured: sheet.measured?.lit_side?.side ?? null });
      writeFileSync(join(dir, 'product_visible_request.json'), JSON.stringify({ ...productVisibleRecord, prompt: pv.prompt, negative_prompt: pv.negative_prompt, transmission: pv.transmission }, null, 1));
    }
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
    try { batch = await py('scene_check.py', [...poseArgs, '--batch', jobsPath]); } catch (batchError) {
      // the LOCAL measure crashed or timed out as a whole (a technical failure, not a verdict on the images, which are already paid for): measure each variant again ON ITS OWN, locally and at no cost,
      // before declaring it not measurable. A variant that still cannot be measured is refused (fail closed), never accepted unmeasured.
      batch = [];
      for (const job of jobs) {
        try { batch.push(await py('scene_check.py', [...poseArgs, ...job])); } catch (error) { batch.push({ pass: false, rejections: ['SCENE_NOT_MEASURABLE'], warnings: [], error: String(error.message ?? batchError.message).slice(0, 200) }); }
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
      if (productless && rep.pass && plate.contact_front && plate.box) {
        // SUPPORT CHECK (2026-11-08): does the surface the decor DREW lie under the planned point of the base? INCOMPATIBLE refuses the variant (the decor stays on disk, nothing is composed on it);
        // UNCERTAIN keeps it but is carried to the owner's review; a measure that cannot run is UNCERTAIN, never COMPATIBLE.
        try {
          const dx = (() => { try { return JSON.parse(readFileSync(`${normPath}.json`, 'utf8')).repositioned_dx_px ?? 0; } catch { return 0; } })();
          const supportPlatePath = join(dir, `${tag}support_plate_v${i + 1}.json`);
          writeFileSync(supportPlatePath, JSON.stringify({ canvas: plate.canvas, box: { ...plate.box, x0: plate.box.x0 + dx }, contact_front: [plate.contact_front[0] + dx, plate.contact_front[1]] }));
          rep.support_check = await py('support_check.py', ['measure', normPath, supportPlatePath]);
        } catch (error) { rep.support_check = { outcome: 'UNCERTAIN', reason: 'NOT_MEASURED', detail: String(error.message ?? error).slice(0, 160) }; }
        if (rep.support_check.outcome === 'INCOMPATIBLE') { rep.pass = false; rep.rejections.push('SUPPORT_INCOMPATIBLE'); } else if (rep.support_check.outcome !== 'COMPATIBLE') rep.warnings.push('SUPPORT_UNCERTAIN');
      }
      reports.push({ variant: i + 1, provider_sha256: providerSha[i], path: normPath, ...rep });
    }
    const summary = reports.map(({ variant, pass, rejections, warnings, alignment, ghost, duplicate, contact_shadow: shadow, reflection, light, product_level: level, integration_zone: zone, zone_suitability: zoneSuit, support_check: supportCheck, provider_sha256: psha }) => ({
      variant, pass, rejections, warnings, provider_sha256: psha, ...(zoneSuit ? { zone_suitability: zoneSuit } : {}), ...(supportCheck ? { support_check: supportCheck } : {}),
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
      chosen_variant: chosen.variant, variants: summary, reused_scene: false, ...(productVisibleRecord ? { product_visible: productVisibleRecord } : {}),
    });
    cache = { key, scenePath: chosen.path, info };
    return info;
    }
  }

  /** FREE (no provider): the plate, the request and its proof of transmission, so that the administrator sees what will be sent BEFORE authorising the paid call. AD route only (a composition is given). */
  async function prepare({ stage, canvas, stagePath, examPath, rgbaPath, outPath, composition }) {
    if (!(productVisible && !productless && composition)) throw new TypeError('prepare: the product-visible lane and a composition are required');
    const W = canvas.width; const H = canvas.height; const dir = dirname(outPath); const platePath = join(dir, 'scene_plate.png');
    const plate = await py('scene_plate.py', [examPath, rgbaPath, stagePath, String(W), String(H), platePath]);
    const sheet = buildProductSheet({ definition: productVisible.definition, snapshots: productVisible.snapshots, exam: JSON.parse(readFileSync(examPath, 'utf8')) });
    const pv = buildCompositionRequest({ composition, sheet, kit, profile, brief: { format: 'INSTAGRAM_FEED_4_5' }, frame: { canvas: [W, H], planned_body_lowest_point_y: plate.bottom_front[1], planned_body_center_x: plate.bottom_front[0], placement: { h: plate.box.h } } });
    const proof = verifyTransmission(pv);
    const held = pv.warnings.filter((x) => x.code === 'HELD_WORDING_IN_DECISION');
    if (held.length) throw Object.assign(new Error(`HELD_CLAIM_DEPICTED: a decision depicts an uncertain claim of the product sheet (${[...new Set(held.map((x) => x.wording))].join(', ')}); the owner has not confirmed it`), { code: 'HELD_CLAIM_DEPICTED' });
    return Object.freeze({ plate: { canvas: plate.canvas, box: plate.box }, request_id: `pv-${pv.prompt_sha256.slice(0, 12)}`, prompt: pv.prompt, negative_prompt: pv.negative_prompt, prompt_sha256: pv.prompt_sha256, transmission: pv.transmission, not_transmitted: pv.not_transmitted,
      proof: { ok: proof.ok, checked: proof.checked, failures: proof.failures }, warnings: pv.warnings, held_wordings: pv.held_wordings, unconfirmed_invariants: pv.unconfirmed_invariants });
  }

  return Object.freeze({
    ...baseEngines,
    name: Object.freeze({ ...baseEngines.name, render: `scène générée autour du produit réel (${IMAGE_EDIT_MODEL}, édition, ${variants} variantes)`, renderProvider: IMAGE_EDIT_PROVIDER_ID }),
    sceneMode: true,
    productVisible: productVisible && !productless ? Object.freeze({ definition: productVisible.definition, snapshots: productVisible.snapshots }) : null, // run.js: ART_DIRECT in PRODUCT_VISIBLE mode with the product sheet
    productless: Boolean(productless), // run.js applies the product-less ART_DIRECT screen (C1) only in this mode
    // what this engine may transmit and the ONLY source it is bound to (checked by the Shopify entrypoint before any run)
    binding: Object.freeze({ transmits_source_media: true, source_sha256: photoSha256, authorization_id: authorization.authorization_id ?? null, journal_id: journal?.id ?? null }),
    render,
    prepare,
    kit, // the brand palette kit (AD route: the composition's palette words)
    spendGuard: budget, // the run's ONE application spend guard (checked by the Shopify entrypoint against the critic's)
    stats: () => ({ image_calls: calls, scene_cached: Boolean(cache) }),
  });
}
