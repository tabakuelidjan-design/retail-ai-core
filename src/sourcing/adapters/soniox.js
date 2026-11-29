// Soniox ASYNC (batch) transcription adapter, SERVER side. Written from the official API reference (read 2026-10-19): POST /v1/files (multipart field "file") -> POST /v1/transcriptions ->
// poll GET /v1/transcriptions/{id} (queued | processing | completed | error) -> GET .../transcript {tokens:[{text,start_ms,end_ms,confidence}]} -> DELETE both.
// NEVER EXECUTED against the real service yet; unverified: the optional token fields "language"/"speaker", real latency, behaviour on mixed zh/en audio.
// The key is read by the caller and passed in; it is never logged, never part of an error message, never part of a request body. EU data residency: apiBase "https://api.eu.soniox.com"
// (region access must be approved in the Soniox console).

export class TranscriptionError extends Error { constructor(code, message) { super(message ?? code); this.code = code; } }

/** PURE: the transcription request body. */
export function buildCreateBody({ fileId, languageHints = ['zh', 'en'], terms = [], text = '' }) {
  return {
    model: 'stt-async-v5', file_id: fileId, language_hints: languageHints, enable_language_identification: true,
    ...((terms.length || text) ? { context: { ...(text ? { text } : {}), ...(terms.length ? { terms } : {}) } } : {}),
  };
}
export const toTokens = (apiTokens) => (apiTokens ?? [])
  .filter((t) => t.text !== undefined && t.text !== '<end>')
  .map((t) => ({ text: t.text, startSec: (t.start_ms ?? 0) / 1000, endSec: (t.end_ms ?? t.start_ms ?? 0) / 1000, confidence: t.confidence, language: t.language }));

/** The key and the audio may only be sent to Soniox's own API hosts, over HTTPS: a mistyped or hostile SONIOX_API_BASE must never receive them. */
export const ALLOWED_HOSTS = Object.freeze(['api.soniox.com', 'api.eu.soniox.com', 'api.jp.soniox.com', 'api.in.soniox.com']);
export function assertAllowedBase(apiBase) {
  let u; try { u = new URL(String(apiBase)); } catch { throw new TranscriptionError('PROVIDER_BASE_NOT_ALLOWED', 'the Soniox API address is not a valid URL'); }
  if (u.protocol !== 'https:' || !ALLOWED_HOSTS.includes(u.hostname) || u.port || u.username || u.password || (u.pathname !== '/' && u.pathname !== '')) throw new TranscriptionError('PROVIDER_BASE_NOT_ALLOWED', `the Soniox API address must be https://<one of ${ALLOWED_HOSTS.join(', ')}>`);
  return u.origin;
}
const codeOf = (status) => (status === 401 || status === 403 ? 'PROVIDER_AUTH' : status === 429 ? 'PROVIDER_LIMIT' : status >= 500 ? 'PROVIDER_UNAVAILABLE' : 'PROVIDER_REJECTED');

/** @returns {{ id:string, model:string, transcribe: (a:{bytes:Buffer, filename?:string, languageHints?:string[], terms?:string[], text?:string, keepRemote?:boolean}) => Promise<{provider:string, model:string, tokens:object[]}> }} */
export function createSonioxTranscriber({ apiKey, apiBase = 'https://api.soniox.com', fetchImpl = fetch, pollMs = 2000, timeoutMs = 600_000, sleep = (ms) => new Promise((r) => setTimeout(r, ms)) } = {}) {
  if (!apiKey) throw new TranscriptionError('PROVIDER_NOT_CONFIGURED', 'no Soniox key configured');
  const base = assertAllowedBase(apiBase); const H = { Authorization: `Bearer ${apiKey}` };
  async function j(r) {
    if (!r.ok) { let t = null; try { t = (await r.json())?.error_type ?? null; } catch { /* no body */ } throw new TranscriptionError(codeOf(r.status), `Soniox HTTP ${r.status}${t ? ` ${t}` : ''}`); }
    return r.status === 204 ? null : r.json();
  }
  return {
    id: 'soniox', model: 'stt-async-v5',
    async transcribe({ bytes, filename = 'audio', languageHints, terms, text, keepRemote = false, shouldStop = () => false }) {
      let file = null; let tr = null;
      try {
        const fd = new FormData(); fd.append('file', new Blob([bytes]), filename);
        file = await j(await fetchImpl(`${base}/v1/files`, { method: 'POST', headers: H, body: fd }));
        tr = await j(await fetchImpl(`${base}/v1/transcriptions`, { method: 'POST', headers: { ...H, 'Content-Type': 'application/json' }, body: JSON.stringify(buildCreateBody({ fileId: file.id, languageHints, terms, text })) }));
        const t0 = Date.now();
        for (;;) {
          const st = await j(await fetchImpl(`${base}/v1/transcriptions/${tr.id}`, { headers: H }));
          if (st.status === 'completed') break;
          if (shouldStop()) throw new TranscriptionError('ABORTED', 'stopped by the operator');
          if (st.status === 'error') throw new TranscriptionError('PROVIDER_JOB_FAILED', `Soniox transcription error: ${st.error_type ?? ''} ${st.error_message ?? ''}`.trim());
          if (Date.now() - t0 > timeoutMs) throw new TranscriptionError('PROVIDER_TIMEOUT', 'Soniox transcription timed out');
          await sleep(pollMs);
        }
        const out = await j(await fetchImpl(`${base}/v1/transcriptions/${tr.id}/transcript`, { headers: H }));
        return { provider: 'soniox', model: 'stt-async-v5', tokens: toTokens(out.tokens), remoteCleanup: keepRemote ? 'KEPT' : 'DELETE_REQUESTED' };
      } catch (e) {
        if (e instanceof TranscriptionError) throw e;
        throw new TranscriptionError('PROVIDER_NETWORK', 'could not reach Soniox'); // never forward the raw error: it could carry request details
      } finally {
        if (!keepRemote) { // remote audio and transcript are deleted whatever happened (best effort)
          if (tr) await fetchImpl(`${base}/v1/transcriptions/${tr.id}`, { method: 'DELETE', headers: H }).catch(() => {});
          if (file) await fetchImpl(`${base}/v1/files/${file.id}`, { method: 'DELETE', headers: H }).catch(() => {});
        }
      }
    },
  };
}
