// BUDGET: when the ceiling can no longer absorb the SECOND develop repair, the call is refused BEFORE any request leaves for the provider. OFFLINE: the real provider wrapper (connectProviders) and the real spend guard,
// with a fake `fetch` that only counts and answers from the archived answers of the real run cr-2f3e5240fe12. No network, no cost.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { connectProviders, worstCaseCallEur, BUDGET_PRECHECK_REFUSED } from '../src/creative-autonomy/providers.js';
import { SpendGuard } from '../src/marketing-creative/alibaba/budget.js';
import { runAdDecisions } from '../src/creative-autonomy/ad-route.js';
import { PERMISSION } from '../src/creative-autonomy/scene-permissions.js';
import { adAnswerFor } from './fixtures/creative-autonomy/ad-text-double.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const FIX = join(ROOT, 'test', 'fixtures', 'creative-autonomy', 'ad-develop-archive');
const KIT = JSON.parse(readFileSync(join(ROOT, 'config', 'creator', 'palette-habb.json'), 'utf8'));
const FACTS = [{ id: 'capacity', claim: '20 000 mAh' }, { id: 'power', claim: 'une sortie jusqu’à 45 W' }, { id: 'integrated_cables', claim: 'deux câbles intégrés' }, { id: 'digital_display', claim: 'affichage numérique' }, { id: 'outputs_count', claim: 'quatre sorties au total' }];
const RAW_FIRST = JSON.parse(readFileSync(join(FIX, 'remax-cr-2f3e5240fe12-develop-first-answer.json'), 'utf8'));
const RAW_PATCH1 = JSON.parse(readFileSync(join(FIX, 'remax-cr-2f3e5240fe12-develop-first-patch-repair.json'), 'utf8'));
const ENV = { ALIBABA_MODEL_STUDIO_API_KEY: 'sk-test-budget-0000000000', ALIBABA_MODEL_STUDIO_WORKSPACE_ID: 'ws-test-budget', ALIBABA_QWEN_TEXT_MODEL: 'qwen3-vl-plus', NORDLA_ALIBABA_SCOPE: 'EU' };
const SMART = [PERMISSION.SECONDARY_SMARTPHONE];
const OLD = 'L’affichage « 100% » rassure avant même d’allumer l’appareil.';
const FIRST_IDEA_PATCHED = RAW_PATCH1.patches.find((p) => p.path === 'proposals[0].idea').value;
const VALID_PATCH2 = { 'proposals[0].idea': FIRST_IDEA_PATCHED.replace(OLD, 'L’affichage « 100% » rassure. Le smartphone reste éteint ; l’appareil attend.'), 'proposals[3].headline': 'Prête à l’emploi, câbles intégrés' };

// a fake provider: it COUNTS the requests it receives and answers from the scripted bodies; `onRequest` lets the test read the guard at the moment a request arrives
function provider(budget, onRequest = () => {}) {
  const sent = []; let develop = 0;
  const fetchImpl = async (_url, init) => {
    const body = JSON.parse(init.body); sent.push(body); onRequest(body, sent.length);
    const [sys, usr] = [body.messages.find((m) => m.role === 'system')?.content ?? '', body.messages.find((m) => m.role === 'user')?.content ?? ''];
    const a = adAnswerFor(sys, JSON.parse(usr)); let answer = a.body;
    if (a.stage === 'DEVELOP') { develop += 1; answer = develop === 1 ? RAW_FIRST : develop === 2 ? RAW_PATCH1 : { patches: [...sys.matchAll(/"(proposals\[\d\]\.\w+)"/g)].map((m) => ({ path: m[1], value: VALID_PATCH2[m[1]] })).filter((p, i, all) => all.findIndex((q) => q.path === p.path) === i) }; }
    return new Response(JSON.stringify({ id: `r${sent.length}`, model: body.model, choices: [{ message: { content: JSON.stringify(answer) } }], usage: { prompt_tokens: 3000, completion_tokens: 600 } }), { status: 200, headers: { 'content-type': 'application/json' } });
  };
  const { text } = connectProviders({ env: ENV, trialAuthorized: true, fetchImpl, budget, maxTextCalls: 20 });
  return { sent, text };
}
const route = (text) => runAdDecisions({ complete: text, brief: { public_facts: { merchant: 'HABB, Namur', objective: 'o', audience: 'a', scene_permissions: SMART } }, productFacts: { visible_on_the_photograph: [{ item: 'affichage numérique « 100 % »' }] }, verifiedFacts: FACTS, placementOptions: { canvas_px: [1080, 1350], options: [{ product_position: 'LEFT_THIRD', product_framing: 'MEDIUM', box_share_of_frame: {}, fits_in_frame: true }] }, sceneProhibitions: [], kit: KIT, facts: null, profile: null, sheet: null, maxRepairs: 1 });

test('BUD-1 with a ceiling that can no longer absorb the SECOND develop repair, the call is refused before ANY request is sent; the first repair and every call before it were sent', async () => {
  // run A: a large ceiling. It measures the ledger when the 4th request (the second develop repair) arrives, and the worst case Nordla prices for that very call.
  let atFourth = null; const guardA = new SpendGuard({ maxSpendEur: 0.5, maxImages: 0, maxVideoSeconds: 0 });
  const A = provider(guardA, (body, n) => { if (n === 4) atFourth = { settled: guardA.snapshot().settled_eur, worst: worstCaseCallEur({ texts: body.messages.map((m) => m.content), maxOutputTokens: body.max_tokens, usdToEur: guardA.usdToEur }).eur, calls: n }; });
  await route(A.text); // with room to spare the whole route completes: three develop calls, then the comparison and the composition (placeholder answers)
  assert.ok(atFourth, 'run A reached the second develop repair'); assert.ok(atFourth.worst > 0.01, `its worst case is priced: ${atFourth.worst}`);
  // run B: the ceiling is 0.0001 EUR below what that call needs on top of what the first three already settled
  const ceiling = atFourth.settled + atFourth.worst - 0.0001; const guardB = new SpendGuard({ maxSpendEur: ceiling, maxImages: 0, maxVideoSeconds: 0 });
  const B = provider(guardB);
  await assert.rejects(() => route(B.text), (e) => e.code === 'IDEAS_DEVELOP_REFUSED', 'the develop step stops');
  assert.equal(B.sent.length, 3, 'UNDERSTAND, DEVELOP and the first repair were sent; the second repair never left');
  const stages = B.sent.map((b) => adAnswerFor(b.messages.find((m) => m.role === 'system').content, JSON.parse(b.messages.find((m) => m.role === 'user').content)).stage);
  assert.deepEqual(stages, ['UNDERSTAND', 'DEVELOP', 'DEVELOP']);
  const snap = guardB.snapshot(); assert.equal(snap.reserved_eur, 0, 'nothing is left reserved by the refused call'); assert.ok(snap.settled_eur <= ceiling, 'the ledger never passed the ceiling');
  // the refusal comes from the budget pre-check (the same function and rate as the guard), not from the provider
  await assert.rejects(() => B.text({ system: 'x'.repeat(40000), user: '{}', max_output_tokens: 4000 }), (e) => e.code === BUDGET_PRECHECK_REFUSED);
  assert.equal(B.sent.length, 3, 'and a direct call that the ceiling cannot absorb is refused before sending too');
});

test('BUD-2 the same ceiling plus a little room lets the SECOND develop repair through (the guard refuses only what it cannot absorb)', async () => {
  let atFourth = null; const guardA = new SpendGuard({ maxSpendEur: 0.5, maxImages: 0, maxVideoSeconds: 0 });
  const A = provider(guardA, (body, n) => { if (n === 4) atFourth = { settled: guardA.snapshot().settled_eur, worst: worstCaseCallEur({ texts: body.messages.map((m) => m.content), maxOutputTokens: body.max_tokens, usdToEur: guardA.usdToEur }).eur }; });
  await route(A.text).catch(() => {});
  const ceiling = atFourth.settled + atFourth.worst + 0.0001; const guardB = new SpendGuard({ maxSpendEur: ceiling, maxImages: 0, maxVideoSeconds: 0 }); const B = provider(guardB);
  await route(B.text).catch(() => {}); // the later stages are not scripted: only the develop step matters here
  assert.ok(B.sent.length >= 4, `the fourth request (the second develop repair) was sent: ${B.sent.length}`);
});
