// SECOND AND LAST REPAIR AT THE DEVELOP STEP + the generic "l'appareil" (2026-11-15, after the real run cr-2f3e5240fe12). OFFLINE: the archived answers of that run and a simulated model.
// The second repair is limited to the fields STILL refused after the first patch, and cites for each of them the exact passage and the rule. After it, the answer is validated again and the develop step stops on any refusal left.
// What these tests show: the behaviour of the CODE on those archived texts. What they do not show: what a real model answers to the second repair (a paid run, not authorised by this file).
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { deviceFindingsIn, deviceWordsIn, PERMISSION } from '../src/creative-autonomy/scene-permissions.js';
import { developSpec, developViolations, runDevelop, ROUTE_MAX_OUTPUT_TOKENS, AD_DEVELOP_REPAIRS } from '../src/creative-autonomy/concept-route.js';
import { runAdDecisions } from '../src/creative-autonomy/ad-route.js';
import { normalizeNearMisses } from '../src/creative-brain/contract.js';
import { adAnswerFor } from './fixtures/creative-autonomy/ad-text-double.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const FIX = join(ROOT, 'test', 'fixtures', 'creative-autonomy', 'ad-develop-archive');
const KIT = JSON.parse(readFileSync(join(ROOT, 'config', 'creator', 'palette-habb.json'), 'utf8'));
const FACTS = [{ id: 'capacity', claim: '20 000 mAh' }, { id: 'power', claim: 'une sortie jusqu’à 45 W' }, { id: 'integrated_cables', claim: 'deux câbles intégrés' }, { id: 'digital_display', claim: 'affichage numérique' }, { id: 'outputs_count', claim: 'quatre sorties au total' }];
const FACT_IDS = FACTS.map((f) => f.id);
const SMART = [PERMISSION.SECONDARY_SMARTPHONE];
const RAW_FIRST = JSON.parse(readFileSync(join(FIX, 'remax-cr-2f3e5240fe12-develop-first-answer.json'), 'utf8'));
const RAW_PATCH1 = JSON.parse(readFileSync(join(FIX, 'remax-cr-2f3e5240fe12-develop-first-patch-repair.json'), 'utf8')); // the model's REAL first repair: { patches: [...] }
const norm = (raw) => normalizeNearMisses(developSpec(FACT_IDS), raw);
const FIRST = norm(RAW_FIRST);
const reply = (body) => ({ text: JSON.stringify(body), model: 'test-double', request_id: null, cost_eur: 0 });
const patchFieldsOf = (system) => { const m = system.match(/for each of these \d+ field\(s\): ((?:"[^"]+"(?:, )?)+)\./); return m ? [...m[1].matchAll(/"([^"]+)"/g)].map((x) => x[1]) : null; };
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const rulesOf = (v) => v.map((x) => `${x.field} ${x.rule}`);
// the answer after the model's REAL first patch (what the second repair starts from)
const patched1 = (() => { const a = structuredClone(FIRST); for (const p of RAW_PATCH1.patches) { const [, i, k] = p.path.match(/^proposals\[(\d)\]\.(\w+)$/); a.proposals[Number(i)][k] = p.value; } return a; })();
const OLD_SENTENCE = 'L’affichage « 100% » rassure avant même d’allumer l’appareil.';
// TEST values for the second patch (mechanical text, not an artistic proposal): a clear designation of the smartphone, and a title without any figure
const CLEAR_IDEA = patched1.proposals[0].idea.replace(OLD_SENTENCE, 'L’affichage « 100% » rassure. Le smartphone reste éteint ; l’appareil attend.');
const NO_FIGURE_TITLE = 'Prête à l’emploi, câbles intégrés';
const VALID_PATCH2 = { 'proposals[0].idea': CLEAR_IDEA, 'proposals[3].headline': NO_FIGURE_TITLE };

test('SR-1 "l’appareil" is accepted ONLY when it clearly designates the smartphone already named; "un autre appareil", an ambiguous reference, a computer or a watch stay refused', () => {
  const w = (t, p = SMART) => deviceWordsIn(t, p);
  for (const t of ['Un smartphone éteint, écran vers le haut ; l’appareil reste face cachée.', 'A smartphone lies face down. The device is switched off.', 'Le smartphone est éteint, et l’appareil attend.', 'Un téléphone repose sur la table, l’appareil est éteint.']) assert.deepEqual(w(t), [], `designates the smartphone: ${t}`);
  const refused = {
    'un autre appareil': 'Un smartphone éteint à côté d’un autre appareil.', 'another device': 'A smartphone and another device on the table.', 'indefinite': 'Un smartphone éteint près d’un appareil.',
    'the product is a candidate': 'Un smartphone éteint repose près de la batterie ; l’appareil reste sombre.', 'the display is a candidate': 'Un smartphone éteint repose sur la table. L’affichage « 100% » rassure avant d’allumer l’appareil.',
    'a cable is a candidate': 'Un smartphone éteint ; les câbles pendent, l’appareil attend.', 'not adjacent': 'Un smartphone éteint repose sur la table. Le décor est sobre. Rien d’autre. L’appareil attend.',
    'no smartphone named': 'Le décor est sobre ; l’appareil attend.', 'plural': 'Un smartphone éteint et des appareils divers.', 'a laptop': 'Un smartphone éteint et un ordinateur portable fermé ; l’appareil attend.', 'a watch': 'Un smartphone éteint et une montre connectée ; l’appareil attend.',
  };
  for (const [why, t] of Object.entries(refused)) assert.ok(w(t).length, `refused (${why}): ${t}`);
  assert.ok(w('Un smartphone éteint ; l’appareil attend.', []).includes('appareil') && w('Un smartphone éteint ; l’appareil attend.', []).includes('smartphone'), 'without the campaign permission everything stays refused');
  // the finding carries the exact passage
  const f = deviceFindingsIn('Un smartphone éteint. L’affichage rassure avant d’allumer l’appareil. Rien d’autre.', SMART);
  assert.deepEqual(f.map((x) => [x.word, x.passage]), [['appareil', 'L’affichage rassure avant d’allumer l’appareil.']]);
});

test('SR-2 the archived P1 of the last real run: "l’appareil" is ambiguous there (three sentences and the display of the battery in between), so it is still refused with its exact passage; once it clearly designates the smartphone, P1 passes; the title of P4 stays refused while it holds a figure', () => {
  const v1 = developViolations(patched1, { permissions: SMART, verifiedFacts: FACTS });
  assert.deepEqual(rulesOf(v1).sort(), ['proposals[0].idea DEVICE_IN_THE_SCENE', 'proposals[3].headline HEADLINE_HAS_A_FIGURE'].sort(), rulesOf(v1).join(' | '));
  const dev = v1.find((x) => x.rule === 'DEVICE_IN_THE_SCENE'); const fig = v1.find((x) => x.rule === 'HEADLINE_HAS_A_FIGURE');
  assert.equal(dev.passage, OLD_SENTENCE, 'the exact sentence'); assert.ok(fig.passage.includes('20 000 m') && fig.passage.includes('figure: "20 000"'), fig.passage);
  assert.equal(patched1.proposals[3].headline, '20 000 mAh, câbles intégrés, prêt à l’emploi', 'the real first patch kept a figure in the title');
  // P1 passes once the reference is clear; the title passes once it has no figure; nothing else is refused
  const fixed = structuredClone(patched1); fixed.proposals[0].idea = CLEAR_IDEA; fixed.proposals[3].headline = NO_FIGURE_TITLE;
  assert.deepEqual(developViolations(fixed, { permissions: SMART, verifiedFacts: FACTS }), [], 'the two corrected fields raise nothing');
  assert.ok(developViolations({ proposals: [{ ...patched1.proposals[3], headline: 'Prête pour 2 jours' }] }, { permissions: SMART, verifiedFacts: FACTS }).some((x) => x.rule === 'HEADLINE_HAS_A_FIGURE'), 'a title with a digit is refused whatever else it says');
});

function develop(first, repairs, opts = {}) {
  const sent = []; let n = 0;
  const complete = async (instr) => { n += 1; sent.push(instr); if (n === 1) return reply(first); const body = repairs[n - 2]; if (!body) throw new Error('no simulated repair left'); return reply(typeof body === 'function' ? body(instr) : body); };
  const run = () => runDevelop({ complete, brief: {}, productFacts: {}, verifiedFacts: FACTS, sceneProhibitions: [], understanding: {}, maxRepairs: opts.maxRepairs ?? AD_DEVELOP_REPAIRS, permissions: SMART, enforce: true });
  return { sent, run };
}
const patchesOf = (values) => (instr) => ({ patches: patchFieldsOf(instr.system).map((f) => ({ path: f, value: values[f] })) });

test('SR-3 REPLAY: the SECOND repair is limited to the fields still refused after the first patch, cites for each field the exact passage and the rule, and a valid second patch keeps every other field identical', async () => {
  const h = develop(RAW_FIRST, [RAW_PATCH1, patchesOf(VALID_PATCH2)]); const r = await h.run();
  assert.equal(AD_DEVELOP_REPAIRS, 2); assert.equal(h.sent.length, 3);
  assert.deepEqual(r.history.map((x) => x.violations.length), [3, 2, 0], 'three refusals, two left after the first patch, none after the second');
  assert.deepEqual(r.history.slice(1).map((x) => x.repair_form), ['PATCHES', 'PATCHES']);
  assert.deepEqual(patchFieldsOf(h.sent[1].system).sort(), ['proposals[0].idea', 'proposals[3].headline']);
  const sys = h.sent[2].system; const user = JSON.parse(h.sent[2].user);
  assert.deepEqual(patchFieldsOf(sys).sort(), ['proposals[0].idea', 'proposals[3].headline'], 'the same two fields: the ones STILL refused');
  assert.ok(sys.includes('proposals[0].idea [DEVICE_IN_THE_SCENE] — passage: « ' + OLD_SENTENCE + ' »'), 'the exact passage and the rule of the idea');
  assert.ok(sys.includes('proposals[3].headline [HEADLINE_HAS_A_FIGURE] — passage: « 20 000 mAh, câbles intégrés, prêt à l’emploi (figure: "20 000") »'), 'the exact passage and the rule of the title');
  assert.ok(!sys.includes('HEADLINE_PROMISES_A_DURATION'), 'the duration promise was removed by the first patch: it is not cited again');
  assert.deepEqual(user.previous_answer, patched1, 'the second repair starts from the answer AFTER the first patch');
  assert.ok(sys.includes('EXACTLY one patch') && !sys.includes('Return ONLY one JSON object, described exactly by these lines'));
  assert.equal(h.sent[0].max_output_tokens, ROUTE_MAX_OUTPUT_TOKENS.develop); assert.equal(h.sent[1].max_output_tokens, ROUTE_MAX_OUTPUT_TOKENS.develop_patch); assert.equal(h.sent[2].max_output_tokens, ROUTE_MAX_OUTPUT_TOKENS.develop_patch);
  r.value.proposals.forEach((p, i) => { for (const k of Object.keys(p)) { const patched = Object.hasOwn(VALID_PATCH2, `proposals[${i}].${k}`); assert.ok(same(p[k], patched ? VALID_PATCH2[`proposals[${i}].${k}`] : patched1.proposals[i][k]), `proposals[${i}].${k} ${patched ? 'is the second patch' : 'is identical to the answer after the first patch'}`); } });
  assert.deepEqual(developViolations(r.value, { permissions: SMART, verifiedFacts: FACTS }), [], 'the final answer is validated again: nothing is refused');
});

test('SR-4 when the SECOND patch fails the develop step STOPS: no third repair, and neither the comparison nor the composition is ever called', async () => {
  const go = async (patch2, rx) => {
    const calls = []; const seen = [];
    const complete = async (instr) => {
      const user = JSON.parse(instr.user); const a = adAnswerFor(instr.system, user); calls.push(a.stage); seen.push(a.stage);
      if (a.stage !== 'DEVELOP') return reply(a.body);
      const nth = calls.filter((c) => c === 'DEVELOP').length;
      if (nth === 1) return reply(RAW_FIRST); if (nth === 2) return reply(RAW_PATCH1); return reply(typeof patch2 === 'function' ? patch2(instr) : patch2);
    };
    const run = () => runAdDecisions({ complete, brief: { public_facts: { merchant: 'HABB, Namur', objective: 'o', audience: 'a', scene_permissions: SMART } }, productFacts: { visible_on_the_photograph: [{ item: 'affichage numérique « 100 % »' }] }, verifiedFacts: FACTS, placementOptions: { canvas_px: [1080, 1350], options: [{ product_position: 'LEFT_THIRD', product_framing: 'MEDIUM', box_share_of_frame: {}, fits_in_frame: true }] }, sceneProhibitions: [], kit: KIT, facts: null, profile: null, sheet: null, maxRepairs: 1 });
    await assert.rejects(run, (e) => e.code === 'IDEAS_DEVELOP_REFUSED' && rx.test(e.message), `expected ${rx}`);
    assert.deepEqual(calls, ['UNDERSTAND', 'DEVELOP', 'DEVELOP', 'DEVELOP'], 'the last repair is the second one; the composition and the comparison are never called');
  };
  await go(patchesOf({ 'proposals[0].idea': CLEAR_IDEA, 'proposals[3].headline': 'Prêt en 2 secondes' }), /HEADLINE_HAS_A_FIGURE/); // the title still has a figure
  await go(patchesOf({ 'proposals[0].idea': patched1.proposals[0].idea, 'proposals[3].headline': NO_FIGURE_TITLE }), /DEVICE_IN_THE_SCENE/); // the idea still has the ambiguous reference
  await go((instr) => ({ patches: [...patchFieldsOf(instr.system).map((f) => ({ path: f, value: VALID_PATCH2[f] })), { path: 'proposals[1].idea', value: 'Une autre idée.' }] }), /REPAIR_UNEXPECTED_PATH/); // a field that is not refused
  await go({ patches: [{ path: 'proposals[0].idea', value: CLEAR_IDEA }] }, /REPAIR_MISSING_PATCH/); // a refused field without its patch
  await go({ nonsense: 1 }, /REPAIR_/); // neither a patch nor an answer
});

test('SR-5 a first patch rejected as a whole does not lose the refused fields: the second repair asks for the SAME fields from the SAME answer; a valid second patch then passes', async () => {
  const h = develop(RAW_FIRST, [{ nonsense: 1 }, patchesOf(VALID_PATCH2)]); const r = await h.run();
  assert.equal(h.sent.length, 3); assert.deepEqual(patchFieldsOf(h.sent[1].system).sort(), patchFieldsOf(h.sent[2].system).sort(), 'same fields');
  assert.deepEqual(JSON.parse(h.sent[2].user).previous_answer, FIRST, 'starting again from the refused answer (the rejected reply applied nothing)');
  assert.deepEqual(r.history.map((x) => x.violations.length), [3, 1, 0]); assert.equal(r.history[1].violations[0].field, 'repair');
  assert.deepEqual(developViolations(r.value, { permissions: SMART, verifiedFacts: FACTS }), []);
});

test('SR-6 the corrected proposals REACH THE COMPARISON after a valid second patch (the other fields identical), then the composition when the comparator retains one', async () => {
  const calls = []; const seen = {};
  const complete = async (instr) => {
    const user = JSON.parse(instr.user); const a = adAnswerFor(instr.system, user); calls.push(a.stage); (seen[a.stage] ??= []).push({ system: instr.system, user });
    const nth = calls.filter((c) => c === a.stage).length; let body = a.body;
    if (a.stage === 'DEVELOP') body = nth === 1 ? RAW_FIRST : nth === 2 ? RAW_PATCH1 : patchesOf(VALID_PATCH2)(instr);
    if (a.stage === 'COMPARE') body = { scores: user.proposals.map((p, i) => ({ id: p.id, harmony: 'HIGH', relevance: 'HIGH', desirability: 'MEDIUM', originality: 'MEDIUM', feasibility: 'HIGH', cues_in_scene: 'ALL', brief_fit: i === 0 ? 'HIGH' : 'MEDIUM', note: 'Une note.' })), choice: user.proposals[0].id, why_this_one: 'La scène montre le besoin.' };
    return reply(body);
  };
  const dec = await runAdDecisions({ complete, brief: { public_facts: { merchant: 'HABB, Namur', objective: 'o', audience: 'a', scene_permissions: SMART } }, productFacts: { visible_on_the_photograph: [{ item: 'affichage numérique « 100 % »' }] }, verifiedFacts: FACTS, placementOptions: { canvas_px: [1080, 1350], options: [{ product_position: 'LEFT_THIRD', product_framing: 'MEDIUM', box_share_of_frame: {}, fits_in_frame: true }] }, sceneProhibitions: [], kit: KIT, facts: null, profile: null, sheet: null, maxRepairs: 1 });
  assert.deepEqual(calls, ['UNDERSTAND', 'DEVELOP', 'DEVELOP', 'DEVELOP', 'COMPARE', 'COMPOSE']);
  assert.equal(seen.COMPARE[0].user.proposals.length, 4); assert.deepEqual(dec.withheld, []);
  const shownIdeas = seen.COMPARE[0].user.proposals.map((p) => p.idea);
  assert.ok(shownIdeas.includes(CLEAR_IDEA), 'the comparison sees the corrected idea'); assert.ok(!JSON.stringify(seen.COMPARE[0].user).includes('20 000 mAh, câbles'), 'and not the refused title');
  dec.develop.proposals.forEach((p, i) => { for (const k of Object.keys(p)) { const patched = Object.hasOwn(VALID_PATCH2, `proposals[${i}].${k}`); assert.ok(same(p[k], patched ? VALID_PATCH2[`proposals[${i}].${k}`] : patched1.proposals[i][k]), `proposals[${i}].${k}`); } });
});
