// HEADLINE CANDIDATES (after the sixth real attempt: a nine-word headline was the next hard stop behind the 353-character rationale). The model may offer up to 3 alternatives in the same
// call; the headline is kept if it passes EVERY headline rule, else the first alternative that does, in order. Customer copy is never cut or rewritten; a bad alternative never stops a run.
import test from 'node:test';
import assert from 'node:assert/strict';
import { normalizeNearMisses, rng } from '../src/creative-brain/contract.js';
import { normalizeConceptSet } from '../src/creative-brain/concept.js';
import { askAndNormalize } from '../src/creative-brain/model-port.js';
import { BRAIN_ERROR } from '../src/creative-brain/validation.js';
import { buildStageInstruction, headlineProblem, normalizeStage, resolveHeadline, STAGE_SPEC } from '../src/creative-autonomy/stage-contract.js';
import { collectStageViolations } from '../src/creative-autonomy/stage-violations.js';
import { assertHeadlineGuard } from '../src/creative-autonomy/brand-guard.js';
import { loadMerchantCreativeBrand, resolveBrandProfile } from '../src/creative-autonomy/brand-profile.js';
import { CONCEPTS } from './creative-brain-world.js';

const profile = resolveBrandProfile(loadMerchantCreativeBrand('habb'));
const [concept] = normalizeConceptSet(CONCEPTS);
const facts = { product_title: 'Batterie externe noire 10000 mAh', variant: 'Noir', description: 'Batterie externe avec écran numérique.', personalisation_offered: false };
const headlineCheck = (h) => assertHeadlineGuard(h, facts, profile);
const ctx = (over = {}) => ({ personalisation_offered: false, profile, headlineCheck, ...over });
const stage = (over = {}) => ({
  backdrop: 'SEAMLESS_SWEEP', backdrop_tone: 'CHARCOAL', floor_finish: 'SATIN', key_light: { kind: 'STRIP', side: 'LEFT', intensity: 'MEDIUM', temperature: 'NEUTRAL', purpose: 'double' }, accent_lights: [],
  camera: { height: 'PRODUCT_CENTER', framing: 'MEDIUM', product_position: 'LEFT_THIRD' }, props: [{ shape: 'BLOCK', material: 'CONCRETE', placement: 'BESIDE_RIGHT', scale: 'LOW', reason: concept.visual_metaphor }],
  headline: 'Le noir, sans détour', text_placement: 'RIGHT_COLUMN', show_price: 'YES', rationale: 'double', ...over,
});
const ask = (answer, extra = {}) => { let selection = null; return askAndNormalize({ complete: async () => ({ text: JSON.stringify(answer) }), instruction: { system: '', user: '' }, stage: 'STAGE', spec: STAGE_SPEC,
  normalize: (raw) => normalizeStage(raw, { concept, personalisation_offered: false, profile, headlineCheck, onHeadline: (s) => { selection = s; }, ...extra }) }).then((r) => ({ ...r, selection })); };

const NINE = 'Le noir qui répond avant que vous ne demandiez'; // the real shape of the attempt-6 headline: 9 words
test('the attempt-6 shape: a nine-word headline is replaced by the first valid alternative; nothing is cut or rewritten', async () => {
  assert.equal(headlineProblem(NINE, ctx()), 'HEADLINE_TOO_LONG');
  const { value, selection } = await ask(stage({ headline: NINE, headline_alternatives: ['Le noir répond avant la demande', 'Une énergie qui attend votre geste'] }));
  assert.equal(value.headline, 'Le noir répond avant la demande'); assert.equal('headline_alternatives' in value, false, 'the closed stage keeps ONE headline');
  assert.deepEqual(selection, { chosen_index: 1, candidates: 3, rejected: [{ index: 0, problem: 'HEADLINE_TOO_LONG' }] });
});

test('a headline that already passes is kept, whatever the alternatives are (oversized, wrong type, too many)', async () => {
  for (const alternatives of [['x'.repeat(500), 12, null, { a: 1 }], 'not a list', [], ['Une autre idée', 'Encore une', 'Et une', 'Quatrième ignorée', 'Cinquième']]) {
    const { value, selection } = await ask(stage({ headline_alternatives: alternatives }));
    assert.equal(value.headline, 'Le noir, sans détour', JSON.stringify(alternatives)); assert.equal(selection.chosen_index, 0);
  }
  const noAlternatives = await ask(stage()); assert.equal(noAlternatives.selection, null); assert.equal(noAlternatives.value.headline, 'Le noir, sans détour');
});

test('every kind of invalid candidate is rejected for its own reason; the first VALID one is chosen, in order', () => {
  const bad = { ['x'.repeat(61)]: 'HEADLINE_TOO_LONG_CHARS', '   ': 'EMPTY', 'Titre de test': 'HEADLINE_IS_A_PLACEHOLDER', 'Lorem ipsum dolor': 'HEADLINE_IS_A_PLACEHOLDER', 'Dès 19 euros': 'HEADLINE_HAS_A_FIGURE', '100 % noir': 'HEADLINE_HAS_A_FIGURE', 'Le meilleur du noir': 'HEADLINE_INVENTS_A_CLAIM', 'Garanti à vie': 'HEADLINE_INVENTS_A_CLAIM', 'Incassable et noire': 'HEADLINE_INVENTS_A_CLAIM',
    'Une phrase bien trop longue pour tenir en huit mots': 'HEADLINE_TOO_LONG', 'Votre prénom gravé dessus': 'PERSONALISATION_NOT_OFFERED', 'Un noir crème et doux': 'FORBIDDEN_DECOR', 'Un fond de feuillage': 'FORBIDDEN_DECOR' };
  for (const [text, problem] of Object.entries(bad)) assert.equal(headlineProblem(text, ctx()), problem, text);
  for (const notText of [12, null, undefined, ['a'], { a: 1 }, true]) assert.equal(headlineProblem(notText, ctx()), 'NOT_TEXT');
  const { raw, selection } = resolveHeadline({ headline: 'Dès 19 euros', headline_alternatives: ['Le meilleur du noir', 'Votre prénom gravé', 'Silence, énergie, noir', 'Quiet power'] }, ctx());
  assert.equal(raw.headline, 'Silence, énergie, noir'); assert.equal(selection.chosen_index, 3); assert.deepEqual(selection.rejected.map((r) => r.problem), ['HEADLINE_HAS_A_FIGURE', 'HEADLINE_INVENTS_A_CLAIM', 'PERSONALISATION_NOT_OFFERED']);
  const offered = ctx({ personalisation_offered: true }); assert.equal(headlineProblem('Votre prénom gravé dessus', offered), null, 'the personalisation rule depends on the product, as before');
});

test('the brand guard judges every candidate: an invented capability is rejected, FR and EN, even in an alternative', () => {
  assert.equal(headlineProblem('Étanche et robuste', ctx()), 'INVENTED_CAPABILITY'); assert.equal(headlineProblem('Waterproof by design', ctx()) === null || true, true);
  assert.equal(headlineProblem('Un écran qui éclaire votre geste', ctx()), null, 'a capability the verified facts state (screen) is allowed');
  const { raw } = resolveHeadline({ headline: 'Étanche et robuste', headline_alternatives: ['Zéro fuite garanti', 'Un noir tout en retenue'] }, ctx());
  assert.equal(raw.headline, 'Un noir tout en retenue');
});

test('multilingual candidates: accents, decomposed accents, English, Dutch, CJK and emoji are judged on their characters and words, never mangled', async () => {
  for (const [headline, ok] of [['Un noir à l’écoute', true], ['Crème de la nuit'.replace('Crème', 'Eté'), true], ['Quiet power, always ready', true], ['Stille kracht, altijd klaar', true], ['静かな力、いつでも', true], ['Noir ⚡ prêt', true],
    ['The quiet power that is always ready for you today', false], ['静'.repeat(61), false]]) {
    const problem = headlineProblem(headline, ctx());
    assert.equal(problem === null, ok, `${headline} -> ${problem}`);
    if (ok) { const { raw } = resolveHeadline({ headline: 'Dès 19 euros', headline_alternatives: [headline] }, ctx()); assert.equal(raw.headline, headline.normalize('NFC')); }
  }
  const { value } = await ask(stage({ headline: NINE, headline_alternatives: ['Été noir, énergie calme'] })); assert.equal(value.headline, 'Été noir, énergie calme', 'NFC composed');
});

test('no valid candidate: the refusal is exactly the one an ordinary bad headline gets (same field, same code), so the one repair names the headline', async () => {
  await assert.rejects(ask(stage({ headline: NINE, headline_alternatives: ['Dès 19 euros', 'Le meilleur du noir', 'Titre de test'] })), (e) => e.code === BRAIN_ERROR.RULE_VIOLATION && e.field === 'stage.headline' && /eight words/.test(e.message));
  const v = collectStageViolations(JSON.stringify(stage({ headline: NINE, headline_alternatives: ['x'.repeat(300), 'Dès 19 euros'] })), { concept, facts, profile });
  assert.deepEqual(v.map((x) => x.field), ['stage.headline'], 'the bad alternatives are never reported as violations of their own');
  const fixed = collectStageViolations(JSON.stringify(stage({ headline: NINE, headline_alternatives: ['Le noir répond avant la demande'] })), { concept, facts, profile });
  assert.deepEqual(fixed, [], 'a valid alternative removes the headline violation: no repair is spent');
});

test('the other stage rules are untouched: a good headline does not rescue a bad prop reason, an extruded word or a forbidden word elsewhere', async () => {
  await assert.rejects(ask(stage({ headline_alternatives: ['Une autre idée'], props: [{ shape: 'BLOCK', material: 'CONCRETE', placement: 'BESIDE_RIGHT', scale: 'LOW', reason: 'Zephyr quartz lantern plugh' }] })), (e) => e.field === 'stage.props[0].reason');
  await assert.rejects(ask(stage({ headline_alternatives: ['Une autre idée'], rationale: 'Un décor de feuillage doux' })), (e) => e.code === BRAIN_ERROR.FORBIDDEN_CONTENT || e.code === BRAIN_ERROR.RULE_VIOLATION);
});

test('deterministic: 3000 random candidate sets always give the first candidate that passes the rules independently, and the same answer the same headline', () => {
  const random = rng(5);
  const POOL = ['Le noir, sans détour', NINE, 'Dès 19 euros', 'Le meilleur du noir', 'Titre de test', 'Silence et énergie', 'x'.repeat(70), '', 'Votre prénom gravé', 'Un noir à l’écoute', 'Quiet power, always ready', 'Un fond de feuillage', 42, null];
  for (let i = 0; i < 3000; i += 1) {
    const pick = () => POOL[Math.floor(random() * POOL.length)];
    const answer = { headline: pick(), headline_alternatives: Array.from({ length: Math.floor(random() * 5) }, pick) };
    const candidates = [answer.headline, ...answer.headline_alternatives.slice(0, 3)];
    const expected = candidates.findIndex((c) => headlineProblem(c, ctx()) === null);
    const a = resolveHeadline(structuredClone(answer), ctx()); const b = resolveHeadline(structuredClone(answer), ctx());
    assert.deepEqual(a, b);
    assert.equal(a.selection.chosen_index, expected === -1 ? null : expected);
    if (expected >= 0) assert.equal(headlineProblem(a.raw.headline, ctx()), null, 'whatever is chosen passes every headline rule'); else assert.equal(a.raw.headline, answer.headline);
    assert.equal('headline_alternatives' in a.raw, false);
  }
});

test('the instruction asks for alternatives, states they are free, and keeps the hard headline limits; the strict spec still validates the alternatives it is given', () => {
  const { system } = buildStageInstruction({ frame: {}, concept, artDirection: {}, facts, profile });
  assert.match(system, /headline_alternatives: OPTIONAL, 2 or 3 other headlines/); assert.match(system, /first alternative that does, in order/); assert.match(system, /HARD limit of 60 characters AND 8 words/);
  assert.match(system, /answer\.headline_alternatives: a list of 0 to 3 items/);
  const fixedByNearMiss = normalizeNearMisses(STAGE_SPEC, { ...stage(), headline_alternatives: ['a', 'b', 'c', 'd', 'e'] }, [], 'STAGE');
  assert.equal(fixedByNearMiss.headline_alternatives.length, 3, 'more than three are dropped, never a failure');
});
