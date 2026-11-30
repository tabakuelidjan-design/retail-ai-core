// NORDLA NOW pre-deployment check - the Finance section of the Core context stays with the person it was built for.
// Agents (their drafts can be kept for the whole team, and the text goes to the AI provider) and missions (one record per merchant)
// receive it WITHHELD: a colleague without Finance rights never reads payables or treasury through a draft or a mission.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { createHostedGrowth } from '../src/growth/server/hosted.js';
import { createMemoryFollowUpStore } from '../src/growth/server/follow-up-store.js';
import { createNordlaContextStore, contextForSharedUse } from '../src/growth/server/nordla-context.js';
import { signContext } from '../src/identity/context-envelope.js';

const M = '7e570000-0000-4000-8000-000000000001';
const OWNER = { userId: '7e570000-0000-4000-8000-0000000000aa', role: 'OWNER' };
const VIEWER = { userId: '7e570000-0000-4000-8000-0000000000dd', role: 'VIEWER' };
const SECRET = 'n1-finance-secret-0123456789-abcdef';
const AMOUNTS = { EUR: 123456 };
const context = {
  v: 1, merchantId: M, generatedAt: '2026-11-30T08:00:00.000Z',
  sections: {
    finance: { state: 'AVAILABLE', source: 'Finance', data: { payables: { openCount: 2, overdue: 1, remainingCentsByCurrency: AMOUNTS }, treasury: { state: 'AVAILABLE', position: 987654 } } },
    stock: { state: 'NOT_CONNECTED' },
  },
  summary: { AVAILABLE: ['finance'], NOT_CONNECTED: ['stock'], UNKNOWN: [], REFUSED: [] },
};

function world() {
  let who = OWNER; const seen = [];
  const gate = { authorize: async () => ({ ok: true, access: { merchantId: M, ...who } }), handle: async () => false };
  const nordlaContext = createNordlaContextStore({ secret: SECRET, merchantId: M });
  const handler = createHostedGrowth({ gate, merchantId: M, historyScope: createHash('sha256').update(M).digest('hex'), store: createMemoryFollowUpStore(), nordlaContext, brandKey: 'habb',
    app: async (rq, res) => { seen.push(rq.nordlaContext ?? null); res.writeHead(200); res.end('{}'); } });
  const call = async (method, path, body) => {
    const res = { status: 0, body: '' }; res.writeHead = (s) => { res.status = s; }; res.end = (b) => { res.body = String(b ?? ''); };
    const data = body === undefined ? [] : [Buffer.from(JSON.stringify(body))];
    await handler({ method, url: path, headers: { 'content-type': 'application/json' }, async *[Symbol.asyncIterator]() { for (const d of data) yield d; } }, res);
    return { status: res.status, body: res.body ? JSON.parse(res.body) : null };
  };
  return { call, seen, as: (a) => { who = a; } };
}

test('FW-1 the agents receive the Finance section WITHHELD; the person still reads their own full context', async () => {
  const w = world();
  assert.equal((await w.call('POST', '/api/growth/nordla-context', { envelope: signContext({ secret: SECRET, merchantId: M, userId: OWNER.userId, context, ttlSeconds: 300 }) })).status, 200);
  assert.equal((await w.call('GET', '/api/growth/nordla-context')).body.context.sections.finance.state, 'AVAILABLE', 'their own view is unchanged');
  await w.call('GET', '/api/growth/agents');
  const given = w.seen.at(-1);
  assert.deepEqual(given.sections.finance, { state: 'WITHHELD', reason: 'FINANCE_NOT_SHARED', source: 'Finance' });
  assert.ok(!JSON.stringify(given).includes('123456') && !JSON.stringify(given).includes('987654'), 'no Finance amount reaches the agents');
  assert.equal(given.sections.stock.state, 'NOT_CONNECTED', 'the other sections are untouched');
});

test('FW-2 a mission prepared by the owner keeps no Finance figure, so a viewer of the merchant reads none', async () => {
  const w = world();
  await w.call('POST', '/api/growth/nordla-context', { envelope: signContext({ secret: SECRET, merchantId: M, userId: OWNER.userId, context, ttlSeconds: 300 }) });
  const p = await w.call('POST', '/api/growth/missions', { prepare: { productKey: 'gourde-tyeso-ts8755c' } });
  assert.equal(p.status, 201); assert.equal(p.body.mission.facts.finance.state, 'WITHHELD');
  w.as(VIEWER);
  const list = await w.call('GET', '/api/growth/missions');
  assert.equal(list.status, 200); assert.equal(list.body.missions.length, 1);
  assert.ok(!JSON.stringify(list.body).includes('123456'), 'the viewer sees no payable amount');
});

test('FW-3 contextForSharedUse leaves an unavailable or refused Finance section as it is, and never mutates the original', () => {
  const refused = { ...context, sections: { ...context.sections, finance: { state: 'REFUSED', reason: 'FORBIDDEN' } } };
  assert.deepEqual(contextForSharedUse(refused).sections.finance, { state: 'REFUSED', reason: 'FORBIDDEN' });
  contextForSharedUse(context); assert.equal(context.sections.finance.state, 'AVAILABLE');
  assert.equal(contextForSharedUse(null), null);
});
