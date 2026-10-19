// SUPPLIER AUDIO (server module, DISABLED BY DEFAULT): a phone sends a recorded supplier conversation for a case; the server checks who, which case, which format and how big, requires the explicit
// consent of the recorded person, transcribes it through a provider (Soniox, only when a key is configured), reads the transcript with Nordla's EXISTING fact extractor and keeps, per case:
// the timestamped segments and the PROPOSED facts (each with its source segment, always "A_CONFIRMER"). It NEVER writes to the case itself (the phone applies the proposals and the owner decides:
// existing confirmed facts are never overwritten; each proposal is only marked SAME / DIFFERS_FROM_CONFIRMED / NEW against the case).
//
//   GET  /api/audio/status                          { enabled, providerConfigured, policy }
//   GET  /api/cases/:id/audio                       the records of the case (no audio bytes)
//   GET  /api/cases/:id/audio/:key                  one record, with its transcript and proposals once transcribed
//   PUT  /api/cases/:id/audio/:key[?lang=zh,en&terms=RB-980HB,ZF-024]   raw audio body; header X-Nordla-Consent: supplier-informed-v1 (required); X-Nordla-Retain-Audio: 1 (optional, keeps the audio for the retention period)
//   POST /api/cases/:id/audio/:key/transcribe       (re)run the transcription (after a failure, or once a provider key is configured)
// There is no route that returns the raw audio, and none that deletes a record.
import { StoreError } from '../store/file-store.js';
import { createFileAudioStore, EXT } from '../store/audio-store.js';
import { createSonioxTranscriber, TranscriptionError } from '../adapters/soniox.js';
import { tokensToSegments, analyse, compareWithCase } from '../core/supplier-audio.js';

/** The policy submitted for the owner's validation. Constants, not configuration: changing one is a reviewed code change. */
export const POLICY = Object.freeze({
  consentVersion: 'supplier-informed-v1',
  consentText: "La personne enregistrée a été informée que la conversation est enregistrée et transcrite par un service tiers (Soniox) et a donné son accord. Aucune conversation n'est enregistrée sans cet accord.",
  maxBytes: 20 * 1024 * 1024, maxSeconds: 30 * 60, // maxSeconds is enforced on WAV only (other containers: bytes cap)
  formats: Object.keys(EXT),
  retention: { pendingDays: 7, retainDays: 30, afterTranscription: 'AUDIO_DELETED_UNLESS_RETAIN_CONSENTED', transcript: 'KEPT_WITH_THE_CASE_RECORD', replay: 'NOT_AVAILABLE_IN_THIS_VERSION' },
  provider: { name: 'Soniox', region: 'apiBase decides (default US; EU after region approval)', training: 'documented: never used to train (provider claim)', remoteDeletion: 'transcription and file DELETE requested after every run' },
});
const WRITERS = new Set(['OWNER', 'ADMIN', 'COLLABORATOR']);
const ROUTE = /^\/api\/cases\/([A-Za-z0-9_-]{1,80})\/audio(?:\/([A-Za-z0-9_-]{1,80})(\/transcribe)?)?$/;
const ALIASES = { 'audio/x-wav': 'audio/wav', 'audio/wave': 'audio/wav', 'audio/mp3': 'audio/mpeg', 'video/webm': 'audio/webm', 'audio/x-m4a': 'audio/mp4', 'video/mp4': 'audio/mp4', 'application/ogg': 'audio/ogg' };

/** Detects the container from its first bytes (the declared Content-Type is never trusted alone). */
export function sniffAudio(b) {
  if (b.length < 12) return null;
  const s = (a, z) => b.toString('latin1', a, z);
  if (b[0] === 0x1a && b[1] === 0x45 && b[2] === 0xdf && b[3] === 0xa3) return 'audio/webm';
  if (s(0, 4) === 'OggS') return 'audio/ogg';
  if (s(0, 4) === 'RIFF' && s(8, 12) === 'WAVE') return 'audio/wav';
  if (s(4, 8) === 'ftyp') return 'audio/mp4';
  if (s(0, 4) === 'fLaC') return 'audio/flac';
  if (s(0, 3) === 'ID3' || (b[0] === 0xff && (b[1] & 0xe0) === 0xe0)) return 'audio/mpeg';
  return null;
}
/** Duration of a PCM WAV (seconds) or null when it cannot be read. */
export function wavSeconds(b) {
  let o = 12; let rate = null;
  while (o + 8 <= b.length) { const id = b.toString('latin1', o, o + 4); const n = b.readUInt32LE(o + 4); if (id === 'fmt ') rate = b.readUInt32LE(o + 16); if (id === 'data') return rate ? Math.min(n, b.length - o - 8) / rate : null; o += 8 + n + (n % 2); }
  return null;
}
const parseTerms = (v) => String(v ?? '').split(',').map((x) => x.trim()).filter((x) => /^[\p{L}\p{N}][\p{L}\p{N} ._/-]{0,59}$/u.test(x)).slice(0, 50);
const parseLangs = (v) => { const l = String(v ?? '').split(',').map((x) => x.trim().toLowerCase()).filter((x) => /^[a-z]{2,3}$/.test(x)); return l.length ? l.slice(0, 5) : ['zh', 'en']; };
const publicMeta = (m) => { const { file, ...rest } = m; return rest; };
const summary = (m) => ({ key: m.key, status: m.status, mime: m.mime, size: m.size, sha256: m.sha256, storedAt: m.storedAt, audio: m.audio, consent: { version: m.consent?.version, retainAudio: !!m.consent?.retainAudio }, error: m.error, transcribed: !!m.import, factCount: m.import?.analysis?.facts?.length ?? 0 });

export function createSupplierAudio({ enabled = false, store, audioStore, transcriber = null, autoTranscribe = true, now = () => new Date(), log = () => {} } = {}) {
  if (!enabled) return { enabled: false, handle: async () => false, process: async () => null, sweep: async () => [], idle: async () => {} };
  const running = new Set(); const jobs = new Set();
  const track = (p) => { jobs.add(p); p.finally(() => jobs.delete(p)).catch(() => {}); return p; };

  async function process(caseId, key) {
    const k = `${caseId}|${key}`; if (running.has(k)) return null; running.add(k);
    try {
      const meta0 = await audioStore.get(caseId, key); if (!meta0) return null;
      if (meta0.audio !== 'PRESENT') { return await audioStore.update(caseId, key, 'TRANSCRIBE_REFUSED', (m) => { m.error = { code: 'AUDIO_GONE', message: 'the audio was deleted by the retention policy' }; }); }
      if (!transcriber) return await audioStore.update(caseId, key, 'AWAITING_PROVIDER', (m) => { m.status = 'AWAITING_PROVIDER'; m.error = null; });
      await audioStore.update(caseId, key, 'TRANSCRIBING', (m) => { m.status = 'TRANSCRIBING'; m.error = null; });
      const bytes = await audioStore.readBytes(caseId, key);
      let out;
      try { out = await transcriber.transcribe({ bytes, filename: meta0.file, languageHints: meta0.languageHints ?? undefined, terms: meta0.terms ?? undefined }); }
      catch (e) { const code = e instanceof TranscriptionError ? e.code : 'TRANSCRIPTION_FAILED'; log(`supplier audio ${caseId}/${key}: ${code}`); return await audioStore.update(caseId, key, 'TRANSCRIPTION_FAILED', (m) => { m.status = 'FAILED'; m.error = { code, message: e instanceof TranscriptionError ? e.message : 'transcription failed' }; }); }
      const segs = tokensToSegments(out.tokens);
      const analysis = analyse(segs, { source: { provider: out.provider, model: out.model, audioSha256: meta0.sha256 } });
      const facts = compareWithCase(analysis.facts, await store.get(caseId));
      const meta = await audioStore.update(caseId, key, 'TRANSCRIBED', (m) => {
        m.status = 'TRANSCRIBED'; m.error = null;
        m.import = { at: now().toISOString(), provider: out.provider, model: out.model, remoteCleanup: out.remoteCleanup ?? null, segments: segs.map((s) => ({ text: s.text, startSec: s.startSec, endSec: s.endSec, minConfidence: Math.min(...(s.words ?? []).map((w) => w.confidence).filter(Number.isFinite), 1) })), analysis: { ...analysis, facts }, applied: false };
      });
      if (!meta.consent?.retainAudio) return await audioStore.deleteBytes(caseId, key, 'TRANSCRIBED_NOT_RETAINED');
      return meta;
    } finally { running.delete(k); }
  }

  /** Deletes the bytes whose retention ended (never the record, never the transcript). @returns the records touched. */
  async function sweep() {
    const t = now().getTime(); const touched = [];
    for (const m of await audioStore.listAll()) {
      if (m.audio !== 'PRESENT') continue; const ageDays = (t - Date.parse(m.storedAt)) / 86_400_000;
      const limit = m.consent?.retainAudio && m.status === 'TRANSCRIBED' ? POLICY.retention.retainDays : POLICY.retention.pendingDays;
      if (ageDays > limit) { await audioStore.deleteBytes(m.caseId, m.key, m.status === 'TRANSCRIBED' ? 'RETENTION_ENDED' : 'EXPIRED_UNTRANSCRIBED'); if (m.status !== 'TRANSCRIBED') await audioStore.update(m.caseId, m.key, 'EXPIRED', (x) => { x.status = 'EXPIRED'; }); touched.push(m.key); }
    }
    return touched;
  }

  async function readCapped(req, max) {
    const len = Number(req.headers['content-length']); if (Number.isFinite(len) && len > max) throw new StoreError('AUDIO_TOO_BIG', `an audio is limited to ${max} bytes`);
    const chunks = []; let n = 0;
    for await (const c of req) { n += c.length; if (n > max) throw new StoreError('AUDIO_TOO_BIG', `an audio is limited to ${max} bytes`); chunks.push(c); }
    return Buffer.concat(chunks);
  }
  const status = () => ({ enabled: true, providerConfigured: !!transcriber, provider: transcriber ? transcriber.id : null, policy: POLICY });

  async function handle(req, res, url, actor, { json }) {
    const p = url.pathname; const m = req.method;
    if (p === '/api/audio/status' && m === 'GET') { json(res, 200, status()); return true; }
    const r = ROUTE.exec(p); if (!r) return false;
    const [, caseId, key, action] = r;
    try {
      if (m !== 'GET' && !WRITERS.has(actor?.role)) { json(res, 403, { error: 'FORBIDDEN_ROLE', message: 'your role cannot send or transcribe supplier audio' }); return true; }
      if (!key) {
        if (m !== 'GET') { json(res, 405, { error: 'METHOD_NOT_ALLOWED' }); return true; }
        json(res, 200, { caseId, ...status(), audios: (await audioStore.list(caseId)).map(summary) }); return true;
      }
      if (action) {
        if (m !== 'POST') { json(res, 405, { error: 'METHOD_NOT_ALLOWED' }); return true; }
        const meta = await audioStore.get(caseId, key); if (!meta) { json(res, 404, { error: 'NOT_FOUND' }); return true; }
        if (!transcriber) { json(res, 503, { error: 'AUDIO_PROVIDER_NOT_CONFIGURED', message: 'no transcription provider key is configured on this server: nothing was sent anywhere' }); return true; }
        if (meta.audio !== 'PRESENT') { json(res, 410, { error: 'AUDIO_GONE', message: 'the audio was deleted by the retention policy: send it again' }); return true; }
        track(process(caseId, key)); json(res, 202, { key, status: 'QUEUED' }); return true;
      }
      if (m === 'GET') { const meta = await audioStore.get(caseId, key); if (!meta) json(res, 404, { error: 'NOT_FOUND' }); else json(res, 200, publicMeta(meta)); return true; }
      if (m !== 'PUT') { json(res, 405, { error: 'METHOD_NOT_ALLOWED' }); return true; }
      // ---- PUT: consent first, then case, then size/format, then store
      if (String(req.headers['x-nordla-consent'] ?? '') !== POLICY.consentVersion) { json(res, 428, { error: 'CONSENT_REQUIRED', consentVersion: POLICY.consentVersion, consentText: POLICY.consentText, note: 'nothing was stored and nothing was sent anywhere' }); return true; }
      if (!(await store.get(caseId))) { json(res, 409, { error: 'CASE_NOT_ON_SERVER', note: 'send the case first: an audio is stored only under a case the server holds' }); return true; }
      const bytes = await readCapped(req, POLICY.maxBytes);
      if (!bytes.length) { json(res, 400, { error: 'AUDIO_EMPTY' }); return true; }
      const sniffed = sniffAudio(bytes); if (!sniffed) { json(res, 415, { error: 'AUDIO_FORMAT', formats: POLICY.formats }); return true; }
      const declared = String(req.headers['content-type'] ?? '').split(';')[0].trim().toLowerCase(); const dm = ALIASES[declared] ?? declared;
      if (dm !== 'application/octet-stream' && dm !== sniffed) { json(res, 415, { error: 'AUDIO_FORMAT_MISMATCH', declared, detected: sniffed }); return true; }
      if (sniffed === 'audio/wav') { const sec = wavSeconds(bytes); if (sec !== null && sec > POLICY.maxSeconds) { json(res, 413, { error: 'AUDIO_TOO_LONG', maxSeconds: POLICY.maxSeconds }); return true; } }
      const consent = { version: POLICY.consentVersion, by: actor?.userId ?? actor?.label ?? 'unknown', role: actor?.role ?? null, at: now().toISOString(), retainAudio: String(req.headers['x-nordla-retain-audio'] ?? '') === '1' };
      const put = await audioStore.put(caseId, key, { bytes, mime: sniffed, consent, languageHints: parseLangs(url.searchParams.get('lang')), terms: parseTerms(url.searchParams.get('terms')) });
      if (put.status === 'UNCHANGED' && put.meta.status === 'TRANSCRIBED') { json(res, 200, { key, status: 'TRANSCRIBED', unchanged: true, sha256: put.meta.sha256 }); return true; }
      if (!transcriber) { const meta = await audioStore.update(caseId, key, 'AWAITING_PROVIDER', (x) => { x.status = 'AWAITING_PROVIDER'; }); json(res, 202, { key, status: meta.status, sha256: meta.sha256, note: 'stored; it will be transcribed once a provider key is configured on the server' }); return true; }
      if (autoTranscribe) track(process(caseId, key));
      json(res, 202, { key, status: autoTranscribe ? 'QUEUED' : 'STORED', sha256: put.meta.sha256 }); return true;
    } catch (e) {
      if (e instanceof StoreError) { json(res, { AUDIO_TOO_BIG: 413, AUDIO_CONFLICT: 409, AUDIO_NOT_FOUND: 404 }[e.code] ?? 400, { error: e.code, ...(e.server ? { server: e.server, sent: e.sent } : {}) }); return true; }
      throw e;
    }
  }
  return { enabled: true, handle, process, sweep, idle: async () => { while (jobs.size) await Promise.allSettled([...jobs]); }, status };
}

/** Wiring from the environment. Disabled unless NORDLA_SUPPLIER_AUDIO=1. A provider is used only when SONIOX_API_KEY is set; without it audio is stored (if consented) and waits. */
export function createSupplierAudioFromEnv({ env, dir, store, log = () => {}, fetchImpl, now }) {
  if (env.NORDLA_SUPPLIER_AUDIO !== '1') return createSupplierAudio({ enabled: false });
  const transcriber = env.SONIOX_API_KEY ? createSonioxTranscriber({ apiKey: env.SONIOX_API_KEY, ...(env.SONIOX_API_BASE ? { apiBase: env.SONIOX_API_BASE } : {}), ...(fetchImpl ? { fetchImpl } : {}) }) : null;
  const mod = createSupplierAudio({ enabled: true, store, audioStore: createFileAudioStore(dir, now ? { now } : {}), transcriber, ...(now ? { now } : {}), log });
  log(`Supplier audio: ENABLED (consent ${POLICY.consentVersion}); transcription provider: ${transcriber ? `Soniox via ${env.SONIOX_API_BASE || 'https://api.soniox.com'}` : 'NOT CONFIGURED (audio waits, nothing leaves the server)'}.`);
  mod.sweep().catch(() => {}); const t = setInterval(() => mod.sweep().catch(() => {}), 6 * 3600_000); t.unref?.();
  return mod;
}
