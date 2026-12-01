// The Stratège speaks to a merchant (owner, 30/11, after the first real strat-low1 answer): no internal field name, code or technical
// state in the draft, the reason or the limits; the guardrails stay. Offline: a fake provider replays the faulty phrases of that answer.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createAgentGateway, UNAVAILABLE_MEANING, ANALYSIS_WINDOW_MEANING } from '../src/growth/agents/gateway.js';
import { agentById, AGENT_IDS } from '../src/growth/agents/registry.js';
import { merchantWording, COMPARE_REASON_TEXT, sourceLimit, compareLimit } from '../src/growth/agents/merchant-wording.js';
import { checkActivationAnswer } from '../src/growth/agents/activation-check.js';

const INTERNAL = /\bunits\b|\bnetSales\b|\bunitCost\b|[«"]\s*(units|sales|stock|price|margin)\s*[»"]|NO_SALES_DATA|PARTIAL_WEEK|SALES_MISSING|comparison|reasonText|analysisWindow|weeks8|unavailable|not_connected|unverified|source (audience|nordla|store|products|priorities)\b/i;
const DRAFT = 'Brouillon à valider, rien n’est dépensé. Pour la coque, la source indique 3 pour « units », un prix de 25 (devise non précisée), 4 pour « stock » et une marge unverified. La boutique affiche 190 de « sales » sur 2 semaines. Comparaison indisponible, raison : NO_SALES_DATA. Cible : 600 €. Une seule action à 30 € maximum, à valider par toi.';
const ANSWER = { draft: DRAFT, reason: 'goal.data.comparison : comparison.status = unavailable (NO_SALES_DATA). La fenêtre weeks8 n’est pas une demande.', limits: ['comparison.status = unavailable (NO_SALES_DATA), aucun écart calculé.', 'La devise du prix et le sens de units et de « stock » ne sont pas précisés.'] };
const SOURCES = { priorities: async () => ({ items: [{ title: 'Coûts d’achat incomplets', count: 1 }] }), products: async () => ({ rows: [{ name: 'Coque personnalisée', units: 3, price: 25, stock: 4, margin: 'unverified' }] }), audience: async () => null, store: async () => ({ weeks: 2, sales: 190 }) };
const run = async (agentId, answer = ANSWER, extra = {}) => {
  const calls = [];
  const gw = createAgentGateway({ provider: { name: 'f', model: 'm', complete: async (a) => { calls.push(a); return JSON.stringify(answer); } }, getters: SOURCES });
  const r = await gw.run({ agentId, scope: 's', goal: { weeklySalesTargetEur: 600 }, question: 'Que faire avec 30 € ?', ...extra });
  return { r, system: calls[0].system, user: JSON.parse(calls[0].user) };
};
const textOf = (r) => [r.draft, r.reason, ...r.limits].join('\n');

test('SW-1 no internal name, code or state reaches the merchant, in the draft, the reason or the limits (model and server lines)', async () => {
  const { r } = await run('strategist');
  assert.doesNotMatch(textOf(r), INTERNAL);
  assert.ok(r.limits.includes('Comparaison avec l’objectif impossible : les ventes semaine par semaine ne sont pas disponibles.'));
  assert.ok(r.limits.includes('Données d’audience : information indisponible.'));
  assert.ok(r.limits.includes('Contexte commercial Nordla non connecté.'));
});

test('SW-2 facts are kept: same figures, no currency or unit added, no meaning invented, nothing missing turned into zero, no customer assumed', async () => {
  const { r } = await run('strategist');
  const before = [ANSWER.draft].join(' ').match(/\d+/g); assert.deepEqual(r.draft.match(/\d+/g), before);
  assert.equal((textOf(r).match(/€/g) ?? []).length, (JSON.stringify(ANSWER).match(/€/g) ?? []).length);
  assert.doesNotMatch(textOf(r), /190\s*(€|euros)|25\s*(€|euros)|vendu|command[ée]e|\bzéro\b|\b0\b|client|contact/i);
  assert.match(r.draft, /affiche des ventes déclarées : 190 sur 2 semaines/); assert.match(r.draft, /à valider/); assert.match(r.draft, /rien n’est dépensé/);
  assert.equal(r.requiresHumanConfirmation, true); assert.deepEqual(r.unverifiedFigures, []);
});

test('SW-3 the guardrails are still sent: reading rules, missing-source meaning, window set by Nordla, draft only; plus the wording rule', async () => {
  const { system, user } = await run('strategist');
  for (const rule of [/jamais zéro/, /Tu ne publies rien/, /ne dépenses rien/, /aucun client, aucune liste ni aucun contact joignable/, /sans unité ou devise déclarée/, /jamais une demande de la personne/, /au plus 5 phrases courtes/, /Ne recopie jamais un nom de champ/]) assert.match(system, rule);
  assert.equal(user.context.audience.meaning, UNAVAILABLE_MEANING); assert.equal(user.analysisWindow.meaning, ANALYSIS_WINDOW_MEANING);
  assert.equal(user.context.goal.data.comparison.reason, 'NO_SALES_DATA');
  assert.equal(user.context.goal.data.comparison.reasonText, COMPARE_REASON_TEXT.NO_SALES_DATA);
  assert.equal(user.context.store.data.sales, 190, 'the data itself is unchanged');
});

test('SW-4 ordinary French is left alone, and every reason of the comparison engine has its French words', () => {
  for (const s of ['Le stock est faible : 4 articles.', 'Des mains sales abîment le support.', 'Le prix de 25 reste à confirmer, la marge aussi.', 'Une « vente » se confirme en caisse.']) assert.equal(merchantWording(s), s);
  const engine = readFileSync(new URL('../src/growth/goal/compare.js', import.meta.url), 'utf8');
  const reasons = [...new Set([...engine.matchAll(/unavailable\('([A-Z_]+)'/g)].map((m) => m[1]))];
  assert.ok(reasons.length >= 6); for (const x of reasons) assert.ok(COMPARE_REASON_TEXT[x], x);
});

test('SW-5 the other seven agents are unchanged: same prompt without the wording rule, same server lines, text not reworded', async () => {
  for (const id of AGENT_IDS.filter((x) => x !== 'strategist')) assert.doesNotMatch(agentById(id).system, /Ne recopie jamais un nom de champ/, id);
  const { r, user } = await run('store');
  assert.equal(r.draft, ANSWER.draft);
  assert.ok(r.limits.includes('comparaison objectif / ventes indisponible : NO_SALES_DATA')); assert.ok(r.limits.includes('source nordla: non connectée'));
  assert.equal(user.context.goal.data.comparison.reasonText, undefined);
});

test('SW-6 the offline activation check still counts the Stratège’s French server lines as naming its missing sources', async () => {
  const { r } = await run('strategist');
  const c = checkActivationAnswer(r).checks;
  assert.equal(c.unavailable_sources.ok, true, c.unavailable_sources.note); assert.equal(c.limits.note, '2 limite(s) énoncée(s) par l’agent');
  assert.equal(checkActivationAnswer({ ...r, limits: r.limits.filter((l) => l !== sourceLimit('audience', 'unavailable')) }).checks.unavailable_sources.ok, false);
  assert.ok(compareLimit('PARTIAL_WEEK').includes('incomplète'));
});

test('SW-7 field names become natural French, with the value kept and nothing inferred', () => {
  const cases = [
    ['3 pour « units »', 'Quantité indiquée : 3'],
    ['190 de « sales »', 'Ventes déclarées : 190'],
    ['La source indique 3 pour « units », un prix de 25 (devise non précisée), 4 pour « stock » et une marge unverified.', 'Quantité indiquée : 3, un prix de 25 (devise non précisée), stock indiqué : 4 et une marge non vérifiée.'],
    ['Pour la coque, la source indique 3 pour units.', 'Pour la coque, quantité indiquée : 3.'],
    ['La boutique affiche 190 de « sales » sur 2 semaines, sans devise déclarée.', 'La boutique affiche des ventes déclarées : 190 sur 2 semaines, sans devise déclarée.'],
    ['Les 190 de « sales » sur 2 semaines n’ont pas de devise déclarée.', 'Les ventes déclarées (190) sur 2 semaines n’ont pas de devise déclarée.'],
    ['Le sens exact de « units » (3) et de « stock » (4) n’est pas précisé.', 'Le sens exact de la quantité indiquée (3) et du stock indiqué (4) n’est pas précisé.'],
    ['Précisez ce que recouvrent « units » (3) et « stock » (4).', 'Précisez ce que recouvrent la quantité indiquée (3) et le stock indiqué (4).'],
    ['Le champ « units » reste à préciser, comme la « price » et units.', 'La quantité indiquée reste à préciser, comme le prix indiqué et la quantité indiquée.'],
    ['190 € de « sales » ; 4 pour stock.', 'Ventes déclarées : 190 € ; stock indiqué : 4.'],
  ];
  for (const [from, to] of cases) {
    assert.equal(merchantWording(from), to, from);
    assert.equal(merchantWording(to), to, `stable: ${to}`);
    assert.deepEqual(to.match(/\d+/g), from.match(/\d+/g), from);
    assert.equal((to.match(/€/g) ?? []).length, (from.match(/€/g) ?? []).length, from);
    assert.doesNotMatch(to, /\d pour (quantité|ventes|stock|prix)|\d de (ventes|quantité)|vendu|command/i, from);
  }
  // a currency is never announced by this file, absent or not: that sentence stays the model's, from the source
  assert.doesNotMatch(merchantWording('190 de « sales »'), /devise|€|euro/i);
  for (const s of ['Il reste 4 de stock en réserve.', 'Un carton de 3 pour la vitrine.', 'Le prix de 25 est affiché.']) assert.equal(merchantWording(s), s);
});

test('SW-8 the prompt asks for the natural forms and keeps the currency sentence conditional on the source', () => {
  const s = agentById('strategist').system;
  for (const re of [/« quantité indiquée : 3 »/, /« ventes déclarées : 190, devise non précisée »/, /seulement si la source n’en déclare aucune/, /jamais « 3 pour quantité » ni « 190 de ventes »/, /aucune unité, devise, période ni action que la source ne déclare pas/]) assert.match(s, re);
});
