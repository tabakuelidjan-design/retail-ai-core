// PRODUCT_VISIBLE route (A/B comparison B2): the brief carries the route requirements to FRAME and IDEATE, the frame must leave the scene open, every concept states a composition and a value lever,
// and none of the decor-first executability rules applies. The decor-first route is unchanged. OFFLINE.
import test from 'node:test';
import assert from 'node:assert/strict';
import { buildAutonomousBrief } from '../src/creative-autonomy/brief.js';
import { loadMerchantCreativeBrand } from '../src/creative-autonomy/brand-profile.js';
import { assertFrameLeavesSetOpen, collectFrameViolations } from '../src/creative-autonomy/frame-intent.js';
import { collectConceptRouteViolations, collectConceptCompositionViolations } from '../src/creative-autonomy/concept-violations.js';
import { ROUTE_ENVIRONMENT_FIRST, ROUTE_PRODUCT_VISIBLE, PRODUCT_VISIBLE_FRAME_HINT, PRODUCT_VISIBLE_ROUTE_REQUIREMENT, PRODUCT_VISIBLE_COMPOSITION_REQUIREMENT, ENVIRONMENT_FIRST_ROUTE_REQUIREMENT } from '../src/creative-autonomy/route-executability.js';
import { readFileSync } from 'node:fs';

const FX = new URL('./fixtures/creative-autonomy/', import.meta.url);
const snap = JSON.parse(readFileSync(new URL('shopify-remax-fc02-20261107.json', FX), 'utf8'));

// the frame of the stopped text-B run of 2026-11-08 (what Nordla wrote with no hint): it had already chosen the floor and an effect
const FRAME_THAT_CHOSE = { what_we_show: 'Une batterie externe Remax FC-02 bleue, posée sur un décor minimaliste en béton ciré gris clair avec une fine ligne de lumière bleue douce qui suit le contour du boîtier.', audience: 'Clients belges à la recherche d\'un accessoire tech pratique.', understood_immediately: 'C\'est une batterie externe bleue avec deux câbles intégrés.', felt: 'Un calme technologique.', remembered: 'La ligne de lumière bleue qui épouse le contour.', commercial_objective: 'Faire découvrir la batterie Remax FC-02 bleue chez HABB.', occasion_context: 'Achat spontané en boutique.', generic_risks: ['un décor urbain générique'], distinctive_levers: ['les câbles intégrés'], rationale: 'Cadre sobre.' };
const FRAME_OPEN = { ...FRAME_THAT_CHOSE, what_we_show: 'Une batterie externe qui se recharge sans câble à emporter : le client doit comprendre en un coup d\'œil qu\'elle suffit à elle seule.', remembered: 'L\'idée que tout est déjà intégré.' };

function briefRequirements(route) {
  const brand = loadMerchantCreativeBrand('habb');
  const { brief } = buildAutonomousBrief({ product: snap.product, variantTitle: 'Bleu', readAt: snap.read_at, objective: 'Faire découvrir la batterie Remax FC-02 bleue.', brand, format: 'INSTAGRAM_FEED_4_5', photo: { bytes: Buffer.alloc(8), media_type: 'image/png', width_px: null, height_px: null, origin: 'SUPPLIER_IMAGE_OR_UNKNOWN', rights_class: 'LICENSED' }, route });
  return brief.public_facts.creative_requirements;
}

test('the brief tells FRAME and IDEATE the visible route and its composition requirement; the other routes are unchanged', () => {
  const pv = briefRequirements(ROUTE_PRODUCT_VISIBLE);
  assert.ok(pv.includes(PRODUCT_VISIBLE_ROUTE_REQUIREMENT)); assert.ok(pv.includes(PRODUCT_VISIBLE_COMPOSITION_REQUIREMENT)); assert.ok(!pv.includes(ENVIRONMENT_FIRST_ROUTE_REQUIREMENT), 'not "the set is generated first, empty"');
  assert.ok(!briefRequirements(null).includes(PRODUCT_VISIBLE_ROUTE_REQUIREMENT)); assert.ok(briefRequirements(ROUTE_ENVIRONMENT_FIRST).includes(ENVIRONMENT_FIRST_ROUTE_REQUIREMENT));
  assert.match(PRODUCT_VISIBLE_ROUTE_REQUIREMENT, /MORE desirable, not smaller/); assert.match(PRODUCT_VISIBLE_ROUTE_REQUIREMENT, /halo, a contour glow/); assert.match(PRODUCT_VISIBLE_COMPOSITION_REQUIREMENT, /Style is free/);
  assert.match(PRODUCT_VISIBLE_FRAME_HINT, /Leave the SCENE OPEN/);
});

test('the frame that had already chosen the floor and an effect is refused in this route; an open frame passes; no route, no decor check (unchanged)', () => {
  assert.throws(() => assertFrameLeavesSetOpen(FRAME_THAT_CHOSE, ROUTE_PRODUCT_VISIBLE), (e) => e.detail?.problem === 'FRAME_PRESCRIBES_DECOR');
  assert.doesNotThrow(() => assertFrameLeavesSetOpen(FRAME_OPEN, ROUTE_PRODUCT_VISIBLE));
  assert.doesNotThrow(() => assertFrameLeavesSetOpen(FRAME_THAT_CHOSE, null));
  const g = collectFrameViolations(JSON.stringify(FRAME_THAT_CHOSE), { route: ROUTE_PRODUCT_VISIBLE });
  assert.ok(g.some((x) => x.issues.some((i) => i.rule === 'FRAME_PRESCRIBES_DECOR')));
  assert.deepEqual(collectFrameViolations(JSON.stringify(FRAME_OPEN), { route: ROUTE_PRODUCT_VISIBLE }), []);
});

const CONCEPT = (over = {}) => ({ central_idea: 'x', visual_metaphor: 'y', story: 'z', emotional_intent: 'e', composition: 'Un volume sombre à gauche porte le regard vers le produit isolé en pleine lumière à droite, trois plans de profondeur, la lumière traverse une ouverture haute.', value_lever: 'Le contraste de masse met le produit en valeur comme un objet précieux et sa lumière lui donne du poids.', ...over });

test('every concept must state a composition and a value lever; the decor-first executability rules do not apply (the generator sees the product)', () => {
  const missing = collectConceptCompositionViolations([CONCEPT({ composition: 'doux' }), CONCEPT()], ROUTE_PRODUCT_VISIBLE);
  assert.ok(missing.some((v) => v.field.endsWith('[0].composition') && v.detail.problem === 'CONCEPT_COMPOSITION_MISSING')); assert.ok(!missing.some((v) => v.field.includes('[1]')));
  // an idea that, in the decor-first route, needs a cable moved is NOT refused here
  const cable = CONCEPT({ central_idea: 'Le câble de la batterie est déplacé et enroulé autour du socle', visual_metaphor: 'le câble connecté à un écran dessiné' });
  assert.deepEqual(collectConceptRouteViolations([cable], ROUTE_PRODUCT_VISIBLE), []);
  assert.ok(collectConceptRouteViolations([cable], ROUTE_ENVIRONMENT_FIRST).length > 0, 'the decor-first route still refuses it');
  assert.deepEqual(collectConceptRouteViolations([CONCEPT({ composition: '' })], null), [], 'no route: nothing required');
});
