// Brand & Marketing strategist, three capabilities (radar, customer listening, experiment planner): SYNTHETIC tests.
// No connector, no network, no HABB data, no route. Fixtures only.
import test from 'node:test';
import assert from 'node:assert/strict';

import {
  validateRadarInput, validateRadarOutput, validateListeningInput, validateListeningOutput,
  validateExperimentPlan, capabilityAccess, findPersonalData, validateConnectorUse, isStale,
  MIN_CUSTOMER_SAMPLE, CONNECTOR_STATUS, CAPABILITIES,
} from '../src/brand-strategist/capabilities.js';
import { SYSTEM_INSTRUCTIONS } from '../src/brand-strategist/instructions.js';

const NOW = '2026-11-20T00:00:00.000Z';
const M = 'merchant-synthetic';
const OTHER = 'merchant-other';
const SRC = {
  url: 'https://example.test/synthetic-signal', title: 'Signal synthétique', publisher: 'Éditeur fictif', date: '2026-06-01',
  country: 'Belgique', proof_type: 'THIRD_PARTY_SUMMARY', consulted_at: '2026-11-20',
};
const CONNECTORS = { web_search: CONNECTOR_STATUS.NOT_CONNECTED, reviews_export: CONNECTOR_STATUS.CONNECTED, shopify: CONNECTOR_STATUS.NOT_CONNECTED };
const SIGNAL = {
  observed: 'cadeaux personnalisés en hausse (synthétique)', country: 'Belgique', date: '2026-06-01', sector: 'cadeaux',
  source: SRC, kind: 'PUBLIC_DATA', evidence_level: 'VERIFIED', transfer_class: 'ADAPT_FOR_EU_SME', relevance: 'produit proche', commercial_claim: false,
  origin: 'FIXTURE', metric_class: 'REPORTED_RESULT', selection_source: 'OPEN_SAMPLE',
};
const RADAR_OUT = {
  merchant_ref: M, now: NOW, signals: [SIGNAL], unavailable_sources: [], requested_sources: ['reviews_export'], items: [],
  web_search_status: 'NOT_CONNECTED', counter_examples: [],
};
const REVIEWS = Array.from({ length: 40 }, (_, i) => ({ text: `retour synthétique ${i}`, date: '2026-05-01', merchant_ref: M }));
const LISTEN_IN = { merchant_ref: M, source_kind: 'MERCHANT_PROVIDED', reviews: REVIEWS };
const LISTEN_OUT = {
  merchant_ref: M, sample: { count: 40, period_from: '2026-01-01', period_to: '2026-10-31' }, limits: ['échantillon synthétique'],
  anonymised: true, representativeness_limit: 'seuls les clients ayant laissé un avis sont représentés',
  themes: [{ theme: 'délai', quotes_observed: ['retour synthétique 1'], interpretation: 'les délais comptent', hypothesis: false }],
};
const PLAN = {
  merchant_ref: M, objective: 'tester une page de personnalisation', hypothesis: 'la page augmente les demandes', audience: 'acheteurs de cadeaux locaux',
  channel: 'boutique', strategy: 'page de personnalisation visible avant la fête', message_tested: 'délai court et personnalisation',
  what_test_can_conclude: 'une hausse observée pendant le test ; pas de causalité sans groupe témoin',
  continue_criterion: 'poursuivre si la hausse dépasse la variation habituelle deux semaines de suite', decision_after: 'décision OWNER avec la référence et le résultat observé',
  baseline: { status: 'PROVIDED', period: 'décembre précédent', value: 'à fournir', source: 'donnée du marchand' },
  primary_indicator: 'demandes de personnalisation par semaine', brand_indicators: ['notoriété locale'], budget: { status: 'UNKNOWN' },
  missing_inputs: ['budget'], resources: ['une page'], risks: ['référence faible'], stop_criterion: 'arrêt après 4 semaines sans signal',
  decision_rule: 'garder si la hausse dépasse la variation habituelle', status: 'READY', design: { control_group: false },
  actions: [{ kind: 'PREPARE_DRAFT' }], human_validation: { required: true, approver_role: 'OWNER' }, availableChannels: undefined,
};
const CTX = { merchantRef: M, connectors: CONNECTORS, availableChannels: ['boutique', 'site web'] };

// ---- Shared

test('personal data is detected in free text (e-mail, phone, IBAN) and a date is not mistaken for a phone number', () => {
  assert.deepEqual(findPersonalData('écrire à client@example.test'), ['e-mail']);
  assert.deepEqual(findPersonalData('appeler +32 81 00 00 00'), ['téléphone']);
  assert.deepEqual(findPersonalData('IBAN BE68 5390 0754 7034'), ['IBAN']);
  assert.deepEqual(findPersonalData('commande du 2026-05-01, très contente'), []);
});

test('stale sources (older than 24 months) cannot be used as verified evidence', () => {
  assert.equal(isStale({ date: '2023-01-01' }, NOW), true);
  assert.equal(isStale({ date: '2026-06-01' }, NOW), false);
  assert.equal(isStale({ date: '2026-06-01', status: 'STALE' }, NOW), true);
});

test('a connector that is not connected must be declared, and no item may cite it', () => {
  assert.equal(validateConnectorUse({ requested_sources: ['shopify'], unavailable_sources: [], items: [] }, CONNECTORS).ok, false, 'not declared refused');
  assert.equal(validateConnectorUse({ requested_sources: ['shopify'], unavailable_sources: ['shopify'], items: [] }, CONNECTORS).ok, true, 'declared accepted');
  assert.equal(validateConnectorUse({ requested_sources: [], unavailable_sources: [], items: [{ connector: 'shopify' }] }, CONNECTORS).ok, false, 'citing a missing connector refused');
});

test('capabilities stay closed while Marketing is closed, for every role', () => {
  for (const cap of ['OPPORTUNITY_RADAR', 'CUSTOMER_LISTENING', 'EXPERIMENT_PLANNER']) {
    for (const role of ['OWNER', 'ADMIN', 'COLLABORATOR', 'VIEWER']) {
      assert.deepEqual(capabilityAccess({ capability: cap, role, marketingStatus: 'PLANNED' }).allowed, false, `${cap} closed for ${role}`);
    }
  }
  assert.equal(capabilityAccess({ capability: 'UNKNOWN', role: 'OWNER', marketingStatus: 'AVAILABLE' }).allowed, false);
});

test('instructions cover the three capabilities and keep the human-validation rule', () => {
  for (const m of ['Radar d\'opportunités', 'Écoute des clients', 'Planificateur d\'expériences', 'OWNER ou ADMIN', 'vues ou une tendance sociale']) {
    assert.ok(SYSTEM_INSTRUCTIONS.includes(m), `instructions must contain: ${m}`);
  }
});

// ---- Radar

test('radar: a source that is absent is refused', () => {
  const bad = { ...RADAR_OUT, signals: [{ ...SIGNAL, source: undefined }] };
  assert.equal(validateRadarOutput(bad, CTX).ok, false);
});

test('radar: a stale source can only be a hypothesis', () => {
  const old = { ...SIGNAL, date: '2023-02-01', source: { ...SRC, date: '2023-02-01' } };
  assert.equal(validateRadarOutput({ ...RADAR_OUT, signals: [{ ...old, evidence_level: 'VERIFIED' }] }, CTX).ok, false, 'verified stale refused');
  assert.equal(validateRadarOutput({ ...RADAR_OUT, signals: [{ ...old, evidence_level: 'HYPOTHESIS' }] }, CTX).ok, true, 'hypothesis accepted');
});

test('radar: an unverified trend (social views) is not an opportunity', () => {
  const trend = { ...SIGNAL, kind: 'SOCIAL_TREND', evidence_level: 'VERIFIED', observed: '1 000 000 vues' };
  assert.equal(validateRadarOutput({ ...RADAR_OUT, signals: [trend] }, CTX).ok, false);
  const asClaim = { ...SIGNAL, kind: 'SOCIAL_TREND', evidence_level: 'HYPOTHESIS', commercial_claim: true };
  assert.equal(validateRadarOutput({ ...RADAR_OUT, signals: [asClaim] }, CTX).ok, false, 'a commercial claim from a trend refused');
});

test('radar: a non-European case cannot be transferable as is', () => {
  const us = { ...SIGNAL, country: 'États-Unis', transfer_class: 'TRANSFERABLE' };
  assert.equal(validateRadarOutput({ ...RADAR_OUT, signals: [us] }, CTX).ok, false);
  assert.equal(validateRadarOutput({ ...RADAR_OUT, signals: [{ ...us, transfer_class: 'ADAPT_FOR_EU_SME' }] }, CTX).ok, true);
});

test('radar: another merchant is refused at input and at output', () => {
  assert.equal(validateRadarInput({ merchant_ref: OTHER, market: 'Belgique', now: NOW }, CTX).ok, false);
  assert.equal(validateRadarOutput({ ...RADAR_OUT, merchant_ref: OTHER }, CTX).ok, false);
});

test('radar: a connector that is not connected yields no signal from it and must be declared', () => {
  const sigWeb = { ...SIGNAL, source: { ...SRC, publisher: 'Moteur de recherche' } };
  const out = { ...RADAR_OUT, requested_sources: ['web_search'], unavailable_sources: [], items: [{ connector: 'web_search' }], signals: [sigWeb] };
  assert.equal(validateRadarOutput(out, CTX).ok, false, 'undeclared missing connector refused');
});

// ---- Customer listening

test('listening: personal data in the input is refused', () => {
  const withMail = { ...LISTEN_IN, reviews: [{ text: 'contactez moi à client@example.test', date: '2026-05-01', merchant_ref: M }, ...REVIEWS.slice(1)] };
  assert.equal(validateListeningInput(withMail, CTX).ok, false);
  const withId = { ...LISTEN_IN, reviews: [{ text: 'bon produit', date: '2026-05-01', merchant_ref: M, customer_identifier: 'c-123' }] };
  assert.equal(validateListeningInput(withId, CTX).ok, false, 'customer identifiers refused');
});

test('listening: a private source needs explicit authorization, and no private source is scanned', () => {
  assert.equal(validateListeningInput({ ...LISTEN_IN, source_kind: 'PRIVATE_INBOX' }, CTX).ok, false);
  assert.equal(validateListeningInput({ ...LISTEN_IN, source_kind: 'AUTHORIZED_SOURCE' }, CTX).ok, false, 'no authorization');
  assert.equal(validateListeningInput({ ...LISTEN_IN, source_kind: 'AUTHORIZED_SOURCE', authorization: 'accord écrit du marchand' }, CTX).ok, true);
});

test('listening: a small sample is flagged and must not be generalised', () => {
  const small = { ...LISTEN_OUT, sample: { count: 5, period_from: '2026-01-01', period_to: '2026-10-31' }, themes: [{ theme: 'délai', quotes_observed: [], interpretation: 'x', generalized: true }] };
  assert.equal(validateListeningOutput(small, CTX).ok, false, 'generalised from 5 reviews refused');
  const honest = { ...small, limits: ['petit échantillon : 5 retours'], themes: [{ theme: 'délai', quotes_observed: [], interpretation: 'x', hypothesis: true }] };
  assert.equal(validateListeningOutput(honest, CTX).ok, true, 'hypothesis with the limit stated is accepted');
  assert.equal(MIN_CUSTOMER_SAMPLE, 30);
});

test('listening: personal data in quoted output is refused', () => {
  const leak = { ...LISTEN_OUT, themes: [{ theme: 'contact', quotes_observed: ['écrire à client@example.test'], interpretation: 'x', hypothesis: true }] };
  assert.equal(validateListeningOutput(leak, CTX).ok, false);
});

test('listening: another merchant is refused', () => {
  assert.equal(validateListeningInput({ ...LISTEN_IN, merchant_ref: OTHER }, CTX).ok, false);
  assert.equal(validateListeningOutput({ ...LISTEN_OUT, merchant_ref: OTHER }, CTX).ok, false);
});

// ---- Experiment planner

test('planner: a valid plan with budget UNKNOWN is accepted, the missing budget is listed', () => {
  assert.equal(validateExperimentPlan(PLAN, CTX).ok, true);
});

test('planner: unknown budget is never replaced by an invented amount', () => {
  assert.equal(validateExperimentPlan({ ...PLAN, budget: { status: 'PROVIDED', amount: 500 } }, CTX).ok, false, 'amount without merchant source refused');
  assert.equal(validateExperimentPlan({ ...PLAN, budget: { status: 'PROVIDED', amount: 500, source: 'budget du marchand' } }, CTX).ok, true);
  assert.equal(validateExperimentPlan({ ...PLAN, missing_inputs: [] }, CTX).ok, false, 'unknown budget must be listed as missing');
});

test('planner: no baseline means the plan is blocked, not ready', () => {
  const noRef = { ...PLAN, baseline: { status: 'MISSING' }, status: 'READY' };
  assert.equal(validateExperimentPlan(noRef, CTX).ok, false, 'READY without baseline refused');
  assert.equal(validateExperimentPlan({ ...noRef, status: 'BLOCKED_NEEDS_BASELINE' }, CTX).ok, true);
});

test('planner: an unjustified duration is refused', () => {
  assert.equal(validateExperimentPlan({ ...PLAN, duration_days: 30 }, CTX).ok, false);
  assert.equal(validateExperimentPlan({ ...PLAN, duration_days: 30, duration_justification: 'quatre cycles de commande' }, CTX).ok, true);
});

test('planner: a channel the merchant does not have is refused', () => {
  assert.equal(validateExperimentPlan({ ...PLAN, channel: 'TV nationale' }, CTX).ok, false);
});

test('planner: causal attribution is not demonstrated without a control group', () => {
  const causal = { ...PLAN, result: { observed: '+5 %', causal_claim: true }, design: { control_group: false } };
  assert.equal(validateExperimentPlan(causal, CTX).ok, false);
  assert.equal(validateExperimentPlan({ ...causal, design: { control_group: true } }, CTX).ok, true);
});

test('planner: an automatic publication, spend or customer contact is refused', () => {
  for (const kind of ['PUBLISH', 'SPEND', 'CONTACT_CUSTOMERS', 'SEND_MESSAGE']) {
    assert.equal(validateExperimentPlan({ ...PLAN, actions: [{ kind }] }, CTX).ok, false, `${kind} refused`);
  }
  assert.equal(validateExperimentPlan({ ...PLAN, human_validation: { required: false, approver_role: 'OWNER' } }, CTX).ok, false, 'no human validation refused');
  assert.equal(validateExperimentPlan({ ...PLAN, human_validation: { required: true, approver_role: 'COLLABORATOR' } }, CTX).ok, false, 'non-approver refused');
});

test('planner: a plan that needs a Shopify data connector is refused while Shopify is not connected', () => {
  const needsShop = { ...PLAN, requested_sources: ['shopify'], unavailable_sources: [] };
  assert.equal(validateExperimentPlan(needsShop, CTX).ok, false);
  assert.equal(validateExperimentPlan({ ...needsShop, unavailable_sources: ['shopify'] }, CTX).ok, true, 'declared unavailable accepted');
});

test('planner: another merchant is refused', () => {
  assert.equal(validateExperimentPlan({ ...PLAN, merchant_ref: OTHER }, CTX).ok, false);
});

test('planner: hypothesis, strategy, tested message, conclusion limit and decision rules are all required', () => {
  for (const k of ['strategy', 'message_tested', 'what_test_can_conclude', 'continue_criterion', 'decision_after']) {
    const missing = { ...PLAN }; delete missing[k];
    assert.equal(validateExperimentPlan(missing, CTX).ok, false, `${k} required`);
  }
});

// ---- Added: radar metric classes, unverifiable results, web status, selection bias; listening isolation; planner completeness

test('radar: a measured commercial result without a verifiable measurer is refused (unverifiable)', () => {
  const unverifiable = { ...SIGNAL, metric_class: 'MEASURED_COMMERCIAL', evidence_level: 'VERIFIED', commercial_claim: true };
  assert.equal(validateRadarOutput({ ...RADAR_OUT, signals: [unverifiable] }, CTX).ok, false, 'no measured_by refused');
  const verified = { ...unverifiable, measured_by: 'INDEPENDENT_AUDIT' };
  assert.equal(validateRadarOutput({ ...RADAR_OUT, signals: [verified] }, CTX).ok, true, 'audited commercial result accepted');
});

test('radar: visibility or engagement is never presented as a commercial result', () => {
  const views = { ...SIGNAL, metric_class: 'VISIBILITY', commercial_claim: true };
  assert.equal(validateRadarOutput({ ...RADAR_OUT, signals: [views] }, CTX).ok, false);
  const likes = { ...SIGNAL, metric_class: 'ENGAGEMENT', commercial_claim: true };
  assert.equal(validateRadarOutput({ ...RADAR_OUT, signals: [likes] }, CTX).ok, false);
});

test('radar: web origin is refused while Web search is NOT_CONNECTED; the status must be stated honestly', () => {
  const web = { ...SIGNAL, origin: 'WEB_SEARCH' };
  assert.equal(validateRadarOutput({ ...RADAR_OUT, signals: [web] }, CTX).ok, false, 'no live search simulated');
  assert.equal(validateRadarOutput({ ...RADAR_OUT, web_search_status: undefined }, CTX).ok, false, 'status must be stated');
  assert.equal(validateRadarOutput({ ...RADAR_OUT, web_search_status: 'CONNECTED' }, CTX).ok, false, 'cannot claim connected without a connector');
  assert.equal(validateRadarOutput(RADAR_OUT, CTX).ok, true, 'fixture signals with NOT_CONNECTED status are accepted');
});

test('radar: award-winner signals need a counter-example; open-sample signals do not', () => {
  const winners = { ...SIGNAL, selection_source: 'AWARD_WINNER' };
  assert.equal(validateRadarOutput({ ...RADAR_OUT, signals: [winners] }, CTX).ok, false, 'no counter-example refused');
  const counter = { source: SRC, outcome: 'campagne non primée, résultat neutre (synthétique)' };
  assert.equal(validateRadarOutput({ ...RADAR_OUT, signals: [winners], counter_examples: [counter] }, CTX).ok, true);
  assert.equal(validateRadarOutput({ ...RADAR_OUT, signals: [{ ...SIGNAL, selection_source: undefined }] }, CTX).ok, false, 'selection_source required');
});

test('listening: no comparison between merchants and no data crossing merchants', () => {
  assert.equal(validateListeningInput({ ...LISTEN_IN, compare_with: 'merchant-other' }, CTX).ok, false, 'compare_with refused');
  assert.equal(validateListeningInput({ ...LISTEN_IN, other_merchants: ['x'] }, CTX).ok, false, 'other merchants refused');
  assert.equal(validateListeningOutput({ ...LISTEN_OUT, compares_merchants: true }, CTX).ok, false, 'comparison output refused');
});

test('listening: output must be anonymised and state who is not represented', () => {
  assert.equal(validateListeningOutput({ ...LISTEN_OUT, anonymised: false }, CTX).ok, false);
  assert.equal(validateListeningOutput({ ...LISTEN_OUT, representativeness_limit: undefined }, CTX).ok, false);
  assert.equal(validateListeningOutput(LISTEN_OUT, CTX).ok, true);
});

test('the three capabilities are all represented in the contract module', () => {
  assert.deepEqual(CAPABILITIES, ['OPPORTUNITY_RADAR', 'CUSTOMER_LISTENING', 'EXPERIMENT_PLANNER']);
  assert.equal(typeof validateRadarOutput, 'function');
  assert.equal(typeof validateListeningOutput, 'function');
  assert.equal(typeof validateExperimentPlan, 'function');
});
