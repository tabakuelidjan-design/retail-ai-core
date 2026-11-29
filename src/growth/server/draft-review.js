// A4 on the SHARED proposals (src/shared/proposals.js): the human decision on a Stratège draft, bound to the CONTENT the human saw.
//
// - The content of a draft is everything except its id and its review fields. Its VERSION is the sha-256 of that content (canonical JSON, sorted keys).
//   The server sends the version of each draft with the follow-up (draft_versions); the page sends it back with its decision.
// - A decision is refused, with nothing written, when the version sent is not the version of the current content (VERSION_CHANGED), when none is sent
//   (VERSION_REQUIRED), or when the content is too large to be versioned (DRAFT_TOO_LARGE, the 16 KB limit of proposals.js).
// - An approval never survives a change of content: a draft whose content no longer matches its recorded version is pending again.
// - An approval recorded BEFORE versions existed has no verifiable version: it is treated as pending and must be given again.
// - A review is never taken from the client; only the server writes it. Nothing here starts an action: no model call, no publication, no message.
import { ACTOR_KIND, ProposalError, createProposal, decide, revoke, versionOf } from '../../shared/proposals.js';
import { draftId } from './follow-up-store.js';

const REVIEW_FIELDS = Object.freeze(['state', 'reviewedAt', 'reviewedBy', 'reviewedVersion']);
const NOT_CONTENT = new Set(['id', ...REVIEW_FIELDS]);
const SYSTEM = Object.freeze({ id: 'system', kind: ACTOR_KIND.SYSTEM });
const PROPOSED_AT = '1970-01-01T00:00:00.000Z';
export const VERSION_RE = /^[0-9a-f]{64}$/;

/** The content of a draft: every field but its id and its review. */
export function contentOf(d) {
  const out = {};
  for (const k of Object.keys(d ?? {}).sort()) if (!NOT_CONTENT.has(k) && d[k] !== undefined) out[k] = d[k];
  return out;
}

/** The version of a draft's content. Throws ProposalError PAYLOAD_TOO_LARGE above 16 KB. */
export function contentVersion(d) { return versionOf(contentOf(d)); }

/** contentVersion, or null when the draft cannot be versioned (too large): it can then never be decided. */
export function versionOrNull(d) { try { return contentVersion(d); } catch { return null; } }

/**
 * The draft as the server judges it: an approval without a verifiable version (recorded before versions existed) is PENDING.
 * A rejection is final and is kept as it was.
 */
export function effectiveDraft(d) {
  if (d?.state !== 'validated' || typeof d.reviewedVersion === 'string') return d;
  const { reviewedAt, reviewedBy, reviewedVersion, ...rest } = d; // eslint-disable-line no-unused-vars
  return { ...rest, state: 'pending' };
}

/** The draft as a shared proposal in state PROPOSED (pending), bound to its content version. */
export function proposalOfDraft(d) {
  return createProposal({ id: String(draftId(d)), module: 'growth', kind: 'agent-draft', payload: contentOf(d), proposer: SYSTEM, at: PROPOSED_AT });
}

/**
 * The human decision on a pending draft (already the effective one). `expectedVersion` is the version the human saw: it must be the current one.
 * Returns the draft with its review. Throws ProposalError when refused: nothing is changed.
 */
export function reviewDraft(d, { status, userId, at, canDecide, expectedVersion }) {
  const decision = status === 'validated' ? 'approve' : 'reject';
  const p = proposalOfDraft(d);
  decide(p, { decision, actor: { id: userId, kind: ACTOR_KIND.HUMAN }, at, expectedVersion, canDecide });
  return { ...d, id: draftId(d), state: status, reviewedAt: at, reviewedBy: userId ?? null, reviewedVersion: p.version };
}

/** Takes back an approval. Only a validated draft (with a verifiable version) can be revoked, and only with the version of that approval. */
export function revokeDraft(d, { userId, at, canDecide, expectedVersion }) {
  if (d.state !== 'validated' || typeof d.reviewedVersion !== 'string') throw new ProposalError('NOT_APPROVED', 'only a validated draft can be revoked');
  const p = proposalOfDraft(d);
  const approved = decide(p, { decision: 'approve', actor: { id: d.reviewedBy ?? userId, kind: ACTOR_KIND.HUMAN }, at: d.reviewedAt, expectedVersion: d.reviewedVersion, canDecide: () => true });
  revoke(approved, { actor: { id: userId, kind: ACTOR_KIND.HUMAN }, at, expectedVersion, canDecide });
  const { reviewedAt, reviewedBy, reviewedVersion, ...rest } = d; // eslint-disable-line no-unused-vars
  return { ...rest, id: draftId(d), state: 'pending' };
}

/** The answer for a refused decision: nothing was written. */
export function refusalOf(e, d) {
  if (e.code === 'PAYLOAD_TOO_LARGE') return { status: 413, body: { error: { code: 'DRAFT_TOO_LARGE', message: 'Brouillon trop long pour être approuvé (16 Ko au maximum). Aucune décision enregistrée.' } } };
  if (e.code === 'VERSION_CHANGED') return { status: 409, body: { error: { code: 'VERSION_CHANGED', message: 'Le brouillon a été modifié depuis son affichage. Rechargez la page avant de décider.' }, current: { id: draftId(d), version: versionOrNull(d) } } };
  if (e.code === 'DECISION_INVALID' && /expectedVersion/.test(e.message)) return { status: 400, body: { error: { code: 'VERSION_REQUIRED', message: 'La version du brouillon affiché est requise.' } } };
  return { status: 409, body: { error: { code: e.code, message: e.message } } };
}

/**
 * The drafts a client sends are checked against what the SERVER stored: a review field is never taken from the client.
 * - a draft with a recorded version keeps its review only while its content still has that version; otherwise it is pending again;
 * - a rejection recorded before versions existed is kept as it was;
 * - anything else is pending, whatever state the client claims.
 */
export function sanitizeAgentDrafts(incoming, stored) {
  const old = new Map((Array.isArray(stored) ? stored : []).map((d) => [draftId(d), effectiveDraft(d)]));
  return incoming.map((d) => {
    const clean = Object.fromEntries(Object.entries(d).filter(([k]) => !REVIEW_FIELDS.includes(k)));
    const before = old.get(draftId(d));
    if (!before || !['validated', 'rejected'].includes(before.state)) return { ...clean, state: 'pending' };
    if (typeof before.reviewedVersion !== 'string') return { ...clean, state: 'rejected', reviewedAt: before.reviewedAt, reviewedBy: before.reviewedBy };
    return versionOrNull(clean) === before.reviewedVersion
      ? { ...clean, state: before.state, reviewedAt: before.reviewedAt, reviewedBy: before.reviewedBy, reviewedVersion: before.reviewedVersion }
      : { ...clean, state: 'pending' };
  });
}
