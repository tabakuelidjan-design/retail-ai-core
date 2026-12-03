// NORDLA NOW N3 - a commercial mission of Croissance (Développement des ventes). Pure domain: no I/O.
// A mission carries what a commercial action needs from the objective to the next decision. Its validation and revocation are the SHARED
// proposals of Nordla (src/shared/proposals.js): only a person who may decide approves, an approval applies to ONE version of the content,
// any change of content after approval needs a new approval, and nothing goes to an external tool unless canExecute() says so.
import { createProposal, decide, revoke, editPayload, canExecute, STATE as P, ACTOR_KIND } from '../../shared/proposals.js';

export const MISSION_STATUS = Object.freeze({
  PREPARED: 'PREPARED', TO_VALIDATE: 'TO_VALIDATE', VALIDATED: 'VALIDATED', EXTERNAL: 'EXTERNAL_EXECUTION', DONE: 'DONE', MEASURING: 'MEASURING', CLOSED: 'CLOSED', TO_IMPROVE: 'TO_IMPROVE',
});
export const STATUS_LABEL_FR = Object.freeze({
  PREPARED: 'Préparée', TO_VALIDATE: 'À valider', VALIDATED: 'Validée', EXTERNAL_EXECUTION: 'En exécution externe', DONE: 'Réalisée', MEASURING: 'En cours de mesure', CLOSED: 'Terminée', TO_IMPROVE: 'À améliorer',
});
const S = MISSION_STATUS;
export const CHANNELS = Object.freeze(['instagram', 'facebook', 'tiktok', 'meta_ads', 'google_ads', 'google_business', 'shopify', 'store', 'email',
  'google_shopping', 'etsy', 'amazon', 'bol', 'tiktok_shop', 'ebay', 'cdiscount', 'kaufland']); // E-commerce (D42): the sales outlets an opportunity can target
export const MAX_MISSIONS = 100;

export class MissionError extends Error { constructor(code, message = code, status = 400) { super(message); this.code = code; this.status = status; } }

const str = (v, max = 500) => (typeof v === 'string' && v.trim() ? v.trim().slice(0, max) : null);
const list = (v, max = 20, each = 300) => (Array.isArray(v) ? v.map((x) => str(x, each)).filter(Boolean).slice(0, max) : []);
const money = (v) => { if (v === null || v === undefined || (typeof v === 'string' && !v.trim())) return null; const n = Number(v); return Number.isFinite(n) && n >= 0 && n <= 100000 ? Math.round(n * 100) / 100 : null; }; // absent = unknown, never 0

/** The content a person validates (everything that changes what is done outside Nordla). */
export function contentOf(input = {}) {
  const products = (Array.isArray(input.products) ? input.products : []).slice(0, 10).map((p) => ({ key: str(p?.key, 80), title: str(p?.title, 200) })).filter((p) => p.key || p.title);
  const channels = list(input.channels, 9, 40).filter((c) => CHANNELS.includes(c));
  return {
    objective: str(input.objective, 400), problem: str(input.problem, 600), products, audience: str(input.audience, 400),
    arguments: list(input.arguments, 8, 300), channels, budgetEur: money(input.budgetEur), period: { from: str(input.period?.from, 10), to: str(input.period?.to, 10) },
    tasks: list(input.tasks, 20, 300), constraints: list(input.constraints, 10, 300),
  };
}

/** What a mission still misses before it can be submitted (field names). */
export function missingFor(content) {
  const miss = [];
  if (!content.objective) miss.push('objective'); if (!content.problem) miss.push('problem'); if (!content.products.length) miss.push('products');
  if (!content.audience) miss.push('audience'); if (!content.arguments.length) miss.push('arguments'); if (!content.channels.length) miss.push('channels');
  if (content.budgetEur === null) miss.push('budgetEur'); if (!content.period.from || !content.period.to) miss.push('period');
  return miss;
}

/**
 * Chantier 2 - what an agent receives when a person runs it FOR a mission (the single missions system): the content, the status, the
 * sourced research already imported (reused before any new research) and the concluded results. Never the history or who acted.
 */
export const MISSION_FOCUS_RESEARCH = 10;
export function missionFocus(m) {
  if (!m || typeof m !== 'object' || typeof m.id !== 'string') return null;
  const c = m.content ?? {};
  return {
    id: m.id, status: m.status ?? null, validated: Boolean(m.proposal && m.proposal.state === P.APPROVED),
    content: { objective: c.objective ?? null, problem: c.problem ?? null, products: (c.products ?? []).map((p) => ({ key: p.key ?? null, title: p.title ?? null })), audience: c.audience ?? null, arguments: c.arguments ?? [], channels: c.channels ?? [], budgetEur: c.budgetEur ?? null, period: c.period ?? null, constraints: c.constraints ?? [] },
    research: (Array.isArray(m.research) ? m.research : []).slice(-MISSION_FOCUS_RESEARCH).map((r) => ({ url: r.url, title: r.title, publisher: r.publisher, date: r.date, country: r.country, proof_type: r.proof_type })),
    conclusions: m.conclusions ?? null,
  };
}

/** A new mission (PREPARED). `facts` = the data snapshot it was prepared from (Core context summary, stock lines...) kept as evidence, not validated content. */
export function createMission({ id, input, facts = null, origin = null, by, at }) {
  if (!/^m[A-Za-z0-9_-]{6,40}$/.test(String(id ?? ''))) throw new MissionError('MISSION_ID_INVALID');
  if (!by || !at) throw new MissionError('MISSION_INVALID', 'who and when are required');
  const content = contentOf(input);
  const proposal = createProposal({ id, module: 'growth', kind: 'mission', payload: content, proposer: { kind: by.kind ?? ACTOR_KIND.HUMAN, id: String(by.id) }, at });
  return { id, status: S.PREPARED, content, proposal, facts, origin: origin ? { kind: str(origin.kind, 40), ref: str(origin.ref, 200) } : null,
    externalBriefs: null, creations: [], results: [], nextDecisions: [], history: [{ at, by: String(by.id), event: 'created', status: S.PREPARED }] };
}

const step = (m, status, event, by, at, extra = {}) => ({ ...m, ...extra, status, history: [...m.history, { at, by: String(by.id ?? by), event, status }].slice(-200) });

/** Edit the content. After validation the mission goes back to TO_VALIDATE (the new version needs a new approval). */
export function editMission(m, input, { by, at }) {
  if ([S.EXTERNAL, S.DONE, S.MEASURING, S.CLOSED].includes(m.status)) throw new MissionError('MISSION_LOCKED', 'the mission is executed or closed: create an improved mission instead', 409);
  const content = contentOf({ ...m.content, ...input });
  const proposal = editPayload(m.proposal, content, { by: String(by.id), at });
  const back = proposal.version !== m.proposal.version && [S.TO_VALIDATE, S.VALIDATED].includes(m.status) ? S.TO_VALIDATE : m.status;
  return step({ ...m, content, proposal }, back, proposal.version === m.proposal.version ? 'edited_same' : 'edited', by, at);
}

export function submitMission(m, { by, at }) {
  if (![S.PREPARED, S.TO_IMPROVE].includes(m.status)) throw new MissionError('MISSION_STATE', `cannot submit a mission that is ${m.status}`, 409);
  const miss = missingFor(m.content); if (miss.length) throw Object.assign(new MissionError('MISSION_INCOMPLETE', 'fields are missing', 422), { missing: miss });
  return step(m, S.TO_VALIDATE, 'submitted', by, at);
}

/** A person decides on THE version shown. canDecide = the caller's role check (OWNER / ADMIN). */
export function decideMission(m, { decision, by, at, expectedVersion, canDecide }) {
  if (m.status !== S.TO_VALIDATE) throw new MissionError('MISSION_STATE', 'only a mission to validate can be decided', 409);
  const proposal = decide(m.proposal, { decision, actor: { kind: ACTOR_KIND.HUMAN, id: String(by.id) }, at, expectedVersion, canDecide });
  return step({ ...m, proposal }, decision === 'approve' ? S.VALIDATED : S.PREPARED, decision === 'approve' ? 'validated' : 'rejected_back_to_prepared', by, at);
}

export function revokeMission(m, { by, at, expectedVersion, canDecide }) {
  if (![S.VALIDATED, S.EXTERNAL].includes(m.status)) throw new MissionError('MISSION_STATE', 'only a validated mission can be revoked', 409);
  const proposal = revoke(m.proposal, { actor: { kind: ACTOR_KIND.HUMAN, id: String(by.id) }, at, expectedVersion, canDecide });
  return step({ ...m, proposal }, S.TO_VALIDATE, 'validation_revoked', by, at);
}

/** The gate before ANY work leaves Nordla (briefs handed to an external tool). */
export function startExternal(m, { by, at, briefs }) {
  if (m.status !== S.VALIDATED) throw new MissionError('MISSION_STATE', 'the mission must be validated first', 409);
  const gate = canExecute(m.proposal); if (!gate.ok) throw new MissionError(gate.reason, 'no approval of the current version', 409);
  return step(m, S.EXTERNAL, 'external_execution_started', by, at, { externalBriefs: briefs ?? m.externalBriefs, executedVersion: m.proposal.version });
}

/** A creation made outside (ChatGPT, video tool...) and imported: a reference and a fingerprint, never the claim that it was published. */
export function importCreation(m, creation, { by, at }) {
  if (![S.EXTERNAL, S.DONE].includes(m.status)) throw new MissionError('MISSION_STATE', 'creations are imported during the external execution', 409);
  const c = { kind: str(creation?.kind, 30), tool: str(creation?.tool, 60), file: str(creation?.file, 200), sha256: /^[0-9a-f]{64}$/.test(String(creation?.sha256 ?? '')) ? creation.sha256 : null, note: str(creation?.note, 300), at, by: String(by.id), approvedByOwner: creation?.approvedByOwner === true };
  if (!c.kind || (!c.file && !c.note)) throw new MissionError('CREATION_INVALID', 'a kind and a file reference (or a note) are required', 422);
  if (m.creations.length >= 50) throw new MissionError('CREATION_LIMIT', 'too many creations', 422);
  return step({ ...m, creations: [...m.creations, c] }, m.status, 'creation_imported', by, at);
}

export function markDone(m, { by, at, publishedOn = [] }) {
  if (m.status !== S.EXTERNAL) throw new MissionError('MISSION_STATE', 'only a mission in external execution can be marked done', 409);
  return step({ ...m, publishedOn: list(publishedOn, 9, 40) }, S.DONE, 'done_published_by_owner', by, at);
}

export function addResult(m, result, { by, at }) {
  if (![S.DONE, S.MEASURING].includes(m.status)) throw new MissionError('MISSION_STATE', 'results are recorded after the execution', 409);
  return step({ ...m, results: [...m.results, { ...result, at, by: String(by.id) }].slice(-50) }, S.MEASURING, 'result_recorded', by, at);
}

/** Close with the next decisions; `improve` reopens a copy-ready state TO_IMPROVE (content editable again, new approval needed). */
export function closeMission(m, { by, at, nextDecisions = [], improve = false }) {
  if (m.status !== S.MEASURING) throw new MissionError('MISSION_STATE', 'a mission is closed after its results are measured', 409);
  return step({ ...m, nextDecisions: list(nextDecisions, 10, 400) }, improve ? S.TO_IMPROVE : S.CLOSED, improve ? 'to_improve' : 'closed', by, at);
}

export const isApprovedFor = (m) => m.proposal.state === P.APPROVED && canExecute(m.proposal).ok;
