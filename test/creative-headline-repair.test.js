// HEADLINE REPAIR: a dedicated, tiny call used ONLY when the model's headline and its alternatives all break the hard rules (60 characters, 8 words, no figure, no claim, ...).
// Born from the real trials: the model broke the headline limits in 3 of 3 first STAGE answers (65 characters / 10 words with alternatives of 61, 63 and 70 characters), and a repair of the
// whole STAGE returned the SAME headline. This call tells the model what Nordla MEASURED, asks for short candidates and Nordla picks the first one that passes EVERY headline rule.
// Customer copy is never cut or rewritten by Nordla: it only chooses among what the model wrote.
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildHeadlineInstruction, HEADLINE_REPAIR, headlineProblem, measureHeadline, parseHeadlineCandidates, pickHeadline } from '../src/creative-autonomy/stage-contract.js';
import { worstCaseCallEur, connectProviders, BUDGET_PRECHECK_REFUSED } from '../src/creative-autonomy/providers.js';
import { brainOutputCap, BRAIN_PORT_LIMITS } from '../src/marketing-creative/alibaba/qwen-brain-port.js';
import { SpendGuard } from '../src/marketing-creative/alibaba/budget.js';
import { normalizeConceptSet } from '../src/creative-brain/concept.js';
import { assertHeadlineGuard } from '../src/creative-autonomy/brand-guard.js';
import { loadMerchantCreativeBrand, resolveBrandProfile } from '../src/creative-autonomy/brand-profile.js';
import { CONCEPTS } from './creative-brain-world.js';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const profile = resolveBrandProfile(loadMerchantCreativeBrand('habb'));
const [concept] = normalizeConceptSet(CONCEPTS);
const facts = { product_title: 'Batterie externe noire 10000 mAh', variant: 'Noir', description: 'Batterie externe avec écran numérique et cordon tour de cou.', personalisation_offered: false };
const ctx = { personalisation_offered: false, profile, headlineCheck: (h) => assertHeadlineGuard(h, facts, profile) };
// the REAL answer of trial-aba27932ce35e581 (2026-11-03), word for word: the headline and its three alternatives
const REAL = ['La batterie noire devient un prolongement du corps en déplacement', 'Compacte, noire, toujours prête — elle suit votre déplacement',
  'Le cordon tendu, l’écran allumé : une batterie qui devient vous', 'Pas de recherche, pas de stress — juste un geste actif et une recharge'];
const rejectedOf = (texts) => texts.map((t) => ({ text: t, ...measureHeadline(t), problem: headlineProblem(t, ctx) }));

test('the real answer of the 2026-11-03 trial: all four candidates are refused, each for a measurable reason', () => {
  assert.deepEqual(REAL.map((t) => [measureHeadline(t).characters, measureHeadline(t).words]), [[65, 10], [61, 9], [63, 11], [70, 14]]);
  assert.ok(REAL.every((t) => headlineProblem(t, ctx) !== null)); assert.equal(pickHeadline(REAL, ctx).headline, null);
});

test('the instruction: hard limits AND a shorter aim, the measured rejects, the headline rules, the merchant\'s forbidden words; small and priced as a small call', () => {
  const ins = buildHeadlineInstruction({ concept, facts, profile, rejected: rejectedOf(REAL) });
  assert.equal(ins.max_output_tokens, HEADLINE_REPAIR.max_output_tokens); assert.ok(ins.max_output_tokens <= 400);
  assert.match(ins.system, /8 words or 60 characters/); assert.match(ins.system, /6 words or fewer and 40 characters or fewer/);
  assert.match(ins.system, /"La batterie noire devient un prolongement du corps en déplacement": 65 characters, 10 words/);
  assert.match(ins.system, /"Pas de recherche, pas de stress — juste un geste actif et une recharge": 70 characters, 14 words/);
  assert.match(ins.system, /RULE HEADLINE_INVENTS_NO_CLAIM/); assert.match(ins.system, /RULE HEADLINE_IS_NOT_A_PLACEHOLDER/); assert.match(ins.system, /RULE NO_PERSONALISATION_PROMISE_UNLESS_OFFERED/);
  for (const w of profile.forbidden_decor.slice(0, 3)) assert.ok(ins.system.includes(w), `forbidden word ${w} is named`);
  assert.deepEqual(Object.keys(JSON.parse(ins.user)).sort(), ['concept', 'personalisation_offered', 'product']);
  const bytes = Buffer.byteLength(ins.system + ins.user, 'utf8'); assert.ok(bytes < 5000, `${bytes} bytes`);
  const worst = worstCaseCallEur({ texts: [ins.system, ins.user], maxOutputTokens: ins.max_output_tokens, usdToEur: 1 }).eur;
  const stageWorst = worstCaseCallEur({ texts: ['x'.repeat(27000)], maxOutputTokens: 4000, usdToEur: 1 }).eur;
  assert.ok(worst < 0.012 && worst * 5 < stageWorst, `worst case ${worst} EUR vs a stage call ${stageWorst} EUR`);
});

test('the examples shown to the model are themselves valid headlines, with their true counts', () => {
  const ins = buildHeadlineInstruction({ concept, facts, profile });
  const shown = [...ins.system.matchAll(/"([^"]+)" \((\d+) characters, (\d+) words\)/g)];
  assert.ok(shown.length >= 3);
  for (const [, text, chars, words] of shown) { assert.deepEqual(measureHeadline(text), { characters: Number(chars), words: Number(words) }); assert.equal(headlineProblem(text, ctx), null, text); }
});

test('parsing is lenient on syntax and strict on content: strings only, never more than 8, garbage gives nothing', () => {
  assert.deepEqual(parseHeadlineCandidates('{"headlines": ["Le noir, sans détour", "Une énergie qui vous suit"]}'), ['Le noir, sans détour', 'Une énergie qui vous suit']);
  assert.deepEqual(parseHeadlineCandidates('```json\n{"headlines": ["Un", "Deux",]}\n```'), ['Un', 'Deux']);
  assert.deepEqual(parseHeadlineCandidates('{"headlines": ["ok", 12, null, {"a": 1}, ["x"]]}'), ['ok']);
  assert.equal(parseHeadlineCandidates(JSON.stringify({ headlines: Array.from({ length: 20 }, (_, i) => `h${i}`) })).length, 8);
  for (const bad of ['', 'not json', '{"headlines": "one"}', '{}', '[]', 'null']) assert.deepEqual(parseHeadlineCandidates(bad), [], bad);
});

test('the choice is the FIRST candidate that passes every headline rule, in order; every rejected one is named with its measure; deterministic', () => {
  const candidates = ['Une phrase bien trop longue pour tenir dans la limite de huit mots', 'Dès 19 euros', 'Le meilleur du noir', 'Le noir   répond  présent', 'Silence, énergie, noir'];
  const a = pickHeadline(candidates, ctx); const b = pickHeadline(candidates, ctx);
  assert.deepEqual(a, b); assert.equal(a.headline, 'Le noir répond présent'); assert.equal(a.chosen_index, 3, 'whitespace is normalised, nothing else is touched');
  assert.deepEqual(a.rejected.map((r) => [r.index, r.problem]), [[0, 'HEADLINE_TOO_LONG_CHARS'], [1, 'HEADLINE_HAS_A_FIGURE'], [2, 'HEADLINE_INVENTS_A_CLAIM']]);
  assert.ok(a.rejected.every((r) => r.characters > 0 && r.words > 0));
  const none = pickHeadline(['Dès 19 euros', 'Titre de test', '', 42], ctx); assert.equal(none.headline, null); assert.equal(none.chosen_index, null); assert.equal(none.rejected.length, 4);
});

test('multilingual and unusual candidates are judged on their characters and words, never mangled', () => {
  for (const [t, ok] of [['Un noir à l’écoute', true], ['Quiet power, always ready', true], ['Stille kracht, altijd klaar', true], ['静かな力、いつでも', true], ['Noir ⚡ prêt', true], ['Écoute  l’énergie', true],
    ['The quiet power that is always ready for you today', false], ['静'.repeat(61), false]]) assert.equal(headlineProblem(t, ctx) === null, ok, t);
  assert.equal(pickHeadline(['Été noir'], ctx).headline, 'Été noir', 'decomposed accents are composed');
});

// ---- the output cap: a tiny call is SENT and PRICED as a tiny call, and a caller can only lower the cap
const ENV = { ALIBABA_MODEL_STUDIO_API_KEY: 'sk-test-hl-0000000000', ALIBABA_MODEL_STUDIO_WORKSPACE_ID: 'ws-test-hl', ALIBABA_QWEN_TEXT_MODEL: 'qwen3-vl-plus', NORDLA_ALIBABA_SCOPE: 'EU' };
const double = () => { const sent = []; return { sent, fetchImpl: async (url, init) => { const body = JSON.parse(init.body); sent.push(body);
  return new Response(JSON.stringify({ id: `r${sent.length}`, model: body.model, choices: [{ message: { content: '{"headlines": ["Le noir, sans détour"]}' } }], usage: { prompt_tokens: 900, completion_tokens: 40 } }), { status: 200, headers: { 'content-type': 'application/json' } }); } }; };

test('brainOutputCap only LOWERS the cap: invalid, tiny, missing or higher requests give the own cap of the port', () => {
  assert.equal(brainOutputCap(400), 400); assert.equal(brainOutputCap(50), 50);
  for (const bad of [undefined, null, 'x', 1.5, 49, 0, -5, 4000, 4001, 99999, NaN]) assert.equal(brainOutputCap(bad), BRAIN_PORT_LIMITS.max_output_tokens, String(bad));
});

test('through the real provider wrapper the requested cap is the one SENT (max_tokens) and an ordinary call keeps 4000', async () => {
  const { fetchImpl, sent } = double(); const budget = new SpendGuard({ maxSpendEur: 0.5, maxImages: 0, maxVideoSeconds: 0 });
  const { text } = connectProviders({ env: ENV, trialAuthorized: true, fetchImpl, budget, maxTextCalls: 10 });
  await text({ system: 'JSON only.', user: '{}', max_output_tokens: HEADLINE_REPAIR.max_output_tokens }); await text({ system: 'JSON only.', user: '{}' }); await text({ system: 'JSON only.', user: '{}', max_output_tokens: 90000 });
  assert.deepEqual(sent.map((b) => b.max_tokens), [400, 4000, 4000]);
});

test('and it is PRICED as a small call: a ceiling that cannot absorb a 4000-token call still accepts the 400-token one, and the refused call is not sent', async () => {
  const small = worstCaseCallEur({ texts: ['JSON only.', '{}'], maxOutputTokens: 400, usdToEur: 1 }).eur; const big = worstCaseCallEur({ texts: ['JSON only.', '{}'], maxOutputTokens: 4000, usdToEur: 1 }).eur;
  assert.ok(small < big / 4, `${small} vs ${big}`);
  const { fetchImpl, sent } = double(); const budget = new SpendGuard({ maxSpendEur: (small + big) / 2, maxImages: 0, maxVideoSeconds: 0 });
  const { text } = connectProviders({ env: ENV, trialAuthorized: true, fetchImpl, budget, maxTextCalls: 10 });
  await text({ system: 'JSON only.', user: '{}', max_output_tokens: 400 }); assert.equal(sent.length, 1);
  await assert.rejects(() => text({ system: 'JSON only.', user: '{}' }), (e) => e.code === BUDGET_PRECHECK_REFUSED); assert.equal(sent.length, 1, 'refused before sending');
});

// ---- the TRIAL PLAN: what the owner authorises is explicit and still fits its ceiling
test('the scene trial plan authorises a pool of 4 repairs (one always kept for the stage, which may spend two) and exactly ONE dedicated headline call, sizes them honestly, and its provable maximum still fits under the 0.60 ceiling', () => {
  const work = mkdtempSync(join(tmpdir(), 'plan-headline-')); const photo = join(work, 'photo.png'); writeFileSync(photo, Buffer.from('not-a-real-photo'));
  const env = { ...process.env }; for (const k of Object.keys(env)) if (/^(ALIBABA_|NORDLA_)/.test(k)) delete env[k]; delete env.NODE_OPTIONS;
  const r = spawnSync(process.execPath, [join(ROOT, 'scripts/creative-autonomy-trial.mjs'), '--plan', '--scene', '--out', join(work, 'out'), '--product', 'batterie-noire', '--photo', photo], { env, cwd: ROOT, encoding: 'utf8', timeout: 120_000 });
  assert.equal(r.status, 0, r.stderr.slice(0, 400));
  const plan = JSON.parse(r.stdout);
  assert.equal(plan.limits.max_headline_calls, 1); assert.equal(plan.limits.max_repair_calls, 4); assert.deepEqual(plan.limits.reserved_repairs, { STAGE: 1 }); assert.deepEqual(plan.limits.repairs_per_stage, { STAGE: 2 }, 'the STAGE may spend two of the four repairs'); assert.equal(plan.limits.max_text_calls_per_product, 10, '5 planned + 4 repairs (one always kept for the stage) + 1 headline call');
  assert.equal(plan.calls_by_stage.HEADLINE_REPAIR, 1);
  assert.equal(plan.money.CEILING_application_eur, 0.6); assert.equal(plan.money.CEILING_provable_max_fits, true); assert.ok(plan.money.CEILING_provable_max_ledger_eur <= 0.6, String(plan.money.CEILING_provable_max_ledger_eur));
  assert.ok(plan.money.ESTIMATE_worst_case_eur < 0.2 && plan.money.ESTIMATE_expected_eur < 0.15, JSON.stringify(plan.money));
});

test('the text-only rehearsal plan: no photo, no image, 12 text calls with ONE headline call, a ceiling just above its provable worst case, and a real cost of a few cents', () => {
  const work = mkdtempSync(join(tmpdir(), 'plan-rehearsal-'));
  const env = { ...process.env }; for (const k of Object.keys(env)) if (/^(ALIBABA_|NORDLA_)/.test(k)) delete env[k]; delete env.NODE_OPTIONS;
  const r = spawnSync(process.execPath, [join(ROOT, 'scripts/creative-autonomy-trial.mjs'), '--plan', '--ideation', '--out', join(work, 'out'), '--product', 'batterie-noire'], { env, cwd: ROOT, encoding: 'utf8', timeout: 120_000 });
  assert.equal(r.status, 0, r.stderr.slice(0, 400));
  const plan = JSON.parse(r.stdout);
  assert.match(plan.mode, /^IDEATION_ONLY/); assert.equal(plan.limits.max_vision_calls_per_product, 0); assert.equal(plan.image, undefined, 'no image is part of this plan');
  assert.equal(plan.limits.max_text_calls_per_product, 12); assert.equal(plan.limits.max_headline_calls, 1); assert.equal(plan.limits.max_repair_calls, 2);
  assert.equal(plan.limits.max_spend_eur, 0.6); assert.equal(plan.money.CEILING_application_eur, 0.6); assert.equal(plan.money.CEILING_provable_max_fits, true);
  assert.ok(plan.money.CEILING_provable_max_ledger_eur <= 0.6 && plan.money.ESTIMATE_worst_case_eur < 0.1 && plan.money.ESTIMATE_expected_eur < 0.05, JSON.stringify(plan.money));
});
