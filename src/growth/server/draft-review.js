// A4 on the SHARED proposals (src/shared/proposals.js): the human decision on a Stratège draft, bound to its CONTENT.
//
// - The content of a draft is everything except its id and its review fields. Its VERSION is the sha-256 of that content (canonical JSON, sorted keys),
//   so the same text always has the same version and any change to the text, the period, the limits, the sources or the confirmations gives another one.
// - A decision (validated / rejected) is recorded with the version it applies to. An approval never survives a change of content: on a write of the
//   drafts, a draft whose content no longer matches its recorded version is back to pending, and a review field is never accepted from the client.
// - Only the server writes a review (reviewDraft / revokeDraft), and only a human with the right (canDecide). Nothing here starts an action: no model call,
//   no publication, no message.
import { ACTOR_KIND, ProposalError, createProposal, decide, revoke, versionOf } from '../../shared/proposals.js';
import { draftId } from './follow-up-store.js';

const REVIEW_FIELDS = Object.freeze(['state', 'reviewedAt', 'reviewedBy', 'reviewedVersion']);
const NOT_CONTENT = new Set(['id', ...REVIEW_FIELDS]);
const SYSTEM = Object.freeze({ id: 'system', kind: ACTOR_KIND.SYSTEM });
const PROPOSED_AT = '1970-01-01T00:00:00.000Z';

/** The content of a draft: every field but its id and its review. */
export function contentOf(d) {
  const out = {};
  for (const k of Object.keys(d ?? {}).sort()) if (!NOT_CONTENT.has(k) && d[k] !== undefined) out[k] = d[k];
  return out;
}

/** The version of a draft's content: sha-256 of its canonical content. */
export function contentVersion(d) { return versionOf(contentOf(d)); }

/** The draft as a shared proposal in state PROPOSED (pending), bound to its content version. */
export function proposalOfDraft(d) {
  return createProposal({ id: String(draftId(d)), module: 'growth', kind: 'agent-draft', payload: contentOf(d), proposer: SYSTEM, at: PROPOSED_AT });
}

/**
 * The human decision on a pending draft. Returns the draft with its review. Throws ProposalError when the shared rules refuse it
 * (no human, no right, a stale version).
 */
export function reviewDraft(d, { status, userId, at, canDecide }) {
  const decision = status === 'validated' ? 'approve' : 'reject';
  const p = proposalOfDraft(d);
  decide(p, { decision, actor: { id: userId, kind: ACTOR_KIND.HUMAN }, at, expectedVersion: p.version, canDecide });
  return { ...d, id: draftId(d), state: status, reviewedAt: at, reviewedBy: userId ?? null, reviewedVersion: p.version };
}

/** Takes back an approval. Only a validated draft whose recorded version is still its content can be revoked. */
export function revokeDraft(d, { userId, at, canDecide }) {
  if (d.state !== 'validated' || typeof d.reviewedVersion !== 'string') throw new ProposalError('NOT_APPROVED', 'only a validated draft can be revoked');
  const p = proposalOfDraft(d);
  const approved = decide(p, { decision: 'approve', actor: { id: d.reviewedBy ?? userId, kind: ACTOR_KIND.HUMAN }, at: d.reviewedAt, expectedVersion: d.reviewedVersion, canDecide: () => true });
  revoke(approved, { actor: { id: userId, kind: ACTOR_KIND.HUMAN }, at, expectedVersion: approved.version, canDecide });
  const { reviewedAt, reviewedBy, reviewedVersion, ...rest } = d;
  return { ...rest, id: draftId(d), state: 'pending' };
}

/**
 * The drafts a client sends are checked against what the SERVER stored: a review field is never taken from the client.
 * - a draft with a recorded version keeps its review only while its content still has that version; otherwise it is pending again;
 * - a draft reviewed before this rule (no recorded version) keeps its stored review as it was;
 * - any other draft is pending, whatever state the client claims.
 */
export function sanitizeAgentDrafts(incoming, stored) {
  const old = new Map((Array.isArray(stored) ? stored : []).map((d) => [draftId(d), d]));
  return incoming.map((d) => {
    const before = old.get(draftId(d));
    const clean = Object.fromEntries(Object.entries(d).filter(([k]) => !REVIEW_FIELDS.includes(k)));
    if (!before || !['validated', 'rejected'].includes(before.state)) return { ...clean, state: 'pending' };
    if (typeof before.reviewedVersion === 'string') {
      return contentVersion(clean) === before.reviewedVersion ? { ...clean, state: before.state, reviewedAt: before.reviewedAt, reviewedBy: before.reviewedBy, reviewedVersion: before.reviewedVersion } : { ...clean, state: 'pending' };
    }
    return { ...clean, state: before.state, reviewedAt: before.reviewedAt, reviewedBy: before.reviewedBy };
  });
}
