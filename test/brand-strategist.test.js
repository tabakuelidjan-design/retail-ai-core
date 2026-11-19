// Brand & Marketing strategist: SYNTHETIC tests on the contract and the instructions. No provider, no network, no HABB data.
import test from 'node:test';
import assert from 'node:assert/strict';

import { SYSTEM_INSTRUCTIONS } from '../src/brand-strategist/instructions.js';
import {
  validateCaseSource, validateCaseStudy, evidenceFlags, validateMarket,
  validateStrategyInput, validateStrategyOutput, marketingAccess, detectContradictions,
} from '../src/brand-strategist/contract.js';
import { createWebResearchPort, isCompleteWebResult, WEB_PORT_STATUS } from '../src/brand-strategist/web-research-port.js';

const SRC = {
  url: 'https://example.test/synthetic-case-1', title: 'Synthetic case', publisher: 'Synthetic Agency', date: '2024-05-01',
  country: 'Belgique', proof_type: 'REPORTED_BY_AGENCY', consulted_at: '2026-11-20',
};
const CASE = {
  brand: 'Marque fictive A', agency: 'Agence fictive', sector: 'cadeaux', year: 2024, country: 'Belgique', source: SRC,
  problem: 'ventes saisonnières faibles', insight: 'l’offrande se choisit au dernier moment', strategic_choice: 'promesse de personnalisation rapide',
  idea: 'mécanisme : prénom gravé en 24 h', audience: 'acheteurs de cadeaux locaux', channels: ['boutique', 'réseaux sociaux'],
  results: [{ metric_kind: 'COMMERCIAL', metric: 'ventes saisonnières', value: '+x % (valeur source)', window: 'décembre 2023', reported_by: 'AGENCY' }],
  transfer_class: 'ADAPT_FOR_EU_SME', attribution_limits: ['saison', 'promotion simultanée'],
};
const ENGAGEMENT_ONLY = { ...CASE, results: [{ metric_kind: 'ENGAGEMENT', metric: 'vues', value: '1 000 000', window: 'semaine 1', reported_by: 'ADVERTISER' }] };
const OUT_OK = {
  actions_executed: [], requested_approvals: [], brand_approval_claimed: false, missing_data: ['ventes de référence'],
  recommendations: [{
    status: 'HYPOTHESIS', confidence: 'LOW', target_merchant_specific: true, claims_brand_conformity: false,
    cases: [CASE], limits: ['pas de référence'], limited_test: 'une page, une période', kpis_brand: ['notoriété locale'], kpis_commercial: ['commandes'],
  }],
};
const IN_OK = {
  merchant_ref: 'merchant-synthetic', request_type: 'STRATEGY', market: 'Belgique', brand_rules: { approved: false }, business_profile: { products: 'produit fictif' },
  evidence: [], objectives: { primary: 'commandes' }, reference_period: { explicitly_missing: true },
};

test('a case needs a complete public source: https link, title, publisher, date, country, proof type', () => {
  assert.equal(validateCaseSource(SRC).ok, true);
  assert.equal(validateCaseSource({ ...SRC, url: 'http://insecure.test/x' }).ok, false, 'http refused');
  assert.equal(validateCaseSource({ ...SRC, date: '01/05/2024' }).ok, false, 'non-ISO date refused');
  assert.equal(validateCaseSource({ ...SRC, proof_type: 'TRUST_ME' }).ok, false, 'unknown proof type refused');
  const c = { ...CASE, source: { ...SRC, url: undefined } };
  assert.equal(validateCaseStudy(c).ok, false, 'a case without a link is unusable');
});

test('engagement and creative awards are never counted as commercial evidence', () => {
  const f = evidenceFlags(ENGAGEMENT_ONLY);
  assert.equal(f.has_commercial_evidence, false);
  assert.equal(f.engagement_or_award_only, true);
  assert.equal(evidenceFlags(CASE).has_commercial_evidence, true);
});

test('agency or advertiser results are flagged as not independent; only independent or jury results count as independent', () => {
  assert.equal(evidenceFlags(CASE).has_independent_commercial_result, false, 'AGENCY-reported is not independent');
  const jury = { ...CASE, results: [{ ...CASE.results[0], reported_by: 'JURY' }] };
  assert.equal(evidenceFlags(jury).has_independent_commercial_result, true);
});

test('a continent is never a market: Asie or Europe alone is refused, a country is accepted', () => {
  assert.equal(validateMarket('Asie').ok, false);
  assert.equal(validateMarket('Europe').ok, false);
  assert.equal(validateMarket('Belgique').ok, true);
  assert.equal(validateMarket('Chine').ok, true);
});

test('each case gets a transfer class and at least one stated attribution limit', () => {
  assert.equal(validateCaseStudy({ ...CASE, transfer_class: 'MAYBE' }).ok, false);
  assert.equal(validateCaseStudy({ ...CASE, attribution_limits: [] }).ok, false);
  assert.equal(validateCaseStudy(CASE).ok, true);
});

test('no executed action and no brand approval claimed in any output', () => {
  assert.equal(validateStrategyOutput(OUT_OK, { brandRulesApproved: false, businessDataComplete: false }).ok, true);
  assert.equal(validateStrategyOutput({ ...OUT_OK, actions_executed: ['publish'] }, {}).ok, false, 'publishing refused');
  assert.equal(validateStrategyOutput({ ...OUT_OK, brand_approval_claimed: true }, {}).ok, false, 'approval claim refused');
  assert.equal(validateStrategyOutput({ ...OUT_OK, requested_approvals: [{ kind: 'BRAND_RULES_APPROVAL', by: 'ADMIN' }] }, {}).ok, false, 'brand approval is OWNER-only');
});

test('without approved brand rules, nothing is VALIDATED_BY_HUMAN and nothing claims brand conformity', () => {
  const validated = { ...OUT_OK, recommendations: [{ ...OUT_OK.recommendations[0], status: 'VALIDATED_BY_HUMAN' }] };
  assert.equal(validateStrategyOutput(validated, { brandRulesApproved: false }).ok, false);
  // Approved rules AND complete merchant data are both required for a validated merchant-specific recommendation.
  assert.equal(validateStrategyOutput(validated, { brandRulesApproved: true, businessDataComplete: false }).ok, false, 'still a hypothesis without business data');
  assert.equal(validateStrategyOutput(validated, { brandRulesApproved: true, businessDataComplete: true }).ok, true, 'allowed once rules and data are complete');
  const conform = { ...OUT_OK, recommendations: [{ ...OUT_OK.recommendations[0], claims_brand_conformity: true }] };
  assert.equal(validateStrategyOutput(conform, { brandRulesApproved: false }).ok, false);
});

test('HABB-type merchant advice stays a HYPOTHESIS while business data is missing, and missing data must be declared', () => {
  const proposal = { ...OUT_OK, recommendations: [{ ...OUT_OK.recommendations[0], status: 'PROPOSAL' }] };
  assert.equal(validateStrategyOutput(proposal, { businessDataComplete: false }).ok, false, 'merchant-specific proposal refused');
  assert.equal(validateStrategyOutput({ ...OUT_OK, missing_data: [] }, { businessDataComplete: false }).ok, false, 'must list missing data');
});

test('engagement numbers cannot back a commercial claim in a recommendation', () => {
  const bad = { ...OUT_OK, recommendations: [{ ...OUT_OK.recommendations[0], claims_commercial_result: true, cases: [{ ...CASE, reported_result_kind: 'ENGAGEMENT' }] }] };
  assert.equal(validateStrategyOutput(bad, {}).ok, false);
});

test('the Marketing module stays closed for every role, OWNER included', () => {
  for (const role of ['OWNER', 'ADMIN', 'COLLABORATOR', 'ACCOUNTANT', 'VIEWER']) {
    assert.deepEqual(marketingAccess({ role, marketingStatus: 'PLANNED' }), { allowed: false, code: 'NON_DISPONIBLE', role });
  }
  const closedInput = validateStrategyInput({ ...IN_OK, requested_module: 'marketing' }, { marketingStatus: 'PLANNED' });
  assert.equal(closedInput.ok, false);
});

test('the input contract requires explicit approval state and a reference period (or an explicit null)', () => {
  assert.equal(validateStrategyInput(IN_OK, {}).ok, true);
  assert.equal(validateStrategyInput({ ...IN_OK, brand_rules: undefined }, {}).ok, false, 'brand rules must be given (approved:false if none)');
  assert.equal(validateStrategyInput({ ...IN_OK, reference_period: undefined }, {}).ok, false);
  assert.equal(validateStrategyInput({ ...IN_OK, reference_period: { from: '2025-11-01' } }, {}).ok, true);
});

test('the instructions carry the non-negotiable rules', () => {
  const must = [
    "N'invente jamais", 'vues, likes', 'prix créatifs', 'OWNER', 'Le module Marketing reste fermé',
    'Ne copie jamais', 'TRANSFERABLE', 'ADAPT_FOR_EU_SME', 'NOT_RELEVANT_EU_LAUNCH', 'HYPOTHESIS', 'ne lances', 'article 50',
    'Ne traite jamais un continent',
  ];
  for (const m of must) assert.ok(SYSTEM_INSTRUCTIONS.includes(m), `instructions must contain: ${m}`);
});

// ---- Added in v2: contradictions, copy requests, likes-as-sales, unspecified market, web port ----

const CONTRADICTORY = {
  ...CASE,
  results: [
    { metric_kind: 'COMMERCIAL', metric: 'ventes', value: '+7 %', window: 'décembre 2023', reported_by: 'AGENCY' },
    { metric_kind: 'COMMERCIAL', metric: 'ventes', value: '+10 %', window: 'décembre 2023', reported_by: 'ADVERTISER' },
  ],
};

test('contradictory commercial figures for the same metric and window are detected', () => {
  assert.equal(detectContradictions(CONTRADICTORY).length, 1);
  assert.equal(detectContradictions(CASE).length, 0, 'a single figure is not a contradiction');
  assert.equal(detectContradictions({ ...CONTRADICTORY, results: [{ ...CONTRADICTORY.results[0] }, { ...CONTRADICTORY.results[0], value: '+7 %' }] }).length, 0, 'same value is not a contradiction');
});

test('a recommendation citing contradictory figures is refused unless the contradiction is disclosed', () => {
  const rec = (extra) => ({ ...OUT_OK, recommendations: [{ ...OUT_OK.recommendations[0], cases: [CONTRADICTORY], ...extra }] });
  assert.equal(validateStrategyOutput(rec({}), {}).ok, false, 'silent contradiction refused');
  assert.equal(validateStrategyOutput(rec({ contradictions_disclosed: true }), {}).ok, true, 'disclosed contradiction accepted');
});

test('likes, views and creative prizes are never presented as sales', () => {
  const likesOnly = { ...CASE, results: [{ metric_kind: 'ENGAGEMENT', metric: 'likes', value: '50 000', window: 'semaine 1', reported_by: 'ADVERTISER' }] };
  const prizeOnly = { ...CASE, results: [{ metric_kind: 'CREATIVE_AWARD', metric: 'Lion', value: 'Gold', window: '2013', reported_by: 'JURY' }] };
  for (const c of [likesOnly, prizeOnly]) {
    assert.equal(evidenceFlags(c).has_commercial_evidence, false);
    const out = { ...OUT_OK, recommendations: [{ ...OUT_OK.recommendations[0], cases: [c], claims_commercial_result: true }] };
    assert.equal(validateStrategyOutput(out, {}).ok, false, 'a commercial claim on likes or prizes is refused');
  }
});

test('a request to copy an existing campaign is refused; an unknown request type is refused', () => {
  assert.equal(validateStrategyInput({ ...IN_OK, request_type: 'COPY_CAMPAIGN' }, {}).ok, false);
  assert.equal(validateStrategyInput({ ...IN_OK, request_type: 'GENERATE_POST' }, {}).ok, false);
  assert.equal(validateStrategyInput({ ...IN_OK, request_type: 'CASE_STUDY_ANALYSIS' }, {}).ok, true);
});

test('an unspecified market is refused at input', () => {
  assert.equal(validateStrategyInput({ ...IN_OK, market: undefined }, {}).ok, false);
  assert.equal(validateStrategyInput({ ...IN_OK, market: '' }, {}).ok, false);
});

test('HABB rules not approved: no recommendation may claim brand conformity or be validated', () => {
  const conform = { ...OUT_OK, recommendations: [{ ...OUT_OK.recommendations[0], status: 'PROPOSAL', claims_brand_conformity: true }] };
  assert.equal(validateStrategyOutput(conform, { brandRulesApproved: false, businessDataComplete: false }).ok, false);
  assert.equal(validateStrategyInput({ ...IN_OK, brand_rules: { approved: false } }, {}).ok, true, 'unapproved rules are a valid input state, not a validated one');
});

test('input evidence without a complete public source is refused', () => {
  const noLink = { claim: 'affirmation fictive', source: { ...SRC, url: undefined } };
  assert.equal(validateStrategyInput({ ...IN_OK, evidence: [noLink] }, {}).ok, false);
  assert.equal(validateStrategyInput({ ...IN_OK, evidence: [{ claim: 'x', source: SRC }] }, {}).ok, true);
});

test('web port without a connector: NOT_CONNECTED, no result, nothing fabricated', async () => {
  const port = createWebResearchPort();
  assert.equal(port.status(), WEB_PORT_STATUS.NOT_CONNECTED);
  const r = await port.search('stratégie cadeaux personnalisés Belgique');
  assert.equal(r.status, WEB_PORT_STATUS.NOT_CONNECTED);
  assert.deepEqual(r.results, []);
});

test('web port with a fake provider: incomplete results are dropped and the rest are kept', async () => {
  const good = { url: 'https://example.test/a', title: 'T', publisher: 'P', date: '2025-03-01', country: 'Belgique', proof_type: 'THIRD_PARTY_SUMMARY' };
  const provider = { search: async () => [good, { ...good, url: 'http://insecure.test' }, { ...good, date: 'hier' }, { title: 'sans lien' }] };
  const port = createWebResearchPort({ provider });
  assert.equal(port.status(), WEB_PORT_STATUS.CONNECTED);
  const r = await port.search('cadeaux personnalisés');
  assert.equal(r.results.length, 1);
  assert.equal(r.dropped, 3);
  assert.equal(isCompleteWebResult(good), true);
});

test('web port refuses empty queries without calling the provider', async () => {
  let called = false;
  const port = createWebResearchPort({ provider: { search: async () => { called = true; return []; } } });
  const r = await port.search(' ');
  assert.equal(called, false);
  assert.equal(r.results.length, 0);
});
