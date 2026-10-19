// Supplier audio server module (disabled by default), policy v2: separate consent with proof, no upload without a provider key, retention (7 / 30 / 30 / 365 days, warning, replay, deletion),
// access, format/size, provider failure, no overwrite of the case, source segments kept. Synthetic audio only, a fake transcriber, a mocked fetch: no network, no key, no real supplier.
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
const C = POLICY.consent; const DAY = 86_400_000;
/** The headers a phone sends once it has SHOWN the wording and the person confirmed. */
const consent = ({ retain = false, at = '2026-10-20T09:59:00Z' } = {}) => ({ 'x-nordla-consent': POLICY.consentVersion, 'x-nordla-consent-text-sha256': C.recordingTextSha256, 'x-nordla-consent-participants': C.participants, 'x-nordla-consent-transmission': C.transmission, 'x-nordla-consent-at': at, ...(retain ? { 'x-nordla-retain-audio': '1', 'x-nordla-retain-text-sha256': C.retainTextSha256 } : {}) });

async function setup({ transcriber = okTranscriber(), enabled = true, clock = { t: Date.parse('2026-10-20T10:00:00Z') } } = {}) {
  const dir = await mkdtemp(join(tmpdir(), 'sa-')); const store = createMemoryStore(); await store.save(newCase({ id: 'c1', name: 'Case' }));
  const audioStore = createFileAudioStore(dir, { now: () => new Date(clock.t) });
  const mod = createSupplierAudio({ enabled, store, audioStore, transcriber, now: () => new Date(clock.t) });
  const srv = http.createServer(async (req, res) => {
    const url = new URL(req.url, 'http://x'); const actor = req.headers['x-test-role'] ? { role: req.headers['x-test-role'], userId: 'u-1' } : null;
    try { if (!actor) return json(res, 401, { error: 'UNAUTHORIZED' }); if (!(await mod.handle(req, res, url, actor, { json }))) json(res, 404, { error: 'NOT_FOUND' }); } catch (e) { json(res, 500, { error: String(e.message) }); }
  });
  await new Promise((r) => srv.listen(0, '127.0.0.1', r)); const base = `http://127.0.0.1:${srv.address().port}`;
  const call = (method, path, { body, headers = {}, role = 'OWNER' } = {}) => fetch(base + path, { method, body, headers: { ...(role ? { 'x-test-role': role } : {}), ...headers } }).then(async (r) => { const ct = r.headers.get('content-type') ?? ''; return { status: r.status, headers: r.headers, body: ct.includes('json') ? await r.json() : Buffer.from(await r.arrayBuffer()) }; });
  const put = (key, bytes, h = {}, q = '') => call('PUT', `/api/cases/c1/audio/${key}${q}`, { body: bytes, headers: { 'content-type': 'audio/wav', ...consent(), ...h } });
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
  const noKey = createSupplierAudioFromEnv({ env: { NORDLA_SUPPLIER_AUDIO: '1' }, dir, store: createMemoryStore() }); assert.equal(noKey.enabled, true); assert.equal(noKey.status().providerConfigured, false); assert.equal(noKey.status().accepting, false);
  assert.equal(createSupplierAudioFromEnv({ env: { NORDLA_SUPPLIER_AUDIO: '1', SONIOX_API_KEY: 'k' }, dir, store: createMemoryStore() }).status().accepting, true);
  await rm(dir, { recursive: true, force: true });
});

test('wired into the app behind the token; status tells the phone whether it may send (accepting)', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'sa-app-')); const store = createMemoryStore(); await store.save(newCase({ id: 'c1', name: 'C' }));
  const audio = createSupplierAudio({ enabled: true, store, audioStore: createFileAudioStore(dir), transcriber: okTranscriber() });
  const app = createSourcingApp({ token: 't'.repeat(32), store, audio, uiDir: '.', coreDir: '.' }); const s = http.createServer(app.handler); await new Promise((r) => s.listen(0, '127.0.0.1', r)); const base = `http://127.0.0.1:${s.address().port}`;
  assert.equal((await fetch(`${base}/api/audio/status`)).status, 401);
  const ok = await (await fetch(`${base}/api/audio/status`, { headers: { 'x-sourcing-token': 't'.repeat(32) } })).json(); assert.equal(ok.accepting, true); assert.equal(ok.policy.consent.recordingTextSha256, C.recordingTextSha256);
  const up = await fetch(`${base}/api/cases/c1/audio/a1`, { method: 'PUT', headers: { 'x-sourcing-token': 't'.repeat(32), 'content-type': 'audio/wav', ...consent() }, body: wav(1) });
  assert.equal(up.status, 202); await audio.idle(); await new Promise((x) => s.close(x)); await rm(dir, { recursive: true, force: true });
});

test('NO provider key: a new recording is refused (503) before the body is read, nothing is stored; the phone keeps it locally', async () => {
  const t = await setup({ transcriber: null });
  const r = await t.put('a1', wav(1)); assert.equal(r.status, 503); assert.equal(r.body.error, 'AUDIO_PROVIDER_NOT_CONFIGURED'); assert.equal(r.body.accepting, false); assert.match(r.body.message, /phone/);
  assert.deepEqual(await t.audioStore.listAll(), []); assert.equal((await t.call('GET', '/api/audio/status')).body.accepting, false);
  assert.equal((await t.call('POST', '/api/cases/c1/audio/a1/transcribe')).status, 404); await t.close();
});

test('access: no session -> 401; VIEWER/ACCOUNTANT cannot send, transcribe, listen or delete, but can read the list', async () => {
  const t = await setup(); await t.put('a1', wav(1), consent({ retain: true })); await t.mod.idle();
  assert.equal((await t.call('GET', '/api/cases/c1/audio', { role: null })).status, 401);
  for (const role of ['VIEWER', 'ACCOUNTANT']) {
    assert.equal((await t.put('a2', wav(1), { 'x-test-role': role })).status, 403);
    assert.equal((await t.call('POST', '/api/cases/c1/audio/a1/transcribe', { role })).status, 403);
    assert.equal((await t.call('GET', '/api/cases/c1/audio/a1/audio', { role })).status, 403);
    assert.equal((await t.call('DELETE', '/api/cases/c1/audio/a1', { role })).status, 403);
    assert.equal((await t.call('GET', '/api/cases/c1/audio', { role })).status, 200);
  }
  assert.equal((await t.audioStore.get('c1', 'a1')).audio, 'PRESENT'); await t.close();
});

test('consent v2: every element must match the CURRENT wording; transcription consent is separate from the optional retention consent; nothing is stored otherwise', async () => {
  const t = await setup(); const base = (h) => t.call('PUT', '/api/cases/c1/audio/a1', { body: wav(1), headers: { 'content-type': 'audio/wav', ...h } });
  const none = await base({}); assert.equal(none.status, 428); assert.equal(none.body.error, 'CONSENT_REQUIRED'); assert.match(none.body.recordingText, /toutes les personnes/); assert.match(none.body.recordingText, /Soniox/); assert.equal(none.body.recordingTextSha256, C.recordingTextSha256);
  for (const [k, v] of [['x-nordla-consent', 'supplier-informed-v1'], ['x-nordla-consent-text-sha256', 'deadbeef'], ['x-nordla-consent-participants', 'me-only'], ['x-nordla-consent-transmission', 'other']]) assert.equal((await base({ ...consent(), [k]: v })).status, 428, k);
  const noRetainProof = await base({ ...consent(), 'x-nordla-retain-audio': '1' }); assert.equal(noRetainProof.status, 428); assert.ok(noRetainProof.body.missing.includes('retention wording'));
  assert.equal((await t.call('PUT', '/api/cases/nope/audio/a1', { body: wav(1), headers: { 'content-type': 'audio/wav', ...consent() } })).status, 409);
  assert.equal((await t.call('PUT', '/api/cases/c1/audio/..%2Fx', { body: wav(1) })).status, 404);
  assert.deepEqual(await t.audioStore.listAll(), [], 'nothing stored'); await t.close();
});

test('the proof of the confirmation is kept: who, role, when, wording hash, participants, transmission, retention yes/no, client time', async () => {
  const t = await setup(); await t.put('a1', wav(1), consent({ retain: true })); await t.mod.idle(); const m = await t.audioStore.get('c1', 'a1');
  assert.deepEqual(m.consent, { version: POLICY.consentVersion, recordingTextSha256: C.recordingTextSha256, shownLang: 'fr', participants: 'all-informed-and-agreed', transmission: 'soniox', retainAudio: true, retainTextSha256: C.retainTextSha256, retainShownLang: 'fr', by: 'u-1', role: 'OWNER', at: '2026-10-20T10:00:00.000Z', clientAt: '2026-10-20T09:59:00.000Z' });
  await t.put('a2', wav(2)); await t.mod.idle(); assert.equal((await t.audioStore.get('c1', 'a2')).consent.retainAudio, false, 'retention is OFF unless asked for separately'); await t.close();
});

test('format and size: unknown bytes, wrong declared type, empty, too long (real size), too big', async () => {
  const t = await setup();
  assert.equal((await t.put('a1', Buffer.from('this is not audio at all'))).status, 415);
  assert.equal((await t.put('a2', Buffer.from('PK\u0003\u0004 zip zip zip zip'))).status, 415);
  assert.equal((await t.put('a3', wav(1), { 'content-type': 'audio/webm' })).body.error, 'AUDIO_FORMAT_MISMATCH');
  assert.equal((await t.put('a4', Buffer.alloc(0))).status, 400);
  const long = wav(1); long.writeUInt32LE(10, 28); const r = await t.put('a5', long); assert.equal(r.status, 413); assert.equal(r.body.error, 'AUDIO_TOO_LONG');
  assert.equal((await t.put('a6', Buffer.concat([wav(1), Buffer.alloc(POLICY.maxBytes)]))).status, 413);
  assert.deepEqual(await t.audioStore.listAll(), []);
  assert.equal(sniffAudio(Buffer.from([0x1a, 0x45, 0xdf, 0xa3, 0, 0, 0, 0, 0, 0, 0, 0])), 'audio/webm'); assert.equal(Math.round(wavSeconds(wav(3))), 3); await t.close();
});

test('happy path: consented audio -> transcript -> proposals with source segments; the case is NOT modified; audio deleted after a successful transcription', async () => {
  const tr = okTranscriber(); const t = await setup({ transcriber: tr }); const before = await t.store.get('c1');
  const up = await t.put('a1', wav(2), {}, '?lang=zh,en&terms=RB-980HB,ZF-024'); assert.equal(up.status, 202); assert.equal(up.body.status, 'QUEUED'); await t.mod.idle();
  const rec = (await t.call('GET', '/api/cases/c1/audio/a1')).body;
  assert.equal(rec.status, 'TRANSCRIBED'); assert.equal(rec.audio, 'DELETED'); assert.equal(rec.audioDeletedReason, 'TRANSCRIBED_NOT_RETAINED'); assert.ok(!('file' in rec));
  assert.deepEqual(rec.languageHints, ['zh', 'en']); assert.deepEqual(rec.terms, ['RB-980HB', 'ZF-024']);
  const facts = rec.import.analysis.facts; assert.ok(facts.length >= 10);
  for (const f of facts) { assert.equal(f.status, 'A_CONFIRMER'); assert.ok(f.source.segments.length && Number.isFinite(f.source.startSec)); assert.equal(f.versusCase.status, 'NEW'); }
  assert.deepEqual(facts.filter((f) => f.key === 'identifier.model').map((f) => f.value).sort(), ['RB-980HB', 'ZF-024']);
  assert.deepEqual([...new Set(facts.filter((f) => f.key === 'quote.currency').map((f) => f.value))].sort(), ['CNY', 'USD']);
  assert.ok(rec.import.segments.some((s) => /起订量/.test(s.text)) && rec.import.segments.some((s) => /MOQ/.test(s.text)), 'both languages kept verbatim');
  assert.equal(rec.expiry.transcript, '2026-11-19T10:00:00.000Z', 'the transcript is proposed for 30 days'); assert.equal(rec.expiry.audio, null);
  assert.deepEqual(await t.store.get('c1'), before, 'the case was not touched'); assert.equal((await readdir(join(t.dir, 'c1'))).filter((n) => !n.endsWith('.json')).length, 0, 'no audio file left on disk');
  const again = await t.put('a1', wav(2)); assert.equal(again.status, 200); assert.equal(again.body.unchanged, true); await t.mod.idle(); assert.equal(tr.calls, 1, 'no second transcription'); await t.close();
});

test('a proposal that differs from a CONFIRMED fact of the case is flagged, never applied over it', async () => {
  const t = await setup(); const c = await t.store.get('c1');
  await t.store.save({ ...c, candidates: [{ key: 'quote.moq', context: 'product', value: '1000', state: 'CONFIRMED' }, { key: 'quote.leadTime', context: 'product', value: { min: '20', max: '20', unit: 'days' }, state: 'CORRECTED' }] });
  const snapshot = await t.store.get('c1'); await t.put('a1', wav(1)); await t.mod.idle();
  const facts = (await t.call('GET', '/api/cases/c1/audio/a1')).body.import.analysis.facts;
  assert.ok(facts.filter((f) => f.key === 'quote.moq').some((f) => f.versusCase.status === 'DIFFERS_FROM_CONFIRMED' && f.versusCase.confirmedValue === '1000'));
  assert.ok(facts.filter((f) => f.key === 'quote.leadTime').some((f) => f.value.min === '20' && f.versusCase.status === 'SAME'));
  assert.deepEqual(await t.store.get('c1'), snapshot); await t.close();
});

test('untranscribed audio: max 7 days, a warning appears 2 days before, then deletion; transcribing resumes after a provider failure', async () => {
  let fail = true; const tr = { id: 'fake', async transcribe() { if (fail) throw new TranscriptionError('PROVIDER_AUTH', 'Soniox HTTP 401'); return { provider: 'fake', model: 'm', tokens: TOKENS }; } };
  const t = await setup({ transcriber: tr }); await t.put('a1', wav(1)); await t.mod.idle();
  let m = await t.audioStore.get('c1', 'a1'); assert.equal(m.status, 'FAILED'); assert.equal(m.error.code, 'PROVIDER_AUTH'); assert.equal(m.audio, 'PRESENT');
  const list = async () => (await t.call('GET', '/api/cases/c1/audio')).body.audios[0];
  assert.equal((await list()).expiry.warning, null); assert.equal((await list()).expiry.audio, '2026-10-27T10:00:00.000Z');
  t.clock.t += 5.5 * DAY; const w = (await list()).expiry.warning; assert.equal(w.what, 'AUDIO_WILL_BE_DELETED'); assert.equal(w.daysLeft, 2); assert.deepEqual(await t.mod.sweep(), []);
  t.clock.t += 2 * DAY; assert.deepEqual(await t.mod.sweep(), ['a1']); m = await t.audioStore.get('c1', 'a1'); assert.equal(m.audio, 'DELETED'); assert.equal(m.status, 'EXPIRED'); assert.equal(m.audioDeletedReason, 'EXPIRED_UNTRANSCRIBED');
  assert.equal((await t.call('POST', '/api/cases/c1/audio/a1/transcribe')).status, 410);
  fail = false; await t.put('a2', wav(1)); await t.mod.idle(); assert.equal((await t.audioStore.get('c1', 'a2')).status, 'TRANSCRIBED'); await t.close();
});

test('retention consented: replay while held (writers), audio ends at 30 days, transcript at 30 days after processing, the record at 365 days: nothing is kept forever', async () => {
  const t = await setup(); await t.put('a1', wav(1), consent({ retain: true })); await t.mod.idle();
  assert.equal((await t.audioStore.get('c1', 'a1')).audio, 'PRESENT');
  const play = await t.call('GET', '/api/cases/c1/audio/a1/audio'); assert.equal(play.status, 200); assert.equal(play.headers.get('content-type'), 'audio/wav'); assert.equal(play.headers.get('cache-control'), 'no-store'); assert.equal(play.headers.get('x-content-type-options'), 'nosniff'); assert.equal(play.body.length, wav(1).length);
  const ex = (await t.call('GET', '/api/cases/c1/audio/a1')).body.expiry; assert.equal(ex.audio, '2026-11-19T10:00:00.000Z'); assert.equal(ex.transcript, '2026-11-19T10:00:00.000Z'); assert.equal(ex.record, '2027-10-20T10:00:00.000Z');
  t.clock.t += 29 * DAY; assert.deepEqual(await t.mod.sweep(), []); assert.equal((await t.call('GET', '/api/cases/c1/audio')).body.audios[0].expiry.warning.daysLeft, 1);
  t.clock.t += 2 * DAY; assert.deepEqual(await t.mod.sweep(), ['a1']);
  let m = await t.audioStore.get('c1', 'a1'); assert.equal(m.audio, 'DELETED'); assert.equal(m.audioDeletedReason, 'RETENTION_ENDED'); assert.equal(m.import.purgedAt !== undefined, true); assert.equal(m.import.segments, undefined, 'transcript content purged'); assert.ok(m.consent.at, 'the proof stays');
  assert.equal((await t.call('GET', '/api/cases/c1/audio/a1/audio')).status, 410);
  t.clock.t += 340 * DAY; assert.deepEqual(await t.mod.sweep(), ['a1']); assert.equal(await t.audioStore.get('c1', 'a1'), null, 'the record itself ends after 365 days'); await t.close();
});

test('deletion on request: audio only / transcript only / everything (erasure) leaves a minimal proof and no content; unknown scope refused', async () => {
  const t = await setup();
  await t.put('a1', wav(1), consent({ retain: true })); await t.mod.idle();
  const d1 = await t.call('DELETE', '/api/cases/c1/audio/a1'); assert.equal(d1.status, 200); assert.equal(d1.body.audio, 'DELETED'); assert.equal(d1.body.transcript, 'HELD'); assert.equal((await t.call('GET', '/api/cases/c1/audio/a1/audio')).status, 410);
  const d2 = await t.call('DELETE', '/api/cases/c1/audio/a1?scope=transcript'); assert.equal(d2.body.transcript, 'PURGED'); assert.equal((await t.audioStore.get('c1', 'a1')).import.segments, undefined);
  await t.put('a2', wav(2), consent({ retain: true }), '?terms=RB-980HB'); await t.mod.idle();
  const d3 = await t.call('DELETE', '/api/cases/c1/audio/a2?scope=everything'); assert.equal(d3.body.status, 'ERASED');
  const m = await t.audioStore.get('c1', 'a2'); assert.equal(m.audio, 'DELETED'); assert.equal(m.import.segments, undefined); assert.equal(m.terms, null); assert.equal(m.erased.by, 'u-1'); assert.ok(m.consent.recordingTextSha256 && m.sha256, 'the proof of consent and the hash remain'); assert.equal((await readdir(join(t.dir, 'c1'))).filter((n) => !n.endsWith('.json')).length, 0);
  assert.ok(m.events.some((e) => e.type === 'DELETE_REQUESTED' && e.scope === 'everything' && e.by === 'u-1'));
  assert.equal((await t.call('DELETE', '/api/cases/c1/audio/a2?scope=all')).status, 400); assert.equal((await t.call('DELETE', '/api/cases/c1/audio/zz')).status, 404); await t.close();
});

test('different bytes under an existing key never replace the first audio (409, hashes returned)', async () => {
  const t = await setup({ transcriber: { id: 'x', async transcribe() { throw new TranscriptionError('PROVIDER_LIMIT', 'busy'); } } }); const a = wav(1); const b = wav(2);
  await t.put('a1', a); await t.mod.idle(); const r = await t.put('a1', b); assert.equal(r.status, 409); assert.equal(r.body.error, 'AUDIO_CONFLICT'); assert.ok(r.body.server.sha256 && r.body.sent.sha256);
  assert.equal((await t.audioStore.get('c1', 'a1')).size, a.length); await t.close();
});

test('Soniox server adapter (mocked fetch): maps errors to codes without leaking the key, always requests remote deletion', async () => {
  const mk = (handler) => { const calls = []; const fetchImpl = async (url, o = {}) => { calls.push([o.method ?? 'GET', url.replace('https://api.soniox.com', '')]); return handler(url, o); }; return { calls, fetchImpl }; };
  const res = (status, body) => ({ ok: status < 400, status, json: async () => body });
  let m = mk((u) => (u.endsWith('/v1/files') ? res(401, { error_type: 'unauthenticated' }) : res(204)));
  await assert.rejects(() => createSonioxTranscriber({ apiKey: 'SECRET-KEY', fetchImpl: m.fetchImpl }).transcribe({ bytes: Buffer.from('x') }), (e) => e.code === 'PROVIDER_AUTH' && !String(e.message).includes('SECRET-KEY'));
  m = mk((u, o) => (u.endsWith('/v1/files') ? res(201, { id: 'f1' }) : u.endsWith('/v1/transcriptions') && o.method === 'POST' ? res(201, { id: 't1' }) : u.endsWith('/t1') && !o.method ? res(200, { status: 'error', error_type: 'x', error_message: 'bad audio' }) : res(204)));
  await assert.rejects(() => createSonioxTranscriber({ apiKey: 'k', fetchImpl: m.fetchImpl }).transcribe({ bytes: Buffer.from('x') }), (e) => e.code === 'PROVIDER_JOB_FAILED');
  assert.ok(m.calls.some(([x, u]) => x === 'DELETE' && u === '/v1/transcriptions/t1') && m.calls.some(([x, u]) => x === 'DELETE' && u === '/v1/files/f1'), 'remote cleanup even after a failed job');
  m = mk(() => { throw new Error('socket hang up with Authorization: Bearer SECRET-KEY'); });
  await assert.rejects(() => createSonioxTranscriber({ apiKey: 'SECRET-KEY', fetchImpl: m.fetchImpl }).transcribe({ bytes: Buffer.from('x') }), (e) => e.code === 'PROVIDER_NETWORK' && !String(e.message).includes('SECRET-KEY'));
  assert.throws(() => createSonioxTranscriber({}), (e) => e.code === 'PROVIDER_NOT_CONFIGURED');
});

test('consent in English or Chinese is accepted (the language shown is recorded); an altered wording is not', async () => {
  const t = await setup({ transcriber: okTranscriber() });
  for (const l of ['en', 'zh']) {
    const h = { ...consent(), 'x-nordla-consent-text-sha256': C.recordingHashes[l], 'x-nordla-retain-audio': '1', 'x-nordla-retain-text-sha256': C.retainHashes[l] };
    const r = await t.put(`k${l}`, wav(1), h); assert.equal(r.status, 202, l); await t.mod.idle();
    const m = await t.audioStore.get('c1', `k${l}`); assert.equal(m.consent.shownLang, l); assert.equal(m.consent.retainShownLang, l); assert.equal(m.consent.recordingTextSha256, C.recordingHashes[l]);
  }
  assert.equal((await t.put('bad', wav(1), { 'x-nordla-consent-text-sha256': 'a'.repeat(64) })).status, 428); await t.close();
});
