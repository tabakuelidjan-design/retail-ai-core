// Stock / Achats: a person who can only READ (VIEWER, or a warehouse employee with no explicit grant) must not write anything through the API,
// photo uploads included. The module's commands already refuse these writes by role; the photo route checked nothing at all.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { randomUUID } from 'node:crypto';
import { createProcurement, createMemoryProcurementStore } from '../src/procurement/index.js';
import { createProcurementApp, listen } from '../src/procurement/server/app.js';
import { SERVER_POLICY } from '../src/procurement/server/permissions.js';

const tok = (c) => c.repeat(32);
const VIEWER = { id: 'lecteur', role: 'VIEWER', token: tok('v') };
const EMPLOYEE = { id: 'employe', role: 'WAREHOUSE', grants: [], token: tok('e') }; // warehouse, NO explicit authorization
const BUYER = { id: 'terrain', role: 'BUYER', canApprove: false, token: tok('f') };   // may prepare: photos are allowed
const PNG = Buffer.from('89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c4890000000d49444154789c6360f8cfc0f01f0005000201a1e0d3f00000000049454e44ae426082', 'hex');
let n = 0; const idem = () => `vw-${Date.now()}-${++n}`;

async function boot() {
  const procurement = createProcurement({ store: createMemoryProcurementStore(), merchantId: randomUUID(), now: () => '2026-11-19T09:00:00.000Z', policy: SERVER_POLICY });
  const sys = { id: 'system', role: 'OWNER' };
  await procurement.commands.createLocation(sys, 'b1', { name: 'Entrepôt', type: 'WAREHOUSE' });
  await procurement.commands.createLocation(sys, 'b2', { name: 'Quarantaine', type: 'QUARANTINE' });
  const uploadsDir = join(mkdtempSync(join(tmpdir(), 'nordla-vw-')), 'u');
  const handler = createProcurementApp({ procurement, users: [VIEWER, EMPLOYEE, BUYER], uploadsDir, now: () => new Date('2026-11-19T09:00:00Z') });
  const { server, port } = await listen(handler);
  const call = async (method, path, { user, body, raw, contentType } = {}) => {
    const headers = { 'x-nordla-token': user.token, ...(method !== 'GET' ? { 'idempotency-key': idem() } : {}) };
    let payload;
    if (raw !== undefined) { headers['content-type'] = contentType; payload = raw; }
    else if (body !== undefined) { headers['content-type'] = 'application/json'; payload = JSON.stringify(body); }
    const r = await fetch(`http://127.0.0.1:${port}${path}`, { method, headers, body: payload });
    return { status: r.status, json: await r.json().catch(() => null) };
  };
  return { call, close: () => new Promise((r) => server.close(r)) };
}

test('a reader (VIEWER) and a warehouse employee with no grant cannot upload a photo', async () => {
  const s = await boot();
  try {
    for (const user of [VIEWER, EMPLOYEE]) {
      const r = await s.call('POST', '/api/uploads', { user, raw: PNG, contentType: 'image/png' });
      assert.equal(r.status, 403, `${user.role} must not upload: got ${r.status}`);
    }
    const ok = await s.call('POST', '/api/uploads', { user: BUYER, raw: PNG, contentType: 'image/png' });
    assert.equal(ok.status, 201, 'a buyer (who prepares visits and products) may still upload');
  } finally { await s.close(); }
});

test('a reader cannot write anything else: visits, suppliers, purchase orders, stock requests, sourcing import', async () => {
  const s = await boot();
  try {
    const cases = [
      ['POST', '/api/visits', { supplierName: 'X', currency: 'EUR', date: '2026-11-19' }],
      ['POST', '/api/suppliers', { name: 'X', currency: 'EUR' }],
      ['POST', '/api/purchase-orders', { lines: [], expectedDate: '2026-12-01' }],
      ['POST', '/api/stock/requests', { type: 'ADJUST', itemId: 'nope', locationId: 'nope', delta: 1, reason: 'test' }],
      ['POST', '/api/sourcing/import', { caseId: 'abc' }],
    ];
    for (const [m, p, body] of cases) {
      const r = await s.call(m, p, { user: VIEWER, body });
      assert.ok([400, 403, 404].includes(r.status) && r.status !== 200 && r.status !== 201, `${p} must refuse a reader: got ${r.status} ${JSON.stringify(r.json)}`);
    }
  } finally { await s.close(); }
});
