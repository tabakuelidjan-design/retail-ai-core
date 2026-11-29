// BRIEF FIT (2026-11-14): the AD route starts its proposals from a situation of use (need, visible cues, role of the cable), the comparison judges brief_fit on what a customer would SEE only
// (never the name, the headline or the arguments), and it may answer NONE: the route then ends cleanly BEFORE the composition. OFFLINE, test doubles only.
// What these tests show: the BEHAVIOUR OF THE CODE (contracts, instructions, what is shown, the structural rules on the model's own judgments, the clean stop, the path to the composition).
// What they do NOT show: that a real model, given these instructions, will propose use situations or will honestly answer NONE. That needs a new real run (paid, not authorised by this file).
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { developSpec, compareSpec, developInstruction, compareInstruction, runCompare, shownProposal, SHOWN, COMPOSITION_CONSTRAINTS, NONE_CHOICE, BRIEF_FIT_MIN, CRITERIA } from '../src/creative-autonomy/concept-route.js';
import { runAdDecisions } from '../src/creative-autonomy/ad-route.js';
import { adAnswerFor } from './fixtures/creative-autonomy/ad-text-double.mjs';
import { validateSpec, normalizeNearMisses } from '../src/creative-brain/contract.js';
import { SCENE_FORBIDDEN } from '../src/creative-brain/substitutes.js';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const FIX = join(ROOT, 'test', 'fixtures', 'creative-autonomy', 'ad-develop-archive');
const KIT = JSON.parse(readFileSync(join(ROOT, 'config', 'creator', 'palette-habb.json'), 'utf8'));
const DEV = JSON.parse(readFileSync(join(FIX, 'remax-cr-bffaa93bffef-develop-answer.json'), 'utf8'));
const CMP = JSON.parse(readFileSync(join(FIX, 'remax-cr-bffaa93bffef-compare-answer-original.json'), 'utf8'));
const READING = JSON.parse(readFileSync(join(FIX, 'remax-cr-bffaa93bffef-reading-by-claude.json'), 'utf8')).readings;
const BACKPACK = DEV.proposals.findIndex((p) => /sac à dos/.test(p.idea));
const FACTS = [{ id: 'capacity', claim: '20 000 mAh' }, { id: 'power', claim: 'une sortie jusqu’à 45 W' }, { id: 'integrated_cables', claim: 'deux câbles intégrés' }, { id: 'digital_display', claim: 'affichage numérique' }]; // the verified fact ids of the Remax sheet (the archived proposals cite them)
// the four ARCHIVED proposals word for word, completed with the three new fields as READ from their own scene description (a reading by Claude, see the fixture README: code tests only);
// they go through the same near-miss normalisation as in the delivered flow (an over-long text is trimmed to its limit before validation), so the texts compared below are the ones the route really uses
const ARCHIVED = normalizeNearMisses(developSpec(FACTS.map((f) => f.id)), { proposals: DEV.proposals.map((p, i) => ({ ...p, need: READING[i].need, visible_cues: READING[i].visible_cues, cable_role: READING[i].cable_role })), how_they_differ: DEV.how_they_differ }).proposals;
const BRIEF = { merchant: 'HABB, Namur', objective: 'x', audience: 'un public', occasion: null, merchant_identity: 'une boutique', merchant_voice: 'directe' };
const OPTIONS = { canvas_px: [1080, 1350], options: [{ product_position: 'LEFT_THIRD', product_framing: 'MEDIUM', box_share_of_frame: {}, fits_in_frame: true }] };
const reply = (body) => ({ text: JSON.stringify(body), model: 'test-double', request_id: null, cost_eur: 0 });
const row = (id, over = {}) => ({ id, ...Object.fromEntries(CRITERIA.map((c) => [c, 'LOW'])), cues_in_scene: 'ALL', brief_fit: 'LOW', note: 'Une note.', ...over });
const indexOf = (p) => ARCHIVED.findIndex((a) => a.idea === p.idea); // the blind id of a shown proposal -> its archived index

// a text double for the whole route: every stage answers with the shared placeholder unless `override` gives its own answer; `calls` lists the stages reached
function harness(override = {}) {
  const calls = []; const seen = { compare: [] }; const trace = [];
  const complete = async (instr) => {
    const user = JSON.parse(instr.user); const a = adAnswerFor(instr.system, user); assert.ok(a, 'a stage of the route');
    calls.push(a.stage); if (a.stage === 'COMPARE') seen.compare.push(user);
    const own = override[a.stage]; const body = own ? own(user, calls.filter((c) => c === a.stage).length) : a.body;
    return reply(body);
  };
  const step = async (rec, fn) => { const e = { ...rec, outcome: null }; trace.push(e); try { const r = await fn(); Object.assign(e, { outcome: r.outcome, detail: r.detail }); return r.value; } catch (err) { e.outcome = 'ERROR'; throw err; } };
  const run = () => runAdDecisions({ complete, step, brief: { public_facts: { merchant: 'HABB, Namur', objective: 'o', audience: 'a' } }, productFacts: {}, verifiedFacts: FACTS, placementOptions: OPTIONS, sceneProhibitions: ['hands'], kit: KIT, facts: null, profile: null, sheet: null, maxRepairs: 1 });
  return { calls, seen, trace, run };
}
const developArchived = () => ({ proposals: ARCHIVED.map((p) => ({ ...p, headline: 'Un titre court' })), how_they_differ: DEV.how_they_differ }); // the headline limit is enforced at the develop step now (creator-ad-permissions.test.js PM-4); this flow tests the comparison
const compareFromReading = (choice) => (user) => ({ scores: user.proposals.map((p) => { const r = READING[indexOf(p)]; return row(p.id, { cues_in_scene: r.cues_in_scene, brief_fit: r.brief_fit }); }), choice: typeof choice === 'function' ? choice(user) : choice, why_this_one: 'Une raison, en termes de ce que le client verrait.' });
const idOfBackpack = (user) => user.proposals.find((p) => indexOf(p) === BACKPACK).id;

test('BF-1 the develop contract asks for need, visible_cues and cable_role (AUCUN allowed); the instruction starts from a situation of use and states the composition limits from the start', () => {
  const spec = developSpec(FACTS.map((f) => f.id)); const checked = (v) => validateSpec(spec, normalizeNearMisses(spec, v), 'd'); // the delivered flow trims over-long text (fit) before validating
  assert.doesNotThrow(() => checked({ proposals: ARCHIVED, how_they_differ: 'Ils diffèrent.' }));
  for (const f of ['need', 'visible_cues', 'cable_role']) assert.throws(() => checked({ proposals: ARCHIVED.map(({ [f]: _x, ...rest }) => rest), how_they_differ: 'x' }), new RegExp(f), `${f} is required`);
  assert.ok(ARCHIVED.some((p) => p.cable_role === 'AUCUN'), 'an honest AUCUN is a valid value');
  const d = developInstruction({ brief: BRIEF, productFacts: {}, verifiedFacts: FACTS, sceneProhibitions: ['hands'], understanding: { public_needs: ['a'], rapprochements: [] } }).system;
  for (const w of ['Each proposal STARTS from a situation of use', 'user.understanding.public_needs', 'they are never the starting point', 'visible_cues (what a customer would SEE', 'EVERY cue must also be written in idea', 'cable_role', 'AUCUN', 'it may stay unplugged', 'a familiar universe is allowed if the idea is strong']) assert.ok(d.includes(w), w);
  assert.ok(!d.includes('the four that give the most DIFFERENT universes'), 'the rapprochements are no longer the starting point');
  assert.ok(d.includes(COMPOSITION_CONSTRAINTS) && d.includes('WHAT THE COMPOSITION WILL ENFORCE'));
  for (const f of SCENE_FORBIDDEN) assert.ok(d.includes(f), `the limit "${f}" is told at the DEVELOP step`);
  for (const w of ['never connected to anything', 'nothing touches, hangs from or encircles the product\'s cables', 'no element of the scene may name the product', 'the scene holds no text']) assert.ok(d.includes(w), w);
  assert.doesNotMatch(d, /\b(bag|backpack|café|coffee|tram|train|metro|subway|desk|kitchen|forest|beach|city)\b/i, 'no scene, place or example is written by the code');
});

test('BF-2 the comparison judges brief_fit on what a customer would SEE: it is not shown the name, the headline or the arguments, and it is told that NONE is a valid answer', () => {
  const shown = ARCHIVED.map((p, i) => shownProposal(`P${i + 1}`, p));
  for (const s of shown) assert.deepEqual(Object.keys(s), ['id', ...SHOWN]);
  for (const hidden of ['name', 'headline', 'link_to_product', 'speaks_to_the_public', 'from_rapprochement']) assert.ok(!SHOWN.includes(hidden), `${hidden} is not shown to the comparison`);
  const c = compareInstruction({ brief: BRIEF, productFacts: {}, sceneProhibitions: [], proposals: shown });
  for (const text of [...ARCHIVED.map((p) => p.headline), ...ARCHIVED.map((p) => p.name), ...ARCHIVED.map((p) => p.link_to_product)]) assert.ok(!c.user.includes(text), `not transmitted: ${text.slice(0, 40)}`);
  for (const p of ARCHIVED) assert.ok(c.user.includes(p.visible_cues.slice(0, 40)) && c.user.includes(p.idea.slice(0, 40)), 'the scene and its cues are transmitted');
  for (const w of ['brief_fit', 'cues_in_scene', 'ONLY on what a customer would SEE', 'a generic decor stays generic whatever it is called', 'ONLY if its brief_fit is HIGH or VERY_HIGH', 'choice is NONE', 'NONE is a valid and expected answer', 'could present any other object just as well']) assert.ok(c.system.includes(w), w);
  const ids = shown.map((s) => s.id); const ok = { scores: ids.map((id) => row(id)), choice: NONE_CHOICE, why_this_one: 'Aucune.' };
  assert.doesNotThrow(() => validateSpec(compareSpec(ids), ok, 'c')); assert.throws(() => validateSpec(compareSpec(ids), { ...ok, choice: 'P9' }, 'c'));
  assert.throws(() => validateSpec(compareSpec(ids), { ...ok, scores: ok.scores.map(({ brief_fit: _b, ...r }) => r) }, 'c'), /brief_fit/);
});

test('BF-3 structural rules on the model\'s OWN judgments: a retained proposal must fit the brief, NONE cannot hide a fitting proposal, a fit needs cues in the scene; one repair, then a clean refusal', async () => {
  const ids = ['P1', 'P2', 'P3']; const proposals = ids.map((id) => shownProposal(id, ARCHIVED[0]));
  const play = (...answers) => { const sent = []; const complete = async (i) => { sent.push(i); return reply(answers[Math.min(sent.length - 1, answers.length - 1)]); }; return { sent, run: () => runCompare({ complete, brief: BRIEF, productFacts: {}, sceneProhibitions: [], proposals }) }; };
  const allLow = { scores: ids.map((id) => row(id)), why_this_one: 'x' };
  // NONE with every proposal below the bar: accepted at once
  let p = play({ ...allLow, choice: 'NONE' }); assert.equal((await p.run()).value.choice, NONE_CHOICE); assert.equal(p.sent.length, 1);
  // retaining a proposal whose own brief_fit is LOW: refused, the repair names the rule; NONE then accepted
  p = play({ ...allLow, choice: 'P2' }, { ...allLow, choice: 'NONE' }); const r = await p.run(); assert.equal(p.sent.length, 2); assert.match(p.sent[1].system, /CHOICE_BELOW_BRIEF_FIT|retained only when its brief_fit is HIGH/); assert.equal(r.value.choice, 'NONE');
  // a fitting proposal exists: NONE is refused
  const fitting = { scores: [row('P1'), row('P2', { brief_fit: 'HIGH' }), row('P3')], why_this_one: 'x' };
  p = play({ ...fitting, choice: 'NONE' }, { ...fitting, choice: 'P2' }); assert.equal((await p.run()).value.choice, 'P2'); assert.equal(p.sent.length, 2); assert.match(p.sent[1].system, /NONE_WITH_A_FITTING_PROPOSAL|choice is NONE but P2/);
  // the cues are not in the scene but the fit is high: refused
  const noCues = { scores: [row('P1'), row('P2', { brief_fit: 'VERY_HIGH', cues_in_scene: 'NONE' }), row('P3')], choice: 'P2', why_this_one: 'x' };
  p = play(noCues, { ...allLow, choice: 'NONE' }); await p.run(); assert.match(p.sent[1].system, /BRIEF_FIT_WITHOUT_CUES|brief_fit cannot be above LOW when cues_in_scene is NONE/);
  // a fitting retained proposal passes
  p = play({ ...fitting, choice: 'P2' }); assert.equal((await p.run()).value.choice, 'P2'); assert.equal(p.sent.length, 1);
  // the model insists on a proposal that does not fit: refused twice, a clean refusal (no third call)
  p = play({ ...allLow, choice: 'P2' }); await assert.rejects(p.run, (e) => e.code === 'IDEAS_COMPARE_REFUSED' && /CHOICE_BELOW_BRIEF_FIT/.test(e.message)); assert.equal(p.sent.length, 2);
});

test('BF-4 the FOUR ARCHIVED proposals of cr-bffaa93bffef: when the comparison finds none that answers the brief the route ends cleanly BEFORE the composition, and the old forced choice (the backpack) is no longer possible', async () => {
  // (a) the comparison answers NONE (the archived proposals, scored on their visible content: every brief_fit is LOW)
  let h = harness({ DEVELOP: developArchived, COMPARE: compareFromReading(NONE_CHOICE) });
  await assert.rejects(h.run, (e) => e.code === 'AD_NO_PROPOSAL_ANSWERS_THE_BRIEF' && /AD_NO_PROPOSAL_ANSWERS_THE_BRIEF: /.test(e.message) && e.detail.proposals.length === 4 && e.detail.comparison.choice === 'NONE');
  assert.deepEqual(h.calls, ['UNDERSTAND', 'DEVELOP', 'COMPARE'], 'no composition call, no repair, no retry');
  const cmpStep = h.trace.find((t) => t.step === 'AD_COMPARE'); assert.equal(cmpStep.outcome, 'NO_PROPOSAL_ANSWERS_THE_BRIEF'); assert.ok(cmpStep.detail.scores.every((s) => s.brief_fit === 'LOW' && 'cues_in_scene' in s));
  assert.ok(!h.trace.some((t) => t.step === 'AD_COMPOSE'), 'the composition step is never started');
  // what the comparison was shown: the scenes and their cues, none of the rhetoric of the four archived proposals
  const shown = h.seen.compare[0].proposals; assert.equal(shown.length, 4);
  for (const s of shown) assert.deepEqual(Object.keys(s).sort(), ['id', ...SHOWN].sort()); assert.ok(!JSON.stringify(shown).includes('Elle t’accompagne, sans encombre.'));
  // (b) the ORIGINAL archived answer (it retained the backpack, relevance HIGH), now carrying a brief_fit read from the visible content: refused, then the repair answers NONE
  const original = (user) => ({ ...CMP, scores: user.proposals.map((p) => { const r = READING[indexOf(p)]; return row(p.id, { cues_in_scene: r.cues_in_scene, brief_fit: r.brief_fit, relevance: indexOf(p) === BACKPACK ? 'HIGH' : 'LOW', desirability: indexOf(p) === BACKPACK ? 'HIGH' : 'LOW' }); }), choice: idOfBackpack(user) });
  h = harness({ DEVELOP: developArchived, COMPARE: (user, n) => (n === 1 ? original(user) : compareFromReading(NONE_CHOICE)(user)) });
  await assert.rejects(h.run, (e) => e.code === 'AD_NO_PROPOSAL_ANSWERS_THE_BRIEF');
  assert.deepEqual(h.calls, ['UNDERSTAND', 'DEVELOP', 'COMPARE', 'COMPARE'], 'one repair, then the clean stop');
  // (c) the model insists on the backpack: the comparison is refused twice and the route stops with a refusal, still before the composition
  h = harness({ DEVELOP: developArchived, COMPARE: (user) => original(user) });
  await assert.rejects(h.run, (e) => e.code === 'IDEAS_COMPARE_REFUSED' && /CHOICE_BELOW_BRIEF_FIT/.test(e.message));
  assert.deepEqual(h.calls, ['UNDERSTAND', 'DEVELOP', 'COMPARE', 'COMPARE']);
});

test('BF-5 POSITIVE case: a proposal that answers the brief (brief_fit HIGH, cues in the scene) is retained and still reaches the composition, with its situation of use handed over word for word', async () => {
  const h = harness(); // the shared placeholder judge retains one proposal at brief_fit HIGH; the placeholder proposals carry the three new fields
  const dec = await h.run();
  assert.deepEqual(h.calls, ['UNDERSTAND', 'DEVELOP', 'COMPARE', 'COMPOSE']);
  assert.notEqual(dec.comparison.choice, 'NONE'); assert.ok(dec.composition && dec.composition.headline, 'the composition exists');
  const chosen = dec.chosen_proposal; for (const f of ['need', 'visible_cues', 'cable_role']) assert.ok(typeof chosen[f] === 'string' && chosen[f].length > 0, f);
  assert.equal(h.trace.find((t) => t.step === 'AD_COMPARE').outcome, 'CHOSEN'); assert.ok(h.trace.some((t) => t.step === 'AD_COMPOSE' && t.outcome === 'COMPOSED'));
  assert.ok(dec.selection.evaluations.every((e) => 'brief_fit' in e && 'cues_in_scene' in e), 'the evaluations kept for the review carry the brief fit');
  // what the composition received is the retained proposal, including the use situation, word for word
  const composeUser = (() => { let got = null; return { complete: async (instr) => { const u = JSON.parse(instr.user); const a = adAnswerFor(instr.system, u); if (a.stage === 'COMPOSE') got = u; return reply(a.body); }, get: () => got }; })();
  const dec2 = await runAdDecisions({ complete: composeUser.complete, brief: { public_facts: { merchant: 'HABB', objective: 'o', audience: 'a' } }, productFacts: {}, verifiedFacts: FACTS, placementOptions: OPTIONS, sceneProhibitions: [], kit: KIT, facts: null, profile: null, sheet: null, maxRepairs: 1 });
  assert.deepEqual(composeUser.get().concept, dec2.chosen_proposal, 'the composition develops the retained proposal as written, need, cues and cable role included');
});
