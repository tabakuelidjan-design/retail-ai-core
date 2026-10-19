// SUPPLIER AUDIO (server module, DISABLED BY DEFAULT): a phone sends a recorded supplier conversation for a case; the server checks who, which case, which format and how big, requires the explicit
// consent of the recorded person, transcribes it through a provider (Soniox, only when a key is configured), reads the transcript with Nordla's EXISTING fact extractor and keeps, per case:
// the timestamped segments and the PROPOSED facts (each with its source segment, always "A_CONFIRMER"). It NEVER writes to the case itself (the phone applies the proposals and the owner decides:
// existing confirmed facts are never overwritten; each proposal is only marked SAME / DIFFERS_FROM_CONFIRMED / NEW against the case).
//
//   GET  /api/audio/status                          { enabled, providerConfigured, policy }
//   GET  /api/cases/:id/audio                       the records of the case (no audio bytes)
//   GET  /api/cases/:id/audio/:key                  one record, with its transcript and proposals once transcribed
//   PUT  /api/cases/:id/audio/:key[?lang=zh,en&terms=RB-980HB,ZF-024]   raw audio body. REFUSED (503, nothing read, nothing stored) while no provider key is configured: the phone keeps the recording locally.
//        Consent headers (all required): X-Nordla-Consent: <version>, X-Nordla-Consent-Text-Sha256: <hash of the wording shown>, X-Nordla-Consent-Participants: all-informed-and-agreed,
//        X-Nordla-Consent-Transmission: soniox. Optional, SEPARATE: X-Nordla-Retain-Audio: 1 + X-Nordla-Retain-Text-Sha256: <hash of the retention wording shown>.
//   POST /api/cases/:id/audio/:key/transcribe       (re)run the transcription after a failure
//   GET  /api/cases/:id/audio/:key/audio            replay of an audio still held (writers only; 410 once deleted)
//   DELETE /api/cases/:id/audio/:key?scope=audio|transcript|everything   the owner's deletion (or a person's erasure request): audio bytes / transcript content / both + search hints. A minimal record stays as proof.
// No route returns the raw audio of a case to a reader role, and none removes the consent proof before its retention ends.
import { createHash } from 'node:crypto';
import { StoreError } from '../store/file-store.js';
import { createFileAudioStore, EXT } from '../store/audio-store.js';
import { createSonioxTranscriber, TranscriptionError } from '../adapters/soniox.js';
import { tokensToSegments, analyse, compareWithCase } from '../core/supplier-audio.js';

const RECORDING_TEXT = "Information : cette conversation va être enregistrée ; son audio sera envoyé à Soniox, un service tiers de transcription, pour être transcrit en texte. La transcription et les données commerciales qui en sont extraites (prix, quantités, délais, références) seront rangées dans le dossier fournisseur. Je confirme que toutes les personnes qui parlent dans cet enregistrement ont été informées de cet enregistrement et de cet envoi à Soniox, et qu'elles les ont acceptés. L'audio est supprimé du serveur après la transcription ; la transcription complète est gardée au plus 30 jours ; chaque personne peut demander la suppression à tout moment.";
const RETAIN_TEXT = "Facultatif, séparé : je demande aussi que l'audio soit conservé sur le serveur au plus 30 jours pour pouvoir le réécouter, et je confirme que toutes les personnes enregistrées y consentent. Il peut être supprimé à tout moment.";
const sha = (t) => createHash('sha256').update(t).digest('hex');
/** The policy submitted for the owner's validation (v2, after the owner's corrections). Constants, not configuration: changing one is a reviewed code change. */
export const POLICY = Object.freeze({
  consentVersion: 'supplier-informed-v2',
  consent: Object.freeze({ recordingText: RECORDING_TEXT, recordingTextSha256: sha(RECORDING_TEXT), retainText: RETAIN_TEXT, retainTextSha256: sha(RETAIN_TEXT), participants: 'all-informed-and-agreed', transmission: 'soniox' }),
  maxBytes: 20 * 1024 * 1024, maxSeconds: 30 * 60, // maxSeconds is enforced on WAV only (other containers: bytes cap)
  formats: Object.keys(EXT),
  // nothing is kept indefinitely: every period below ends in a deletion (the record itself after recordDays)
  retention: Object.freeze({ pendingDays: 7, warnDays: 2, retainDays: 30, transcriptDays: 30, recordDays: 365, afterTranscription: 'AUDIO_DELETED_UNLESS_RETENTION_CONSENTED', replay: 'WRITERS_WHILE_AUDIO_HELD', deletion: 'DELETE route (audio | transcript | everything), minimal proof record kept until recordDays' }),
  provider: Object.freeze({ name: 'Soniox', region: 'apiBase decides (default US; EU after region approval)', training: 'provider documents: customer content is not used to train', remoteDeletion: 'transcription and file DELETE requested after every run' }),
});
const WRITERS = new Set(['OWNER', 'ADMIN', 'COLLABORATOR']);
const ROUTE = /^\/api\/cases\/([A-Za-z0-9_-]{1,80})\/audio(?:\/([A-Za-z0-9_-]{1,80})(\/transcribe|\/audio)?)?$/;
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
const DAY = 86_400_000;
const publicMeta = (m) => { const { file, ...rest } = m; return rest; };

export function createSupplierAudio({ enabled = false, store, audioStore, transcriber = null, autoTranscribe = true, now = () => new Date(), log = () => {} } = {}) {
  if (!enabled) return { enabled: false, handle: async () => false, process: async () => null, sweep: async () => [], idle: async () => {} };
  const running = new Set(); const jobs = new Set(); const R = POLICY.retention;
  const track = (p) => { jobs.add(p); p.finally(() => jobs.delete(p)).catch(() => {}); return p; };
  const iso = (ms) => new Date(ms).toISOString();

  /** When each part ends (ISO) and whether the audio is about to be deleted. Nothing here is "forever": the record itself ends after recordDays. */
  function expiry(m) {
    const stored = Date.parse(m.storedAt); const t = now().getTime();
    const audioAt = m.audio === 'PRESENT' ? stored + (m.consent?.retainAudio && m.status === 'TRANSCRIBED' ? R.retainDays : R.pendingDays) * DAY : null;
    const transcriptAt = m.import?.at && !m.import.purgedAt ? Date.parse(m.import.at) + R.transcriptDays * DAY : null;
    const warn = audioAt !== null && audioAt - t <= R.warnDays * DAY ? { what: 'AUDIO_WILL_BE_DELETED', at: iso(audioAt), daysLeft: Math.max(0, Math.ceil((audioAt - t) / DAY)) } : null;
    return { audio: audioAt === null ? null : iso(audioAt), transcript: transcriptAt === null ? null : iso(transcriptAt), record: iso(stored + R.recordDays * DAY), warning: warn };
  }
  const summary = (m) => ({ key: m.key, status: m.status, mime: m.mime, size: m.size, sha256: m.sha256, storedAt: m.storedAt, audio: m.audio, consent: { version: m.consent?.version, retainAudio: !!m.consent?.retainAudio }, error: m.error, transcribed: !!m.import && !m.import.purgedAt, factCount: m.import?.analysis?.facts?.length ?? 0, expiry: expiry(m) });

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

  const purgeTranscript = (m, reason) => { m.import = { purgedAt: now().toISOString(), reason, provider: m.import?.provider ?? null, model: m.import?.model ?? null }; };

  /** Applies the retention periods. @returns the keys touched. Nothing is kept indefinitely: audio, transcript content and finally the record each end. */
  async function sweep() {
    const t = now().getTime(); const touched = [];
    for (const m of await audioStore.listAll()) {
      const e = expiry(m); let did = false;
      if (e.audio && Date.parse(e.audio) <= t) { await audioStore.deleteBytes(m.caseId, m.key, m.status === 'TRANSCRIBED' ? 'RETENTION_ENDED' : 'EXPIRED_UNTRANSCRIBED'); if (m.status !== 'TRANSCRIBED') await audioStore.update(m.caseId, m.key, 'EXPIRED', (x) => { x.status = 'EXPIRED'; }); did = true; }
      if (e.transcript && Date.parse(e.transcript) <= t) { await audioStore.update(m.caseId, m.key, 'TRANSCRIPT_PURGED', (x) => purgeTranscript(x, 'TRANSCRIPT_RETENTION_ENDED')); did = true; }
      if (Date.parse(e.record) <= t) { await audioStore.removeRecord(m.caseId, m.key); did = true; }
      if (did) touched.push(m.key);
    }
    return touched;
  }

  async function readCapped(req, max) {
    const len = Number(req.headers['content-length']); if (Number.isFinite(len) && len > max) throw new StoreError('AUDIO_TOO_BIG', `an audio is limited to ${max} bytes`);
    const chunks = []; let n = 0;
    for await (const c of req) { n += c.length; if (n > max) throw new StoreError('AUDIO_TOO_BIG', `an audio is limited to ${max} bytes`); chunks.push(c); }
    return Buffer.concat(chunks);
  }
  const status = () => ({ enabled: true, providerConfigured: !!transcriber, provider: transcriber ? transcriber.id : null, accepting: !!transcriber, policy: POLICY });
  const h = (req, n) => String(req.headers[n] ?? '');

  /** The consent the phone must prove it showed: every header must match the CURRENT wording. @returns { consent } or { refusal } */
  function checkConsent(req, actor) {
    const C = POLICY.consent; const bad = [];
    if (h(req, 'x-nordla-consent') !== POLICY.consentVersion) bad.push('version');
    if (h(req, 'x-nordla-consent-text-sha256') !== C.recordingTextSha256) bad.push('recording wording');
    if (h(req, 'x-nordla-consent-participants') !== C.participants) bad.push('all participants informed and agreed');
    if (h(req, 'x-nordla-consent-transmission') !== C.transmission) bad.push('transmission to the transcription provider');
    const retain = h(req, 'x-nordla-retain-audio') === '1';
    if (retain && h(req, 'x-nordla-retain-text-sha256') !== C.retainTextSha256) bad.push('retention wording');
    if (bad.length) return { refusal: { error: 'CONSENT_REQUIRED', missing: bad, consentVersion: POLICY.consentVersion, recordingText: C.recordingText, recordingTextSha256: C.recordingTextSha256, retainText: C.retainText, retainTextSha256: C.retainTextSha256, note: 'nothing was stored and nothing was sent anywhere' } };
    const clientAt = Date.parse(h(req, 'x-nordla-consent-at'));
    return { consent: { version: POLICY.consentVersion, recordingTextSha256: C.recordingTextSha256, participants: C.participants, transmission: C.transmission, retainAudio: retain, retainTextSha256: retain ? C.retainTextSha256 : null, by: actor?.userId ?? actor?.label ?? 'unknown', role: actor?.role ?? null, at: now().toISOString(), clientAt: Number.isFinite(clientAt) ? iso(clientAt) : null } };
  }

  async function handle(req, res, url, actor, { json, secHeaders = {} }) {
    const p = url.pathname; const m = req.method;
    if (p === '/api/audio/status' && m === 'GET') { json(res, 200, status()); return true; }
    const r = ROUTE.exec(p); if (!r) return false;
    const [, caseId, key, action] = r;
    try {
      if (m !== 'GET' && !WRITERS.has(actor?.role)) { json(res, 403, { error: 'FORBIDDEN_ROLE', message: 'your role cannot send, transcribe or delete supplier audio' }); return true; }
      if (!key) {
        if (m !== 'GET') { json(res, 405, { error: 'METHOD_NOT_ALLOWED' }); return true; }
        json(res, 200, { caseId, ...status(), audios: (await audioStore.list(caseId)).map(summary) }); return true;
      }
      if (action === '/audio') { // replay: only while the audio is held, only for writer roles
        if (m !== 'GET') { json(res, 405, { error: 'METHOD_NOT_ALLOWED' }); return true; }
        if (!WRITERS.has(actor?.role)) { json(res, 403, { error: 'FORBIDDEN_ROLE', message: 'your role cannot listen to supplier audio' }); return true; }
        const meta = await audioStore.get(caseId, key); if (!meta) { json(res, 404, { error: 'NOT_FOUND' }); return true; }
        const bytes = meta.audio === 'PRESENT' ? await audioStore.readBytes(caseId, key) : null;
        if (!bytes) { json(res, 410, { error: 'AUDIO_GONE', message: 'the audio is no longer held (retention policy or deletion)' }); return true; }
        res.writeHead(200, { 'content-type': meta.mime, 'content-length': bytes.length, 'cache-control': 'no-store', 'x-content-type-options': 'nosniff', 'content-disposition': 'inline', ...secHeaders }); res.end(bytes); return true;
      }
      if (action === '/transcribe') {
        if (m !== 'POST') { json(res, 405, { error: 'METHOD_NOT_ALLOWED' }); return true; }
        const meta = await audioStore.get(caseId, key); if (!meta) { json(res, 404, { error: 'NOT_FOUND' }); return true; }
        if (!transcriber) { json(res, 503, { error: 'AUDIO_PROVIDER_NOT_CONFIGURED', message: 'no transcription provider key is configured on this server: nothing was sent anywhere' }); return true; }
        if (meta.audio !== 'PRESENT') { json(res, 410, { error: 'AUDIO_GONE', message: 'the audio is no longer held: send it again' }); return true; }
        track(process(caseId, key)); json(res, 202, { key, status: 'QUEUED' }); return true;
      }
      if (m === 'GET') { const meta = await audioStore.get(caseId, key); if (!meta) json(res, 404, { error: 'NOT_FOUND' }); else json(res, 200, { ...publicMeta(meta), expiry: expiry(meta) }); return true; }
      if (m === 'DELETE') { // the owner's deletion, or a person's erasure request
        const scope = url.searchParams.get('scope') ?? 'audio'; if (!['audio', 'transcript', 'everything'].includes(scope)) { json(res, 400, { error: 'SCOPE_INVALID', scopes: ['audio', 'transcript', 'everything'] }); return true; }
        if (!(await audioStore.get(caseId, key))) { json(res, 404, { error: 'NOT_FOUND' }); return true; }
        const by = actor?.userId ?? actor?.label ?? 'unknown';
        if (scope !== 'transcript') await audioStore.deleteBytes(caseId, key, scope === 'everything' ? 'ERASURE_REQUEST' : 'DELETED_BY_USER');
        const meta = await audioStore.update(caseId, key, 'DELETE_REQUESTED', (x) => {
          if (scope !== 'audio' && x.import) purgeTranscript(x, scope === 'everything' ? 'ERASURE_REQUEST' : 'DELETED_BY_USER');
          if (scope === 'audio' && !x.import && x.status !== 'TRANSCRIBED') x.status = 'DELETED';
          if (scope === 'everything') { x.terms = null; x.languageHints = null; x.status = 'ERASED'; x.erased = { at: now().toISOString(), by, scope }; }
        }, { by, scope });
        json(res, 200, { key, scope, status: meta.status, audio: meta.audio, transcript: meta.import ? (meta.import.purgedAt ? 'PURGED' : 'HELD') : 'NONE' }); return true;
      }
      if (m !== 'PUT') { json(res, 405, { error: 'METHOD_NOT_ALLOWED' }); return true; }
      // ---- PUT. No provider key => refuse BEFORE reading the body: the phone keeps the recording locally and sends it when the service is available.
      if (!transcriber) { json(res, 503, { error: 'AUDIO_PROVIDER_NOT_CONFIGURED', accepting: false, message: 'this server is not ready to transcribe: nothing was read or stored. Keep the recording on the phone and send it when the service is available (GET /api/audio/status).' }); return true; }
      const c = checkConsent(req, actor); if (c.refusal) { json(res, 428, c.refusal); return true; }
      if (!(await store.get(caseId))) { json(res, 409, { error: 'CASE_NOT_ON_SERVER', note: 'send the case first: an audio is stored only under a case the server holds' }); return true; }
      const bytes = await readCapped(req, POLICY.maxBytes);
      if (!bytes.length) { json(res, 400, { error: 'AUDIO_EMPTY' }); return true; }
      const sniffed = sniffAudio(bytes); if (!sniffed) { json(res, 415, { error: 'AUDIO_FORMAT', formats: POLICY.formats }); return true; }
      const declared = h(req, 'content-type').split(';')[0].trim().toLowerCase(); const dm = ALIASES[declared] ?? declared;
      if (dm !== 'application/octet-stream' && dm !== sniffed) { json(res, 415, { error: 'AUDIO_FORMAT_MISMATCH', declared, detected: sniffed }); return true; }
      if (sniffed === 'audio/wav') { const sec = wavSeconds(bytes); if (sec !== null && sec > POLICY.maxSeconds) { json(res, 413, { error: 'AUDIO_TOO_LONG', maxSeconds: POLICY.maxSeconds }); return true; } }
      const put = await audioStore.put(caseId, key, { bytes, mime: sniffed, consent: c.consent, languageHints: parseLangs(url.searchParams.get('lang')), terms: parseTerms(url.searchParams.get('terms')) });
      if (put.status === 'UNCHANGED' && put.meta.status === 'TRANSCRIBED') { json(res, 200, { key, status: 'TRANSCRIBED', unchanged: true, sha256: put.meta.sha256 }); return true; }
      if (autoTranscribe) track(process(caseId, key));
      json(res, 202, { key, status: autoTranscribe ? 'QUEUED' : 'STORED', sha256: put.meta.sha256, expiry: expiry(put.meta) }); return true;
    } catch (e) {
      if (e instanceof StoreError) { json(res, { AUDIO_TOO_BIG: 413, AUDIO_CONFLICT: 409, AUDIO_NOT_FOUND: 404 }[e.code] ?? 400, { error: e.code, ...(e.server ? { server: e.server, sent: e.sent } : {}) }); return true; }
      throw e;
    }
  }
  return { enabled: true, handle, process, sweep, idle: async () => { while (jobs.size) await Promise.allSettled([...jobs]); }, status, expiry };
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
