// CREATIVE ROUTE IN THREE CALLS + the retained concept given to the composition. The answers below are TEST DOUBLES, not artistic results. OFFLINE.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { interpretationsOnly, understandInstruction, developInstruction, compareInstruction, understandSpec, developSpec, compareSpec, blindList, shownProposal, runCompare, runUnderstand, CRITERIA, SHOWN } from '../src/creative-autonomy/concept-route.js';
import { adInstruction, adSpec, runAdComposition } from '../src/creative-autonomy/ad-composition.js';
import { validateSpec } from '../src/creative-brain/contract.js';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const kit = JSON.parse(readFileSync(join(ROOT, 'config', 'creator', 'palette-habb.json'), 'utf8'));
const FACTS = [{ id: 'capacity', claim: '20 000 mAh' }, { id: 'integrated_cables', claim: 'deux câbles intégrés' }];
const BRIEF = { merchant: 'HABB, Namur', objective: 'x', audience: 'un public', occasion: null, merchant_identity: 'une boutique', merchant_voice: 'directe' };
const proposal = (i) => ({ name: `Nom ${i}`, from_rapprochement: `Domaine ${i}`, starting_point: 'PRODUCT_NATURE', need: `Besoin ${i}`, idea: `Idée ${i}.`, visible_cues: `Indice ${i}`, cable_role: 'AUCUN', link_to_product: 'Lien.', speaks_to_the_public: 'Public.', headline: 'Un titre', supported_by: [] });
const UNDERSTAND = { characteristics: [1, 2, 3].map((i) => ({ characteristic: `Caractéristique ${i}`, basis: 'VISIBLE_ON_PHOTO', why_it_can_interest: 'Parce que.' })), public_needs: ['a', 'b', 'c'], standing: 'Rien d\'exceptionnel.', rapprochements: [1, 2, 3, 4, 5, 6].map((i) => ({ domain: `Domaine ${i}`, link: 'Lien.' })) };
const scoreRow = (id, fit = 'MEDIUM') => ({ id, ...Object.fromEntries(CRITERIA.map((c) => [c, 'MEDIUM'])), cues_in_scene: 'ALL', brief_fit: fit, note: 'Une note.' });

test('CR-1 the three instructions ask for what was decided, write no scene, no theme and no example, and keep the physical limits and the verified facts', () => {
  const u = understandInstruction({ brief: BRIEF, productFacts: {}, verifiedFacts: FACTS });
  for (const w of ['you do not imagine any scene yet', 'VERIFIED_FACT', 'VISIBLE_ON_PHOTO', 'INTERPRETATION', 'places are not needs', 'Do NOT claim that it is unique', 'nothing sets it apart', 'Never compare it to a named competitor', 'DIFFERENT field', 'Do not describe a scene']) assert.ok(u.system.includes(w), w);
  const d = developInstruction({ brief: BRIEF, productFacts: {}, verifiedFacts: FACTS, sceneProhibitions: ['hands'], understanding: UNDERSTAND });
  for (const w of ['Each proposal STARTS from a situation of use', 'a familiar universe is allowed if the idea is strong', 'WHAT THE COMPOSITION WILL ENFORCE', 'THE PRODUCT IS REAL AND UNCHANGEABLE', 'Verified facts only']) assert.ok(d.system.includes(w), w);
  assert.deepEqual(Object.keys(JSON.parse(d.user)), ['brief', 'product_facts', 'verified_facts', 'scene_prohibitions', 'understanding']);
  assert.deepEqual(JSON.parse(d.user).understanding, UNDERSTAND, 'the understanding reaches the second call word for word');
  const ids = ['P1', 'P2']; const c = compareInstruction({ brief: BRIEF, productFacts: {}, sceneProhibitions: [], proposals: ids.map((id) => shownProposal(id, proposal(1))) });
  for (const w of ['You do not know where they come from', 'harmony', 'relevance', 'desirability', 'originality', 'feasibility', 'brief_fit', 'cues_in_scene', 'do not be generous', 'because of the kind of universe it uses', 'comparing it with the closest alternative']) assert.ok(c.system.includes(w), w);
  assert.doesNotMatch(u.system + d.system + c.system, /\b(bag|backpack|café|coffee|tram|train|metro|subway|desk|studio|kitchen|forest|beach|city)\b/i, 'no scene, place or theme is written by the code');
});

test('CR-2 the contracts: six rapprochements at least, four proposals, every proposal scored once, a retained id that exists', async () => {
  assert.doesNotThrow(() => validateSpec(understandSpec(), UNDERSTAND, 'u'));
  assert.throws(() => validateSpec(understandSpec(), { ...UNDERSTAND, rapprochements: UNDERSTAND.rapprochements.slice(0, 5) }, 'u'));
  const dev = { proposals: [1, 2, 3, 4].map(proposal), how_they_differ: 'Ils diffèrent.' };
  assert.doesNotThrow(() => validateSpec(developSpec(['capacity']), dev, 'd'));
  assert.throws(() => validateSpec(developSpec(['capacity']), { ...dev, proposals: dev.proposals.slice(0, 3) }, 'd'));
  const ids = ['P1', 'P2', 'P3']; const ok = { scores: ids.map((id) => scoreRow(id, id === 'P2' ? 'HIGH' : 'MEDIUM')), choice: 'P2', why_this_one: 'Parce que.' };
  assert.doesNotThrow(() => validateSpec(compareSpec(ids), ok, 'c'));
  assert.throws(() => validateSpec(compareSpec(ids), { ...ok, choice: 'P9' }, 'c'));
  const sent = []; const complete = (answers) => async (instr) => { sent.push(instr); return { text: JSON.stringify(answers[Math.min(sent.length - 1, answers.length - 1)]), model: 'test-double', request_id: null, cost_eur: 0 }; };
  const proposals = ids.map((id) => shownProposal(id, proposal(1)));
  const dup = { ...ok, scores: [scoreRow('P1'), scoreRow('P1'), scoreRow('P3')] };
  const r = await runCompare({ complete: complete([dup, ok]), brief: BRIEF, productFacts: {}, sceneProhibitions: [], proposals });
  assert.equal(sent.length, 2, 'a proposal scored twice (and one never) is refused once and repaired'); assert.match(sent[1].system, /A previous answer was refused/); assert.equal(r.value.choice, 'P2');
  sent.length = 0; const u = await runUnderstand({ complete: complete([UNDERSTAND]), brief: BRIEF, productFacts: {}, verifiedFacts: FACTS }); assert.equal(sent.length, 1); assert.equal(u.value.rapprochements.length, 6);
});

test('CR-3 the comparison is blind: same input, same order, ids P1..Pn, archived and new look alike, nothing of the origin is shown', () => {
  const entries = [...[0, 1, 2, 3].map((index) => ({ origin: 'NEW', index, source: proposal(index) })), ...[0, 1, 2].map((index) => ({ origin: 'ARCHIVED', index, source: { name: `Nom ${index + 10}`, starting_point: 'BENEFIT', product_trait: 'x', idea: 'y', link_to_product: 'z', speaks_to_the_public: 'w', headline: 'h', supported_by: ['capacity'] } }))];
  const a = blindList(entries, 'seed'); const b = blindList(entries, 'seed'); const other = blindList(entries, 'another seed');
  assert.deepEqual(a.map((e) => [e.origin, e.index]), b.map((e) => [e.origin, e.index]));
  assert.deepEqual(a.map((e) => e.id), ['P1', 'P2', 'P3', 'P4', 'P5', 'P6', 'P7']);
  assert.equal(new Set(a.map((e) => `${e.origin}${e.index}`)).size, 7, 'every entry appears once');
  assert.notDeepEqual(a.map((e) => [e.origin, e.index]), other.map((e) => [e.origin, e.index]), 'the order depends on the seed');
  const shown = a.map((e) => shownProposal(e.id, e.source));
  for (const s of shown) assert.deepEqual(Object.keys(s), ['id', ...SHOWN], 'the same fields for a new and for an archived proposal');
  assert.doesNotMatch(JSON.stringify(shown), /from_rapprochement|product_trait|ARCHIVED|"NEW"/, 'neither the origin nor a field that betrays it is shown');
  for (const hidden of ['name', 'headline', 'link_to_product', 'speaks_to_the_public']) assert.ok(!SHOWN.includes(hidden), `${hidden} is not shown to the comparison`);
});

test('CR-4 a GIVEN concept reaches the composition word for word; the composition no longer explores three intentions; without a concept nothing changes', async () => {
  const concept = proposal(2); const OPTIONS = { canvas_px: [1080, 1350], options: [{ product_position: 'CENTER', product_framing: 'MEDIUM', box_share_of_frame: {}, fits_in_frame: true }] };
  const base = { kit, brief: BRIEF, productFacts: { lit_side_of_the_photograph: 'LEFT' }, verifiedFacts: FACTS, placementOptions: OPTIONS };
  const withC = adInstruction({ ...base, concept }); const without = adInstruction({ ...base });
  assert.deepEqual(JSON.parse(withC.user).concept, concept, 'the retained concept is transmitted verbatim');
  assert.ok(withC.system.includes('THE CONCEPT IS GIVEN') && withC.system.includes('you DEVELOP this one, faithfully') && withC.system.includes('concept_conserve'));
  assert.ok(!withC.system.includes('First write in ideas_considered'), 'no second exploration');
  assert.ok(Object.keys(adSpec(kit, ['capacity'], { concept: true }).fields).includes('concept_conserve') && !Object.keys(adSpec(kit, ['capacity'], { concept: true }).fields).includes('ideas_considered'));
  assert.ok(without.system.includes('First write in ideas_considered three intentions') && !('concept' in JSON.parse(without.user)) && Object.keys(adSpec(kit, ['capacity']).fields).includes('ideas_considered'), 'the route without a concept is unchanged');
  assert.ok(withC.system.includes('for the public defined in the brief') && withC.system.includes('Do NOT deduce tastes from an age alone'));
});

test('CR-5 only the interpretations of an earlier understanding are passed on, word for word and labelled; the characteristics and the claims they carried are not', () => {
  const stored = { ...UNDERSTAND, characteristics: [{ characteristic: 'Sortie compatible avec certains ordinateurs portables', basis: 'VERIFIED_FACT', why_it_can_interest: 'Autonomie pour une journée entière' }, ...UNDERSTAND.characteristics], standing: 'Se distingue par plusieurs recharges complètes.' };
  const given = interpretationsOnly(stored);
  assert.deepEqual(Object.keys(given), ['status', 'rule', 'public_needs', 'rapprochements']);
  assert.deepEqual(given.public_needs, stored.public_needs); assert.deepEqual(given.rapprochements, stored.rapprochements);
  const d = developInstruction({ brief: BRIEF, productFacts: {}, verifiedFacts: FACTS, sceneProhibitions: [], understanding: given });
  assert.doesNotMatch(d.user, /ordinateurs|journée entière|plusieurs recharges|why_it_can_interest|characteristics/, 'the unsupported claims are not transmitted');
  assert.match(d.user, /INTERPRETATIONS_OF_AN_EARLIER_STEP_NOT_FACTS/); assert.match(d.user, /not facts and not promises/);
});
