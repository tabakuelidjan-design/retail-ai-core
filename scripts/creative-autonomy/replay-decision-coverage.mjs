// Offline replay (no provider, no network, no cost): WHAT OF THE ART DIRECTOR'S DECISIONS REACHES THE GENERATOR, BEFORE AND AFTER lot A.
// For every ARCHIVED run holding a concept, an art direction and a STAGE:
//   BEFORE  the two projections that already exist, called with Proxy-wrapped inputs that log every field they READ (a field never read is a decision dropped):
//             AUTONOMY  buildSceneRequest (scene-engine.js), the path Creator's normal run uses today;   COMPOSER  composeScene + projectSceneRequest (creative-brain/scene-composer.js).
//   AFTER   the product-visible request (product-visible-request.js): every decision that reaches it comes with the EXACT excerpt inserted in the prompt and its span, RE-READ from the prompt
//           (verifyTransmission). Reading a field is not a proof; the excerpt is.
// It also prints, per archive, a READING CARD for the owner: the idea, then the composition, light and material choices with their excerpts. The words of the concept reused by each narrative reason are only an INDEX:
// whether these choices serve the idea is the owner's judgement.
// usage: node scripts/creative-autonomy/replay-decision-coverage.mjs <trace.json> [<trace.json> ...]   (prints one JSON report)
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { buildSceneRequest } from '../../src/creative-autonomy/scene-engine.js';
import { composeScene, describeZone, projectSceneRequest } from '../../src/creative-brain/scene-composer.js';
import { conceptAnchorWords } from '../../src/creative-brain/art-direction.js';
import { loadMerchantCreativeBrand, resolveBrandProfile } from '../../src/creative-autonomy/brand-profile.js';
import { buildProductSheet } from '../../src/creative-autonomy/product-sheet.js';
import { buildProductVisibleRequest, verifyTransmission } from '../../src/creative-autonomy/product-visible-request.js';

const FX = fileURLToPath(new URL('../../test/fixtures/creative-autonomy/', import.meta.url));
const J = (f) => JSON.parse(readFileSync(FX + f, 'utf8'));
const profile = resolveBrandProfile(loadMerchantCreativeBrand('habb'));
const ART_FIELDS = ['atmosphere', 'depth_model', 'material_language', 'lighting_intent', 'visual_rhythm', 'product_relationship', 'text_image_relationship', 'realism', 'emotional_temperature', 'visual_tension', 'negative_space_strategy', 'narrative_elements', 'permitted_secondary_elements', 'forbidden_decorative_noise'];
const STAGE_FIELDS = ['backdrop', 'backdrop_tone', 'floor_finish', 'key_light', 'accent_lights', 'camera', 'support_surface', 'props', 'headline', 'text_placement', 'show_price'];
const spy = (obj, log, prefix) => new Proxy(obj, { get(t, k, r) { if (typeof k === 'string') log.add(`${prefix}.${k}`); return Reflect.get(t, k, r); } });
const ZONE = { canvas: [1080, 1350], box: { x0: 272, y0: 582, w: 457, h: 662 }, contact: [540, 1134] };
const SNAPS = { 'shopify-remax-fc02-20261107.json': J('shopify-remax-fc02-20261107.json'), 'shopify-batterie-mini-noir-20261105.json': J('shopify-batterie-mini-noir-20261105.json'), 'shopify-batterie-mini-noir.json': J('shopify-batterie-mini-noir.json'), 'shopify-gourde-tyeso.json': J('shopify-gourde-tyeso.json') };
// measured facts of the photos (product_facts.py, 2026-11-07); the frame: the product at 38 % of the frame height, as in T1
const PRODUCTS = {
  remax: { def: 'product-sheets/remax-fc02.json', exam: { tonal_class: 'CLAIR', luminance: { mean: 0.732 }, lit_side: { lr: 0.104, side: 'LEFT' }, ground_contact: { drop: 0.1655 } } },
  mini: { def: 'product-sheets/mini-noire.json', exam: { tonal_class: 'MOYEN', luminance: { mean: 0.331 }, lit_side: { lr: -0.093, side: 'RIGHT' }, ground_contact: null } },
};
const FRAME = { canvas: [1080, 1350], planned_body_lowest_point_y: 837, placement: { h: 513 } };
const productOf = (trace) => (/remax fc-02|20 000 mah|bleue/i.test(String(trace.frame?.what_we_show ?? '')) ? 'remax' : 'mini');

function after({ concept, art, stage, productKey, light = true }) {
  const p = PRODUCTS[productKey]; const sheet = buildProductSheet({ definition: J(p.def), snapshots: SNAPS, exam: light ? p.exam : { ...p.exam, lit_side: null } });
  return buildProductVisibleRequest({ concept, artDirection: art, stage, sheet, frame: FRAME, brief: { format: 'INSTAGRAM_FEED_4_5' }, profile });
}
const excerpt = (r, field, n = 150) => { const e = r.transmission.find((x) => x.field === field); return e ? { field, kind: e.kind, excerpt: e.prompt_excerpt.slice(0, n), span: e.span } : null; };

function report(tracePath) {
  const t = JSON.parse(readFileSync(tracePath, 'utf8')); const out = []; const productKey = productOf(t);
  for (const [cid, art] of Object.entries(t.art_directions ?? {})) {
    const stage = t.stages?.[cid]; const concept = (t.concepts ?? []).find((c) => c.concept_id === cid); if (!stage || !concept) continue;
    const row = { trace: tracePath.split(/[\\/]/).slice(-4, -1).join('/'), concept_id: cid.slice(-6), product: productKey };
    const readA = new Set(); const readC = new Set();
    try { const req = buildSceneRequest({ concept: spy(concept, readA, 'concept'), artDirection: spy(art, readA, 'art'), stage: spy(stage, readA, 'stage'), width: 1080, height: 1350, n: 2, profile, productless: true, zone: ZONE }); row.before_autonomy = { scene_chars: req.scene.length }; } catch (e) { row.before_autonomy = { error: String(e.message).slice(0, 100) }; }
    try { const scene = composeScene({ artDirection: spy(art, readC, 'art'), productAssetRef: 'asset://archive/product' }); const req = projectSceneRequest({ scene, zone: describeZone({ x: 272, y: 582, width: 457, height: 662 }, { width: 1080, height: 1350 }), canvas: { width: 1080, height: 1350 } }); row.before_composer = { prompt_chars: req.prompt.length }; } catch (e) { row.before_composer = { error: `${e.code ?? e.name}` }; }
    const notRead = (read, prefix, fields) => fields.filter((f) => !read.has(`${prefix}.${f}`));
    row.before_never_read_by_autonomy = { art: notRead(readA, 'art', ART_FIELDS), stage: notRead(readA, 'stage', STAGE_FIELDS) };
    row.before_never_read_by_composer = { art: notRead(readC, 'art', ART_FIELDS), stage: STAGE_FIELDS };
    // AFTER
    let r = null; let lightRefused = null;
    try { r = after({ concept, art, stage, productKey }); } catch (e) {
      if (e.code === 'LIGHT_CONTRADICTS_PRODUCT_PHOTO') { lightRefused = e.message.slice(0, 140); try { r = after({ concept, art, stage, productKey, light: false }); } catch (e2) { row.after = { error: `${e2.code ?? e2.name}: ${String(e2.message).slice(0, 120)}` }; } }
      else row.after = { error: `${e.code ?? e.name}: ${String(e.message).slice(0, 120)}` };
    }
    if (r) {
      const v = verifyTransmission(r);
      row.after = { prompt_chars: r.prompt.length, decisions_transmitted: r.transmission.length, verbatim: r.transmission.filter((e) => e.kind === 'VERBATIM').length, mapped: r.transmission.filter((e) => e.kind === 'MAPPED').length,
        spans_verified: v.ok, spans_checked: v.checked, failures: v.failures, props_transmitted: r.transmission.filter((e) => e.field.startsWith('stage.props')).length, accents_transmitted: r.transmission.filter((e) => e.field.startsWith('stage.accent_lights')).length,
        not_transmitted: r.not_transmitted.map((n) => n.field), warnings: r.warnings.map((x) => ({ code: x.code, field: x.field, wording: x.wording ?? x.word })), light_rule: lightRefused ? `REFUSED by the light rule (archived STAGE: ${lightRefused}); the request is rebuilt WITHOUT the rule only to measure coverage` : 'compatible with the photograph' };
      const reuse = art.narrative_elements.map((e) => ({ element: e.element.slice(0, 70), zone: e.zone, concept_words_reused_in_reason: conceptAnchorWords(concept, 40).filter((w) => String(e.reason).toLowerCase().includes(w)) }));
      row.reading_card = {
        idea: concept.central_idea, metaphor: concept.visual_metaphor,
        composition: ['stage.support_surface', 'stage.camera.height', 'stage.camera.product_position', 'art_direction.product_relationship', 'art_direction.depth_model', 'art_direction.negative_space_strategy', 'stage.props[0]', 'stage.props[1]', 'stage.text_placement'].map((f) => excerpt(r, f)).filter(Boolean),
        light: ['art_direction.lighting_intent', 'stage.key_light', 'stage.accent_lights[0]'].map((f) => excerpt(r, f, 260)).filter(Boolean),
        materials: ['art_direction.material_language', 'art_direction.atmosphere', 'stage.backdrop'].map((f) => excerpt(r, f, 260)).filter(Boolean),
        elements: art.narrative_elements.map((e, i) => excerpt(r, `art_direction.narrative_elements[${i}]`, 160)).filter(Boolean),
        index_only_words_of_the_concept_reused_by_the_reasons: reuse, judged_by: 'le propriétaire : ces choix servent-ils l\'idée ?',
      };
    }
    out.push(row);
  }
  return out;
}
console.log(JSON.stringify(process.argv.slice(2).flatMap(report), null, 1));
