// AVOIDABLE TEXT-FORMAT STOPS (after the sixth real attempt, trial-76d4ba7f9cd903c9, stopped on a 353-character `stage.rationale`).
// A model cannot count characters. Descriptive prose that is too long is cut back deterministically and locally (journaled); customer copy keeps its hard limit; purely syntactic JSON slips are read
// locally; the strict validators are untouched. Offline, no provider, no cost.
import test from 'node:test';
import assert from 'node:assert/strict';
import { fitText, generateValid, normalizeNearMisses, renderContract, REPAIR_KIND, rng, validateSpec } from '../src/creative-brain/contract.js';
import { askAndNormalize, needsJsonSyntaxRepair, parseJsonObject, sanitizeJsonSyntax } from '../src/creative-brain/model-port.js';
import { BRAIN_ERROR } from '../src/creative-brain/validation.js';
import { FRAME_SPEC } from '../src/creative-brain/problem-frame.js';
import { conceptsAnswerSpec, normalizeConceptSet } from '../src/creative-brain/concept.js';
import { conceptAnchorWords } from '../src/creative-brain/art-direction.js';
import { CONCEPTS } from './creative-brain-world.js';
import { evaluationsAnswerSpec } from '../src/creative-brain/concept-selection.js';
import { ART_SPEC } from '../src/creative-brain/art-direction.js';
import { buildStageInstruction, normalizeStage, STAGE_SPEC } from '../src/creative-autonomy/stage-contract.js';
import { collectStageViolations } from '../src/creative-autonomy/stage-violations.js';
import { loadMerchantCreativeBrand, resolveBrandProfile } from '../src/creative-autonomy/brand-profile.js';


// ---------------------------------------------------------------- fitText
test('fitText: whole sentence first, then whole clause, then whole word; never longer than the limit, never reworded', () => {
  const s = 'La lumière révèle la matière. Le fond reste calme et profond, sans bruit inutile autour du produit présenté ici.';
  const a = fitText(s, { max: 50 });
  assert.deepEqual([a.rule, a.text], ['SENTENCE', 'La lumière révèle la matière.']);
  const c = fitText('Une scène sobre et précise qui laisse parler la matière, puis ancre doucement le produit dans le décor choisi', { max: 70 });
  assert.equal(c.rule, 'CLAUSE'); assert.equal(c.text, 'Une scène sobre et précise qui laisse parler la matière.');
  const w = fitText('Une scène sobre et précise qui laisse parler la matière puis ancre doucement le produit dans le décor', { max: 60 });
  assert.equal(w.rule, 'WORD'); assert.ok(w.text.length <= 60 && !/ (et|de|le|la|puis|qui)\.?$/.test(w.text), w.text);
  assert.equal(fitText('court', { max: 60 }).rule, null);
});

test('fitText: multilingual and unusual text (accents, decomposed accents, emoji, CJK, long unbroken words)', () => {
  const decomposed = `café ${'é'.repeat(5)} ${'mot '.repeat(30)}`;
  const d = fitText(decomposed, { max: 40 }); assert.ok(d.text.length <= 40 && d.text === d.text.normalize('NFC'));
  const emoji = fitText(`${'😀'.repeat(45)} fin`, { max: 40, min: 1 });
  assert.ok(emoji === null || (emoji.text.length <= 40 && !/[\uD800-\uDBFF]$/.test(emoji.text)), 'never between the halves of a surrogate pair');
  const cjk = fitText('静かな港の朝の光がテーブルの上の製品を優しく照らしている'.repeat(5), { max: 50 });
  assert.equal(cjk.rule, 'CHARACTERS'); assert.ok(cjk.text.length <= 50);
  assert.equal(fitText('x'.repeat(500), { max: 100 }), null, 'no clean cut: the validator keeps the refusal');
  assert.equal(fitText('Une phrase assez longue pour dépasser. Fin.', { min: 80, max: 30 }), null, 'a cut that would fall below the minimum is not made');
  assert.ok(fitText('Zażółć gęślą jaźń — język polski się też liczy dla tego modèle, ça compte beaucoup'.repeat(3), { max: 70 }).text.length <= 70);
});

test('fitText property: 3000 random texts: within the limit, a prefix of the original (up to a closing dot), idempotent, deterministic', () => {
  const random = rng(11); const W = ['lumière', 'quiet', 'harbour', 'matière', 'et', 'de', 'the', 'ombre', 'copper', 'tide'];
  for (let i = 0; i < 3000; i += 1) {
    const n = 5 + Math.floor(random() * 90); const parts = [];
    for (let k = 0; k < n; k += 1) { parts.push(W[Math.floor(random() * W.length)] + (random() < 0.12 ? ',' : random() < 0.08 ? '.' : '')); }
    const original = parts.join(' '); const max = 30 + Math.floor(random() * 200);
    const r = fitText(original, { max });
    if (r === null) continue;
    assert.ok(r.text.length <= max, `${r.text.length} > ${max}`);
    const stem = r.text.replace(/\.$/, '');
    assert.ok(original.replace(/ {2,}/g, ' ').startsWith(stem) || original.startsWith(stem.replace(/[\s,;:]+$/, '')), 'only a cut, nothing reworded');
    assert.equal(fitText(r.text, { max }).rule, null, 'idempotent');
    assert.deepEqual(fitText(original, { max }), r);
  }
});

// ---------------------------------------------------------------- the near-miss layer
test('only DESCRIPTIVE prose is fitted: the headline (customer copy) and the strict validators keep their hard limit', () => {
  const stage = generateValid(STAGE_SPEC, rng(3));
  const long = 'Une phrase qui explique le choix du set sans rien promettre. '.repeat(8);
  const repairs = [];
  const fixed = normalizeNearMisses(STAGE_SPEC, { ...stage, rationale: long, headline: 'x'.repeat(61) }, repairs, 'stage');
  assert.ok(fixed.rationale.length <= 300);
  const r = repairs.find((x) => x.kind === REPAIR_KIND.LENGTH_FIT);
  assert.equal(r.path, 'stage.rationale'); assert.match(r.from, /^\d+ characters$/); assert.match(r.to, /cut at the last whole/);
  assert.equal(fixed.headline.length, 61, 'the headline is untouched');
  assert.throws(() => validateSpec(STAGE_SPEC, fixed, 'stage'), (e) => e.code === BRAIN_ERROR.TEXT_INVALID && e.field === 'stage.headline');
  assert.throws(() => validateSpec(STAGE_SPEC, { ...stage, rationale: long }, 'stage'), (e) => e.code === BRAIN_ERROR.TEXT_INVALID && e.field === 'stage.rationale', 'the strict validator itself is unchanged');
});

const FILLER = 'Quiet harbour light settles on the weathered linen surface. ';
function inflate(spec, value) {
  switch (spec.kind) {
    case 'text': return spec.fit ? FILLER.repeat(Math.ceil((spec.max * 2.4) / FILLER.length)).trim() : value;
    case 'list': { const items = value.map((v) => inflate(spec.item, v)); if (spec.fit) while (items.length < spec.max + 2) items.push(inflate(spec.item, value[0] ?? generateValid(spec.item, rng(5)))); return items; }
    case 'object': return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, inflate(spec.fields[k], v)]));
    case 'map': return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, inflate(spec.value, v)]));
    default: return value;
  }
}
const SPECS = { FRAME: FRAME_SPEC, IDEATE: conceptsAnswerSpec({ min: 3, max: 3 }), SELECT: evaluationsAnswerSpec(3), ART_DIRECT: ART_SPEC, STAGE: STAGE_SPEC };
for (const [stage, spec] of Object.entries(SPECS)) {
  test(`oversized prose in ${stage}: for 200 random valid answers inflated to 2.4x every descriptive limit, the contract no longer stops (and the cuts are journaled)`, () => {
    const random = rng(stage.length * 7);
    let journaled = 0;
    for (let i = 0; i < 200; i += 1) {
      const valid = generateValid(spec, random);
      const big = inflate(spec, valid);
      const repairs = [];
      const out = normalizeNearMisses(spec, big, repairs, stage);
      assert.doesNotThrow(() => validateSpec(spec, out, stage), `${stage} #${i}`);
      journaled += repairs.filter((r) => r.kind === REPAIR_KIND.LENGTH_FIT || r.kind === REPAIR_KIND.LIST_FIT).length;
    }
    assert.ok(journaled > 200, `the fit was exercised and journaled (${journaled})`);
  });
}

// ---------------------------------------------------------------- malformed JSON
test('purely syntactic JSON slips are read locally (journaled); anything else stays malformed', async () => {
  const body = '{"a": "premier\nsecond",\n "b": ["x", "y",],}';
  assert.equal(needsJsonSyntaxRepair(body), true);
  assert.deepEqual(parseJsonObject(body), { a: 'premier\nsecond', b: ['x', 'y'] });
  assert.equal(needsJsonSyntaxRepair('{"a": "ok"}'), false);
  assert.equal(sanitizeJsonSyntax('{"a": "x, ]"}'), '{"a": "x, ]"}', 'a comma inside a string is never touched');
  assert.deepEqual(parseJsonObject('```json\n{"a": "b",}\n```'), { a: 'b' });
  for (const bad of ['{"a": "b"', '{"a": b}', 'no json at all', '{"a": "b" "c": "d"}']) assert.throws(() => parseJsonObject(bad), (e) => e.code === BRAIN_ERROR.MALFORMED, bad);
  const spec = STAGE_SPEC; const valid = generateValid(spec, rng(9));
  const text = JSON.stringify(valid, null, 1).replace('\n}', ',\n}'); // a trailing comma at the very end
  const { meta } = await askAndNormalize({ complete: async () => ({ text }), instruction: { system: '', user: '' }, stage: 'STAGE', spec, normalize: (raw) => raw });
  assert.ok(meta.repairs.some((r) => r.kind === REPAIR_KIND.JSON_SYNTAX));
});

// ---------------------------------------------------------------- the SHAPE of the real answers of attempt 6 (the real texts stay private; this is a labelled synthetic of the same defects)
// Attempt 6 STAGE answer: a 353-character rationale; a nine-word headline; a prop reason written in another language than the concept; an empty "word" on a prop that is not a word.
const profile = resolveBrandProfile(loadMerchantCreativeBrand('habb'));
const [concept] = normalizeConceptSet(CONCEPTS);
const RATIONALE_353 = 'Ce set incarne le concept : la batterie n’est pas exposée mais activée par un geste réactif ; la lumière directionnelle met en valeur l’écran comme signal visuel de fonctionnement, tandis que le fond texturé et les ombres douces ancrent l’action dans une réalité urbaine crédible, sans décor superflu ni élément interdit par la marque, pour un résultat sobre et lisible.';
const shapeOfAttempt6 = (over = {}) => ({
  backdrop: 'WALL_AND_FLOOR', backdrop_tone: 'CHARCOAL', floor_finish: 'MATTE',
  key_light: { kind: 'SOFTBOX', side: 'TOP', intensity: 'MEDIUM', temperature: 'NEUTRAL', purpose: 'Simulates high-angle daylight to ground the object in real space while preserving the texture of the matte surface' }, accent_lights: [],
  camera: { height: 'PRODUCT_CENTER', framing: 'MEDIUM', product_position: 'CENTER' },
  props: [{ shape: 'PLINTH', material: 'MATTE_BLACK', placement: 'BENEATH', scale: 'LOW', word: '', reason: 'Ancre visuellement la pièce sans imiter un support' }],
  headline: 'Le noir qui répond avant que vous ne demandiez', text_placement: 'TOP_RIGHT', show_price: 'YES', rationale: RATIONALE_353,
  wanted_but_not_available: ['Un vrai mouvement capturé en rafale', 'Une surface de pavé authentique', 'Un éclairage naturel réel venant d’une fenêtre'], ...over,
});
const ask = (answer) => askAndNormalize({ complete: async () => ({ text: JSON.stringify(answer) }), instruction: { system: '', user: '' }, stage: 'STAGE', spec: STAGE_SPEC, normalize: (raw) => normalizeStage(raw, { concept, personalisation_offered: false, profile }) });
const facts = { personalisation_offered: false };

test('attempt 6 shape: the 353-character rationale and the empty word no longer stop the stage; the REMAINING violations are named all together', async () => {
  assert.equal(RATIONALE_353.length >= 301 && RATIONALE_353.length <= 400, true);
  await assert.rejects(ask(shapeOfAttempt6()), (e) => e.field === 'stage.headline' && e.code === BRAIN_ERROR.RULE_VIOLATION, 'no longer the rationale: the next blocker, the nine-word headline');
  const v = collectStageViolations(JSON.stringify(shapeOfAttempt6()), { concept, facts, profile });
  assert.deepEqual(v.map((x) => x.field), ['stage.headline', 'stage.props[0].reason']);
  assert.deepEqual(v.map((x) => x.issues[0].rule), ['HEADLINE_TOO_LONG', 'PROP_WITHOUT_REASON']);
});

test('attempt 6 shape: with the headline and the reason fixed it passes the complete stage contract, the rationale cut at a whole clause and journaled', async () => {
  const anchor = conceptAnchorWords(concept)[0];
  const fixed = shapeOfAttempt6({ headline: 'Le noir qui répond avant la demande', props: [{ ...shapeOfAttempt6().props[0], reason: `Ancre la pièce autour de ${anchor}` }] });
  const { value, meta } = await ask(fixed);
  assert.ok(value.rationale.length <= 300 && RATIONALE_353.startsWith(value.rationale.replace(/.$/, '').replace(/[s,;:]+$/, '')), value.rationale);
  assert.ok(meta.repairs.some((r) => r.kind === REPAIR_KIND.LENGTH_FIT && r.path === 'STAGE.rationale'));
  assert.equal(value.wanted_but_not_available.length, 3);
  assert.deepEqual(collectStageViolations(JSON.stringify(fixed), { concept, facts, profile }), []);
});

test('multilingual and malformed STAGE answers: accents, decomposed accents, CJK prose, fenced JSON, a trailing comma and a raw line break are read; a real violation is still refused', async () => {
  const anchor = conceptAnchorWords(concept)[0];
  const ok = shapeOfAttempt6({ headline: 'Le noir en pleine lumière', props: [{ ...shapeOfAttempt6().props[0], reason: `Ancre autour de ${anchor}` }] });
  for (const rationale of ['静かな港の朝の光がテーブルの上の製品を優しく照らしている。'.repeat(12), `café ${'é'.repeat(40)} ${'lumière douce, '.repeat(30)}fin`, `${'Une phrase simple sur la lumière. '.repeat(15)}`]) {
    const { value } = await ask({ ...ok, rationale });
    assert.ok(value.rationale.length <= 300 && value.rationale === value.rationale.normalize('NFC'));
  }
  const pretty = JSON.stringify({ ...ok, rationale: 'ligne un|ligne deux' }, null, 1);
  const NL = String.fromCharCode(10);
  const sloppy = pretty.replace('ligne un|ligne deux', `ligne un${NL}ligne deux`).replace(new RegExp(`${NL}}$`), `,${NL}}`); // a raw line break inside a text and a trailing comma
  const text = ['```json', sloppy, '```'].join(NL);
  const { meta } = await askAndNormalize({ complete: async () => ({ text }), instruction: { system: '', user: '' }, stage: 'STAGE', spec: STAGE_SPEC, normalize: (r) => normalizeStage(r, { concept, personalisation_offered: false, profile }) });
  assert.ok(meta.repairs.some((r) => r.kind === REPAIR_KIND.JSON_SYNTAX));
  // a figure in the headline, a forbidden word and a personalisation promise are NOT shortened away: they are still refused
  await assert.rejects(ask({ ...ok, headline: 'Dès 19 euros' }), (e) => e.code === BRAIN_ERROR.RULE_VIOLATION);
  await assert.rejects(ask({ ...ok, rationale: 'Un décor avec du feuillage doux. '.repeat(3) }), (e) => e.code === BRAIN_ERROR.FORBIDDEN_CONTENT || e.code === BRAIN_ERROR.RULE_VIOLATION);
});

// ---------------------------------------------------------------- the prompts state the exact limits
test('the instructions state every limit BEFORE generation: hard limits are named hard, soft ones say what happens, the concept language and its words are given', () => {
  const lines = renderContract(STAGE_SPEC, 'answer').join('\n');
  assert.match(lines, /answer\.headline: ONE line of plain text, at most 60 characters \(spaces included; a HARD limit/);
  assert.match(lines, /answer\.rationale: ONE line of plain text, at most 300 characters \(spaces included; aim for about 240: a longer text is cut back/);
  assert.match(lines, /answer\.wanted_but_not_available: a list of 0 to 5 items \(put the most important first/);
  const instruction = buildStageInstruction({ frame: {}, concept, artDirection: {}, facts: {}, profile }).system;
  assert.match(instruction, /HARD limit of 60 characters AND 8 words/);
  assert.match(instruction, /SAME language as the concept/);
  assert.doesNotMatch(instruction, /the contract refuses more than 300/);
  const art = renderContract(ART_SPEC, 'answer').join('\n');
  assert.match(art, /answer\.permitted_secondary_elements\[\]: ONE line of plain text, at most 140 characters \(spaces included; a HARD limit/);
});
