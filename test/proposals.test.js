// Nordla proposals with human validation (src/shared/proposals.js): no execution, approval bound to one version, humans only,
// nothing reopened after a final state. Pure data, no network, no store.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as P from '../src/shared/proposals.js';

const HUMAN = { id: 'owner-1', kind: 'human' };
const AGENT = { id: 'strategist', kind: 'agent' };
const AT = '2026-11-28T10:00:00.000Z';
const allowAll = () => true;
const base = () => P.createProposal({ id: 'p-1', module: 'growth', kind: 'store-action', payload: { title: 'Mettre en avant la gourde', items: ['a', 'b'] }, proposer: AGENT, at: AT });

test('a proposal starts PROPOSED with a SHA-256 version and one event, and keeps its own copy of the payload', () => {
  const input = { title: 'x', items: ['a'] };
  const p = P.createProposal({ id: 'p', module: 'growth', kind: 'store-action', payload: input, proposer: AGENT, at: AT });
  assert.equal(p.state, P.STATE.PROPOSED);
  assert.match(p.version, /^[0-9a-f]{64}$/);
  assert.equal(p.events.length, 1);
  input.title = 'changed after the fact';
  assert.equal(p.payload.title, 'x', 'the proposal does not follow later changes to the input');
  assert.ok(Object.isFrozen(p) && Object.isFrozen(p.events));
});

test('the version depends on the content only: same content in another key order is the same version; a changed value is not', () => {
  const a = P.versionOf({ b: 1, a: { y: 2, x: [1, 2] } });
  const b = P.versionOf({ a: { x: [1, 2], y: 2 }, b: 1 });
  assert.equal(a, b);
  assert.notEqual(a, P.versionOf({ a: { x: [2, 1], y: 2 }, b: 1 }), 'arrays keep their order');
  assert.notEqual(a, P.versionOf({ a: { x: [1, 2], y: 3 }, b: 1 }));
});

test('payloads that are not plain JSON data are refused (functions, NaN, undefined, class instances, arrays at the top, too large, too deep)', () => {
  const refused = [
    ['array', [1, 2]], ['function value', { f: () => 1 }], ['NaN', { n: NaN }], ['Infinity', { n: Infinity }], ['undefined field', { u: undefined }],
    ['Date instance', { d: new Date(0) }], ['class instance', { c: new (class X {})() }], ['not an object', 'text'], ['null', null],
    ['too large', { big: 'x'.repeat(P.MAX_PAYLOAD_BYTES + 10) }],
    ['too deep', (() => { let o = { leaf: 1 }; for (let i = 0; i < 20; i++) o = { o }; return o; })()],
  ];
  for (const [label, payload] of refused) {
    assert.throws(() => P.createProposal({ id: 'p', module: 'growth', kind: 'k', payload, proposer: AGENT, at: AT }), (e) => e instanceof P.ProposalError, label);
  }
});

test('the names, the proposer and the time are checked', () => {
  const ok = { id: 'p', module: 'growth', kind: 'store-action', payload: { a: 1 }, proposer: AGENT, at: AT };
  assert.throws(() => P.createProposal({ ...ok, module: 'Growth Module' }), { code: 'PROPOSAL_INVALID' });
  assert.throws(() => P.createProposal({ ...ok, kind: '' }), { code: 'PROPOSAL_INVALID' });
  assert.throws(() => P.createProposal({ ...ok, proposer: { id: 'x', kind: 'robot' } }), { code: 'PROPOSAL_INVALID' });
  assert.throws(() => P.createProposal({ ...ok, at: '' }), { code: 'PROPOSAL_INVALID' });
});

test('an AGENT can propose but never approve, even when the permission check says yes', () => {
  const p = base();
  assert.throws(() => P.decide(p, { decision: 'approve', actor: AGENT, at: AT, expectedVersion: p.version, canDecide: allowAll }), { code: 'DECISION_FORBIDDEN' });
  assert.throws(() => P.decide(p, { decision: 'approve', actor: { id: 'sys', kind: 'system' }, at: AT, expectedVersion: p.version, canDecide: allowAll }), { code: 'DECISION_FORBIDDEN' });
});

test('a HUMAN without the module permission cannot decide; with it, the decision is recorded on the version shown', () => {
  const p = base();
  assert.throws(() => P.decide(p, { decision: 'approve', actor: HUMAN, at: AT, expectedVersion: p.version }), { code: 'DECISION_FORBIDDEN' }, 'default: nobody decides');
  assert.throws(() => P.decide(p, { decision: 'approve', actor: HUMAN, at: AT, expectedVersion: p.version, canDecide: () => false }), { code: 'DECISION_FORBIDDEN' });
  const approved = P.decide(p, { decision: 'approve', actor: HUMAN, at: AT, expectedVersion: p.version, canDecide: (a, m) => a.id === 'owner-1' && m === 'growth' });
  assert.equal(approved.state, P.STATE.APPROVED);
  assert.equal(approved.events.at(-1).version, p.version);
  assert.equal(p.state, P.STATE.PROPOSED, 'the input is not modified');
});

test('a decision must name the current version: a missing or stale one is refused', () => {
  const p = base();
  assert.throws(() => P.decide(p, { decision: 'approve', actor: HUMAN, at: AT, canDecide: allowAll }), { code: 'DECISION_INVALID' }, 'no expectedVersion');
  const edited = P.editPayload(p, { title: 'autre', items: [] }, { by: AGENT.id, at: AT });
  assert.throws(() => P.decide(edited, { decision: 'approve', actor: HUMAN, at: AT, expectedVersion: p.version, canDecide: allowAll }), { code: 'VERSION_CHANGED' });
});

test('an approval never survives an edit: a changed payload goes back to PROPOSED and cannot be executed', () => {
  const p = base();
  const approved = P.decide(p, { decision: 'approve', actor: HUMAN, at: AT, expectedVersion: p.version, canDecide: allowAll });
  assert.deepEqual(P.canExecute(approved), { ok: true, reason: 'APPROVED_FOR_THIS_VERSION' });
  const edited = P.editPayload(approved, { title: 'Mettre en avant la gourde (nouveau texte)', items: ['a', 'b'] }, { by: AGENT.id, at: AT });
  assert.equal(edited.state, P.STATE.PROPOSED);
  assert.notEqual(edited.version, approved.version);
  assert.deepEqual(P.canExecute(edited), { ok: false, reason: 'NOT_APPROVED' });
});

test('an edit with the same content changes nothing (same object, no new event)', () => {
  const p = base();
  const same = P.editPayload(p, { items: ['a', 'b'], title: 'Mettre en avant la gourde' }, { by: AGENT.id, at: AT });
  assert.equal(same, p);
  assert.equal(same.events.length, 1);
});

test('canExecute is true only for a human approval of the current version; a rejection, a withdrawal or a pending proposal are refused', () => {
  const p = base();
  assert.equal(P.canExecute(p).ok, false);
  const rejected = P.decide(p, { decision: 'reject', actor: HUMAN, at: AT, expectedVersion: p.version, canDecide: allowAll });
  assert.equal(P.canExecute(rejected).ok, false);
  const withdrawn = P.withdraw(p, { by: HUMAN.id, at: AT });
  assert.equal(P.canExecute(withdrawn).ok, false);
});

test('a final state is never reopened: no decision, no edit, no second withdrawal', () => {
  const p = base();
  const rejected = P.decide(p, { decision: 'reject', actor: HUMAN, at: AT, expectedVersion: p.version, canDecide: allowAll });
  assert.throws(() => P.decide(rejected, { decision: 'approve', actor: HUMAN, at: AT, expectedVersion: p.version, canDecide: allowAll }), { code: 'STATE_FINAL' });
  assert.throws(() => P.editPayload(rejected, { x: 1 }, { by: AGENT.id, at: AT }), { code: 'STATE_FINAL' });
  assert.throws(() => P.withdraw(rejected, { by: HUMAN.id, at: AT }), { code: 'STATE_FINAL' });
});

test('the module exposes no execution function: an executor must go through canExecute and act elsewhere', () => {
  const names = Object.keys(P);
  for (const forbidden of ['execute', 'run', 'send', 'publish', 'post', 'apply', 'dispatch']) {
    assert.ok(!names.some((n) => n.toLowerCase().startsWith(forbidden)), `no acting function named ${forbidden}*: ${names.join(', ')}`); // canExecute is the gate, it only answers
  }
});

test('a revocation returns an approved version to PROPOSED with the SAME version, and it can be approved again; only a human with the right may revoke', () => {
  const p = base();
  const approved = P.decide(p, { decision: 'approve', actor: HUMAN, at: AT, expectedVersion: p.version, canDecide: allowAll });
  assert.throws(() => P.revoke(approved, { actor: AGENT, at: AT, expectedVersion: p.version, canDecide: allowAll }), { code: 'DECISION_FORBIDDEN' });
  assert.throws(() => P.revoke(approved, { actor: HUMAN, at: AT, expectedVersion: p.version }), { code: 'DECISION_FORBIDDEN' }, 'default: nobody');
  assert.throws(() => P.revoke(approved, { actor: HUMAN, at: AT, expectedVersion: 'c'.repeat(64), canDecide: allowAll }), { code: 'VERSION_CHANGED' });
  assert.throws(() => P.revoke(p, { actor: HUMAN, at: AT, expectedVersion: p.version, canDecide: allowAll }), { code: 'NOT_APPROVED' }, 'nothing to revoke');
  const back = P.revoke(approved, { actor: HUMAN, at: AT, expectedVersion: p.version, canDecide: allowAll });
  assert.equal(back.state, P.STATE.PROPOSED); assert.equal(back.version, p.version);
  assert.equal(P.canExecute(back).ok, false);
  assert.equal(P.decide(back, { decision: 'approve', actor: HUMAN, at: AT, expectedVersion: p.version, canDecide: allowAll }).state, P.STATE.APPROVED);
});

test('a module that already versions its content can pass its own version (a sha-256 in hex), and a malformed one is refused', () => {
  const v = 'd'.repeat(64);
  assert.equal(P.createProposal({ id: 'p', module: 'gbp', kind: 'post', payload: { draft: 'x' }, version: v, proposer: AGENT, at: AT }).version, v);
  assert.throws(() => P.createProposal({ id: 'p', module: 'gbp', kind: 'post', payload: { draft: 'x' }, version: 'not-a-hash', proposer: AGENT, at: AT }), { code: 'PROPOSAL_INVALID' });
});
