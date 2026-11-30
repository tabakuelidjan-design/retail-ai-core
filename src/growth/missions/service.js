// NORDLA NOW N3 - the missions of ONE merchant, kept in the Growth follow-up store (the same versioned, merchant-filtered table as
// Opportunités and Suite commerciale), under a key the browser's generic follow-up route can NOT write (followUpKeyOk refuses it): the
// mission rules (validation, gate before execution) cannot be bypassed by writing the row directly.
import * as M from './mission.js';
import { normalizeResult, concludeResults } from './results.js';
import { buildBriefs, loadBrandRules } from './briefs.js';
import { loadProductFacts } from './product-facts.js';
import { isCompleteWebResult } from '../../brand-strategist/web-research-port.js';

export const missionsKey = (scope) => `nordla.growth.missions.v1:${scope}`;

/** What Nordla prepares from the Core's commercial context and a product: the facts it saw and a draft input with its blanks named. */
export function prepareMissionInput({ context = null, product = null, objective = null, problem = null, audience = null, channels = [], budgetEur = null, period = null }) {
  const sec = context?.sections ?? {};
  const o = sec.objectives?.state === 'AVAILABLE' ? sec.objectives.data.objectives : null;
  const facts = {
    contextAt: context?.generatedAt ?? null, states: context?.summary ?? null,
    stock: sec.stock?.state === 'AVAILABLE' ? { reorderAlerts: sec.stock.data.reorderAlerts?.count ?? null, stockouts: sec.stock.data.reorderAlerts?.stockouts ?? null } : { state: sec.stock?.state ?? 'NOT_CONNECTED' },
    finance: sec.finance?.state === 'AVAILABLE' ? { payablesOverdue: sec.finance.data.payables.overdue, remainingCentsByCurrency: sec.finance.data.payables.remainingCentsByCurrency } : { state: sec.finance?.state ?? 'NOT_CONNECTED' },
    product: product ? { key: product.key, title: product.title, variants: product.variants, snapshotReadAt: product.snapshotReadAt, missing: product.missing } : null,
  };
  const constraints = [...(o?.constraints ?? []).map((x) => (typeof x === 'string' ? x : x?.label ?? null)).filter(Boolean)];
  const input = {
    objective: objective ?? (o?.expected_result ?? o?.priority?.label ?? null), problem, audience, channels, budgetEur, period: period ?? { from: null, to: o?.deadline ?? null },
    products: product ? [{ key: product.key, title: product.title }] : [], arguments: product ? product.facts.slice(0, 3).map((f) => f.claim) : [], constraints,
  };
  return { input, facts, missing: M.missingFor(M.contentOf(input)) };
}

/**
 * @param o.store        follow-up store ({ list(merchantId), put(merchantId, key, value, expectedVersion, userId) })
 * @param o.canDecide    (actor) => boolean : who may validate (OWNER / ADMIN in hosted Growth)
 * @param o.brandKey     the merchant's brand file key (config/creator/brand-rules-<key>.json), or null
 */
export function createMissionService({ store, merchantId, historyScope, canDecide = () => false, brandKey = null, now = () => new Date(), newId = () => `m${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`, loadFacts = loadProductFacts }) {
  const key = missionsKey(historyScope);
  async function read() { const row = (await store.list(merchantId)).find((r) => r.key === key) ?? null; return { missions: row?.value?.missions ?? [], version: row?.version ?? 0 }; }
  async function write(missions, version, actor) {
    if (missions.length > M.MAX_MISSIONS) throw new M.MissionError('MISSION_LIMIT', 'too many missions', 422);
    const r = await store.put(merchantId, key, { missions }, version, actor?.id ?? null, now());
    if (!r.ok) throw new M.MissionError('VERSION_CONFLICT', 'the missions changed meanwhile: reload', 409);
  }
  async function mutate(id, actor, fn) {
    const { missions, version } = await read();
    const i = missions.findIndex((m) => m.id === id); if (i < 0) throw new M.MissionError('MISSION_NOT_FOUND', 'unknown mission', 404);
    const next = fn(missions[i]); const all = [...missions]; all[i] = next; await write(all, version, actor); return view(next);
  }
  const at = () => now().toISOString();
  const decider = (actor) => () => canDecide(actor) === true;
  const view = (m) => ({ ...m, statusLabel: M.STATUS_LABEL_FR[m.status], version: m.proposal.version, missing: M.missingFor(m.content), conclusions: concludeResults(m.results) });
  const briefsOf = (m, productUrl) => buildBriefs({ mission: m, products: m.content.products.map((p) => (p.key ? loadFacts(p.key) : null)), brand: brandKey ? loadBrandRules(brandKey) : null, productUrl });

  return Object.freeze({
    async list() { return (await read()).missions.map(view); },
    async get(id) { const m = (await read()).missions.find((x) => x.id === id); if (!m) throw new M.MissionError('MISSION_NOT_FOUND', 'unknown mission', 404); return view(m); },
    async create({ input, facts = null, origin = null, actor }) {
      const { missions, version } = await read();
      const m = M.createMission({ id: newId(), input, facts, origin, by: actor, at: at() });
      await write([...missions, m], version, actor); return view(m);
    },
    edit: (id, { input, actor }) => mutate(id, actor, (m) => M.editMission(m, input, { by: actor, at: at() })),
    submit: (id, { actor }) => mutate(id, actor, (m) => M.submitMission(m, { by: actor, at: at() })),
    decide: (id, { decision, expectedVersion, actor }) => mutate(id, actor, (m) => M.decideMission(m, { decision, by: actor, at: at(), expectedVersion, canDecide: decider(actor) })),
    revoke: (id, { expectedVersion, actor }) => mutate(id, actor, (m) => M.revokeMission(m, { by: actor, at: at(), expectedVersion, canDecide: decider(actor) })),
    /** The briefs, at any time (to review before validation); handed out for execution only through startExternal. */
    async briefs(id, { productUrl = null } = {}) { const m = (await read()).missions.find((x) => x.id === id); if (!m) throw new M.MissionError('MISSION_NOT_FOUND', 'unknown mission', 404); return briefsOf(m, productUrl); },
    startExternal: (id, { actor, productUrl = null }) => mutate(id, actor, (m) => M.startExternal(m, { by: actor, at: at(), briefs: { ...briefsOf(m, productUrl), generatedAt: at() } })),
    importCreation: (id, { creation, actor }) => mutate(id, actor, (m) => M.importCreation(m, creation, { by: actor, at: at() })),
    markDone: (id, { actor, publishedOn }) => mutate(id, actor, (m) => M.markDone(m, { by: actor, at: at(), publishedOn })),
    recordResult: (id, { result, actor }) => mutate(id, actor, (m) => M.addResult(m, normalizeResult(result), { by: actor, at: at() })),
    close: (id, { actor, nextDecisions, improve = false }) => mutate(id, actor, (m) => M.closeMission(m, { by: actor, at: at(), nextDecisions, improve })),
    /** External research results pasted back by the founder: only complete, sourced results are kept (the research port contract). */
    importResearch: (id, { results = [], actor }) => mutate(id, actor, (m) => {
      const kept = (Array.isArray(results) ? results : []).filter(isCompleteWebResult).slice(0, 30);
      return { ...m, research: [...(m.research ?? []), ...kept.map((r) => ({ url: r.url, title: r.title, publisher: r.publisher, date: r.date, country: r.country, proof_type: r.proof_type }))].slice(-60), history: [...m.history, { at: at(), by: String(actor.id), event: `research_imported_${kept.length}_of_${Array.isArray(results) ? results.length : 0}`, status: m.status }] };
    }),
  });
}
