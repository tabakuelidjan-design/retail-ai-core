// Phone side of the supplier audio assistant, in Node with fakes (the real browser engine, microphone and screens are covered by test/e2e/supplier-audio.e2e.js):
// encrypted chunked local vault, honest storage self-test, recorder failures (denied / none / busy / unplugged / storage), controlled send (every refusal keeps the recording), consent headers.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createVault, memoryBackend, selfTest, LOCAL_DAYS } from '../src/sourcing/ui/audio-vault.js';
import { createRecorder, ERRORS } from '../src/sourcing/ui/audio-recorder.js';
import { createAudioSync, sendBlockers, consentHeaders, REASONS } from '../src/sourcing/ui/audio-sync.js';
import { CONSENT_VERSION, CONSENT_PARTICIPANTS, CONSENT_TRANSMISSION, RECORDING_TEXTS, RETAIN_TEXTS, LANGS } from '../src/sourcing/core/supplier-audio-consent.js';
import { createHash } from 'node:crypto';

const DAY = 86_400_000; const sha = (t) => createHash('sha256').update(t).digest('hex');
const bytes = (s) => new TextEncoder().encode(s).buffer;
const consent = (o = {}) => ({ version: CONSENT_VERSION, participants: CONSENT_PARTICIPANTS, transmission: CONSENT_TRANSMISSION, shownLang: 'en', recordingTextSha256: sha(RECORDING_TEXTS.en), retainAudio: false, retainTextSha256: null, confirmedAt: Date.parse('2026-10-20T09:00:00Z'), ...o });
const newVault = (clock = { t: Date.parse('2026-10-20T10:00:00Z') }) => { const backend = memoryBackend(); return { backend, clock, vault: createVault({ backend, now: () => clock.t }) }; };
const fill = async (vault, parts, meta = { caseId: 'c1', consent: consent() }) => { const row = await vault.begin(meta); for (const [i, p] of parts.entries()) await vault.appendChunk(row.id, i, bytes(p)); return row; };

test('the three consent wordings exist, differ, and are hashed per language', () => {
  assert.deepEqual(LANGS, ['fr', 'en', 'zh']); assert.equal(new Set(LANGS.map((l) => sha(RECORDING_TEXTS[l]))).size, 3); assert.equal(new Set(LANGS.map((l) => sha(RETAIN_TEXTS[l]))).size, 3);
  assert.match(RECORDING_TEXTS.zh, /Soniox/); assert.match(RECORDING_TEXTS.en, /everyone who speaks/); assert.match(RECORDING_TEXTS.fr, /toutes les personnes/);
});

test('vault: chunks are encrypted at rest, bound to their position, and read back in order; the key is not extractable', async () => {
  const { vault, backend } = newVault(); const row = await fill(vault, ['supplier says MOQ 500 ', 'and price 3.2 dollars']);
  const stored = [...backend._dump.chunks.values()]; assert.equal(stored.length, 2);
  for (const c of stored) { const raw = Buffer.from(c.data).toString('latin1'); assert.ok(!raw.includes('MOQ') && !raw.includes('price'), 'no plaintext in the stored chunk'); assert.equal(c.iv.length, 12); }
  assert.equal(Buffer.from(await vault.readAudio(row.id)).toString(), 'supplier says MOQ 500 and price 3.2 dollars');
  const key = backend._dump.keys.get('device-key-v1'); assert.equal(key.extractable, false); await assert.rejects(() => crypto.subtle.exportKey('raw', key));
  const m = backend._dump.chunks; const [k0, k1] = [...m.keys()]; const a = m.get(k0); m.set(k0, m.get(k1)); m.set(k1, a); // swapped chunks: authentication fails
  await assert.rejects(() => vault.readAudio(row.id), (e) => e.code === 'DAMAGED');
});

test('vault: a missing chunk is reported as damaged, never returned as a shorter recording', async () => {
  const { vault, backend } = newVault(); const row = await fill(vault, ['a', 'b', 'c']); backend._dump.chunks.delete([...backend._dump.chunks.keys()][1]);
  await assert.rejects(() => vault.readAudio(row.id), (e) => e.code === 'DAMAGED' && /missing/.test(e.message));
});

test('vault: an interrupted recording is recovered (never dropped); local copies end after 7 days WITH a warning before and a report after', async () => {
  const { vault, clock } = newVault(); const row = await fill(vault, ['x', 'y']); assert.equal((await vault.get(row.id)).status, 'RECORDING');
  const rec = await vault.recoverInterrupted(); assert.equal(rec.length, 1); assert.equal(rec[0].status, 'LOCAL'); assert.equal(rec[0].recovered, true); assert.equal(Buffer.from(await vault.readAudio(row.id)).toString(), 'xy');
  assert.equal(vault.expiry(await vault.get(row.id)).warning, false); clock.t += 5.5 * DAY; const ex = vault.expiry(await vault.get(row.id)); assert.equal(ex.warning, true); assert.equal(ex.daysLeft, 2);
  assert.deepEqual(await vault.purgeExpired(), []); clock.t += 2 * DAY; const gone = await vault.purgeExpired(); assert.equal(gone.length, 1); assert.equal(gone[0].id, row.id); assert.equal(await vault.get(row.id), undefined);
  assert.equal(LOCAL_DAYS, 7);
});

test('vault: removing a recording removes its chunks; dropping only the audio keeps the row', async () => {
  const { vault, backend } = newVault(); const a = await fill(vault, ['1', '2']); const b = await fill(vault, ['3']);
  await vault.dropAudio(a.id); assert.equal([...backend._dump.chunks.keys()].filter((k) => k.startsWith(a.id)).length, 0); assert.equal((await vault.get(a.id)).audioLocal, false);
  await vault.remove(b.id); assert.equal(backend._dump.chunks.size, 0);
});

test('self-test: refuses an insecure page, no WebCrypto, no storage; passes on a capable phone and says what stays unprotected', async () => {
  const ok = await selfTest({ backend: memoryBackend(), secure: true, storage: { persist: async () => false } });
  assert.equal(ok.ok, true); assert.match(ok.limits.join(' '), /déverrouillé/); assert.match(ok.limits.join(' '), /conservation durable/);
  assert.equal((await selfTest({ backend: memoryBackend(), secure: false })).ok, false);
  assert.match((await selfTest({ backend: memoryBackend(), secure: true, subtle: null })).reasons.join(), /chiffrement indisponible/);
  assert.match((await selfTest({ backend: null, secure: true })).reasons.join(), /stockage/);
  const broken = { put: async () => { throw new Error('quota'); }, get: async () => undefined, del: async () => {}, keys: async () => [] };
  assert.equal((await selfTest({ backend: broken, secure: true })).ok, false);
});

// ---- recorder with fakes ---------------------------------------------------------------------------------------------------------------------------------------------------------
function rig({ gum, secure = true, hasRecorder = true } = {}) {
  const { vault, backend } = newVault(); const track = { stop() { this.stopped = true; }, onended: null }; const ticks = []; const clock = { t: 0 }; let inst = null; const updates = [];
  class FakeMR { static isTypeSupported(m) { return m === 'audio/webm;codecs=opus'; } constructor(stream, o) { this.state = 'inactive'; this.mimeType = o?.mimeType; inst = this; } start() { this.state = 'recording'; } stop() { this.state = 'inactive'; this.ondataavailable?.({ data: new Blob([Buffer.from(`last-${this.n ?? 0}`)]) }); this.onstop?.(); } emit(text) { this.n = (this.n ?? 0) + 1; this.ondataavailable?.({ data: new Blob([Buffer.from(text)]) }); } }
  const nav = { mediaDevices: { getUserMedia: gum ?? (async () => ({ getTracks: () => [track] })) } };
  const recorder = createRecorder({ vault, nav, MediaRecorderCtor: hasRecorder ? FakeMR : undefined, AudioContextCtor: undefined, secure, now: () => clock.t, setTimer: (fn) => { ticks.push(fn); return ticks.length; }, clearTimer: () => {}, onUpdate: (s) => updates.push(s), noSignalAfterMs: 6000, maxSeconds: 60 });
  return { vault, backend, recorder, track, ticks, clock, mr: () => inst, updates };
}
const denied = () => Object.assign(new Error('x'), { name: 'NotAllowedError' });

test('recorder: microphone refused / absent / busy / insecure page / no recorder are named, and NOTHING is stored', async () => {
  for (const [gum, secure, rec, code] of [[async () => { throw denied(); }, true, true, 'MIC_DENIED'], [async () => { throw Object.assign(new Error('x'), { name: 'NotFoundError' }); }, true, true, 'NO_MIC'], [async () => { throw Object.assign(new Error('x'), { name: 'NotReadableError' }); }, true, true, 'MIC_BUSY'], [undefined, false, true, 'INSECURE'], [undefined, true, false, 'NO_RECORDER']]) {
    const r = rig({ gum, secure, hasRecorder: rec }); const out = await r.recorder.start({ caseId: 'c1', consent: consent() });
    assert.equal(out.ok, false); assert.equal(out.error, code); assert.equal(out.message, ERRORS[code]); assert.deepEqual(await r.vault.list(), []); assert.equal(r.recorder.state.state, 'error');
  }
});

test('recorder: chunks reach the encrypted vault WHILE recording; stop seals it; the mic is released; no sound is warned about', async () => {
  const r = rig(); assert.equal((await r.recorder.start({ caseId: 'c1', consent: consent() })).ok, true); const mr = r.mr();
  mr.emit('chunk-one '); mr.emit('chunk-two '); await new Promise((x) => setTimeout(x, 20));
  const mid = (await r.vault.list())[0]; assert.equal(mid.status, 'RECORDING'); assert.equal(mid.chunks, 2, 'chunks are already saved mid-recording');
  r.clock.t = 7000; r.ticks[0](); assert.equal(r.recorder.state.noSignal, true, 'no level above the threshold for 6 s => "no sound" warning'); assert.equal(r.recorder.state.elapsedSec, 7);
  const row = await r.recorder.stop('USER'); assert.equal(row.status, 'LOCAL'); assert.equal(row.mime, 'audio/webm;codecs=opus'); assert.equal(r.track.stopped, true);
  assert.ok(Buffer.from(await r.vault.readAudio(row.id)).toString().startsWith('chunk-one chunk-two '));
  assert.equal(await r.recorder.stop('USER'), null, 'stopping twice is harmless'); assert.equal(row.consent.recordingTextSha256, sha(RECORDING_TEXTS.en), 'the consent proof travels with the recording');
});

test('recorder: microphone lost mid-recording (unplugged, call, revoked) keeps everything recorded so far', async () => {
  const r = rig(); await r.recorder.start({ caseId: 'c1', consent: consent() }); r.mr().emit('before-the-cut '); await new Promise((x) => setTimeout(x, 10));
  r.track.onended(); await new Promise((x) => setTimeout(x, 30)); const st = r.recorder.state; assert.equal(st.state, 'stopped'); assert.equal(st.stopReason, 'MIC_LOST'); assert.equal(st.interrupted, true);
  const [row] = await r.vault.list(); assert.equal(row.status, 'LOCAL'); assert.ok(Buffer.from(await r.vault.readAudio(row.id)).toString().includes('before-the-cut'));
});

test('recorder: a storage failure stops the recording, flags the error, and keeps the chunks already sealed', async () => {
  const r = rig(); await r.recorder.start({ caseId: 'c1', consent: consent() }); r.mr().emit('safe-part '); await new Promise((x) => setTimeout(x, 10));
  const real = r.vault.appendChunk; r.vault.appendChunk = async () => { throw new Error('QuotaExceeded'); }; r.mr().emit('lost-part'); await new Promise((x) => setTimeout(x, 60));
  assert.equal(r.recorder.state.state, 'error'); assert.equal(r.recorder.state.error, 'STORAGE_FAILED'); r.vault.appendChunk = real;
  const [row] = await r.vault.list(); assert.equal(row.status, 'LOCAL'); assert.ok(Buffer.from(await r.vault.readAudio(row.id)).toString().startsWith('safe-part'));
});

test('recorder: stops by itself at the maximum duration and says so', async () => {
  const r = rig(); await r.recorder.start({ caseId: 'c1', consent: consent() }); r.clock.t = 61_000; r.ticks[0](); await new Promise((x) => setTimeout(x, 30));
  assert.equal(r.recorder.state.stopReason, 'MAX_DURATION'); assert.equal((await r.vault.list())[0].status, 'LOCAL');
});

// ---- controlled send -------------------------------------------------------------------------------------------------------------------------------------------------------------
const res = (status, body, headers = {}) => ({ ok: status < 400, status, headers: { get: (h) => (h.toLowerCase() === 'content-type' ? (body === undefined ? '' : 'application/json') : headers[h.toLowerCase()] ?? null) }, json: async () => body, blob: async () => new Blob(['audio']) });
async function sendRig({ status = { enabled: true, accepting: true }, put = res(202, { status: 'QUEUED' }), putThrows = false } = {}) {
  const { vault } = newVault(); const row = await fill(vault, ['the audio bytes'], { caseId: 'c/1', consent: consent({ retainAudio: true, retainTextSha256: sha(RETAIN_TEXTS.en) }), langs: ['zh', 'en'], terms: ['RB-980HB'] }); await vault.finish(row.id, { durationSec: 12, mime: 'audio/webm' });
  const calls = []; const fetchImpl = async (url, o = {}) => { calls.push({ url, o }); if (url === '/api/audio/status') return typeof status === 'function' ? status() : res(200, status); if (o.method === 'PUT') { if (putThrows) throw new TypeError('network'); return put; } return res(404, {}); };
  let synced = 0; const sync = createAudioSync({ vault, fetchImpl, authHeaders: () => ({ 'x-sourcing-token': 'T' }), syncCase: async () => { synced += 1; return true; }, now: () => 1 });
  return { vault, row, calls, sync, synced: () => synced };
}

test('send: nothing is sent unless the owner calls it; blockers are listed in plain French', () => {
  const item = { consent: consent() };
  assert.deepEqual(sendBlockers({ item, status: { enabled: true, accepting: true }, online: true, authed: true }), []);
  assert.deepEqual(sendBlockers({ item, status: null, online: false, authed: true }), ['OFFLINE']);
  assert.deepEqual(sendBlockers({ item, status: null, online: true, authed: false }), ['NOT_SIGNED_IN']);
  assert.deepEqual(sendBlockers({ item, status: { enabled: false }, online: true, authed: true }), ['SERVER_DISABLED']);
  assert.deepEqual(sendBlockers({ item, status: { enabled: true, accepting: false }, online: true, authed: true }), ['SERVICE_UNAVAILABLE']);
  assert.deepEqual(sendBlockers({ item: {}, status: { enabled: true, accepting: true }, online: true, authed: true }), ['NO_CONSENT']);
  assert.deepEqual(sendBlockers({ item: { consent: { ...consent(), version: 'old' } }, status: { enabled: true, accepting: true }, online: true, authed: true }), ['CONSENT_OUTDATED']);
  assert.deepEqual(sendBlockers({ item, status: { enabled: true, accepting: true }, online: true, authed: true, role: 'VIEWER' }), ['FORBIDDEN']);
  for (const k of ['OFFLINE', 'SERVER_DISABLED', 'SERVICE_UNAVAILABLE', 'NO_CONSENT', 'CONSENT_OUTDATED', 'FORBIDDEN', 'NOT_SIGNED_IN']) assert.ok(REASONS[k].length > 20);
});

test('send: offline / server without the module / service down => no upload, the recording stays on the phone with the reason', async () => {
  for (const [opts, args, reason] of [[{}, { online: false }, 'OFFLINE'], [{ status: res(404, {}) }, {}, 'SERVER_DISABLED'], [{ status: { enabled: true, accepting: false } }, {}, 'SERVICE_UNAVAILABLE'], [{ status: () => { throw new TypeError('offline'); } }, {}, 'OFFLINE']]) {
    const t = await sendRig(opts); const r = await t.sync.send(t.row.id, args); assert.equal(r.ok, false); assert.equal(r.state, 'BLOCKED'); assert.equal(r.reasons[0], reason);
    assert.ok(!t.calls.some((c) => c.o.method === 'PUT'), 'no upload'); const m = await t.vault.get(t.row.id); assert.equal(m.status, 'LOCAL'); assert.equal(m.blocked, reason); assert.equal(Buffer.from(await t.vault.readAudio(t.row.id)).toString(), 'the audio bytes');
  }
});

test('send: success uploads the raw audio with the full consent proof, syncs the case first, and keeps the local copy until the transcript is applied', async () => {
  const t = await sendRig(); const r = await t.sync.send(t.row.id); assert.equal(r.ok, true); assert.equal(t.synced(), 1);
  const put = t.calls.find((c) => c.o.method === 'PUT'); assert.match(put.url, /^\/api\/cases\/c%2F1\/audio\/a[A-Za-z0-9_-]+\?lang=zh%2Cen&terms=RB-980HB$/); assert.equal(Buffer.from(put.o.body).toString(), 'the audio bytes');
  const h = put.o.headers; assert.equal(h['content-type'], 'audio/webm'); assert.equal(h['x-sourcing-token'], 'T'); assert.equal(h['x-nordla-consent'], CONSENT_VERSION); assert.equal(h['x-nordla-consent-text-sha256'], sha(RECORDING_TEXTS.en)); assert.equal(h['x-nordla-consent-participants'], 'all-informed-and-agreed'); assert.equal(h['x-nordla-consent-transmission'], 'soniox'); assert.equal(h['x-nordla-retain-audio'], '1'); assert.equal(h['x-nordla-retain-text-sha256'], sha(RETAIN_TEXTS.en)); assert.equal(h['x-nordla-consent-at'], '2026-10-20T09:00:00.000Z');
  const m = await t.vault.get(t.row.id); assert.equal(m.status, 'SENT'); assert.ok(m.serverKey); assert.equal(Buffer.from(await t.vault.readAudio(t.row.id)).toString(), 'the audio bytes');
  assert.equal(consentHeaders(consent()).hasOwnProperty('x-nordla-retain-audio'), false, 'retention is only sent when it was agreed');
});

test('send: refusals and a lost connection mid-send keep the recording (consent changed, case missing, role, server error, network cut)', async () => {
  for (const [put, throws, reason] of [[res(428, { error: 'CONSENT_REQUIRED' }), false, 'CONSENT_OUTDATED'], [res(409, { error: 'CASE_NOT_ON_SERVER' }), false, 'CASE_NOT_ON_SERVER'], [res(403, { error: 'FORBIDDEN_ROLE' }), false, 'FORBIDDEN'], [res(415, { error: 'AUDIO_FORMAT' }), false, 'REFUSED'], [res(503, { error: 'AUDIO_PROVIDER_NOT_CONFIGURED' }), false, 'SERVICE_UNAVAILABLE'], [null, true, 'OFFLINE']]) {
    const t = await sendRig({ put, putThrows: throws }); const r = await t.sync.send(t.row.id); assert.equal(r.ok, false); assert.equal(r.reasons[0], reason);
    const m = await t.vault.get(t.row.id); assert.equal(m.status, 'LOCAL'); assert.equal(m.blocked, reason); assert.equal(Buffer.from(await t.vault.readAudio(t.row.id)).toString(), 'the audio bytes');
  }
});

test('send: a damaged local recording is reported, never sent; a second tap while sending is refused', async () => {
  const t = await sendRig(); const { vault } = t; const orig = vault.readAudio; vault.readAudio = async () => { throw Object.assign(new Error('chunk 0 is missing'), { code: 'DAMAGED' }); };
  assert.equal((await t.sync.send(t.row.id)).reasons[0], 'DAMAGED'); assert.ok(!t.calls.some((c) => c.o.method === 'PUT')); vault.readAudio = orig;
  let release; const gate = new Promise((x) => { release = x; }); const slow = await sendRig({ status: () => gate.then(() => res(200, { enabled: true, accepting: true })) });
  const first = slow.sync.send(slow.row.id); await new Promise((x) => setTimeout(x, 5)); const second = await slow.sync.send(slow.row.id); release(); await first; assert.equal(second.state, 'BUSY');
});

test('check(): pending / transcribed / failed / gone / unreachable from the server record', async () => {
  const t = await sendRig(); await t.vault.patch(t.row.id, { status: 'SENT', serverKey: 'a1' });
  const answer = (rec, st = 200) => { t.sync = createAudioSync({ vault: t.vault, fetchImpl: async () => (st === 'throw' ? (() => { throw new TypeError('x'); })() : res(st, rec)), authHeaders: () => ({}) }); return t.sync.check(t.row.id); };
  assert.equal((await answer({ status: 'TRANSCRIBING' })).state, 'PENDING');
  assert.equal((await answer({ status: 'TRANSCRIBED', import: { segments: [{ text: 'x', startSec: 0, endSec: 1 }] } })).state, 'TRANSCRIBED');
  assert.equal((await answer({ status: 'FAILED' })).state, 'FAILED'); assert.equal((await answer({}, 404)).state, 'GONE'); assert.equal((await answer({}, 'throw')).state, 'UNREACHABLE');
});
