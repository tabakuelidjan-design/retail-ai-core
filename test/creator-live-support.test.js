// LIVE_LOCAL support pieces: access guard (loopback, host, administrator cookie, CSRF), durable file ledger (limits and reservations survive a restart), uploaded photo staging,
// the standing policy's upload origin, and the feature lines taken from the product sheet. Offline, free.
import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { mkdtempSync, writeFileSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createLiveGuard, ADMIN_COOKIE, CSRF_COOKIE } from '../src/creative-autonomy/creator/live-guard.js';
import { createFileCreativeLedger } from '../src/creative-autonomy/creative-ledger.js';
import { inspectUpload, normaliseUploadFacts, stageAdminUpload } from '../src/creative-autonomy/uploaded-media.js';
import { policyProblems, authorizeTransmission, ADMIN_UPLOAD_ORIGIN, CATALOG_ORIGIN } from '../src/creative-autonomy/media-processing-policy.js';
import { buildStandingPolicy, POLICY_ID } from '../src/creative-autonomy/creator/live-world.js';
import { extractFeatures } from '../src/creative-autonomy/brief.js';
import { loadShopifyEnv, createLiveShopify } from '../src/creative-autonomy/creator/live-shopify.js';

// ---------- access guard ----------
async function guarded() {
  const hits = []; const inner = (req, res) => { hits.push(`${req.method} ${req.url}`); res.writeHead(200, { 'content-type': 'application/json' }); res.end('{"ok":true}'); };
  const server = http.createServer(); await new Promise((r) => server.listen(0, '127.0.0.1', r)); const port = server.address().port;
  const { handler, startKey } = createLiveGuard({ inner, port }); server.on('request', handler);
  const get = (path, { headers = {}, method = 'GET' } = {}) => new Promise((resolve, reject) => { const r = http.request({ host: '127.0.0.1', port, path, method, headers: { host: `127.0.0.1:${port}`, ...headers } }, (res) => { let b = ''; res.on('data', (d) => { b += d; }); res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, body: b })); }); r.on('error', reject); r.end(); });
  return { hits, get, startKey, port, close: () => new Promise((r) => server.close(r)) };
}
test('guard: nothing is served without the administrator session; the start key opens one; a wrong key opens nothing', async () => {
  const g = await guarded();
  assert.equal((await g.get('/api/creator/status')).status, 401); assert.equal((await g.get('/')).status, 401);
  assert.equal((await g.get('/?k=wrong')).status, 401);
  const open = await g.get(`/?k=${g.startKey}`); assert.equal(open.status, 302);
  const cookies = open.headers['set-cookie']; assert.ok(cookies.some((c) => c.startsWith(`${ADMIN_COOKIE}=`) && /HttpOnly/.test(c) && /SameSite=Strict/.test(c)), 'HttpOnly, SameSite=Strict session');
  const cookieHeader = cookies.map((c) => c.split(';')[0]).join('; ');
  assert.equal((await g.get('/api/creator/status', { headers: { cookie: cookieHeader } })).status, 200);
  assert.deepEqual(g.hits, ['GET /api/creator/status'], 'only the authenticated request reached the Creator'); await g.close();
});
test('guard: a changing request needs the CSRF header that matches its cookie', async () => {
  const g = await guarded(); const open = await g.get(`/?k=${g.startKey}`); const set = open.headers['set-cookie'].map((c) => c.split(';')[0]); const cookie = set.join('; ');
  const csrf = set.find((c) => c.startsWith(`${CSRF_COOKIE}=`)).split('=')[1];
  assert.equal((await g.get('/api/creator/creations', { method: 'POST', headers: { cookie } })).status, 403);
  assert.equal((await g.get('/api/creator/creations', { method: 'POST', headers: { cookie, 'x-nordla-csrf': 'nope' } })).status, 403);
  assert.equal((await g.get('/api/creator/creations', { method: 'POST', headers: { cookie, 'x-nordla-csrf': csrf } })).status, 200); await g.close();
});
test('guard: a foreign Host header (DNS rebinding) is refused even with a valid session', async () => {
  const g = await guarded(); const open = await g.get(`/?k=${g.startKey}`); const cookie = open.headers['set-cookie'].map((c) => c.split(';')[0]).join('; ');
  assert.equal((await g.get('/api/creator/status', { headers: { cookie, host: 'evil.example.com' } })).status, 403);
  assert.equal((await g.get('/api/creator/status', { headers: { cookie, host: `127.0.0.1:${g.port + 1}` } })).status, 403);
  assert.equal((await g.get('/api/creator/status', { headers: { cookie, host: `localhost:${g.port}` } })).status, 200); await g.close();
});

// ---------- durable ledger ----------
const M = 'm-1'; const U = 'u-1'; const members = () => new Map([[M, new Map([[U, 'OWNER']])]]);
const POLICY = (monthly = 1) => ({ kind: 'TENANT_MEDIA_PROCESSING_POLICY', policy_id: 'p://x', version: 1, tenant: { merchant_id: M }, accepted_by: { role: 'TENANT_OWNER', at: '2026-11-05T00:00:00.000Z' }, valid_from: '2026-11-01T00:00:00Z', valid_until: null, revoked: false,
  sources: { allowed_origins: [CATALOG_ORIGIN], tenant_attests_catalog_product_images_show_no_people: true }, processing: [{ provider_id: 'x', region: 'r', scope: 'EU', cross_border_possible: false, purpose: 'P', operations: ['VISION_CRITIQUE'] }],
  retention: { standard_inference_retention_days_max: 30, zdr_status: 'NOT_CONFIRMED', zdr_claimed: false, zdr_evidence_ref: null, acknowledged: true }, spend: { currency: 'EUR', per_run_max: 0.6, monthly_max: monthly }, audit: { journal_required: true } });
const NOW = new Date('2026-11-05T10:00:00Z');
test('file ledger: durable, and the monthly limit and the reservations survive a restart', async () => {
  const file = join(mkdtempSync(join(tmpdir(), 'ledger-')), 'ledger.json');
  const a = createFileCreativeLedger({ file, members: members() }); assert.equal(a.durable, true);
  assert.equal((await a.acceptPolicy({ merchantId: M, actorId: U, policy: POLICY(1), now: NOW })).status, 'ACCEPTED');
  assert.equal((await a.reserve({ merchantId: M, runId: 'r1', policyId: 'p://x', policyVersion: 1, ceilingEur: 0.6, now: NOW })).status, 'RESERVED');
  assert.equal((await a.settle({ merchantId: M, runId: 'r1', settledEur: 0.2, basis: 'APPLICATION_SPEND_GUARD', now: NOW })).status, 'SETTLED');
  assert.equal((await a.reserve({ merchantId: M, runId: 'r2', policyId: 'p://x', policyVersion: 1, ceilingEur: 0.6, now: NOW })).status, 'RESERVED'); // r2 left RESERVED: the process "crashes" here
  const b = createFileCreativeLedger({ file, members: members() });          // restart
  assert.equal((await b.currentPolicy({ merchantId: M, policyId: 'p://x' })).version, 1, 'the accepted policy survived');
  assert.equal((await b.acceptPolicy({ merchantId: M, actorId: U, policy: POLICY(1), now: NOW })).status, 'ALREADY_ACCEPTED', 'the same policy is not a new version');
  const snap = b.snapshot(); assert.equal(snap.reservations.find((r) => r.run_id === 'r2').status, 'RECONCILE_REQUIRED', 'a reservation left open by a crash is flagged, never forgotten');
  // 0.2 settled + 0.6 reconcile-required = 0.8 committed: a third 0.6 attempt would exceed the 1 EUR month
  assert.equal((await b.reserve({ merchantId: M, runId: 'r3', policyId: 'p://x', policyVersion: 1, ceilingEur: 0.6, now: NOW })).reason, 'MONTHLY_LIMIT');
  assert.equal((await b.reserve({ merchantId: M, runId: 'r1', policyId: 'p://x', policyVersion: 1, ceilingEur: 0.6, now: NOW })).status, 'ALREADY_RESERVED', 'a run id is idempotent across restarts');
});
test('file ledger: an unreadable ledger file stops the start (never a silent empty ledger)', () => {
  const file = join(mkdtempSync(join(tmpdir(), 'ledger-')), 'ledger.json'); writeFileSync(file, '{ not json');
  assert.throws(() => createFileCreativeLedger({ file, members: members() }), /LEDGER_FILE_UNREADABLE/);
});

// ---------- standing policy and upload origin ----------
test('policy: the administrator upload origin needs its own attestation; the standing LIVE_LOCAL policy is valid and authorises an upload but not an unknown origin', () => {
  const p = buildStandingPolicy({ merchantId: M, at: '2026-11-05T09:00:00.000Z' });
  assert.deepEqual(policyProblems(p), []); assert.equal(p.policy_id, POLICY_ID); assert.equal(p.spend.per_run_max, 0.6);
  const noAttest = structuredClone(p); delete noAttest.sources.tenant_attests_admin_uploaded_product_photos_are_owned_and_show_no_people;
  assert.match(JSON.stringify(policyProblems(noAttest)), /admin_uploaded/);
  const src = (origin) => ({ sha256: 'a'.repeat(64), asset_ref: 'asset://admin-upload/aaaa', origin });
  const ask = (origin) => authorizeTransmission({ policy: p, request: { merchantId: M, source: src(origin), provider_id: 'alibaba-cloud-model-studio', region: 'eu-central-1', purpose: 'NORDLA_SCENE_PRODUCTION', operation: 'IMAGE_EDIT', runCeilingEur: 0.6, now: new Date('2026-11-05T10:00:00Z'), acceptedVersion: 1 } });
  assert.equal(ask(ADMIN_UPLOAD_ORIGIN).allowed, true); assert.equal(ask('CUSTOMER_UPLOAD').allowed, false);
  const tooBig = authorizeTransmission({ policy: p, request: { merchantId: M, source: src(ADMIN_UPLOAD_ORIGIN), provider_id: 'alibaba-cloud-model-studio', region: 'eu-central-1', purpose: 'NORDLA_SCENE_PRODUCTION', operation: 'IMAGE_EDIT', runCeilingEur: 0.61, now: new Date('2026-11-05T10:00:00Z') } });
  assert.equal(tooBig.allowed, false, 'a ceiling above 0,60 EUR is refused by the policy itself');
});

// ---------- uploaded photo ----------
function pngBytes(w, h) { // a minimal valid RGB PNG, built without any dependency
  const crcT = (() => { const t = []; for (let n = 0; n < 256; n += 1) { let c = n; for (let k = 0; k < 8; k += 1) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } return t; })();
  const crc = (b) => { let c = 0xffffffff; for (const x of b) c = crcT[(c ^ x) & 255] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
  const chunk = (type, data) => { const len = Buffer.alloc(4); len.writeUInt32BE(data.length); const td = Buffer.concat([Buffer.from(type), data]); const c = Buffer.alloc(4); c.writeUInt32BE(crc(td)); return Buffer.concat([len, td, c]); };
  const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4); ihdr[8] = 8; ihdr[9] = 2;
  const row = Buffer.concat([Buffer.from([0]), Buffer.alloc(w * 3, 200)]); const raw = Buffer.concat(Array.from({ length: h }, () => row));
  return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk('IHDR', ihdr), chunk('IDAT', require_zlib().deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]);
}
import { deflateSync } from 'node:zlib';
const require_zlib = () => ({ deflateSync });
const okDecode = (b) => ({ width_px: 800, height_px: 800 });
test('upload: bytes are validated (type, size, full decode) and the facts typed by the administrator are required and bounded', () => {
  assert.throws(() => inspectUpload({ bytes: Buffer.alloc(0) }), /empty/); assert.throws(() => inspectUpload({ bytes: Buffer.from('GIF89a....') }), /PNG, JPEG or WebP/);
  assert.throws(() => inspectUpload({ bytes: pngBytes(300, 300), decode: () => ({ width_px: 300, height_px: 300 }) }), /at least 600/);
  assert.throws(() => inspectUpload({ bytes: pngBytes(800, 800), decode: () => null }), /decode/);
  const ok = inspectUpload({ bytes: pngBytes(800, 800), decode: okDecode }); assert.match(ok.sha256, /^[0-9a-f]{64}$/);
  assert.throws(() => normaliseUploadFacts({ title: '', price: '10' }), /TITLE/); assert.throws(() => normaliseUploadFacts({ title: 'x', price: 'abc' }), /PRICE/);
  const f = normaliseUploadFacts({ title: ' Gobelet\n Tyeso ', price: '24,9', features: ['a', 'b', 'c', 'd', ''] }); assert.equal(f.title, 'Gobelet Tyeso'); assert.equal(f.price, '24.90'); assert.equal(f.features.length, 3);
});
test('upload: the staged photo has the shape of the verified catalog path, origin ADMIN_UPLOAD, and its facts feed the ad (title, price, features)', () => {
  const dir = mkdtempSync(join(tmpdir(), 'upl-')); const bytes = pngBytes(800, 800);
  const s = stageAdminUpload({ bytes, facts: { title: 'Gobelet Tyeso 500 ml', price: '24,90', variant: 'Rose', features: ['500 ml'] }, workdir: dir, decode: okDecode, now: () => new Date('2026-11-05T10:00:00Z') });
  assert.equal(s.photoMeta.origin, ADMIN_UPLOAD_ORIGIN); assert.match(s.asset_ref, /^asset:\/\/admin-upload\/[0-9a-f]{16}$/); assert.equal(s.identity.variant_title, 'Rose');
  assert.ok(readFileSync(s.photoPath).equals(bytes)); assert.equal(s.snapshot.product.variants.nodes[0].price, '24.90'); assert.deepEqual(extractFeatures(s.snapshot.product), ['500 ml']);
});

// ---------- feature lines ----------
test('features: only figures with their unit, as the product sheet states them; a typed list wins; nothing invented', () => {
  assert.deepEqual(extractFeatures({ description: 'Capacité de 10 000 mAh, charge rapide jusqu’à 22,5 W, deux câbles intégrés.' }), ['10 000 mAh', '22,5 W']);
  assert.deepEqual(extractFeatures({ description: 'Un très beau produit, solide et élégant.' }), []);
  assert.deepEqual(extractFeatures({ features: ['Deux câbles intégrés'], description: '5 W' }), ['Deux câbles intégrés']);
});

// ---------- read-only Shopify ----------
test('live Shopify access: the env file is parsed to the Shopify keys only, and nothing but a plain query can pass', async () => {
  assert.throws(() => loadShopifyEnv('SHOPIFY_SHOP_DOMAIN=x.myshopify.com\n'), /SHOPIFY_CLIENT_ID/);
  const env = loadShopifyEnv('# c\nSHOPIFY_SHOP_DOMAIN=x.myshopify.com\nSHOPIFY_CLIENT_ID="id"\nSHOPIFY_CLIENT_SECRET=secret\nOTHER=1\n'); assert.deepEqual(Object.keys(env).sort(), ['SHOPIFY_CLIENT_ID', 'SHOPIFY_CLIENT_SECRET', 'SHOPIFY_SHOP_DOMAIN']);
  const sh = createLiveShopify({ env, merchantId: 'm', fetchImpl: async () => { throw new Error('network is not reached in this test'); } });
  await assert.rejects(sh.graphql('mutation { productDelete(input: {id: "x"}) { deletedProductId } }', {}), /read only/);
  await assert.rejects(sh.graphql('subscription { x }', {}), /read only/);
});
