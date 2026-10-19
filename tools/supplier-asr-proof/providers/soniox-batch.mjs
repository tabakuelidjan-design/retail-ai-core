// Soniox async (batch) adapter, written from the official docs (https://soniox.com/docs/stt/async/async-transcription, read 2026-10-19). NEVER EXECUTED against the real service.
// Checked against the official API reference on 2026-10-19: POST /v1/files (multipart field "file", 201 {id,...}); POST /v1/transcriptions {model,file_id,language_hints,context,...};
// GET /v1/transcriptions/{id} status in queued|processing|completed|error (+ error_type/error_message); GET .../transcript {id,text,tokens[{text,start_ms,end_ms,confidence}]};
// DELETE for both. Audio formats (async): aac aiff amr asf flac mp3 ogg wav webm m4a mp4, auto-detected, 60 min max per file (search summary of the docs).
// STILL UNVERIFIED (needs one real run): the optional token fields "language"/"speaker" (not shown in the reference excerpt), real latency, behaviour on mixed zh/en audio.
// Flow: POST /v1/files -> POST /v1/transcriptions -> poll GET /v1/transcriptions/{id} -> GET .../transcript -> DELETE both (unless keepRemote).
import { readFileSync } from 'node:fs';
import { basename } from 'node:path';

/** EU: https://api.eu.soniox.com (region access must be approved in the Soniox console). Default: the US endpoint. */
export const apiBase = (env) => (env.SONIOX_API_BASE || 'https://api.soniox.com').replace(/\/$/, '');
/** PURE: the transcription request body (the key is never part of it). */
export function buildCreateBody({ fileId, languageHints = ['zh', 'en'], terms = [], text = '' }) {
  return {
    model: 'stt-async-v5', file_id: fileId, language_hints: languageHints, enable_language_identification: true,
    ...((terms.length || text) ? { context: { ...(text ? { text } : {}), ...(terms.length ? { terms } : {}) } } : {}),
  };
}
export const toTokens = (apiTokens) => apiTokens
  .filter((t) => t.text !== undefined && t.text !== '<end>')
  .map((t) => ({ text: t.text, startSec: (t.start_ms ?? 0) / 1000, endSec: (t.end_ms ?? t.start_ms ?? 0) / 1000, confidence: t.confidence, language: t.language }));

export default {
  id: 'soniox-batch', simulated: false,
  async transcribe({ audioPath, env, languageHints, terms, text, keepRemote = false, pollMs = 2000, timeoutMs = 600000, fetchImpl = fetch }) {
    const key = env.SONIOX_API_KEY;
    if (!key) throw Object.assign(new Error('SONIOX_API_KEY missing'), { code: 'NO_KEY' });
    const base = apiBase(env); const H = { Authorization: `Bearer ${key}` };
    const j = async (r) => { if (!r.ok) { const b = await r.json?.().catch(() => null); throw new Error(`Soniox HTTP ${r.status}${b?.error_type ? ` ${b.error_type}` : ''}`); } return r.status === 204 ? null : r.json(); };
    const fd = new FormData(); fd.append('file', new Blob([readFileSync(audioPath)]), basename(audioPath));
    const file = await j(await fetchImpl(`${base}/v1/files`, { method: 'POST', headers: H, body: fd }));
    const tr = await j(await fetchImpl(`${base}/v1/transcriptions`, { method: 'POST', headers: { ...H, 'Content-Type': 'application/json' }, body: JSON.stringify(buildCreateBody({ fileId: file.id, languageHints, terms, text })) }));
    const t0 = Date.now();
    try {
      for (;;) {
        const st = await j(await fetchImpl(`${base}/v1/transcriptions/${tr.id}`, { headers: H }));
        if (st.status === 'completed') break;
        if (st.status === 'error') throw new Error(`Soniox transcription error: ${st.error_type ?? ''} ${st.error_message ?? 'unknown'}`.trim());
        if (Date.now() - t0 > timeoutMs) throw new Error('Soniox timeout');
        await new Promise((r) => setTimeout(r, pollMs));
      }
      const out = await j(await fetchImpl(`${base}/v1/transcriptions/${tr.id}/transcript`, { headers: H }));
      return { provider: 'soniox', model: 'stt-async-v5', tokens: toTokens(out.tokens ?? []), simulated: false };
    } finally {
      if (!keepRemote) {
        await fetchImpl(`${base}/v1/transcriptions/${tr.id}`, { method: 'DELETE', headers: H }).catch(() => {});
        await fetchImpl(`${base}/v1/files/${file.id}`, { method: 'DELETE', headers: H }).catch(() => {});
      }
    }
  },
};
