// Nordla proposals with HUMAN validation (shared by every module). An agent or a person PROPOSES an action (a change of a module's
// data, or something sent to a third party). A human with the right to decide APPROVES or REJECTS one exact version of it.
// This file executes NOTHING: there is no execute / send / publish function. An executor elsewhere may act only when canExecute()
// says so, and an approval never survives an edit (the version changes, the approval no longer applies).
//
// Rules, all enforced here:
//   - a payload is a plain JSON object (no functions, no NaN, no undefined, bounded size and depth);
//   - the VERSION is the sha-256 of the canonical payload (sorted keys): same content, same version;
//   - only a HUMAN actor can approve or reject, and only when the caller's canDecide(actor, module) says yes (default: nobody);
//   - a decision must name the version it applies to (expectedVersion): a stale view cannot approve a changed proposal;
//   - an edit that changes the payload resets the proposal to PROPOSED; a final state (REJECTED, WITHDRAWN) is never reopened.
// Every function returns a NEW frozen object: the inputs are never modified.

import { createHash } from 'node:crypto';

export const STATE = Object.freeze({ PROPOSED: 'PROPOSED', APPROVED: 'APPROVED', REJECTED: 'REJECTED', WITHDRAWN: 'WITHDRAWN' });
export const ACTOR_KIND = Object.freeze({ HUMAN: 'human', AGENT: 'agent', SYSTEM: 'system' });
export const MAX_PAYLOAD_BYTES = 16 * 1024;
const MAX_DEPTH = 12;
const NAME = /^[a-z][a-z0-9-]{1,40}$/;

export class ProposalError extends Error {
  constructor(code, message) { super(message ?? code); this.name = 'ProposalError'; this.code = code; }
}

/** A plain JSON value, deep-copied with sorted keys. Anything else (functions, undefined, NaN, Date, class instances) is refused. */
export function canonicalPayload(value, depth = 0) {
  if (depth > MAX_DEPTH) throw new ProposalError('PAYLOAD_INVALID', 'payload nested too deeply');
  if (value === null || typeof value === 'string' || typeof value === 'boolean') return value;
  if (typeof value === 'number') { if (!Number.isFinite(value)) throw new ProposalError('PAYLOAD_INVALID', 'payload has a non-finite number'); return value; }
  if (Array.isArray(value)) return value.map((v) => canonicalPayload(v, depth + 1));
  if (typeof value === 'object') {
    const proto = Object.getPrototypeOf(value);
    if (proto !== Object.prototype && proto !== null) throw new ProposalError('PAYLOAD_INVALID', 'payload must be plain data');
    const out = {};
    for (const k of Object.keys(value).sort()) {
      if (value[k] === undefined) throw new ProposalError('PAYLOAD_INVALID', 'payload has an undefined field');
      out[k] = canonicalPayload(value[k], depth + 1);
    }
    return out;
  }
  throw new ProposalError('PAYLOAD_INVALID', `payload has a ${typeof value} value`);
}

/** The payload as a checked, copied object of at most MAX_PAYLOAD_BYTES. */
export function checkedPayload(payload) {
  if (!payload || typeof payload !== 'object' || Array.isArray(payload)) throw new ProposalError('PAYLOAD_INVALID', 'payload must be an object');
  const copy = canonicalPayload(payload);
  const text = JSON.stringify(copy);
  if (Buffer.byteLength(text, 'utf8') > MAX_PAYLOAD_BYTES) throw new ProposalError('PAYLOAD_TOO_LARGE', 'payload is larger than 16 KB');
  return { copy, text };
}

/** The version of a payload: the sha-256 of its canonical text. Two payloads with the same content have the same version. */
export function versionOf(payload) {
  return createHash('sha256').update(checkedPayload(payload).text, 'utf8').digest('hex');
}

const actorOk = (a) => a && typeof a.id === 'string' && a.id.length > 0 && a.id.length <= 120 && Object.values(ACTOR_KIND).includes(a.kind);
const nonEmpty = (s) => typeof s === 'string' && s.length > 0 && s.length <= 200;

/**
 * A new proposal, in state PROPOSED. `at` is the time of the proposal (an ISO string), kept as given.
 * `version` is optional: a module that already versions its content (GBP drafts) passes its own sha-256 so that approvals it
 * recorded earlier keep applying. Without it, the version is the sha-256 of the payload.
 */
export function createProposal({ id, module, kind, payload, proposer, at, version: givenVersion }) {
  if (!nonEmpty(id) || !NAME.test(String(module ?? '')) || !NAME.test(String(kind ?? ''))) throw new ProposalError('PROPOSAL_INVALID', 'id, module and kind are required (module and kind: short lowercase names)');
  if (!actorOk(proposer)) throw new ProposalError('PROPOSAL_INVALID', 'the proposer must be an actor (human, agent or system)');
  if (!nonEmpty(at)) throw new ProposalError('PROPOSAL_INVALID', 'the time of the proposal is required');
  if (givenVersion !== undefined && !/^[0-9a-f]{64}$/.test(String(givenVersion))) throw new ProposalError('PROPOSAL_INVALID', 'a given version must be a sha-256 in hex');
  const { copy } = checkedPayload(payload);
  const version = givenVersion ?? versionOf(copy);
  return Object.freeze({
    id, module, kind, payload: copy, version, state: STATE.PROPOSED,
    events: Object.freeze([Object.freeze({ type: 'proposed', by: proposer.id, kind: proposer.kind, at, version })]),
  });
}

const FINAL = [STATE.REJECTED, STATE.WITHDRAWN];

/**
 * A human decision on THIS version. `expectedVersion` is required: the decision applies only to the version the person saw.
 * `canDecide(actor, module)` is the caller's permission check (entitlements, roles); without it nobody can decide.
 */
export function decide(proposal, { decision, actor, at, expectedVersion, canDecide = () => false }) {
  if (!['approve', 'reject'].includes(decision)) throw new ProposalError('DECISION_INVALID', 'decision must be approve or reject');
  if (!actorOk(actor) || !nonEmpty(at)) throw new ProposalError('DECISION_INVALID', 'the decision needs an actor and a time');
  if (!nonEmpty(expectedVersion)) throw new ProposalError('DECISION_INVALID', 'the decision must name the version it applies to (expectedVersion)');
  if (FINAL.includes(proposal.state)) throw new ProposalError('STATE_FINAL', `the proposal is ${proposal.state}`);
  if (actor.kind !== ACTOR_KIND.HUMAN) throw new ProposalError('DECISION_FORBIDDEN', 'only a person can approve or reject a proposal');
  if (canDecide(actor, proposal.module) !== true) throw new ProposalError('DECISION_FORBIDDEN', 'this person may not decide for this module');
  if (expectedVersion !== proposal.version) throw new ProposalError('VERSION_CHANGED', 'the proposal changed since it was shown: decide on the current version');
  const state = decision === 'approve' ? STATE.APPROVED : STATE.REJECTED;
  return Object.freeze({
    ...proposal, state,
    events: Object.freeze([...proposal.events, Object.freeze({ type: decision === 'approve' ? 'approved' : 'rejected', by: actor.id, kind: actor.kind, at, version: proposal.version })]),
  });
}

/** A human takes back an approval of THIS version: the proposal returns to PROPOSED, with the same version, and can be approved again. */
export function revoke(proposal, { actor, at, expectedVersion, canDecide = () => false }) {
  if (!actorOk(actor) || !nonEmpty(at)) throw new ProposalError('DECISION_INVALID', 'the revocation needs an actor and a time');
  if (!nonEmpty(expectedVersion)) throw new ProposalError('DECISION_INVALID', 'the revocation must name the version it applies to (expectedVersion)');
  if (FINAL.includes(proposal.state)) throw new ProposalError('STATE_FINAL', `the proposal is ${proposal.state}`);
  if (proposal.state !== STATE.APPROVED) throw new ProposalError('NOT_APPROVED', 'only an approved version can be revoked');
  if (actor.kind !== ACTOR_KIND.HUMAN) throw new ProposalError('DECISION_FORBIDDEN', 'only a person can revoke an approval');
  if (canDecide(actor, proposal.module) !== true) throw new ProposalError('DECISION_FORBIDDEN', 'this person may not decide for this module');
  if (expectedVersion !== proposal.version) throw new ProposalError('VERSION_CHANGED', 'the proposal changed since it was shown: decide on the current version');
  return Object.freeze({
    ...proposal, state: STATE.PROPOSED,
    events: Object.freeze([...proposal.events, Object.freeze({ type: 'revoked', by: actor.id, kind: actor.kind, at, version: proposal.version })]),
  });
}

/** An edit. A changed payload gives a new version: the proposal goes back to PROPOSED. The same payload changes nothing. */
export function editPayload(proposal, payload, { by, at }) {
  if (FINAL.includes(proposal.state)) throw new ProposalError('STATE_FINAL', `the proposal is ${proposal.state}`);
  if (!nonEmpty(by) || !nonEmpty(at)) throw new ProposalError('PROPOSAL_INVALID', 'an edit needs who and when');
  const { copy } = checkedPayload(payload);
  const version = versionOf(copy);
  if (version === proposal.version) return proposal;
  return Object.freeze({
    ...proposal, payload: copy, version, state: STATE.PROPOSED,
    events: Object.freeze([...proposal.events, Object.freeze({ type: 'edited', by, at, version })]),
  });
}

/** Withdrawn by its proposer or the owner: no further decision, no execution. */
export function withdraw(proposal, { by, at }) {
  if (FINAL.includes(proposal.state)) throw new ProposalError('STATE_FINAL', `the proposal is ${proposal.state}`);
  if (!nonEmpty(by) || !nonEmpty(at)) throw new ProposalError('PROPOSAL_INVALID', 'a withdrawal needs who and when');
  return Object.freeze({ ...proposal, state: STATE.WITHDRAWN, events: Object.freeze([...proposal.events, Object.freeze({ type: 'withdrawn', by, at, version: proposal.version })]) });
}

/**
 * The gate an executor must pass before acting on anything. It answers, it never acts. The approval must be the LAST decision,
 * made on the CURRENT version, by a human.
 */
export function canExecute(proposal) {
  const last = proposal.events[proposal.events.length - 1];
  if (proposal.state !== STATE.APPROVED) return { ok: false, reason: 'NOT_APPROVED' };
  if (!last || last.type !== 'approved' || last.kind !== ACTOR_KIND.HUMAN) return { ok: false, reason: 'NOT_APPROVED' };
  if (last.version !== proposal.version) return { ok: false, reason: 'APPROVAL_STALE' };
  return { ok: true, reason: 'APPROVED_FOR_THIS_VERSION' };
}
