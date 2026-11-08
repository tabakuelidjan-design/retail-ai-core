// CREATIVE STAGE ALONE: three concepts and a choice by Nordla's own model, without the technical contract of the composition. The answers below are TEST DOUBLES, not artistic results. OFFLINE.
import test from 'node:test';
import assert from 'node:assert/strict';
import { conceptInstruction, conceptSpec, runConceptCreation } from '../src/creative-autonomy/concept-creation.js';
import { validateSpec } from '../src/creative-brain/contract.js';

const FACTS = [{ id: 'capacity', claim: '20 000 mAh' }, { id: 'integrated_cables', claim: 'deux câbles intégrés' }];
const BRIEF = { merchant: 'HABB, Namur', objective: 'x', audience: null, occasion: null, merchant_identity: 'une boutique', merchant_voice: 'directe' };
const concept = (i) => ({ name: `Concept ${i}`, starting_point: 'PRODUCT_NATURE', product_trait: 'Le disque noir rond.', idea: `Une idée développée ${i}.`, link_to_product: 'Elle vient du disque.', speaks_to_the_public: 'Elle parle à ceux qui bougent.', headline: 'Un titre imaginé', supported_by: [] });
const ANSWER = { concepts: [concept(1), concept(2), concept(3)], how_they_differ: 'Un lieu, un objet, une abstraction.', choice: 'TWO', why_this_one: 'La plus forte.' };

test('CC-1 the instruction asks for three concepts of different kinds, keeps the facts, the brand, the campaign and the physical limits of the product, and imposes no category, no placement, no palette', () => {
  const i = conceptInstruction({ brief: BRIEF, productFacts: { lit_side_of_the_photograph: 'LEFT' }, verifiedFacts: FACTS, sceneProhibitions: ['hands'] });
  for (const w of ['THREE concepts for genuinely different universes', 'different in kind, not in colour', 'none is imposed', 'THE PRODUCT IS REAL AND UNCHANGEABLE', 'cannot be used', 'Verified facts only', 'do not deduce tastes from an age alone', 'the composition will later develop the concept you choose, faithfully', 'in French (fr-BE)']) assert.ok(i.system.includes(w) || i.system.toLowerCase().includes(w.toLowerCase()), w);
  const u = JSON.parse(i.user); assert.deepEqual(Object.keys(u), ['brief', 'product_facts', 'verified_facts', 'scene_prohibitions']);
  assert.doesNotMatch(i.system + i.user, /placement_options|palette_kit|text_reserve|product_position|perfume|concrete|aperture|tram|threshold/i, 'no composition contract, no scene and no theme is written by the code');
  assert.ok(i.system.includes('capacity | integrated_cables'));
});

test('CC-2 only the structure is checked: three concepts and a choice; a fact id that does not exist, or two concepts, is refused by the contract', async () => {
  const spec = conceptSpec(FACTS.map((f) => f.id));
  assert.doesNotThrow(() => validateSpec(spec, ANSWER, 'c'));
  assert.throws(() => validateSpec(spec, { ...ANSWER, concepts: ANSWER.concepts.slice(0, 2) }, 'c'));
  assert.throws(() => validateSpec(spec, { ...ANSWER, concepts: [{ ...concept(1), supported_by: ['battery_life'] }, concept(2), concept(3)] }, 'c'), /battery_life|one of/i);
  assert.throws(() => validateSpec(spec, { ...ANSWER, choice: 'FOUR' }, 'c'));
  const sent = []; const complete = async (instr) => { sent.push(instr); return { text: JSON.stringify(ANSWER), model: 'test-double', request_id: null, cost_eur: 0 }; };
  const r = await runConceptCreation({ complete, brief: BRIEF, productFacts: {}, verifiedFacts: FACTS, sceneProhibitions: [] });
  assert.equal(sent.length, 1); assert.equal(r.value.choice, 'TWO'); assert.equal(r.value.concepts.length, 3);
});
