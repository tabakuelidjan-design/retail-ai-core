// The Stratège journey in Croissance (button -> context -> saved draft). Two defects reproduced offline on 01/12: a Finance draft read
// before the context was relayed was hidden then ERASED by the next run; a quick click was sent without the Nordla context.
// No network, no model: the real server follow-up rules and the real page scripts in a vm, with stand-in collaborators.
import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import vm from 'node:vm';
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { createHostedGrowth } from '../src/growth/server/hosted.js';
import { createMemoryFollowUpStore, agentDraftKey } from '../src/growth/server/follow-up-store.js';
import { FINANCE_CONFIDENTIALITY } from '../src/growth/finance-scope.js';

const M = '00000000-0000-4000-8000-000000000001'; const U = '00000000-0000-4000-8000-0000000000aa';
const SCOPE = createHash('sha256').update(M).digest('hex'); const KEY = agentDraftKey(SCOPE);
const finance = { sections: { finance: { state: 'AVAILABLE', data: { x: 1 } } } };
const draft = (n, extra = {}) => ({ id: `draft${String(n).padStart(4, '0')}`, at: `2026-12-01T10:${String(n).padStart(2, '0')}:00.000Z`, draft: `n${n}`, reason: 'r', limits: [], state: 'pending', ...extra });
const money = (n) => draft(n, { confidentiality: FINANCE_CONFIDENTIALITY });

async function server() {
  const store = createMemoryFollowUpStore(); let context = null;
  const gate = { handle: async () => false, authorize: async () => ({ ok: true, access: { merchantId: M, userId: U, role: 'OWNER' } }) };
  const handler = createHostedGrowth({ gate, merchantId: M, historyScope: SCOPE, app: async (req, res) => { res.writeHead(404); res.end(); }, store, nordlaContext: { contextOf: () => context, accept: () => ({ ok: false }) } });
  const s = http.createServer(handler); await new Promise((r) => s.listen(0, '127.0.0.1', r)); const base = `http://127.0.0.1:${s.address().port}/api/growth/follow-up`;
  return {
    relay: (v) => { context = v; },
    read: async () => (await (await fetch(base)).json()).entries.find((e) => e.key === KEY),
    write: async (drafts, version) => fetch(base, { method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ key: KEY, value: { v: 1, drafts }, expected_version: version }) }),
    stored: async () => (await store.list(M)).find((r) => r.key === KEY)?.value.drafts ?? [],
    close: () => new Promise((r) => s.close(r)),
  };
}

test('UIJ-1 a page that loaded before the context never erases the Finance drafts it did not see', async () => {
  const f = await server();
  try {
    f.relay(finance); assert.equal((await f.write([money(1)], 0)).status, 200);
    f.relay(null); const early = await f.read(); assert.deepEqual(early.value.drafts, [], 'not shown without the context (unchanged rule)');
    f.relay(finance); assert.equal((await f.write([money(2)], early.version)).status, 200); // the context arrived, then the person ran the agent
    assert.deepEqual((await f.stored()).map((d) => d.draft), ['n2', 'n1']);
    assert.ok((await f.stored()).every((d) => d.confidentiality === FINANCE_CONFIDENTIALITY));
  } finally { await f.close(); }
});

test('UIJ-2 the newest 10 are kept, and a person without the Finance right still cannot see, change or erase a Finance draft', async () => {
  const f = await server();
  try {
    f.relay(finance); assert.equal((await f.write(Array.from({ length: 10 }, (_, i) => money(10 - i)), 0)).status, 200);
    f.relay(null); const seen = await f.read();
    assert.equal((await f.write([draft(11), { ...money(10), draft: 'overwritten' }], seen.version)).status, 200);
    const rows = await f.stored();
    assert.equal(rows.length, 10); assert.deepEqual(rows.map((d) => d.draft), ['n11', 'n10', 'n9', 'n8', 'n7', 'n6', 'n5', 'n4', 'n3', 'n2']);
    assert.deepEqual((await f.read()).value.drafts.map((d) => d.draft), ['n11']);
  } finally { await f.close(); }
});

const UI = new URL('../src/growth/ui/', import.meta.url);
/** The real session.js and agents.js in a vm under /growth/: the order of the requests the page makes. */
async function page({ contextMs = 30, coreDown = false } = {}) {
  const calls = [];
  const el = () => ({ replaceChildren() {}, parentNode: null });
  const ctx = vm.createContext({
    console, setTimeout, clearTimeout, setInterval: () => 1, clearInterval() {},
    window: { NORDLA_DICTS: {}, location: {} }, location: { pathname: '/growth/' }, document: { cookie: '', getElementById: el }, localStorage: { length: 0 },
    fetch: async (path, init = {}) => {
      calls.push(`${init.method ?? 'GET'} ${path}`);
      if (path === '/api/core/context/growth') { if (coreDown) throw new Error('down'); await new Promise((r) => setTimeout(r, contextMs)); return { ok: true, status: 200, json: async () => ({ status: 'AVAILABLE', envelope: 'e' }) }; }
      const body = path.endsWith('/api/auth/session') ? { mode: 'session', authenticated: true, role: 'OWNER' } : path.endsWith('/follow-up') ? { merchant_scope: SCOPE, entries: [] } : {};
      return { ok: true, status: 200, json: async () => body };
    },
  });
  vm.runInContext('var growthStorage = { setItem() {}, getItem() { return null; } }; var growthPersist = {}; function h() { return { replaceChildren() {} }; } function t(k) { return k; }', ctx);
  for (const file of ['session.js', 'agents.js']) vm.runInContext(await readFile(new URL(file, UI), 'utf8'), ctx);
  return { calls, run: (code) => vm.runInContext(code, ctx) };
}
const at = (calls, part) => calls.findIndex((c) => c.includes(part));

test('UIJ-3 at opening, the context is relayed before the saved drafts are read', async () => {
  const p = await page();
  await p.run('growthHosted.boot(() => {})');
  assert.ok(at(p.calls, 'POST /growth/api/growth/nordla-context') >= 0);
  assert.ok(at(p.calls, 'POST /growth/api/growth/nordla-context') < at(p.calls, 'GET /growth/api/growth/follow-up'), p.calls.join(' | '));
});

test('UIJ-4 the run button relays a fresh context before the run, even clicked at once; a Core that fails never blocks the run', async () => {
  const p = await page();
  await p.run("agentRunRequest('strategist', '')");
  assert.deepEqual(p.calls, ['GET /api/core/context/growth', 'POST /growth/api/growth/nordla-context', 'POST /growth/api/growth/agents/run']);
  const down = await page({ coreDown: true });
  await down.run("agentRunRequest('strategist', '')");
  assert.deepEqual(down.calls, ['GET /api/core/context/growth', 'POST /growth/api/growth/agents/run']);
});
