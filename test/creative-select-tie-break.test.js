import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { normalizeNearMisses } from '../src/creative-brain/contract.js';
import { evaluationsAnswerSpec, normalizeEvaluationsAnswer, selectConcept, decideConcept, orderEligible, normalizeEvaluation, CRITERIA, SELECTION, TIE_PRIORITY } from '../src/creative-brain/concept-selection.js';

// THE REAL RAW ANSWER of the fifth real attempt (trial-aeb232c41a2aec70): two concepts judged SELECT, none dominating -> the run used to STOP with NO_CLEAR_WINNER.
const fx = (n) => readFileSync(new URL(`./fixtures/creative-autonomy/select-tie/${n}`, import.meta.url), 'utf8');
const REAL_IDS = JSON.parse(fx('run5.concept-ids.json'));
// the raw model text goes through the Brain's own near-miss normalisation first (askAndNormalize does the same), then through the contract
const REAL_RAW = normalizeNearMisses(evaluationsAnswerSpec(3), JSON.parse(fx('run5.select.response.json')), [], 'SELECT');

test('REAL attempt 5: the raw SELECT answer (two eligible concepts, neither dominates) now yields a winner, with the reason', () => {
  const { selection } = normalizeEvaluationsAnswer(REAL_RAW, REAL_IDS);
  const eligible = selection.decisions.filter((d) => d.decision === 'SELECT').map((d) => d.concept_id);
  assert.equal(eligible.length, 2, 'the model judged exactly two concepts eligible');
  assert.equal(selection.outcome, SELECTION.SELECT);
  assert.ok(eligible.includes(selection.concept_id));
  assert.deepEqual([...selection.order].sort(), [...eligible].sort(), 'the order holds the two eligible concepts and nothing else');
  assert.equal(selection.order[0], selection.concept_id);
  assert.deepEqual(selection.reasons, ['SEVERAL_CONCEPTS_MEET_THE_BAR_NONE_DOMINATES_TIE_BROKEN_BY_FIXED_RULES']);
  assert.equal(selection.tie_break.decided_by.length, 1);
  assert.ok(selection.tie_break.decided_by[0].rule && selection.tie_break.decided_by[0].detail);
  // the concept that was NOT eligible is never in the order (the bar is not lowered)
  const other = selection.decisions.find((d) => d.decision !== 'SELECT').concept_id;
  assert.ok(!selection.order.includes(other));
  // deterministic: the same raw answer always gives the same winner
  assert.equal(normalizeEvaluationsAnswer(REAL_RAW, [...REAL_IDS].reverse()).selection.concept_id, selection.concept_id);
});

const ID = (n) => `cnc_${String(n).padStart(32, '0')}`;
const evalOf = (id, over = {}) => normalizeEvaluation({ concept_id: id, criteria: CRITERIA.map((criterion) => ({ criterion, outcome: over[criterion] ?? 'MEETS', evidence: `${criterion} judged for the test` })) });
const round = (overs, ids = overs.map((_, i) => ID(i + 1))) => selectConcept({ concepts: ids.map((concept_id) => ({ concept_id })), evaluations: ids.map((id, i) => evalOf(id, overs[i])) });

test('tie-break rules, in order: more criteria met, fewer failures, priority criteria, stable order', () => {
  // 1 MORE_CRITERIA_MET: a is better on NARRATIVE_COHESION, b on EMOTIONAL_RESONANCE (no dominance); a has 9 criteria MEETS, b only 8
  const r1 = round([{ EMOTIONAL_RESONANCE: 'PARTIAL' }, { NARRATIVE_COHESION: 'PARTIAL', GENERIC_RISK: 'PARTIAL' }]);
  assert.deepEqual([r1.outcome, r1.concept_id, r1.tie_break.decided_by[0].rule], [SELECTION.SELECT, ID(1), 'MORE_CRITERIA_MET']);
  // 2 FEWER_FAILURES (the REFINE group): 8 MEETS each, incomparable, a has one FAILS
  const r2 = round([{ CONCEPT_STRENGTH: 'PARTIAL', EMOTIONAL_RESONANCE: 'FAILS' }, { CONCEPT_STRENGTH: 'PARTIAL', NARRATIVE_COHESION: 'PARTIAL' }]);
  assert.deepEqual([r2.outcome, r2.concept_id, r2.tie_break.decided_by[0].rule], [SELECTION.REFINE_CONCEPT, ID(2), 'FEWER_FAILURES']);
  // 3 PRIORITY_CRITERIA: same counts, FEASIBILITY (the real product can carry the image) is the first priority criterion
  const r3 = round([{ FEASIBILITY: 'PARTIAL' }, { EMOTIONAL_RESONANCE: 'PARTIAL' }]);
  assert.deepEqual([r3.concept_id, r3.tie_break.decided_by[0].rule], [ID(2), 'PRIORITY_CRITERIA']);
  assert.match(r3.tie_break.decided_by[0].detail, /^FEASIBILITY is judged better/);
  // 4 STABLE_ORDER: word for word equal evaluations -> the smaller id, whatever the order of the round
  const asc = round([{}, {}], [ID(1), ID(2)]); const desc = round([{}, {}], [ID(2), ID(1)]);
  assert.equal(asc.concept_id, ID(1)); assert.equal(desc.concept_id, ID(1)); assert.equal(asc.tie_break.decided_by[0].rule, 'STABLE_ORDER');
});

test('the tie-break only ever orders ELIGIBLE concepts: SELECT before REFINE, never a REJECT, never across groups', () => {
  const good = {}; const refine = { CONCEPT_STRENGTH: 'PARTIAL' }; const reject = { GENERIC_RISK: 'FAILS' };
  const mixed = round([refine, good, good, reject]);
  assert.equal(mixed.outcome, SELECTION.SELECT); assert.deepEqual([...mixed.order].sort(), [ID(2), ID(3)]);
  const onlyRefine = round([refine, { ...refine, EMOTIONAL_RESONANCE: 'PARTIAL' }, { ...refine, NARRATIVE_COHESION: 'PARTIAL' }, reject]);
  assert.equal(onlyRefine.outcome, SELECTION.REFINE_CONCEPT); assert.ok(!onlyRefine.order.includes(ID(4)));
  const none = round([reject, { DISTINCTIVENESS: 'FAILS' }, { FEASIBILITY: 'FAILS' }]);
  assert.equal(none.outcome, SELECTION.REJECT_CONCEPT); assert.equal(none.concept_id, null); assert.deepEqual(none.order, []);
});

test('property: for 4000 random rounds the winner is eligible, the order holds only the best group, the result does not depend on the order of the round, and NO_CLEAR_WINNER never occurs', () => {
  let seed = 7; const rnd = () => { seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0; return seed / 2 ** 32; };
  const WORDS = ['MEETS', 'PARTIAL', 'FAILS', 'NOT_ASSESSED'];
  let ties = 0; let decided = 0;
  for (let i = 0; i < 4000; i += 1) {
    const overs = [0, 1, 2].map(() => Object.fromEntries(CRITERIA.map((c) => [c, WORDS[Math.floor(rnd() ** 2.2 * 4)]])));
    const ids = [ID(1), ID(2), ID(3)];
    const a = round(overs, ids);
    assert.notEqual(a.outcome, SELECTION.NO_CLEAR_WINNER);
    const perm = [2, 0, 1]; const b = round(perm.map((k) => overs[k]), perm.map((k) => ids[k]));
    assert.deepEqual([a.outcome, a.concept_id, a.order], [b.outcome, b.concept_id, b.order], 'independent of the order of the round');
    const decisions = a.decisions.map((d) => d.decision);
    const decisionOf = (id) => decideConcept(evalOf(id, overs[ids.indexOf(id)]));
    if (decisions.includes('SELECT')) { assert.equal(a.outcome, SELECTION.SELECT); a.order.forEach((id) => assert.equal(decisionOf(id), 'SELECT')); assert.equal(a.order.length, decisions.filter((d) => d === 'SELECT').length); } else if (decisions.includes('REFINE_CONCEPT')) { assert.equal(a.outcome, SELECTION.REFINE_CONCEPT); a.order.forEach((id) => assert.equal(decisionOf(id), 'REFINE_CONCEPT')); } else { assert.equal(a.outcome, SELECTION.REJECT_CONCEPT); assert.equal(a.concept_id, null); }
    if (a.concept_id) { decided += 1; assert.equal(a.order[0], a.concept_id); }
    if (a.tie_break) ties += 1;
  }
  assert.ok(decided > 1000 && ties > 50, `the random rounds exercised decisions (${decided}) and ties (${ties})`);
});

test('a concept that dominates the others stays the winner whatever the tie-break rules would say', () => {
  // a is as good as b everywhere and better on NARRATIVE_COHESION (PARTIAL against NOT_ASSESSED), but has one FAILS where b has NOT_ASSESSED: rules 1-3 alone would prefer b, dominance (decided first) keeps a
  const a = { EMOTIONAL_RESONANCE: 'FAILS', NARRATIVE_COHESION: 'PARTIAL', CONCEPT_STRENGTH: 'PARTIAL' };
  const b = { EMOTIONAL_RESONANCE: 'NOT_ASSESSED', NARRATIVE_COHESION: 'NOT_ASSESSED', CONCEPT_STRENGTH: 'PARTIAL' };
  const r = round([a, b]);
  assert.equal(r.concept_id, ID(1)); assert.equal(r.tie_break, null); assert.deepEqual(r.reasons, ['THE_BEST_CONCEPT_IS_PROMISING_BUT_NOT_YET_STRONG_ENOUGH']);
});

test('the priority list covers every criterion once; the explanation never mentions a score or a rank', () => {
  assert.deepEqual([...TIE_PRIORITY].sort(), [...CRITERIA].sort());
  const r = round([{ FEASIBILITY: 'PARTIAL' }, { RELEVANCE_TO_BRIEF: 'PARTIAL' }]);
  assert.doesNotMatch(JSON.stringify(r), /score|rank|rating|winner_score/i);
  const o = orderEligible([ID(1), ID(2)], new Map([[ID(1), evalOf(ID(1))], [ID(2), evalOf(ID(2))]]));
  assert.deepEqual(o.order, [ID(1), ID(2)]); assert.equal(o.steps[0].rule, 'STABLE_ORDER');
});
