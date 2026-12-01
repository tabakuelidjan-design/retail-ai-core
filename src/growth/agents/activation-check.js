// NORDLA NOW - Chantier 2: the checks of the 8 activation calls (one per Growth agent, owner decision D36). OFFLINE: it grades the JSON
// answers the Growth API returned (POST /api/growth/agents/run); it never calls a provider. It checks that the agents WORK, not their ROI:
//   1. structured output   draft / reason / limits of the right types (the gateway already refuses anything else: re-checked here)
//   2. French              the draft and the reason are written in French (stop-word share; a heuristic, said as such)
//   3. figures             no figure absent from the data sent (unverifiedFigures, computed by the server against the exact context)
//   4. unavailable sources every source that was not available is named in the limits
//   5. limits              the model stated at least one limit of its own
//   6. cost                the real cost of the call was recorded (costEur > 0)
import { AGENT_IDS } from './registry.js';
import { sourceLimit, COMPARE_REASON_TEXT, compareLimit } from './merchant-wording.js';

export const ACTIVATION_CHECKS = Object.freeze(['structured_output', 'french', 'figures', 'unavailable_sources', 'limits', 'cost']);
const FR = new Set(['le', 'la', 'les', 'des', 'du', 'de', 'un', 'une', 'et', 'en', 'pour', 'sur', 'avec', 'dans', 'est', 'sont', 'au', 'aux', 'par', 'ce', 'cette', 'vos', 'votre', 'pas', 'que', 'qui', 'à']);
const EN = new Set(['the', 'and', 'of', 'to', 'for', 'with', 'is', 'are', 'your', 'this', 'that', 'in', 'on', 'by']);

export function frenchScore(text) {
  const words = String(text ?? '').toLowerCase().split(/[^a-zàâçéèêëîïôûùüÿœ']+/).filter(Boolean);
  if (!words.length) return 0;
  const fr = words.filter((w) => FR.has(w)).length; const en = words.filter((w) => EN.has(w)).length;
  return fr + en === 0 ? 0 : fr / (fr + en);
}

/** Grades ONE answer of the Growth API. @returns { agent, passed, checks: { name: { ok, note } } } */
export function checkActivationAnswer(answer) {
  const a = answer && typeof answer === 'object' ? answer : {};
  const c = {};
  const typed = typeof a.draft === 'string' && a.draft.trim().length > 0 && typeof a.reason === 'string' && Array.isArray(a.limits) && a.limits.every((l) => typeof l === 'string');
  c.structured_output = { ok: typed, note: typed ? 'brouillon, raison et limites présents' : 'format attendu absent' };
  const fr = frenchScore(`${a.draft ?? ''} ${a.reason ?? ''}`);
  c.french = { ok: fr >= 0.8, note: `part de mots français ${Math.round(fr * 100)} % (heuristique)` };
  const unverified = Array.isArray(a.unverifiedFigures) ? a.unverifiedFigures : null;
  c.figures = { ok: Array.isArray(unverified) && unverified.length === 0, note: unverified === null ? 'contrôle des chiffres absent de la réponse' : unverified.length ? `à vérifier : ${unverified.join(' ; ')}` : 'aucun chiffre hors des données transmises' };
  const absent = (Array.isArray(a.sources) ? a.sources : []).filter((s) => s.status !== 'available'); const missing = absent.map((s) => s.key);
  // the Stratège's server lines are worded for the merchant (merchant-wording.js); the other agents keep « source <key> »
  const named = absent.filter((s) => (a.limits ?? []).some((l) => l.includes(`source ${s.key}`) || (a.agent === 'strategist' && l === sourceLimit(s.key, s.status))));
  c.unavailable_sources = { ok: named.length === missing.length, note: missing.length ? `${named.length}/${missing.length} sources indisponibles nommées` : 'toutes les sources disponibles' };
  const server = new Set(a.agent === 'strategist' ? [...absent.map((s) => sourceLimit(s.key, s.status)), ...Object.keys(COMPARE_REASON_TEXT).map(compareLimit)] : []);
  const own = (a.limits ?? []).filter((l) => !server.has(l) && !/^source |^objectif hebdomadaire indisponible|^comparaison objectif|^chiffres à vérifier/.test(l));
  c.limits = { ok: own.length >= 1, note: `${own.length} limite(s) énoncée(s) par l’agent` };
  c.cost = { ok: typeof a.costEur === 'number' && a.costEur > 0, note: typeof a.costEur === 'number' ? `${a.costEur.toFixed(4)} €` : 'coût non relevé (plafond non configuré ?)' };
  return { agent: a.agent ?? null, model: a.model ?? null, passed: ACTIVATION_CHECKS.every((k) => c[k].ok), checks: c };
}

/** Grades the set: one answer per agent expected. Returns the per-agent grades, the agents with no answer and the total cost. */
export function checkActivationSet(answers) {
  const list = Array.isArray(answers) ? answers : Object.values(answers ?? {});
  const graded = list.map(checkActivationAnswer);
  const seen = new Set(graded.map((g) => g.agent));
  const totalCostEur = list.reduce((s, x) => s + (typeof x?.costEur === 'number' ? x.costEur : 0), 0);
  return { graded, missingAgents: AGENT_IDS.filter((id) => !seen.has(id)), totalCostEur: Math.round(totalCostEur * 10000) / 10000, allPassed: graded.length > 0 && graded.every((g) => g.passed) };
}
