// COMPOSITION REQUEST (2026-11-09): the text sent to the image generator for the advertisement route (AD). It is BUILT FROM THE COMPOSITION Nordla decided (idea, setting, structure, materials, atmosphere, light, elements by zone, calm area, palette),
// the MEASURED geometry of the frame and the product sheet's invariants. Nothing artistic is written here: no default depth, mood, relationship or support. A decision that is not sent is listed in `not_transmitted` with its reason.
// Same contract as product-visible-request.js (prompt, negative_prompt, transmission[], not_transmitted[], warnings[], prompt_sha256) so that the scene engine and `verifyTransmission` serve both builders.
// PURE module: no network, no file.
import { createHash } from 'node:crypto';
import { PRODUCT_VISIBLE_NEGATIVE_BASE, TEXT_LIKE_TERMS, READABILITY_SENTENCE } from './product-visible-request.js';

const sha = (v) => createHash('sha256').update(v).digest('hex');
const stripDot = (t) => String(t ?? '').trim().replace(/[.\s]+$/, '');
const FORMAT_WORDS = { INSTAGRAM_FEED_4_5: '4:5 portrait', INSTAGRAM_STORY_9_16: '9:16 vertical', SQUARE_1_1: 'square', LANDSCAPE_16_9: '16:9 landscape' };
const ZONE_WORDS = { FOREGROUND: 'In the foreground', MIDGROUND: 'In the middle ground', BACKGROUND: 'In the background' };
const TEXT_ZONE_WORDS = { TOP_LEFT: 'upper left', TOP_RIGHT: 'upper right', LEFT_COLUMN: 'left column', RIGHT_COLUMN: 'right column', BOTTOM_LEFT: 'lower left', BOTTOM_RIGHT: 'lower right' };
const ROLE_WORDS = { DOMINANT: 'dominant', SECONDARY: 'secondary', ACCENT: 'accent', LIGHT_TINT: 'light tint', SHADOW_TINT: 'shadow tint' };
const NEGATIVE_MAX = 500;
const PERSON_OR_HAND = /(?<![\p{L}])(hands?|mains?|fingers?|doigts?|persons?|people|personnes?|visage)(?![\p{L}])/iu;
const THIRD = (cx, W) => (cx / W < 0.38 ? 'left third' : cx / W > 0.62 ? 'right third' : 'centre');

function Writer() {
  let out = ''; const entries = [];
  return {
    text: (t) => { out += t; },
    put: (field, words, { value = words, kind = 'VERBATIM' } = {}) => { const start = out.length; out += words; entries.push({ field, kind, source_value: value, prompt_excerpt: words, span: [start, out.length] }); },
    get value() { return out; }, entries,
  };
}

/**
 * @param {object} i  composition (the AD composition, as decided), sheet (product sheet), kit (palette kit), profile (creative brand profile), brief { format },
 *                    frame { canvas: [W, H], planned_body_lowest_point_y, planned_body_center_x, placement: { h } }  (the frame the generator receives, measured)
 */
export function buildCompositionRequest({ composition: c, sheet, kit = null, profile = {}, brief = {}, frame }) {
  if (!c?.idea || !c?.text_reserve?.zone || !Array.isArray(c?.elements)) throw new TypeError('a composition (idea, elements, text_reserve) is required');
  const [W, H] = frame.canvas; const pct = (y) => Math.round((y / H) * 100);
  const w = Writer(); const notTransmitted = []; const V = (field, text) => w.put(field, stripDot(text), { value: text });
  const merchant = profile.merchant_display ?? profile.brand_name ?? null;
  w.text(`Premium advertising photograph, ${FORMAT_WORDS[brief.format] ?? 'portrait'}${merchant ? `, for ${merchant}` : ''}. Idea: `);
  V('composition.idea', c.idea); w.text('. ');
  // geometry: MEASURED on the frame (never written)
  const share = Math.round((frame.placement.h / H) * 100); const tip = pct(frame.planned_body_lowest_point_y); const third = THIRD(frame.planned_body_center_x ?? W / 2, W);
  w.text(`Keep the frame, the proportions, and the exact position and size of the product in image 1: the product is about ${share}% of the frame height, on the ${third} of the frame, its lowest point at about ${tip}% of the frame height, with the perspective already present in image 1. `);
  w.text('Setting: '); V('composition.setting', c.setting); w.text('. Layout: '); V('composition.structure', c.structure); w.text('. Materials: '); V('composition.materials', c.materials);
  w.text('. Atmosphere: '); V('composition.atmosphere', c.atmosphere); w.text('. Light: '); V('composition.light', c.light); w.text('. ');
  w.text('The light of the scene stays consistent with the soft and even light already on the product in image 1, which is never relit. ');
  for (const zone of ['FOREGROUND', 'MIDGROUND', 'BACKGROUND']) (c.elements ?? []).forEach((e, i) => { if (e.zone !== zone) return; w.text(`${ZONE_WORDS[zone]}: `); V(`composition.elements[${i}]`, e.element); w.text('. '); });
  // palette: the colours and roles Nordla chose, in the kit's own words
  const roles = (c.palette_roles ?? []).map((p) => `${kit?.colours?.[p.colour]?.note ?? String(p.colour).toLowerCase().replace(/_/g, ' ')} (${ROLE_WORDS[p.role] ?? p.role}) on ${stripDot(p.surfaces)}`);
  if (roles.length) { w.text('Palette: '); w.put('composition.palette_roles', roles.join('; '), { value: JSON.stringify(c.palette_roles), kind: 'MAPPED' }); w.text('. No beige, cream or sand. '); }
  w.text(`${READABILITY_SENTENCE} `);
  w.text('Calm area: '); V('composition.text_reserve.description', c.text_reserve.description); w.text('. ');
  w.put('composition.text_reserve.zone', `Keep the ${TEXT_ZONE_WORDS[c.text_reserve.zone] ?? 'upper'} part of the frame calm and uncluttered, for a title added later. `, { value: c.text_reserve.zone, kind: 'MAPPED' });
  const confirmed = (sheet?.invariants?.confirmed ?? []).map((i) => i.item);
  w.text('Image 1 is the only reference for the product. Keep the product exactly as in image 1: its shape and proportions, its colours, its angle of view, and every printed mark, port, socket and cable it carries.');
  if (confirmed.length) { w.text(' In particular: '); w.put('sheet.invariants.confirmed', confirmed.join('; ')); w.text('.'); }
  w.text(' Do not redraw, recolour, relight, move or retouch the product. Add no brand marks, inscriptions, letters, numbers or watermark beyond those already printed on the product. No second product, no hands, no people.');
  const prompt = w.value;
  for (const f of ['intention', 'visible_link', 'reason_to_care', 'audience_use', 'product_nature', 'placement_why', 'headline_role', 'choices', 'resolution', 'concept_changes']) if (c[f] != null) notTransmitted.push({ field: `composition.${f}`, reason: 'explanation for the owner (reasoning), not an instruction for the image generator' });
  notTransmitted.push({ field: 'composition.headline', reason: 'the generator never draws text: the headline is added after the render, in the calm area, by the compositor' });
  const kinds = new Set((sheet?.invariants?.confirmed ?? []).concat(sheet?.invariants?.pending ?? []).map((i) => i.kind));
  const noise = [...(profile.scene_negative_terms ?? [])].flatMap((t) => String(t).split(',')).map((t) => t.trim()).filter((t) => t && !TEXT_LIKE_TERMS.test(t));
  const terms = [...new Set([...PRODUCT_VISIBLE_NEGATIVE_BASE, ...(kinds.has('CABLE') ? ['extra cable'] : []), ...(kinds.has('PORT') ? ['extra port'] : []), ...noise].map((t) => String(t).trim().toLowerCase()).filter(Boolean))];
  const kept = []; const dropped = []; let len = 0;
  for (const t of terms) { const add = (kept.length ? 2 : 0) + t.length; if (len + add <= NEGATIVE_MAX) { kept.push(t); len += add; } else dropped.push(t); }
  const held = sheet?.promises?.held_wordings ?? []; const warnings = [];
  // a prohibition that the 500-character limit cut off is a direction lost before the render: said here, before any payment
  if (dropped.length) notTransmitted.push({ field: 'negative_prompt', reason: `${dropped.length} exclusion term(s) were cut by the 500-character limit and are NOT sent: ${dropped.join(', ')}` });
  // the negative prompt bans people and hands: a scene element that asks for one contradicts the request (the detail would be lost in the render)
  for (const e of w.entries) { if (!/^composition\.(idea|setting|structure|materials|atmosphere|light|elements|text_reserve)/.test(e.field)) continue; const m = PERSON_OR_HAND.exec(String(e.source_value)); if (m) warnings.push({ code: 'PERSON_OR_HAND_IN_ELEMENT', field: e.field, wording: m[0], why: 'le négatif interdit les personnes et les mains : ce détail serait perdu au rendu' }); }
  const norm = (t) => String(t ?? '').normalize('NFC').replace(/[‘’]/g, "'").toLowerCase();
  for (const e of w.entries) { const t = norm(e.source_value); if (t) for (const wd of held) if (t.includes(norm(wd))) warnings.push({ code: 'HELD_WORDING_IN_DECISION', field: e.field, wording: wd, why: 'cette information du produit est en attente de confirmation (contradictoire ou non visible)' }); }
  return Object.freeze({ composition_request: true, warnings, prompt, negative_prompt: kept.join(', '), negative_dropped: dropped, sections: 7, transmission: w.entries, not_transmitted: notTransmitted,
    unconfirmed_invariants: (sheet?.invariants?.pending ?? []).map((i) => i.item), held_wordings: held, prompt_sha256: sha(prompt) });
}
