// The guard against invented capabilities (brand-guard.js): a thermal promise the verified facts do not state is refused; the participle of a sentence about LIGHT is not a promise.
// Real run 2026-11-08 (TYESO gourde): the single art-direction repair was refused because its rationale said "En isolant le geste de boire dans une ombre portée" ("by isolating the gesture of drinking in a cast shadow"):
// "isolant" was read as thermal insulation. The refusal of the real thermal promises stays. OFFLINE; the art direction is the archived one of the prepared Remax concept, only its rationale is replaced.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { inventedCapabilities } from '../src/creative-autonomy/brand-guard.js';
import { collectArtViolations } from '../src/creative-autonomy/art-violations.js';
import { resolveBrandProfile, loadMerchantCreativeBrand } from '../src/creative-autonomy/brand-profile.js';

const HERE = dirname(fileURLToPath(import.meta.url));
const D = JSON.parse(readFileSync(join(HERE, 'fixtures', 'creative-autonomy', 'archive-remax-decor', 'decisions.json'), 'utf8'));
const HABB = resolveBrandProfile(loadMerchantCreativeBrand('habb'));
const VERIFIED = 'Gourde Tyeso TS-8771C à paille – 750 ml. Une gourde sport TYESO avec paille et couvercle verrouillable, pensée pour boire facilement pendant les déplacements, les entraînements et les journées actives.';
const FACTS = { product_title: 'Gourde Tyeso TS-8771C à paille – 750 ml', variant: 'Noir', description: 'Une gourde sport TYESO avec paille et couvercle verrouillable, pensée pour boire facilement pendant les déplacements, les entraînements et les journées actives.', features: [] };
const REAL_RATIONALE = 'En isolant le geste de boire dans une ombre portée précise et en structurant le décor autour d’une seule direction lumineuse et d’une asymétrie contrôlée, l’image rend tangible le bénéfice vérifié — boire facilement en mouvement — sans ajouter de promesses.';
const caps = (text) => inventedCapabilities(text, VERIFIED, HABB);

test('the participle of a sentence about light or shadow is not a thermal promise', () => {
  assert.deepEqual(caps(REAL_RATIONALE), [], 'the real rationale of the archived gourde repair');
  assert.deepEqual(caps('en isolant la lumière sur la dalle'), []);
  assert.deepEqual(caps('Elle sculpte la scène en isolant une bande de lumière'), []);
});

test('the real thermal promises that the verified facts do not state are still refused', () => {
  for (const text of ['Une gourde isolante qui garde ta boisson', 'Gourde en acier isolant', 'Un isolant thermique performant', 'Boisson isotherme toute la journée', 'Une double paroi isolante', 'Un thermos pour la journée', 'insulated bottle, vacuum-insulated']) {
    assert.ok(caps(text).includes('INSULATION'), text);
  }
  assert.ok(caps('La gourde garde l’eau froide 12 heures').length > 0, 'a duration of cold is refused');
});

test('through the art-direction guard: the archived rationale no longer stops the run, a thermal rationale still does', () => {
  const { art_direction_id, concept_id, ...fields } = D.art_direction;
  const model = (rationale) => JSON.stringify({ ...fields, forbidden_decorative_noise: ['Any representation of a device'], rationale });
  const capabilitiesOf = (rationale) => collectArtViolations(model(rationale), { concept: D.concept, facts: FACTS, profile: HABB, productless: true }).filter((v) => v.field === 'art_direction.rationale').flatMap((v) => v.issues).filter((i) => i.rule === 'INVENTED_CAPABILITY');
  assert.equal(capabilitiesOf(REAL_RATIONALE).length, 0);
  const thermal = capabilitiesOf('La gourde isolante garde la boisson froide toute la journée, sans effort.');
  assert.equal(thermal.length, 1); assert.ok(thermal[0].capabilities.includes('INSULATION'));
});
