// DEVELOP STEP (2026-11-14, after the real run cr-1ce3ccd4c444): device false positives corrected, a laptop or a smartwatch refused even with SECONDARY_SMARTPHONE, a headline never promises an unverified duration,
// and the develop repair is a PATCH on the refused fields only. OFFLINE: archived answers of that run and a simulated model.
// What these tests show: the behaviour of the CODE on those archived texts. What they do not show: what a real model answers to the patch instruction (a paid run, not authorised by this file).
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { deviceWordsIn, sceneLimitViolations, unverifiedDurationIn, PERMISSION } from '../src/creative-autonomy/scene-permissions.js';
import { developSpec, developViolations, runDevelop } from '../src/creative-autonomy/concept-route.js';
import { runAdDecisions } from '../src/creative-autonomy/ad-route.js';
import { headlineProblem } from '../src/creative-autonomy/stage-contract.js';
import { normalizeNearMisses } from '../src/creative-brain/contract.js';
import { adAnswerFor } from './fixtures/creative-autonomy/ad-text-double.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const FIX = join(ROOT, 'test', 'fixtures', 'creative-autonomy', 'ad-develop-archive');
const KIT = JSON.parse(readFileSync(join(ROOT, 'config', 'creator', 'palette-habb.json'), 'utf8'));
// the verified facts of the Remax sheet (verifiedFactsOf): none states a duration or an autonomy
const FACTS = [{ id: 'capacity', claim: '20 000 mAh' }, { id: 'power', claim: 'une sortie jusqu’à 45 W' }, { id: 'integrated_cables', claim: 'deux câbles intégrés' }, { id: 'digital_display', claim: 'affichage numérique' }, { id: 'outputs_count', claim: 'quatre sorties au total' }];
const FACT_IDS = FACTS.map((f) => f.id);
const SMART = [PERMISSION.SECONDARY_SMARTPHONE];
const RAW_FIRST = JSON.parse(readFileSync(join(FIX, 'remax-cr-1ce3ccd4c444-develop-first-answer.json'), 'utf8'));
const RAW_REPAIR = JSON.parse(readFileSync(join(FIX, 'remax-cr-1ce3ccd4c444-develop-whole-answer-repair.json'), 'utf8'));
const norm = (raw) => normalizeNearMisses(developSpec(FACT_IDS), raw); // the delivered flow trims over-long text before validating
const FIRST = norm(RAW_FIRST); const REPAIR = norm(RAW_REPAIR);
const reply = (body) => ({ text: JSON.stringify(body), model: 'test-double', request_id: null, cost_eur: 0 });
const patchFieldsOf = (system) => { const m = system.match(/for each of these \d+ field\(s\): ((?:"[^"]+"(?:, )?)+)\./); return m ? [...m[1].matchAll(/"([^"]+)"/g)].map((x) => x[1]) : null; };
const rulesOf = (v) => v.map((x) => `${x.field} ${x.rule}`);
const TEST_TITLE = 'Sur le banc, elle reste prête.'; // a TEST value (six words, no figure, no promise), not an artistic proposal

test('DP-1 the device words: a shelf passes, a smartwatch and a laptop are refused even with the smartphone permission, a plug that is only POSSIBLE passes, a real connection does not', () => {
  assert.deepEqual(deviceWordsIn('une tablette en métal brossé à côté de la batterie', SMART), [], 'a tablette is a shelf unless it is qualified');
  assert.deepEqual(deviceWordsIn('une tablette en métal brossé'), []);
  for (const t of ['une tablette tactile sur la table', 'a tablet on the table']) assert.ok(deviceWordsIn(t, SMART).length, t);
  for (const t of ['près d’une montre connectée', 'a smartwatch beside it', 'a connected watch']) assert.ok(deviceWordsIn(t, SMART).length, `refused outside the permission: ${t}`);
  for (const t of ['un ordinateur portable fermé', 'a laptop, closed', 'un ordinateur sur la table', 'a computer']) assert.ok(deviceWordsIn(t, SMART).length, `refused even with SECONDARY_SMARTPHONE: ${t}`);
  assert.deepEqual(deviceWordsIn('un smartphone éteint, écran vers le bas', SMART), [], 'the permitted smartphone still passes');
  const cable = (t, p = SMART) => sceneLimitViolations(t, { permissions: p }).filter((v) => v.rule === 'CABLE_CONNECTED').length;
  assert.equal(cable('les cordes d’un instrument prêt à être branché'), 0, 'ready to be plugged: no connection is described');
  assert.equal(cable('a cable ready to be plugged in'), 0);
  assert.equal(cable('près d’une montre connectée et d’un smartphone'), 0, 'a connected watch is a device, not a connected cable');
  for (const t of ['un câble branché au téléphone', 'Le câble intégré est branché au smartphone.', 'The integrated cable is plugged into the smartphone.', 'un câble relié au téléphone', 'a cable connected to the phone']) assert.equal(cable(t), 1, `a real connection: ${t}`);
  for (const t of ['aucun câble n’est branché', 'sans être branchés', 'the cable is not plugged in', 'câbles non connectés']) assert.equal(cable(t), 0, `excluded: ${t}`);
});

test('DP-2 a headline never promises a duration or an autonomy that no verified fact gives', () => {
  assert.equal(unverifiedDurationIn('20 000 mAh pour toute la journée', FACTS), 'toute la journée');
  for (const t of ['Elle tient une journée entière', 'All day power', 'Charge pour 24 h', 'Plusieurs recharges complètes']) assert.ok(unverifiedDurationIn(t, FACTS), t);
  assert.equal(unverifiedDurationIn('Elle tient toute la journée', [{ id: 'autonomy', claim: 'autonomie jusqu’à 12 heures' }]), null, 'a verified fact that states a duration allows it');
  assert.equal(unverifiedDurationIn(TEST_TITLE, FACTS), null);
  const v = developViolations(REPAIR, { permissions: SMART, verifiedFacts: FACTS });
  assert.deepEqual(rulesOf(v).sort(), ['proposals[2].headline HEADLINE_HAS_A_FIGURE', 'proposals[2].headline HEADLINE_PROMISES_A_DURATION'].sort(), 'the archived repair: its only problem is the title of proposal 3');
});

test('DP-3 the archived FIRST answer under the corrected rules: the false positives are gone, the laptop and the smartwatch are refused, only the fields that really break a rule are named', () => {
  const v = developViolations(FIRST, { permissions: SMART, verifiedFacts: FACTS });
  assert.deepEqual(rulesOf(v).sort(), ['proposals[1].idea DEVICE_IN_THE_SCENE', 'proposals[1].visible_cues DEVICE_IN_THE_SCENE', 'proposals[2].headline HEADLINE_TOO_LONG'].sort(), rulesOf(v).join(' | '));
  assert.ok(FIRST.proposals[0].idea.includes('tablette') && FIRST.proposals[0].idea.includes('prêt à être branché'), 'the two false positives of the real run are in this text');
  assert.ok(!v.some((x) => x.field.startsWith('proposals[0]')), 'the shelf and "prêt à être branché" pass');
  assert.ok(FIRST.proposals[1].idea.includes('ordinateur portable') && FIRST.proposals[1].idea.includes('montre connectée') && !v.some((x) => x.rule === 'CABLE_CONNECTED'), 'refused as devices, not as a connection');
  assert.ok(!v.some((x) => x.field === 'proposals[1].need'), 'a need may speak of devices: only the scene texts are scanned');
});

// a simulated model for the develop step: it follows the repair instruction it is given (patches for the listed fields, values chosen by the test)
function developHarness(first, valuesFor) {
  const sent = []; let n = 0;
  const complete = async (instr) => { n += 1; sent.push(instr); if (n === 1) return reply(first); const fields = patchFieldsOf(instr.system); assert.ok(fields, 'the repair instruction lists the fields to patch'); return reply(valuesFor(fields, instr)); };
  const run = () => runDevelop({ complete, brief: {}, productFacts: {}, verifiedFacts: FACTS, sceneProhibitions: [], understanding: {}, maxRepairs: 1, permissions: SMART, enforce: true });
  return { sent, run };
}
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

test('DP-4 REPLAY: the develop repair is a PATCH. Archived repair answer: its only refusal is a title, only that title changes, every other field of the four proposals stays identical; the new title respects the limit and drops the promise', async () => {
  const h = developHarness(RAW_REPAIR, (fields) => ({ patches: fields.map((f) => ({ path: f, value: TEST_TITLE })) }));
  const r = await h.run();
  assert.equal(h.sent.length, 2); assert.deepEqual(r.history.map((x) => x.violations.length), [2, 0]);
  assert.deepEqual(patchFieldsOf(h.sent[1].system), ['proposals[2].headline'], 'ONE field is asked for: the title');
  const sys = h.sent[1].system; const user = JSON.parse(h.sent[1].user);
  assert.ok(sys.includes('EXACTLY one patch') && sys.includes('Answer with patches ONLY') && sys.includes('no promise that the verified facts do not give'));
  for (const gone of ['Return ONLY one JSON object, described exactly by these lines', '(it replaces the format above)']) assert.ok(!sys.includes(gone), `removed: ${gone}`);
  assert.deepEqual(user.previous_answer, REPAIR, 'the refused answer is given back to the model');
  const out = r.value.proposals;
  out.forEach((p, i) => { for (const k of Object.keys(p)) if (!(i === 2 && k === 'headline')) assert.ok(same(p[k], REPAIR.proposals[i][k]), `proposals[${i}].${k} is identical`); });
  assert.equal(out[2].headline, TEST_TITLE); assert.equal(headlineProblem(out[2].headline, { personalisation_offered: false }), null);
  assert.ok(out[2].headline.split(/\s+/).length <= 8 && !/journée/i.test(out[2].headline) && !/\d/.test(out[2].headline), 'at most eight words, no figure, no "toute la journée"');
  assert.equal(r.value.how_they_differ, REPAIR.how_they_differ);
});

test('DP-5 REPLAY from the FIRST archived answer: three fields are flagged, three patches are applied, nothing else moves (the other proposals and the other fields of the same proposals are identical)', async () => {
  const donor = REPAIR.proposals[1]; // test values taken from the archived repair's own words (the mechanism is what is tested)
  const values = { 'proposals[1].idea': donor.idea, 'proposals[1].visible_cues': donor.visible_cues, 'proposals[2].headline': TEST_TITLE };
  const h = developHarness(RAW_FIRST, (fields) => ({ patches: fields.map((f) => ({ path: f, value: values[f] })) }));
  const r = await h.run();
  assert.deepEqual(patchFieldsOf(h.sent[1].system).sort(), Object.keys(values).sort()); assert.deepEqual(r.history.map((x) => x.violations.length), [3, 0]);
  r.value.proposals.forEach((p, i) => { for (const k of Object.keys(p)) { const patched = Object.hasOwn(values, `proposals[${i}].${k}`); assert.ok(patched ? p[k] === values[`proposals[${i}].${k}`] : same(p[k], FIRST.proposals[i][k]), `proposals[${i}].${k} ${patched ? 'is the patch' : 'is identical'}`); } });
  assert.ok(!developViolations(r.value, { permissions: SMART, verifiedFacts: FACTS }).length, 'the corrected proposals raise nothing');
});

test('DP-6 a patch OUTSIDE the scope is rejected as a whole: another field, a sibling of the flagged title, a missing patch, a patch that still breaks the rule, a whole answer that rewrites everything', async () => {
  const flaggedTitle = (fields) => fields.map((f) => ({ path: f, value: TEST_TITLE }));
  const refused = async (valuesFor, rx) => { const h = developHarness(RAW_REPAIR, valuesFor); await assert.rejects(h.run, (e) => e.code === 'IDEAS_DEVELOP_REFUSED' && rx.test(e.message), `expected ${rx}`); assert.equal(h.sent.length, 2, 'one repair, then a clean refusal'); };
  await refused((f) => ({ patches: [...flaggedTitle(f), { path: 'proposals[0].idea', value: 'Une autre idée.' }] }), /REPAIR_UNEXPECTED_PATH/); // a field that was not flagged
  await refused((f) => ({ patches: [...flaggedTitle(f), { path: 'proposals[2].idea', value: 'Une autre idée.' }] }), /REPAIR_UNEXPECTED_PATH/); // a sibling text of the flagged title (allowed in the composition, not here)
  await refused(() => ({ patches: [] }), /REPAIR_MISSING_PATCH/);
  await refused((f) => ({ patches: f.map((p) => ({ path: p, value: '20 000 mAh pour toute la journée' })) }), /HEADLINE_HAS_A_FIGURE|HEADLINE_PROMISES_A_DURATION/); // applied, then refused by the rules
  // a WHOLE regenerated answer (the old behaviour): only the flagged title is taken from it, whatever else it rewrote is discarded
  const rewritten = { ...RAW_REPAIR, proposals: RAW_REPAIR.proposals.map((p, i) => ({ ...p, idea: `Tout est réécrit ${i}.`, headline: i === 2 ? TEST_TITLE : p.headline })) };
  const h = developHarness(RAW_REPAIR, () => rewritten); const r = await h.run();
  assert.equal(r.value.proposals[2].headline, TEST_TITLE); r.value.proposals.forEach((p, i) => assert.equal(p.idea, REPAIR.proposals[i].idea, `proposals[${i}].idea: the rewrite is discarded`));
});

test('DP-7 the corrected proposals REACH THE COMPARISON and the comparator stays free: it can retain one (the route goes on to the composition) or answer NONE (the route ends before it)', async () => {
  const run = async (choose) => {
    const calls = []; const seen = {};
    const complete = async (instr) => {
      const user = JSON.parse(instr.user); const a = adAnswerFor(instr.system, user); assert.ok(a); calls.push(a.stage); (seen[a.stage] ??= []).push({ system: instr.system, user });
      const nth = calls.filter((c) => c === a.stage).length; let body = a.body;
      if (a.stage === 'DEVELOP') body = nth === 1 ? RAW_REPAIR : { patches: patchFieldsOf(instr.system).map((f) => ({ path: f, value: TEST_TITLE })) };
      if (a.stage === 'COMPARE') body = choose(user);
      return reply(body);
    };
    const go = () => runAdDecisions({ complete, brief: { public_facts: { merchant: 'HABB, Namur', objective: 'o', audience: 'a', scene_permissions: SMART } }, productFacts: { visible_on_the_photograph: [{ item: 'affichage numérique « 100 % »' }] }, verifiedFacts: FACTS, placementOptions: { canvas_px: [1080, 1350], options: [{ product_position: 'LEFT_THIRD', product_framing: 'MEDIUM', box_share_of_frame: {}, fits_in_frame: true }] }, sceneProhibitions: [], kit: KIT, facts: null, profile: null, sheet: null, maxRepairs: 1 });
    return { calls, seen, go };
  };
  const row = (id, fit) => ({ id, harmony: 'HIGH', relevance: 'HIGH', desirability: 'MEDIUM', originality: 'MEDIUM', feasibility: 'HIGH', cues_in_scene: 'ALL', brief_fit: fit, note: 'Une note.' });
  // (a) the comparator retains one proposal
  let h = await run((user) => ({ scores: user.proposals.map((p, i) => row(p.id, i === 0 ? 'HIGH' : 'MEDIUM')), choice: user.proposals[0].id, why_this_one: 'La scène montre le besoin.' }));
  const dec = await h.go();
  assert.deepEqual(h.calls, ['UNDERSTAND', 'DEVELOP', 'DEVELOP', 'COMPARE', 'COMPOSE']); assert.equal(h.seen.COMPARE[0].user.proposals.length, 4, 'all four corrected proposals are compared');
  assert.deepEqual(dec.withheld, [], 'none is withheld: they keep the 100 % of the display'); assert.ok(dec.composition);
  assert.ok(JSON.stringify(dec.develop.proposals).includes(TEST_TITLE) && !JSON.stringify(dec.develop.proposals).includes('toute la journée'));
  // (b) the comparator answers NONE: the route ends cleanly, no composition
  h = await run((user) => ({ scores: user.proposals.map((p) => row(p.id, 'LOW')), choice: 'NONE', why_this_one: 'Aucune ne montre le besoin.' }));
  await assert.rejects(h.go, (e) => e.code === 'AD_NO_PROPOSAL_ANSWERS_THE_BRIEF');
  assert.deepEqual(h.calls, ['UNDERSTAND', 'DEVELOP', 'DEVELOP', 'COMPARE'], 'NONE ends the route before the composition');
});

test('DP-8 the WHOLE-ANSWER reply at the develop step is a FALLBACK: only the flagged field is extracted, no other field can be applied, a flagged field that is missing or still invalid fails the whole repair, and the form used is recorded', async () => {
  const wholeWith = (editProposal2) => ({ ...RAW_REPAIR, proposals: RAW_REPAIR.proposals.map((p, i) => ({ ...p, idea: `Réécrit ${i}.`, need: `Besoin réécrit ${i}`, ...(i === 2 ? editProposal2(p) : {}) })), how_they_differ: 'Réécrit.' });
  // (a) a whole answer that fixes the flagged title and rewrites EVERYTHING else: only the title is extracted, nothing else is applied; the history says it was the fallback
  let h = developHarness(RAW_REPAIR, () => wholeWith(() => ({ headline: TEST_TITLE }))); let r = await h.run();
  assert.equal(r.history[1].repair_form, 'WHOLE_ANSWER', 'the fallback is recorded');
  assert.equal(r.value.proposals[2].headline, TEST_TITLE);
  r.value.proposals.forEach((p, i) => { for (const k of Object.keys(p)) if (!(i === 2 && k === 'headline')) assert.ok(same(p[k], REPAIR.proposals[i][k]), `proposals[${i}].${k}: the rewrite of the reply is NOT applied`); });
  assert.equal(r.value.how_they_differ, REPAIR.how_they_differ, 'a field outside the proposals is not applied either');
  // the patch form is recorded as such
  h = developHarness(RAW_REPAIR, (fields) => ({ patches: fields.map((f) => ({ path: f, value: TEST_TITLE })) })); r = await h.run(); assert.equal(r.history[1].repair_form, 'PATCHES');
  // (b) the flagged field is MISSING from the whole answer: the whole repair is rejected, nothing is applied, one repair then a clean refusal
  const missing = { ...RAW_REPAIR, proposals: RAW_REPAIR.proposals.map((p, i) => { if (i !== 2) return { ...p, idea: `Réécrit ${i}.` }; const { headline: _gone, ...rest } = p; return { ...rest, idea: 'Réécrit 2.' }; }) };
  h = developHarness(RAW_REPAIR, () => missing); await assert.rejects(h.run, (e) => e.code === 'IDEAS_DEVELOP_REFUSED' && /REPAIR_MISSING_PATCH/.test(e.message)); assert.equal(h.sent.length, 2);
  // (c) the flagged field is there but STILL INVALID (a figure, a duration): refused by the rules, the other rewrites are not applied
  h = developHarness(RAW_REPAIR, () => wholeWith(() => ({ headline: '20 000 mAh pour toute la journée' }))); await assert.rejects(h.run, (e) => e.code === 'IDEAS_DEVELOP_REFUSED' && /HEADLINE_HAS_A_FIGURE|HEADLINE_PROMISES_A_DURATION/.test(e.message));
  // (d) the structure around the flagged field is not intact (a proposal is missing): rejected
  const short = { ...RAW_REPAIR, proposals: RAW_REPAIR.proposals.slice(0, 3).map((p, i) => ({ ...p, headline: i === 2 ? TEST_TITLE : p.headline })) };
  h = developHarness(RAW_REPAIR, () => short); await assert.rejects(h.run, (e) => e.code === 'IDEAS_DEVELOP_REFUSED' && /REPAIR_|BRAIN_/.test(e.message));
  // (e) nothing was applied in any of the refused cases: the same call with the correct patch still starts from the refused answer unchanged
  h = developHarness(RAW_REPAIR, (fields) => ({ patches: fields.map((f) => ({ path: f, value: TEST_TITLE })) })); r = await h.run(); assert.ok(same(r.value.proposals[0], REPAIR.proposals[0]) && same(r.value.proposals[3], REPAIR.proposals[3]));
});
