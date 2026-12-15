// A menu module that is not switched on answers a readable page, not a raw JSON error; every other unknown path keeps its JSON 404.
import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { createSourcingApp } from '../src/sourcing/server/app.js';
import { createMemoryStore } from '../src/sourcing/store/file-store.js';

async function get(path) {
  const gate = { authorize: async () => ({ ok: true, access: { userId: 'u', role: 'OWNER' } }), handle: async () => false };
  const s = http.createServer(createSourcingApp({ gate, store: createMemoryStore(), uiDir: '.', coreDir: '.' }).handler);
  await new Promise((r) => s.listen(0, '127.0.0.1', r));
  try {
    const port = s.address().port;
    const res = await fetch(`http://127.0.0.1:${port}${path}`, { headers: { host: `127.0.0.1:${port}` } });
    return { status: res.status, type: res.headers.get('content-type'), text: await res.text() };
  } finally { await new Promise((r) => s.close(r)); }
}

test('MU-1 /videos and /creator (modules off) show "Module pas encore disponible" with a way back', async () => {
  for (const [path, name] of [['/videos', 'Marketing'], ['/creator', 'Création']]) {
    const r = await get(path);
    assert.match(r.type, /text\/html/); assert.match(r.text, /Module pas encore disponible/); assert.match(r.text, new RegExp(name)); assert.match(r.text, /href="\/"/);
    assert.ok(!r.text.includes('NOT_FOUND'));
  }
});

test('MU-2 any other unknown path keeps the JSON NOT_FOUND', async () => {
  const r = await get('/nope');
  assert.equal(r.status, 404); assert.match(r.type, /json/); assert.match(r.text, /NOT_FOUND/);
});
