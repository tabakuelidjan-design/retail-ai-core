// The creative director never sees the photograph: it is TOLD what the real product looks like (an owner-validated sheet in the tenant's brand config), and the claims of the Shopify description that
// the photograph does not show are never staged. Real run 2026-11-05: the director built every concept on "écran numérique" and "cordon tour de cou" (not on the photo) plus a hand, and the image model
// drew a power bank with a display. Offline: no network, no credential, no cost.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { buildAutonomousBrief } from '../src/creative-autonomy/brief.js';
import { commercialBriefNote } from '../src/creative-autonomy/brand-guard.js';
import { loadMerchantCreativeBrand, resolveBrandProfile } from '../src/creative-autonomy/brand-profile.js';
import { buildSceneRequest } from '../src/creative-autonomy/scene-engine.js';
import { buildProductEditPrompt } from '../src/marketing-creative/alibaba/qwen-image-edit.js';

const HABB = loadMerchantCreativeBrand('habb');
const BATTERIE = JSON.parse(readFileSync(new URL('./fixtures/creative-autonomy/shopify-batterie-mini-noir.json', import.meta.url), 'utf8'));
const GOURDE = JSON.parse(readFileSync(new URL('./fixtures/creative-autonomy/shopify-coque-iphone12.json', import.meta.url), 'utf8')); // a product WITHOUT a sheet (the TYESO gourde has one since 2026-11-08)
const photo = { bytes: Buffer.from('p'), media_type: 'image/png', width_px: null, height_px: null, origin: 'MERCHANT_UPLOAD' };
const briefOf = (snap, variantTitle) => buildAutonomousBrief({ product: snap.product, variantTitle, readAt: snap.read_at, objective: 'x', brand: HABB, format: 'INSTAGRAM_FEED_4_5', photo });

test('the director is told what the REAL power bank looks like, and that the display and the neck cord of the description are not on the photograph', () => {
  const { brief } = briefOf(BATTERIE, 'Noir / 10000mAh');
  const points = brief.public_facts.verified_selling_points.join('\n');
  assert.match(points, /Aspect RÉEL du produit/); assert.match(points, /noire brillante/); assert.match(points, /Deux câbles noirs tressés intégrés/); assert.match(points, /USB-C et Lightning/);
  assert.match(points, /sans écran ni bouton visibles/);
  assert.match(points, /NON visible sur la photo, donc jamais montré ni mis en scène : affichage numérique LED/);
  // every later stage sees it too (the stages after FRAME get the brief as a note)
  assert.match(commercialBriefNote(brief.public_facts), /Aspect RÉEL du produit/);
});

test('another product of the same merchant gets no appearance claim of this one, and HABB requirements no longer talk about a water bottle', () => {
  const { brief } = briefOf(GOURDE, null);
  assert.doesNotMatch(brief.public_facts.verified_selling_points.join('\n'), /Aspect RÉEL/);
  const requirements = resolveBrandProfile(HABB).creative_requirements.join('\n');
  assert.doesNotMatch(requirements, /paille|couvercle|gourde/i); assert.match(requirements, /venir voir ce produit chez HABB/);
  assert.match(requirements, /Le décor est construit EN PREMIER, sans le produit/); assert.match(requirements, /rien ne touche le produit, ne repose sur lui, ne l'entoure, ne s'accroche à ses câbles/); assert.match(requirements, /aucun texte, aucune écriture, aucune main, aucune personne, aucun écran/);
  assert.equal(Object.keys(resolveBrandProfile(HABB).product_appearance).filter((k) => k !== '_comment').sort().join(), '15500510986588,15500511084892,15514012254556'); // the Mini, the Remax FC-02 and the TYESO gourde (the last two read from their photograph, owner validation pending); no other product gets an appearance
});

test('C1 (2026-11-06): the product-free prompt no longer imposes an empty middle; the story and the light reach the model, only the area of the product itself is reserved, from the real geometry', () => {
  const req = buildSceneRequest({ concept: { central_idea: 'x', visual_metaphor: 'y' }, artDirection: { atmosphere: 'A night platform in the rain', material_language: 'Wet concrete and dark steel', lighting_intent: 'Cool light from the left', depth_model: 'LAYERED_DEPTH', negative_space_strategy: 'SURROUNDING_REST', realism: 'PHOTOREALISTIC', narrative_elements: [{ element: 'Warm light trails of a departing train', zone: 'BACKGROUND' }], forbidden_decorative_noise: [] },
    stage: { camera: { height: 'PRODUCT_CENTER', framing: 'MEDIUM', product_position: 'CENTER' }, key_light: { side: 'LEFT', temperature: 'COOL' }, backdrop: 'WALL_AND_FLOOR', backdrop_tone: 'DEEP_BLACK', floor_finish: 'MATTE' }, width: 1080, height: 1350, n: 2, productless: true, zone: { canvas: [1080, 1350], box: { x0: 182, y0: 472, w: 716, h: 662 } } });
  const { prompt } = buildProductEditPrompt(req);
  assert.doesNotMatch(prompt, /Keep the middle of the frame plain/); assert.doesNotMatch(prompt, /stays in the upper \d+% of the frame/); // the old sentence made every decor an empty room
  assert.match(prompt, /Reserved area: an empty area of the floor where an object will stand later/); // the area of the product itself stays protected (its narrowing to the useful footprint is C3)
  assert.match(prompt, /Warm light trails of a departing train/); assert.match(prompt, /Wet concrete and dark steel/);
});
