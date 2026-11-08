// COHERENCE CHECKS (2026-11-08), proved on the REAL archived decisions of the TYESO gourde preparation (plan trial-6a19db2e24812f83, normalized, in test/fixtures/creative-autonomy/archive-gourde-tyeso/):
// the defects the owner found are detected, and the legitimate cases pass. OFFLINE.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { collectConceptsGuard, assertConceptsBrandRules, collectArtDirectionGuard, collectStageGuard, assertStageGuard, benefitSourceOf } from '../src/creative-autonomy/brand-guard.js';
import { resolveBrandProfile, loadMerchantCreativeBrand } from '../src/creative-autonomy/brand-profile.js';
import { hasForbidden } from '../src/creative-autonomy/stage-contract.js';
import { frameUnsourcedBenefits, assertFrameLeavesSetOpen, collectFrameViolations } from '../src/creative-autonomy/frame-intent.js';
import { orphanShadowProblems, stageArtProblems, unsourcedBenefitProblems, sourceOfBenefit } from '../src/creative-autonomy/decor-coherence.js';
import { buildEvaluationInstruction } from '../src/creative-brain/concept-selection.js';
import { ENVIRONMENT_FIRST_ROUTE_REQUIREMENT } from '../src/creative-autonomy/route-executability.js';

const D = fileURLToPath(new URL('./fixtures/creative-autonomy/archive-gourde-tyeso/', import.meta.url));
const j = (n) => JSON.parse(readFileSync(`${D}${n}.json`, 'utf8'));
const brand = loadMerchantCreativeBrand('habb');
const profile = { ...resolveBrandProfile(brand), route: 'ENVIRONMENT_FIRST' };
const facts = { ...j('facts'), source: { ...j('facts').source, product_id: 'gid://shopify/Product/15514012254556' } };
const problems = (list) => list.map((v) => `${v.field}:${v.detail?.problem ?? v.code}`);
const appearance = profile.product_appearance['15514012254556'].appearance;

test('NEGATION: it reaches the term it negates, not a word of the same clause that is far from it', () => {
  const W = profile.forbidden_decor;
  assert.equal(hasForbidden('Aucun autre objet cylindrique ne pourrait coïncider avec une veine naturelle de marbre sans artifice', W), 'marbre', 'the real sentence of concept 3: the "ne" negates the object, the marble is positive');
  for (const ok of ['sans marbre ni velours', 'pas de marbre', 'no marble in the set', 'au lieu de marbre, du béton brut', 'loin du marbre', 'without any visible marble']) assert.equal(hasForbidden(ok, W), null, ok);
});

test('REPLAY: composition and value_lever obey the brand rules (concept 3 names a marble plinth there)', () => {
  const out = problems(collectConceptsGuard(j('concepts'), facts, profile));
  for (const f of ['concepts[2].composition', 'concepts[2].value_lever', 'concepts[2].distinctiveness_reason']) assert.ok(out.includes(`${f}:BRAND_FORBIDDEN_DECOR`), `${f} -> ${out.join(' | ')}`);
  assert.ok(!out.some((x) => x.startsWith('concepts[1].') && x.includes('BRAND_FORBIDDEN_DECOR')), 'concept 2 (corten, clay) breaks no brand word');
  assert.throws(() => assertConceptsBrandRules(j('concepts'), facts, profile), (e) => Boolean(e.code) && /forbids|shadow/.test(e.message));
});

test('REPLAY: the ORPHAN SHADOW is detected in concepts 1 and 3 and in the art direction, not in concept 2', () => {
  const out = problems(collectConceptsGuard(j('concepts'), facts, profile));
  assert.ok(out.some((x) => x.startsWith('concepts[0].') && x.endsWith('ROUTE_ORPHAN_SHADOW')));
  assert.ok(out.some((x) => x.startsWith('concepts[2].') && x.endsWith('ROUTE_ORPHAN_SHADOW')));
  assert.ok(!out.some((x) => x.startsWith('concepts[1].') && x.endsWith('ROUTE_ORPHAN_SHADOW')), 'concept 2 draws no shadow of a part of the product');
  const art = problems(collectArtDirectionGuard(j('art_direction'), facts, profile, { productless: true }));
  assert.ok(art.includes('art_direction.lighting_intent:ROUTE_ORPHAN_SHADOW'));
  assert.ok(art.includes('art_direction.narrative_elements[0].element:ROUTE_ORPHAN_SHADOW'));
});

test('ORPHAN SHADOW: a shadow cast by an element of the set, a negated shadow, an unknown product and another route are NOT flagged', () => {
  assert.deepEqual(orphanShadowProblems('A slit in the concrete wall casts a long bar of shadow across the stone slabs', appearance), []);
  assert.deepEqual(orphanShadowProblems('Un mur en béton projette une ombre nette sur la dalle', appearance), []);
  assert.deepEqual(orphanShadowProblems('sans aucune ombre de poignée ni de bouchon', appearance), []);
  assert.deepEqual(orphanShadowProblems('une ombre en forme de poignée relevée', ''), [], 'nothing known about the product: nothing flagged');
  assert.equal(orphanShadowProblems('une ombre en forme de poignée relevée', appearance)[0].part, 'handle');
  assert.deepEqual(problems(collectConceptsGuard(j('concepts'), facts, { ...profile, route: null })).filter((x) => x.endsWith('ROUTE_ORPHAN_SHADOW')), [], 'the decor-first route only');
});

test('REPLAY: STAGE vs ART_DIRECTION: the BRUSHED_STEEL panel is refused because the art direction forbids "brushed metal"', () => {
  const out = collectStageGuard(j('stage'), facts, profile, { art: j('art_direction') });
  assert.deepEqual(problems(out), ['stage.props[2].material:STAGE_CONTRADICTS_ART_DIRECTION']);
  assert.throws(() => assertStageGuard(j('stage'), facts, profile, { art: j('art_direction') }), (e) => e.field === 'stage.props[2].material');
  assert.deepEqual(collectStageGuard(j('stage'), facts, profile, {}), [], 'without the art direction nothing is compared (unchanged behaviour for the callers that have none)');
});

const mat = (m) => ({ props: [{ material: m }] });
const refused = (m, term) => stageArtProblems(mat(m), { forbidden_decorative_noise: [term] }).length === 1;

test('STAGE vs ART_DIRECTION: only a BARE material term contradicts the prop (a shared word is not enough)', () => {
  for (const [m, term] of [['BRUSHED_STEEL', 'brushed metal'], ['BRUSHED_STEEL', 'metal'], ['BRUSHED_STEEL', 'steel'], ['BRUSHED_STEEL', 'acier brossé'], ['BRUSHED_STEEL', 'métal brossé'], ['FROSTED_GLASS', 'glass'], ['FROSTED_GLASS', 'frosted glass'], ['CONCRETE', 'raw concrete'], ['CONCRETE', 'béton']]) assert.ok(refused(m, term), `${m} vs "${term}" must be refused`);
});

test('FALSE REFUSALS: compatible choices stay allowed (a shared word, another thing, another finish)', () => {
  const ok = [
    ['BRUSHED_STEEL', 'metal shavings'], ['BRUSHED_STEEL', 'metallic glitter'], ['BRUSHED_STEEL', 'steel cable'], ['BRUSHED_STEEL', 'polished metal'], ['BRUSHED_STEEL', 'polished chrome mirror finish'], ['BRUSHED_STEEL', 'acier poli'],
    ['BRUSHED_STEEL', 'generic brushed metal'], ['BRUSHED_STEEL', 'uniform texture'], ['BRUSHED_STEEL', 'generic wood grain'],
    ['CONCRETE', 'polished concrete'], ['CONCRETE', 'béton ciré'], ['CONCRETE', 'concrete dust'], ['CONCRETE', 'uniform texture'],
    ['FROSTED_GLASS', 'glass bottles'], ['FROSTED_GLASS', 'polished glass'], ['FROSTED_GLASS', 'verre brisé'], ['PAPER_WHITE', 'paper airplane'],
  ];
  for (const [m, term] of ok) assert.equal(refused(m, term), false, `${m} vs "${term}" must stay allowed`);
  assert.deepEqual(stageArtProblems(mat('BRUSHED_STEEL'), { forbidden_decorative_noise: ['beige, cream', 'glass, concrete'] }), [], 'other materials in the list do not matter');
  assert.deepEqual(stageArtProblems({ props: [{ material: 'MATTE_BLACK' }, { material: 'BRAND_NAVY' }] }, { forbidden_decorative_noise: ['black, navy'] }), [], 'colours are not materials of the grammar');
});

test('REPLAY: a benefit presented as VERIFIED needs its words in the facts (the frame of the archive has none)', () => {
  const source = benefitSourceOf(facts);
  const out = frameUnsourcedBenefits(j('frame'), source);
  assert.ok(out.length >= 1 && /boire/.test(out[0].benefit), JSON.stringify(out));
  assert.throws(() => assertFrameLeavesSetOpen(j('frame'), 'ENVIRONMENT_FIRST', { verifiedText: source }), (e) => e.detail?.problem === 'UNSOURCED_VERIFIED_BENEFIT');
  assert.ok(collectFrameViolations(JSON.stringify(j('frame')), { route: 'ENVIRONMENT_FIRST', verifiedText: source }).some((g) => g.issues.some((i) => i.rule === 'UNSOURCED_VERIFIED_BENEFIT')));
  const art = problems(collectArtDirectionGuard(j('art_direction'), facts, profile, { productless: true }));
  assert.ok(art.includes('art_direction.rationale:UNSOURCED_VERIFIED_BENEFIT'));
});

const SHEET = benefitSourceOf({ product_title: 'Batterie externe Remax 20000 mAh', variant: 'Bleu', description: 'Recharge rapide 45 W. Câble USB-C intégré. Affichage numérique du niveau.', features: ['Charge de deux appareils en même temps'] });
const claims = (t) => unsourcedBenefitProblems(t, SHEET).length;

test('BENEFIT: a verified benefit must be found, whole, in ONE fact with its source; the source is returned', () => {
  assert.equal(claims('le bénéfice vérifié : recharge rapide 45 W'), 0, 'same words and same figure in one sentence of the description');
  assert.equal(claims('verified benefit: recharge rapide'), 0);
  assert.equal(claims('avantage vérifié : câble USB-C intégré'), 0);
  assert.equal(claims('bénéfice vérifié : charge de deux appareils'), 0, 'a feature of the sheet is a source');
  assert.equal(sourceOfBenefit('recharge rapide 45 W', SHEET).source, 'description[0]');
  assert.equal(sourceOfBenefit('charge de deux appareils', SHEET).source, 'features[0]');
  assert.deepEqual(unsourcedBenefitProblems('boire en mouvement, sans promesse', SHEET), [], 'a benefit not called verified is not this rule');
});

test('BENEFIT: word overlap is NOT a source (a wrong figure, words spread over several facts, a stronger claim)', () => {
  assert.equal(claims('le bénéfice vérifié : recharge rapide 100 W'), 1, 'the figure 100 W is in no fact, although "recharge rapide" is');
  assert.equal(claims('le bénéfice vérifié : recharge rapide 45 W et affichage numérique'), 1, 'two facts stitched together are not one fact');
  assert.equal(claims('le bénéfice vérifié : recharge ultra rapide'), 1, 'a stronger claim than the fact');
  assert.equal(claims('le bénéfice vérifié : recharge sans fil'), 1);
  const u = unsourcedBenefitProblems('le bénéfice vérifié : recharge rapide 100 W', SHEET)[0];
  assert.equal(u.closest, 'description[0]'); assert.ok(u.missing.includes('100w'), JSON.stringify(u));
  assert.equal(unsourcedBenefitProblems('le bénéfice vérifié : boire facilement en mouvement', benefitSourceOf(facts)).length, 1, 'the TYESO frame: no fact at all');
});

test('BENEFIT: the same fact worded with accents, plurals, a space before the unit, upper case', () => {
  assert.equal(claims('BÉNÉFICE VÉRIFIÉ : Recharge rapide 45W'), 0);
  assert.equal(claims('bénéfice vérifié : appareils chargés en même temps'), 0, 'the words of the fact, inflected and reordered, are still that fact');
  assert.equal(claims('bénéfice vérifié : appareils chargés sans fil'), 1, 'a word that no fact states (sans fil) is not proven by the rest');
  assert.deepEqual(frameUnsourcedBenefits({ rationale: 'le bénéfice vérifié : boire facilement' }, benefitSourceOf({ product_title: 'Gourde', features: ['Boire facilement grâce à la paille'] })), [], 'a feature of the sheet is a source');
});

test('INSTRUCTIONS: SELECT separates the properties of the product from the free materials of the set; the route requirement states the shadow and benefit rules', () => {
  const { system } = buildEvaluationInstruction({ frame: {}, concepts: [{ concept_id: 'a' }, { concept_id: 'b' }, { concept_id: 'c' }] });
  assert.match(system, /Product properties must be in the facts/); assert.match(system, /set materials and architecture are free/); assert.match(system, /gate applies the brand rules/);
  assert.match(ENVIRONMENT_FIRST_ROUTE_REQUIREMENT, /shadow in the set is cast by an element of the set/); assert.match(ENVIRONMENT_FIRST_ROUTE_REQUIREMENT, /called verified needs a fact/);
});
