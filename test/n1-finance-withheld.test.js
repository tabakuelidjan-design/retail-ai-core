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
import { createAgentGateway } from '../src/growth/agents/gateway.js';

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

test('FW-1 an authorised agent run by a person WITH the Finance right gets the indicators and marks its draft; any other agent gets them WITHHELD', async () => {
  const w = world();
  assert.equal((await w.call('POST', '/api/growth/nordla-context', { envelope: signContext({ secret: SECRET, merchantId: M, userId: OWNER.userId, context, ttlSeconds: 300 }) })).status, 200);
  assert.equal((await w.call('GET', '/api/growth/nordla-context')).body.context.sections.finance.state, 'AVAILABLE', 'their own view is unchanged');
  await w.call('GET', '/api/growth/agents');
  const personal = w.seen.at(-1); // what the app receives: this person's verified context; the gateway applies the per-agent rule
  const sent = [];
  const gw = createAgentGateway({ provider: { name: 'fake', model: 'm', complete: async ({ user }) => { sent.push(JSON.parse(user)); return JSON.stringify({ draft: 'd', reason: 'r', limits: [] }); } }, getters: { ads: async () => ({ campaigns: [] }) } }); // Chantier 2: Publicités runs only with an ad account
  const products = await gw.run({ agentId: 'products', nordla: personal });
  assert.equal(sent.at(-1).context.nordla.data.sections.finance.state, 'AVAILABLE');
  assert.equal(products.confidentiality, 'finance', 'the draft is marked: only Finance readers will see it');
  const ads = await gw.run({ agentId: 'ads', nordla: personal });
  assert.deepEqual(sent.at(-1).context.nordla.data.sections.finance, { state: 'WITHHELD', reason: 'FINANCE_NOT_SHARED', source: 'Finance' });
  assert.ok(!JSON.stringify(sent.at(-1)).includes('123456') && !JSON.stringify(sent.at(-1)).includes('987654'), 'no Finance amount reaches a non-authorised agent');
  assert.equal(ads.confidentiality, undefined);
  const refused = { ...context, sections: { ...context.sections, finance: { state: 'REFUSED', reason: 'FORBIDDEN' } } };
  const noRight = await gw.run({ agentId: 'strategist', nordla: refused });
  assert.equal(sent.at(-1).context.nordla.data.sections.finance.state, 'REFUSED'); assert.equal(noRight.confidentiality, undefined, 'a person without the right produces no Finance draft');
});

test('FW-4 a Finance draft is hidden from a colleague without the right: not listed, not reviewable, and not erased by their save', async () => {
  const w = world();
  const COLLAB = { userId: '7e570000-0000-4000-8000-0000000000cc', role: 'COLLABORATOR' };
  const refused = { ...context, sections: { ...context.sections, finance: { state: 'REFUSED', reason: 'FORBIDDEN' } } };
  await w.call('POST', '/api/growth/nordla-context', { envelope: signContext({ secret: SECRET, merchantId: M, userId: OWNER.userId, context, ttlSeconds: 300 }) });
  const scope = createHash('sha256').update(M).digest('hex'); const key = `nordla.growth.agent.v1:${scope}`;
  const fin = { id: 'd-finance-0001', at: '2026-11-30T10:00:00.000Z', period: 'weeks8', draft: 'Trésorerie : 1 234,56 EUR dus', reason: 'r', limits: [], sources: [], confirmations: ['plan_review'], confidentiality: 'finance', state: 'pending' };
  const open = { ...fin, id: 'd-public-0001', draft: 'Mettre les gourdes en vitrine', confidentiality: undefined };
  const put = await w.call('PUT', '/api/growth/follow-up', { key, value: { v: 1, drafts: [fin, open] }, expected_version: 0 });
  assert.equal(put.status, 200, JSON.stringify(put.body));
  const ownerView = (await w.call('GET', '/api/growth/follow-up')).body.entries.find((e) => e.key === key);
  assert.equal(ownerView.value.drafts.length, 2);
  w.as(COLLAB);
  await w.call('POST', '/api/growth/nordla-context', { envelope: signContext({ secret: SECRET, merchantId: M, userId: COLLAB.userId, context: refused, ttlSeconds: 300 }) });
  const collabView = (await w.call('GET', '/api/growth/follow-up')).body.entries.find((e) => e.key === key);
  assert.deepEqual(collabView.value.drafts.map((d) => d.id), ['d-public-0001'], 'the Finance draft is not listed');
  assert.ok(!JSON.stringify(collabView).includes('1 234,56'));
  assert.equal((await w.call('POST', '/api/growth/agents/review', { id: 'd-finance-0001', status: 'validated', version: 'a'.repeat(64) })).status, 404);
  const save = await w.call('PUT', '/api/growth/follow-up', { key, value: { v: 1, drafts: collabView.value.drafts }, expected_version: collabView.version });
  assert.equal(save.status, 200, JSON.stringify(save.body));
  w.as(OWNER);
  const after = (await w.call('GET', '/api/growth/follow-up')).body.entries.find((e) => e.key === key);
  assert.deepEqual(after.value.drafts.map((d) => d.id).sort(), ['d-finance-0001', 'd-public-0001'], 'the hidden draft survived the save of the colleague');
  assert.equal(after.value.drafts.find((d) => d.id === 'd-finance-0001').confidentiality, 'finance');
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
