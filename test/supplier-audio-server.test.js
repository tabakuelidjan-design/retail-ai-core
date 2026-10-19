// Supplier audio server module (disabled by default): access, consent, format/size, provider absent / failing / working, retention, no overwrite of the case, source segments kept.
// Synthetic audio only (generated here), a fake transcriber, a mocked fetch: no network, no key, no real supplier.
import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { readFileSync } from 'node:fs';
import { mkdtemp, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createMemoryStore } from '../src/sourcing/store/file-store.js';
import { createFileAudioStore } from '../src/sourcing/store/audio-store.js';
import { newCase } from '../src/sourcing/core/case.js';
import { createSupplierAudio, createSupplierAudioFromEnv, POLICY, sniffAudio, wavSeconds } from '../src/sourcing/server/supplier-audio.js';
import { createSourcingApp } from '../src/sourcing/server/app.js';
import { createSonioxTranscriber, TranscriptionError } from '../src/sourcing/adapters/soniox.js';
import { writeWav16 } from '../tools/asr-bench/audio.mjs';

const TOKENS = JSON.parse(readFileSync('tools/supplier-asr-proof/fixtures/scripted-en-zh.json', 'utf8')).tokens;
const wav = (sec = 2) => writeWav16([Float32Array.from({ length: 16000 * sec }, (_, i) => 0.05 * Math.sin(i / 20))], 16000);
const json = (res, status, body) => { res.writeHead(status, { 'content-type': 'application/json' }); res.end(JSON.stringify(body)); };
const okTranscriber = () => { const t = { calls: 0, id: 'fake', async transcribe() { t.calls += 1; return { provider: 'fake', model: 'fixture', tokens: TOKENS }; } }; return t; };

async function setup({ transcriber = okTranscriber(), enabled = true, clock = { t: Date.parse('2026-10-20T10:00:00Z') } } = {}) {
  const dir = await mkdtemp(join(tmpdir(), 'sa-')); const store = createMemoryStore(); await store.save(newCase({ id: 'c1', name: 'Case' }));
  const audioStore = createFileAudioStore(dir, { now: () => new Date(clock.t) });
  const mod = createSupplierAudio({ enabled, store, audioStore, transcriber, now: () => new Date(clock.t) });
  const srv = http.createServer(async (req, res) => {
    const url = new URL(req.url, 'http://x'); const actor = req.headers['x-test-role'] ? { role: req.headers['x-test-role'], userId: 'u-1' } : null;
    try { if (!actor) return json(res, 401, { error: 'UNAUTHORIZED' }); if (!(await mod.handle(req, res, url, actor, { json }))) json(res, 404, { error: 'NOT_FOUND' }); } catch (e) { json(res, 500, { error: String(e.message) }); }
  });
  await new Promise((r) => srv.listen(0, '127.0.0.1', r)); const base = `http://127.0.0.1:${srv.address().port}`;
  const call = (method, path, { body, headers = {}, role = 'OWNER' } = {}) => fetch(base + path, { method, body, headers: { ...(role ? { 'x-test-role': role } : {}), ...headers } }).then(async (r) => ({ status: r.status, body: await r.json() }));
  const put = (key, bytes, h = {}, q = '') => call('PUT', `/api/cases/c1/audio/${key}${q}`, { body: bytes, headers: { 'content-type': 'audio/wav', 'x-nordla-consent': POLICY.consentVersion, ...h } });
  return { dir, store, audioStore, mod, call, put, clock, close: async () => { await new Promise((r) => srv.close(r)); await rm(dir, { recursive: true, force: true }); } };
}

test('disabled by default: no routes, no store; enabled only by NORDLA_SUPPLIER_AUDIO=1; a provider only with SONIOX_API_KEY', async () => {
  assert.equal(createSupplierAudioFromEnv({ env: {}, dir: 'x', store: null }).enabled, false);
  assert.equal(createSupplierAudio({}).enabled, false);
  const app = createSourcingApp({ token: 't'.repeat(32), store: createMemoryStore(), uiDir: '.', coreDir: '.' });
  const s = http.createServer(app.handler); await new Promise((r) => s.listen(0, '127.0.0.1', r));
  const r = await fetch(`http://127.0.0.1:${s.address().port}/api/audio/status`, { headers: { 'x-sourcing-token': 't'.repeat(32) } });
  assert.equal(r.status, 404, 'A0 behaviour: the route does not exist'); await new Promise((x) => s.close(x));
  const dir = await mkdtemp(join(tmpdir(), 'sa-env-'));
  const noKey = createSupplierAudioFromEnv({ env: { NORDLA_SUPPLIER_AUDIO: '1' }, dir, store: createMemoryStore() }); assert.equal(noKey.enabled, true); assert.equal(noKey.status().providerConfigured, false);
  assert.equal(createSupplierAudioFromEnv({ env: { NORDLA_SUPPLIER_AUDIO: '1', SONIOX_API_KEY: 'k' }, dir, store: createMemoryStore() }).status().providerConfigured, true);
  await rm(dir, { recursive: true, force: true });
});

test('wired into the app behind the token and the case; enabled module answers, wrong token does not', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'sa-app-')); const store = createMemoryStore(); await store.save(newCase({ id: 'c1', name: 'C' }));
  const audio = createSupplierAudio({ enabled: true, store, audioStore: createFileAudioStore(dir), transcriber: null });
  const app = createSourcingApp({ token: 't'.repeat(32), store, audio, uiDir: '.', coreDir: '.' }); const s = http.createServer(app.handler); await new Promise((r) => s.listen(0, '127.0.0.1', r)); const base = `http://127.0.0.1:${s.address().port}`;
  assert.equal((await fetch(`${base}/api/audio/status`)).status, 401);
  const ok = await (await fetch(`${base}/api/audio/status`, { headers: { 'x-sourcing-token': 't'.repeat(32) } })).json(); assert.equal(ok.enabled, true); assert.equal(ok.providerConfigured, false);
  const up = await fetch(`${base}/api/cases/c1/audio/a1`, { method: 'PUT', headers: { 'x-sourcing-token': 't'.repeat(32), 'content-type': 'audio/wav', 'x-nordla-consent': POLICY.consentVersion }, body: wav(1) });
  assert.equal(up.status, 202); assert.equal((await up.json()).status, 'AWAITING_PROVIDER');
  await new Promise((x) => s.close(x)); await rm(dir, { recursive: true, force: true });
});

test('access: no session -> 401; VIEWER/ACCOUNTANT cannot send or transcribe but can read the list', async () => {
  const t = await setup();
  assert.equal((await t.call('GET', '/api/cases/c1/audio', { role: null })).status, 401);
  for (const role of ['VIEWER', 'ACCOUNTANT']) {
    assert.equal((await t.put('a1', wav(1), { 'x-test-role': role })).status, 403);
    assert.equal((await t.call('POST', '/api/cases/c1/audio/a1/transcribe', { role })).status, 403);
    assert.equal((await t.call('GET', '/api/cases/c1/audio', { role })).status, 200);
  }
  assert.deepEqual(await t.audioStore.list('c1'), []); await t.close();
});

test('consent is required before anything is stored; an unknown case is refused; the case id and key are validated', async () => {
  const t = await setup();
  const noConsent = await t.call('PUT', '/api/cases/c1/audio/a1', { body: wav(1), headers: { 'content-type': 'audio/wav' } });
  assert.equal(noConsent.status, 428); assert.equal(noConsent.body.error, 'CONSENT_REQUIRED'); assert.match(noConsent.body.consentText, /accord/);
  assert.equal((await t.put('a1', wav(1), { 'x-nordla-consent': 'yes' })).status, 428);
  const other = await t.call('PUT', '/api/cases/nope/audio/a1', { body: wav(1), headers: { 'content-type': 'audio/wav', 'x-nordla-consent': POLICY.consentVersion } }); assert.equal(other.status, 409);
  assert.equal((await t.call('PUT', '/api/cases/c1/audio/..%2Fx', { body: wav(1) })).status, 404);
  assert.deepEqual(await t.audioStore.listAll(), [], 'nothing stored'); await t.close();
});

test('format and size: unknown bytes, wrong declared type, empty, too long (WAV header), too big', async () => {
  const t = await setup();
  assert.equal((await t.put('a1', Buffer.from('this is not audio at all'))).status, 415);
  assert.equal((await t.put('a2', Buffer.from('PK\u0003\u0004 zip zip zip zip'))).status, 415);
  assert.equal((await t.put('a3', wav(1), { 'content-type': 'audio/webm' })).body.error, 'AUDIO_FORMAT_MISMATCH');
  assert.equal((await t.put('a4', Buffer.alloc(0))).status, 400);
  const long = wav(1); long.writeUInt32LE(10, 28); // header byteRate 10 B/s over 32000 real bytes => 3200 s (the real size, never the header's claim, bounds the duration)
  const r = await t.put('a5', long); assert.equal(r.status, 413); assert.equal(r.body.error, 'AUDIO_TOO_LONG');
  assert.equal((await t.put('a6', Buffer.concat([wav(1), Buffer.alloc(POLICY.maxBytes)]))).status, 413);
  assert.deepEqual(await t.audioStore.listAll(), []);
  assert.equal(sniffAudio(Buffer.from([0x1a, 0x45, 0xdf, 0xa3, 0, 0, 0, 0, 0, 0, 0, 0])), 'audio/webm'); assert.equal(Math.round(wavSeconds(wav(3))), 3); await t.close();
});

test('happy path: consented audio -> transcript -> proposals with source segments; the case itself is NOT modified; audio deleted after transcription', async () => {
  const tr = okTranscriber(); const t = await setup({ transcriber: tr });
  const before = await t.store.get('c1');
  const up = await t.put('a1', wav(2), {}, '?lang=zh,en&terms=RB-980HB,ZF-024'); assert.equal(up.status, 202); assert.equal(up.body.status, 'QUEUED');
  await t.mod.idle();
  const rec = (await t.call('GET', '/api/cases/c1/audio/a1')).body;
  assert.equal(rec.status, 'TRANSCRIBED'); assert.equal(rec.audio, 'DELETED'); assert.equal(rec.audioDeletedReason, 'TRANSCRIBED_NOT_RETAINED'); assert.ok(!('file' in rec));
  assert.equal(rec.consent.version, POLICY.consentVersion); assert.equal(rec.consent.by, 'u-1'); assert.equal(rec.consent.retainAudio, false);
  assert.deepEqual(rec.languageHints, ['zh', 'en']); assert.deepEqual(rec.terms, ['RB-980HB', 'ZF-024']);
  const facts = rec.import.analysis.facts; assert.ok(facts.length >= 10);
  for (const f of facts) { assert.equal(f.status, 'A_CONFIRMER'); assert.ok(f.source.segments.length && Number.isFinite(f.source.startSec)); assert.equal(f.versusCase.status, 'NEW'); }
  assert.deepEqual(facts.filter((f) => f.key === 'identifier.model').map((f) => f.value).sort(), ['RB-980HB', 'ZF-024']);
  assert.deepEqual([...new Set(facts.filter((f) => f.key === 'quote.currency').map((f) => f.value))].sort(), ['CNY', 'USD']);
  assert.ok(rec.import.segments.some((s) => /起订量/.test(s.text)) && rec.import.segments.some((s) => /MOQ/.test(s.text)), 'both languages kept verbatim');
  assert.deepEqual(await t.store.get('c1'), before, 'the case was not touched'); assert.equal((await readdir(join(t.dir, 'c1'))).filter((n) => !n.endsWith('.json')).length, 0, 'no audio file left on disk');
  const again = await t.put('a1', wav(2)); assert.equal(again.status, 200); assert.equal(again.body.unchanged, true); await t.mod.idle(); assert.equal(tr.calls, 1, 'no second transcription'); await t.close();
});

test('a proposal that differs from a CONFIRMED fact of the case is flagged, never applied over it', async () => {
  const t = await setup(); const c = await t.store.get('c1');
  await t.store.save({ ...c, candidates: [{ key: 'quote.moq', context: 'product', value: '1000', state: 'CONFIRMED' }, { key: 'quote.leadTime', context: 'product', value: { min: '20', max: '20', unit: 'days' }, state: 'CORRECTED' }] });
  const snapshot = await t.store.get('c1'); await t.put('a1', wav(1)); await t.mod.idle();
  const facts = (await t.call('GET', '/api/cases/c1/audio/a1')).body.import.analysis.facts;
  const moq = facts.filter((f) => f.key === 'quote.moq'); assert.ok(moq.some((f) => f.versusCase.status === 'DIFFERS_FROM_CONFIRMED' && f.versusCase.confirmedValue === '1000'));
  assert.ok(facts.filter((f) => f.key === 'quote.leadTime').some((f) => f.value.min === '20' && f.versusCase.status === 'SAME'));
  assert.deepEqual(await t.store.get('c1'), snapshot); await t.close();
});

test('no provider key: the audio is stored, waits, transcribing is refused with 503, nothing leaves; unsent audio expires after 7 days', async () => {
  const t = await setup({ transcriber: null }); const up = await t.put('a1', wav(1)); assert.equal(up.status, 202); assert.equal(up.body.status, 'AWAITING_PROVIDER');
  assert.equal((await t.call('POST', '/api/cases/c1/audio/a1/transcribe')).body.error, 'AUDIO_PROVIDER_NOT_CONFIGURED');
  assert.equal((await t.audioStore.get('c1', 'a1')).audio, 'PRESENT');
  t.clock.t += 8 * 86_400_000; assert.deepEqual(await t.mod.sweep(), ['a1']);
  const m = await t.audioStore.get('c1', 'a1'); assert.equal(m.audio, 'DELETED'); assert.equal(m.status, 'EXPIRED'); assert.equal(m.audioDeletedReason, 'EXPIRED_UNTRANSCRIBED');
  assert.equal((await t.call('POST', '/api/cases/c1/audio/a1/transcribe')).status, 503); await t.close();
});

test('provider failure is recorded without secrets, the audio is kept for a retry, and the retry works', async () => {
  let fail = true; const tr = { id: 'fake', async transcribe() { if (fail) throw new TranscriptionError('PROVIDER_AUTH', 'Soniox HTTP 401'); return { provider: 'fake', model: 'm', tokens: TOKENS }; } };
  const t = await setup({ transcriber: tr }); await t.put('a1', wav(1)); await t.mod.idle();
  let m = await t.audioStore.get('c1', 'a1'); assert.equal(m.status, 'FAILED'); assert.equal(m.error.code, 'PROVIDER_AUTH'); assert.equal(m.audio, 'PRESENT');
  fail = false; assert.equal((await t.call('POST', '/api/cases/c1/audio/a1/transcribe')).status, 202); await t.mod.idle();
  m = await t.audioStore.get('c1', 'a1'); assert.equal(m.status, 'TRANSCRIBED'); assert.equal(m.error, null); assert.equal(m.audio, 'DELETED');
  assert.equal((await t.call('POST', '/api/cases/c1/audio/a1/transcribe')).status, 410, 'audio gone: send it again'); await t.close();
});

test('retain-audio consent keeps the bytes 30 days, then the sweep removes them; record and transcript stay; there is no raw-audio route', async () => {
  const t = await setup(); await t.put('a1', wav(1), { 'x-nordla-retain-audio': '1' }); await t.mod.idle();
  let m = await t.audioStore.get('c1', 'a1'); assert.equal(m.audio, 'PRESENT'); assert.equal(m.consent.retainAudio, true);
  t.clock.t += 29 * 86_400_000; assert.deepEqual(await t.mod.sweep(), []); t.clock.t += 2 * 86_400_000; assert.deepEqual(await t.mod.sweep(), ['a1']);
  m = await t.audioStore.get('c1', 'a1'); assert.equal(m.audio, 'DELETED'); assert.equal(m.audioDeletedReason, 'RETENTION_ENDED'); assert.ok(m.import.analysis.facts.length);
  for (const p of ['/api/cases/c1/audio/a1/raw', '/api/cases/c1/audio/a1/download']) assert.equal((await t.call('GET', p)).status, 404);
  assert.equal((await t.call('DELETE', '/api/cases/c1/audio/a1')).status, 405); await t.close();
});

test('different bytes under an existing key never replace the first audio (409, hashes returned)', async () => {
  const t = await setup({ transcriber: null }); const a = wav(1); const b = wav(2);
  await t.put('a1', a); const r = await t.put('a1', b); assert.equal(r.status, 409); assert.equal(r.body.error, 'AUDIO_CONFLICT'); assert.ok(r.body.server.sha256 && r.body.sent.sha256);
  assert.equal((await t.audioStore.get('c1', 'a1')).size, a.length); await t.close();
});

test('Soniox server adapter (mocked fetch): maps errors to codes without leaking the key, always requests remote deletion', async () => {
  const mk = (handler) => { const calls = []; const fetchImpl = async (url, o = {}) => { calls.push([o.method ?? 'GET', url.replace('https://api.soniox.com', '')]); return handler(url, o); }; return { calls, fetchImpl }; };
  const res = (status, body) => ({ ok: status < 400, status, json: async () => body });
  let m = mk((u, o) => (u.endsWith('/v1/files') ? res(401, { error_type: 'unauthenticated' }) : res(204)));
  await assert.rejects(() => createSonioxTranscriber({ apiKey: 'SECRET-KEY', fetchImpl: m.fetchImpl }).transcribe({ bytes: Buffer.from('x') }), (e) => e.code === 'PROVIDER_AUTH' && !String(e.message).includes('SECRET-KEY'));
  m = mk((u, o) => (u.endsWith('/v1/files') ? res(201, { id: 'f1' }) : u.endsWith('/v1/transcriptions') && o.method === 'POST' ? res(201, { id: 't1' }) : u.endsWith('/t1') && !o.method ? res(200, { status: 'error', error_type: 'x', error_message: 'bad audio' }) : res(204)));
  await assert.rejects(() => createSonioxTranscriber({ apiKey: 'k', fetchImpl: m.fetchImpl }).transcribe({ bytes: Buffer.from('x') }), (e) => e.code === 'PROVIDER_JOB_FAILED');
  assert.ok(m.calls.some(([x, u]) => x === 'DELETE' && u === '/v1/transcriptions/t1') && m.calls.some(([x, u]) => x === 'DELETE' && u === '/v1/files/f1'), 'remote cleanup even after a failed job');
  m = mk(() => { throw new Error('socket hang up with Authorization: Bearer SECRET-KEY'); });
  await assert.rejects(() => createSonioxTranscriber({ apiKey: 'SECRET-KEY', fetchImpl: m.fetchImpl }).transcribe({ bytes: Buffer.from('x') }), (e) => e.code === 'PROVIDER_NETWORK' && !String(e.message).includes('SECRET-KEY'));
  assert.throws(() => createSonioxTranscriber({}), (e) => e.code === 'PROVIDER_NOT_CONFIGURED');
});
