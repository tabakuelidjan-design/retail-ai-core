// Market Opportunity defects seen on the staging run of 02/12: contradictory cost line, raw cite markup, false "figures absent" list,
// and a Google free-listings claim resting on a secondary source. Offline: simulated provider, no network, no paid call.
import test from 'node:test';
import assert from 'node:assert/strict';
import { providerFromEnv } from '../src/growth/agents/provider.js';
import { createAgentGateway, unverifiedFigures, parseSearchDraft } from '../src/growth/agents/gateway.js';
import { createAgentBudget, budgetConfigFromEnv, createMemoryBudgetStore } from '../src/growth/agents/budget.js';
import { stripCiteMarkup, placeReferences, locateDraft, neutralizeSpendClaims, costNote, googleFreeListingsGuard, REF_OPEN, REF_CLOSE } from '../src/growth/agents/search-text.js';
import { markUnverified, TO_CHECK } from '../src/growth/agents/figures.js';
import { ECOMMERCE_AGENTS } from '../src/growth/agents/registry.js';
import { CHANNELS } from '../src/ecommerce/core/channels.js';
import { agentView } from '../src/ecommerce/core/engine.js';
import { demoSupabase, demoNow, MERCHANT } from './fixtures/ecommerce-demo.js';
import { createEcommerceSource } from '../src/ecommerce/server/source.js';
import { ecommerceFacts } from '../src/ecommerce/core/facts.js';
import { buildOpportunities } from '../src/ecommerce/core/engine.js';
import { emptyInputs } from '../src/ecommerce/core/inputs.js';
import { mergeConfig } from '../src/metrics/config.js';

const ENV = { GROWTH_AI_PROVIDER: 'anthropic', GROWTH_AI_API_KEY: 'simulated', GROWTH_AI_MODEL: 'x', GROWTH_AI_MODEL_MARKET: 'claude-sonnet-5-5', GROWTH_AI_MONTHLY_BUDGET_EUR: '5', GROWTH_AI_PRICES_EUR_PER_MTOK: '{"claude-sonnet-5-5":[2,10]}', GROWTH_AI_SEARCH_PRICE_EUR_PER_1000: '9' };
const URL_A = 'https://support.google.com/merchants/answer/13692890?hl=fr'; const URL_B = 'https://blog.example.com/article'; const URL_C = 'https://example.org/autre';
const DATA = { products: async () => ({ status: 'OK', outlets: [{ shopifyPriceEur: 25 }], note: 'part 28.5 en pourcent' }) };

/** A simulated provider answer: final text blocks (with the provider's structured citations), usage optionally reported. */
function simulated({ draft, reason = 'raison', limits = [], sources = [URL_A, URL_B], blocks = null, usage = { input_tokens: 10000, output_tokens: 1000, server_tool_use: { web_search_requests: 2 } } }) {
  const json = JSON.stringify({ draft, reason, limits, sources });
  const finalBlocks = blocks ?? [{ type: 'text', text: json }];
  return async () => ({ ok: true, status: 200, headers: new Headers(), json: async () => ({ stop_reason: 'end_turn', ...(usage ? { usage } : {}), content: [
    { type: 'web_search_tool_result', tool_use_id: 's', content: [{ type: 'web_search_result', url: URL_A, title: 'Aide Merchant Center', page_age: 'mai 2026' }, { type: 'web_search_result', url: URL_B, title: 'Article', page_age: null }, { type: 'web_search_result', url: URL_C, title: 'Autre', page_age: null }] },
    ...finalBlocks] }) });
}
const run = async (answer, env = ENV) => createAgentGateway({ provider: providerFromEnv(env, { fetchImpl: simulated(answer) }), getters: DATA, budget: createAgentBudget({ config: budgetConfigFromEnv(env), store: createMemoryBudgetStore() }) }).run({ agentId: 'market', scope: 's' });

test('MD-1 cost: the line says what was really spent (provider report) apart from "nothing published"; a model claim of "nothing spent" is neutralised', async () => {
  const r = await run({ draft: 'Boutique en ligne : Recommandée. Rien n’est publié, dépensé ou ouvert.', reason: 'Aucune dépense engagée.' });
  assert.equal(r.costReported, true); assert.equal(r.costEur, (20000 + 10000 + 18000) / 1_000_000); // tokens at the declared prices + 2 searches
  assert.match(r.costNote, /Coût relevé de cette analyse .*0,048\s€/); assert.match(r.costNote, /Aucune publication, aucun envoi, aucun achat/);
  assert.doesNotMatch(r.draft + r.reason, /dépens/i); assert.match(r.draft, /ne publie rien, n’envoie rien, n’achète rien/);
  assert.equal(neutralizeSpendClaims('Fin de phrase. Rien n’est dépensé.').text, 'Fin de phrase. Ce brouillon ne publie rien, n’envoie rien, n’achète rien et n’ouvre aucun compte.', 'the space between sentences is kept');
  assert.equal(neutralizeSpendClaims('La dépense publicitaire de 100 € est à valider.').hits, 0, 'a sentence about advertising spend is untouched');
});

test('MD-2 cost: without a usage report nothing is fabricated - no cost amount, no "nothing spent", the budget charge is named as such', async () => {
  const r = await run({ draft: 'Boutique en ligne : À tester petit.', usage: null });
  assert.equal(r.costReported, false); assert.equal('costEur' in r, false); assert.ok(r.budgetChargeEur > 0);
  assert.match(r.costNote, /n’a pas été relevé par le fournisseur/); assert.match(r.costNote, /réservation maximale, pas un coût mesuré/); assert.doesNotMatch(r.costNote, /Coût relevé/);
  assert.match(costNote({}), /n’est pas disponible/);
});

test('MD-3 cite markup is never kept: damaged forms too; no HTML survives; unresolved ones are said in general', () => {
  const t = 'Le prix (cite index="20-7">baisse</cite> et <cite index="3-1,3-2">monte</cite> ; fin(/cite) <b>x</b> <cite index="1-1">y</cite>';
  const s = stripCiteMarkup(t); assert.equal(s.spans, 3); assert.doesNotMatch(s.text, /cite|index=/i); assert.match(s.text, /baisse/); assert.match(s.text, /<b>x<\/b>/, 'other text is not touched here (the screen renders text only)');
  assert.doesNotMatch(stripCiteMarkup(`a ${REF_OPEN}9${REF_CLOSE} b`).text, /⟦/, 'a marker written by the model is dropped');
});

test('MD-4 references: a clickable marker only from the provider’s structured citation naming a source the search returned; the model index is never trusted', async () => {
  const draft = 'La Belgique est prise en charge pour les fiches gratuites (cite index="20-7">selon l’aide officielle</cite> mais l’éligibilité reste à vérifier.';
  const frag = 'La Belgique est prise en charge pour les fiches gratuites (cite index="20-7">selon l’aide officielle</cite>';
  const json = JSON.stringify({ draft, reason: 'r', limits: [], sources: [URL_B] });
  const cut = JSON.stringify(draft).slice(1, -1); const cutAt = cut.indexOf('</cite>') + 7;
  const blocks = [
    { type: 'text', text: '{"draft": "' },
    { type: 'text', text: cut.slice(0, cutAt), citations: [{ type: 'web_search_result_location', url: URL_A, title: 'Aide Merchant Center', cited_text: 'La Belgique figure parmi les pays pris en charge', encrypted_index: 'e' }, { type: 'web_search_result_location', url: 'https://elsewhere.invalid/x', title: 'not returned', cited_text: 'x' }] },
    { type: 'text', text: cut.slice(cutAt) + '", "reason": "r", "limits": [], "sources": ["' + URL_B + '"]}' }];
  const r = await run({ draft, blocks });
  assert.deepEqual(r.webSources.map((s) => s.url), [URL_B, URL_A], 'declared source first, then the provider-cited one; a url the search did not return is dropped');
  assert.match(r.draft, /officielle⟦2⟧/); assert.doesNotMatch(r.draft, /cite|index=/i);
  assert.ok(r.webSources.every((s) => s.url.startsWith('https://')));
  // without any structured citation the markup is removed and the loss is said once, in general terms
  const bare = await run({ draft });
  assert.doesNotMatch(bare.draft, /⟦|cite/); assert.ok(bare.limits.some((l) => /renvoi\(s\) du modèle vers ses sources n’ont pas pu être rattachés/.test(l)));
  // direct use: exact offsets, whatever the block boundaries
  const j2 = JSON.stringify({ draft: 'Un fait établi par la source.', reason: 'r', limits: [], sources: [] });
  const one = placeReferences({ fullText: j2, jsonAt: 0, json: j2, blocks: [{ text: j2, citations: [{ url: URL_A }] }], refs: [{ url: URL_A }] });
  assert.equal(one.draft, `Un fait établi par la source.${REF_OPEN}1${REF_CLOSE}`.replace(/\.$/, '.')); assert.equal(one.diag.placed, 1);
  assert.equal(parseSearchDraft(json, [{ url: URL_B, title: 't' }], 'now').webSources.length, 1);
});

test('MD-5 figures: markup indexes, dates and years are not figures; a figure present in the context or in a cited extract is known; a search agent only gets a general reserve', async () => {
  const ctx = JSON.stringify({ share: 28.5, price: 25 });
  assert.deepEqual(unverifiedFigures('(cite index="20-7">x</cite> part de 28,5 % en 2024, le 12/05/2026 (2026-05-12), 25,00 €', ctx), []);
  assert.deepEqual(unverifiedFigures('un taux de 13,4 %', ctx), ['13,4']);
  assert.deepEqual(unverifiedFigures('un taux de 13,4 %', ctx, ['le taux de 13,4 % observé']), [], 'a figure of a cited extract is known');
  assert.deepEqual(unverifiedFigures('2 024 produits et 100 000 visites', ctx), ['2 024', '100 000'], 'a count is still checked');
  assert.deepEqual(unverifiedFigures('en 2024 on vend 2024 pièces', ctx), ['2024'], 'a year next to a unit is a count');
  const r = await run({ draft: 'Selon (cite index="20-7">la source</cite>, 37 % des ventes en 2024 et 14 produits.' });
  assert.deepEqual(r.unverifiedFigures, []); assert.ok(r.limits.some((l) => /ne figurent ni dans les données transmises par Nordla ni dans les extraits cités/.test(l)));
  assert.ok(!r.limits.some((l) => /absents des données transmises/.test(l)), 'no list claiming absence');
  const quiet = await run({ draft: 'Selon la source, part de 28,5 % et prix 25.' });
  assert.ok(!quiet.limits.some((l) => /ne figurent ni/.test(l)) && !quiet.draft.includes(TO_CHECK));
});

test('MD-6 Google free listings: official first; a "disappeared" claim from a secondary source is flagged, the supported-country wording is not', async () => {
  const flagged = googleFreeListingsGuard('Les fiches gratuites Google ont disparu dans l’EEE selon un article.');
  assert.match(flagged, /liste la Belgique comme pays pris en charge pour les fiches gratuites/); assert.match(flagged, /Merchant Center/);
  assert.equal(googleFreeListingsGuard('La Belgique est prise en charge pour les fiches gratuites ; l’éligibilité est à vérifier dans Merchant Center.'), null);
  const r = await run({ draft: 'Les fiches gratuites ne sont plus disponibles dans l’EEE (blog).' });
  assert.ok(r.limits.some((l) => /ne s’appuie pas sur une source officielle/.test(l)));
  const g = CHANNELS.find((c) => c.id === 'google_shopping');
  assert.equal(g.source.url, 'https://support.google.com/merchants/answer/13692890?hl=fr'); assert.equal(g.source.consultedAt, '2026-12-02'); assert.match(g.source.note, /Belgique figure dans la liste/);
  assert.match(g.official, /^La Belgique est prise en charge pour les fiches gratuites ; il reste à vérifier dans Merchant Center si les produits du commerçant sont admissibles et obtiennent des impressions\.$/);
  const { data } = await createEcommerceSource({ supabase: demoSupabase(), merchantId: MERCHANT, now: demoNow })();
  const facts = ecommerceFacts({ data, now: demoNow(), config: mergeConfig(), inputs: emptyInputs() });
  const view = agentView({ facts, opportunities: buildOpportunities({ facts, inputs: emptyInputs() }) });
  const fact = view.channelFacts.find((f) => f.outlet.startsWith('Google')); assert.equal(fact.officialPage, g.source.url); assert.equal(fact.pageReadByNordla, true);
  const prompt = ECOMMERCE_AGENTS[0].system;
  assert.match(prompt, /Source officielle d’abord/); assert.match(prompt, /prise en charge d’un pays par un service de l’éligibilité/); assert.match(prompt, /N’écris jamais que rien n’a été dépensé/); assert.match(prompt, /aucune balise de citation/);
  assert.doesNotMatch(prompt, /tu ne dépenses rien/);
  assert.ok(JSON.stringify(view).length < 30_000);
});

/* ---- 03/12: analysis of the real run (the raw answer was not kept; what can be shown is reproduced with simulated data) ---- */
const CTX = JSON.stringify({ analytics: { period: { days: 30 }, values: [{ key: 'net_sales_ex_tax', value: 647.96 }], comparison: { rows: [{ key: 'net_sales_ex_tax', current: 647.96, previous: 906.55, delta_pct: -0.2852, delta_pct_unit: 'ratio' }] } }, stock: 674 });

test('MD-7 the -28,5 % of the real run IS derivable from the Analytics comparison (ratio -0.2852); rounding and ratios are matched, a real stranger is marked "(à vérifier)"', () => {
  assert.deepEqual(unverifiedFigures('Ventes en baisse de 28,5 % sur 30 jours (648 €, stock 674).', CTX), [], 'ratio shown as a percentage, a rounded amount');
  assert.deepEqual(unverifiedFigures('Baisse de 29 % (28,52 arrondi) mais pas 35 % ni 28,6 %', CTX), ['35', '28,6'], '29 is a rounding of 28.52; 35 and 28,6 are not');
  assert.deepEqual(unverifiedFigures('Ventes de 647,96 €', CTX), []);
  const m = markUnverified('Part de 28,5 % mais aussi 13,4 % pour Etsy.', CTX);
  assert.equal(m.text, `Part de 28,5 % mais aussi 13,4 %${TO_CHECK} pour Etsy.`); assert.equal(m.count, 1);
  /* MD-10 placement: the mark follows the unit of a percentage, whatever the space before it, and stays after a bare figure */
  for (const [src, exp] of [['13,4 %', `13,4 %${TO_CHECK}`], ['13,4 %', `13,4 %${TO_CHECK}`], ['13,4 %', `13,4 %${TO_CHECK}`], ['13,4%', `13,4%${TO_CHECK}`], ['de 13,4 puis', `de 13,4${TO_CHECK} puis`], ['13,4 % et 17,9 %', `13,4 %${TO_CHECK} et 17,9 %${TO_CHECK}`], ['13,4 %.', `13,4 %${TO_CHECK}.`]]) {
    assert.equal(markUnverified(src, CTX).text, exp, src);
  }
  assert.equal(markUnverified('Part de 28,5 %', CTX).text, 'Part de 28,5 %', 'a known figure is left untouched');
  assert.equal(markUnverified('1234 2345 3456 4567 5678 6789 7891 8912 9123', CTX).marked, 0, 'beyond the cap nothing is marked, the count is kept for a general reserve');
  assert.equal(markUnverified('1234 2345 3456 4567 5678 6789 7891 8912 9123', CTX).count, 9);
});

test('MD-8 references are placed by OFFSETS: a provider block that straddles the JSON structure, a split escape or a short block no longer loses the marker', () => {
  const draft = 'Ligne un.\nLa Belgique est prise en charge. Et la suite.';
  const json = JSON.stringify({ draft, reason: 'r', limits: [], sources: [URL_A] });
  const end = json.indexOf('charge.') + 'charge.'.length;
  const refs = [{ url: URL_B }, { url: URL_A }];
  const mk = (cuts, cites) => { const parts = []; let from = 0; for (const c of [...cuts, json.length]) { parts.push({ text: json.slice(from, c), citations: [] }); from = c; } cites.forEach(([i, url]) => parts[i].citations.push({ url })); return parts; };
  const cases = [
    ['block ends exactly after the cited sentence', mk([end], [[0, URL_A]]), `charge.${REF_OPEN}2${REF_CLOSE}`],
    ['block straddles the end of the draft and the next key: marked at the draft end', mk([end - 8, end + 18], [[1, URL_A]]), `suite.${REF_OPEN}2${REF_CLOSE}`],
    ['block cut in the middle of the "\\n" escape', mk([json.indexOf('\\n') + 1, end], [[1, URL_A]]), `charge.${REF_OPEN}2${REF_CLOSE}`],
    ['two sources on one block', mk([end], [[0, URL_A], [0, URL_B]]), `charge.${REF_OPEN}1${REF_CLOSE}${REF_OPEN}2${REF_CLOSE}`],
  ];
  for (const [name, blocks, expected] of cases) {
    const r = placeReferences({ fullText: json, jsonAt: 0, json, blocks, refs });
    assert.ok(r.draft && r.draft.includes(expected), name); assert.equal(r.draft.replace(/\u27E6\d+\u27E7/g, ''), draft, `${name}: the draft text itself is untouched`);
  }
  assert.equal(locateDraft(json).draft, draft); assert.equal(locateDraft('{"reason":"x"}'), null);
  const emoji = JSON.stringify({ draft: 'Un fait \u00e9tabli \ud83d\ude00 ici.', reason: '', limits: [] });
  assert.ok(locateDraft(emoji), 'escapes and surrogate pairs are mapped');
});

test('MD-9 "no structured citation" and "not attached" are told apart, in counts only: nothing of the answer is journaled', async () => {
  const journal = []; const store = createMemoryBudgetStore(); const budget = createAgentBudget({ config: budgetConfigFromEnv(ENV), store });
  const gwOf = (answer) => createAgentGateway({ provider: providerFromEnv(ENV, { fetchImpl: simulated(answer) }), getters: DATA, budget });
  const draft = 'La Belgique est prise en charge pour les fiches gratuites. Reste à vérifier dans Merchant Center.';
  const full = JSON.stringify({ draft, reason: 'r', limits: [], sources: [URL_A] }); const end = full.indexOf('gratuites.') + 'gratuites.'.length;
  const split = (cites) => [{ type: 'text', text: full.slice(0, end), ...(cites ? { citations: cites } : {}) }, { type: 'text', text: full.slice(end) }];
  const none = await gwOf({ draft, blocks: split(null) }).run({ agentId: 'market', scope: 's' });
  assert.deepEqual([none.citationDiagnostics.structuredCitations, none.citationDiagnostics.placed], [0, 0], 'the provider sent no structured citation');
  const good = await gwOf({ draft, blocks: split([{ type: 'web_search_result_location', url: URL_A, title: 't', cited_text: 'La Belgique' }]) }).run({ agentId: 'market', scope: 's' });
  assert.deepEqual([good.citationDiagnostics.structuredCitations, good.citationDiagnostics.resolvedToListedSource, good.citationDiagnostics.placed], [1, 1, 1]); assert.match(good.draft, /gratuites\.\u27E61\u27E7/);
  const foreign = await gwOf({ draft, blocks: split([{ type: 'web_search_result_location', url: 'https://not-returned.example/x', title: 't', cited_text: 'x' }]) }).run({ agentId: 'market', scope: 's' });
  assert.deepEqual([foreign.citationDiagnostics.structuredCitations, foreign.citationDiagnostics.resolvedToListedSource, foreign.citationDiagnostics.unplaced], [1, 0, 1], 'cited, but a page the search did not return');
  const entries = budget.journal('s', 10); assert.equal(entries.length, 3);
  const text = JSON.stringify(entries); assert.ok(entries.every((e) => e.citations && typeof e.citations.placed === 'number'));
  assert.ok(!text.includes('Belgique') && !text.includes(URL_A) && !text.includes('Merchant'), 'no answer, no source text in the journal');
  void journal;
});
