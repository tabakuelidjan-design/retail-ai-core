// CONTROLLED SEND of a locally kept recording to the Nordla server, and the collection of the proposals it returns. The phone only ever talks to Nordla (never to the transcription provider).
// A recording leaves the phone ONLY when: the owner taps "Envoyer", the consent proof captured before recording is attached, the server says it is ready (`accepting`), the phone is online and
// signed in. Every other outcome keeps the recording on the phone with a reason in plain French; nothing is deleted on a failure.
import { CONSENT_VERSION, CONSENT_PARTICIPANTS, CONSENT_TRANSMISSION } from '../core/supplier-audio-consent.js';

export const REASONS = Object.freeze({
  OFFLINE: "Pas de connexion : l'enregistrement reste sur le téléphone.",
  NOT_SIGNED_IN: 'Connectez-vous à Nordla pour envoyer.',
  SERVER_DISABLED: "La transcription n'est pas activée sur le serveur Nordla : l'enregistrement reste sur le téléphone.",
  SERVICE_UNAVAILABLE: "Le service de transcription n'est pas disponible pour le moment : l'enregistrement reste sur le téléphone, réessayez plus tard.",
  NO_CONSENT: "Le consentement n'est pas enregistré avec cet enregistrement : il ne peut pas être envoyé.",
  CONSENT_OUTDATED: "Le texte de consentement a changé depuis l'enregistrement : il ne peut pas être envoyé tel quel.",
  CASE_NOT_ON_SERVER: "Le dossier n'est pas encore sur le serveur : synchronisez d'abord.",
  DAMAGED: "L'enregistrement local est abîmé : il ne peut pas être envoyé.",
  REFUSED: "Le serveur a refusé ce fichier.",
  FORBIDDEN: "Votre rôle ne permet pas d'envoyer des enregistrements.",
  BUSY: 'Envoi déjà en cours.',
});
export const STATUS_FR = Object.freeze({ RECORDING: 'Enregistrement en cours', LOCAL: 'Sur le téléphone, pas envoyé', SENDING: 'Envoi en cours…', SENT: 'Envoyé, transcription en cours', DONE: 'Transcrit', FAILED: 'Transcription échouée (réessayable)', BLOCKED: 'Envoi impossible pour le moment' });

/** Why this recording cannot be sent right now ([] = it can). Pure. */
export function sendBlockers({ item, status, online, authed, role = null, busy = false }) {
  const out = [];
  if (busy) out.push('BUSY');
  if (!item?.consent?.recordingTextSha256 || item.consent.participants !== CONSENT_PARTICIPANTS || item.consent.transmission !== CONSENT_TRANSMISSION) out.push('NO_CONSENT');
  else if (item.consent.version !== CONSENT_VERSION) out.push('CONSENT_OUTDATED');
  if (!online) out.push('OFFLINE');
  else if (!authed) out.push('NOT_SIGNED_IN');
  else if (role && !['OWNER', 'ADMIN', 'COLLABORATOR'].includes(role)) out.push('FORBIDDEN');
  else if (status) { if (!status.enabled) out.push('SERVER_DISABLED'); else if (!status.accepting) out.push('SERVICE_UNAVAILABLE'); }
  return out;
}

/** The headers that carry the proof of the confirmation (the server checks every one against its current wording). */
export function consentHeaders(consent) {
  const h = { 'x-nordla-consent': consent.version, 'x-nordla-consent-text-sha256': consent.recordingTextSha256, 'x-nordla-consent-participants': consent.participants, 'x-nordla-consent-transmission': consent.transmission, 'x-nordla-consent-at': new Date(consent.confirmedAt).toISOString() };
  if (consent.retainAudio) { h['x-nordla-retain-audio'] = '1'; h['x-nordla-retain-text-sha256'] = consent.retainTextSha256; }
  return h;
}

export function createAudioSync({ vault, fetchImpl = globalThis.fetch.bind(globalThis), authHeaders = () => ({}), syncCase = async () => true, now = () => Date.now() } = {}) {
  const call = async (path, opts = {}) => {
    const r = await fetchImpl(path, { credentials: 'same-origin', ...opts, headers: { ...authHeaders(), ...(opts.headers ?? {}) } });
    const ct = r.headers?.get?.('content-type') ?? ''; const body = ct.includes('json') ? await r.json().catch(() => ({})) : null; return { status: r.status, ok: r.ok, body, res: r };
  };
  const sending = new Set();
  const server = (item) => `/api/cases/${encodeURIComponent(item.caseId)}/audio/${encodeURIComponent(item.serverKey)}`;
  const keyOf = (item) => item.serverKey ?? `a${item.id.replace(/[^A-Za-z0-9_-]/g, '').slice(0, 60)}`;

  /** Server readiness. Never throws: a network failure is "offline". */
  async function readiness() { try { const r = await call('/api/audio/status'); if (r.status === 404) return { enabled: false }; return r.ok ? r.body : { enabled: false, unreachable: true, httpStatus: r.status }; } catch { return { unreachable: true, offline: true }; } }

  /** Sends one recording. @returns { ok, state, reasons[], detail? } and updates the vault row; the local audio is KEPT on every failure. */
  async function send(itemId, { online = true, authed = true, role = null } = {}) {
    const item = await vault.get(itemId); if (!item) return { ok: false, state: 'MISSING', reasons: [] };
    if (sending.has(itemId)) return { ok: false, state: 'BUSY', reasons: ['BUSY'] };
    sending.add(itemId); // taken BEFORE the first await: a second tap while the first is still checking the server is refused
    try {
      const status = online ? await readiness() : null;
      const reasons = sendBlockers({ item, status: status?.unreachable ? null : status, online: online && !status?.offline, authed, role });
      if (status?.offline) reasons.unshift('OFFLINE');
      if (reasons.length) { await vault.patch(itemId, { status: 'LOCAL', blocked: reasons[0], blockedAt: now() }); return { ok: false, state: 'BLOCKED', reasons }; }
      await vault.patch(itemId, { status: 'SENDING', blocked: null });
      let bytes; try { bytes = await vault.readAudio(itemId); } catch (e) { await vault.patch(itemId, { status: 'LOCAL', blocked: 'DAMAGED' }); return { ok: false, state: 'BLOCKED', reasons: ['DAMAGED'], detail: e.message }; }
      await syncCase(item.caseId); // the server stores an audio only under a case it holds
      const serverKey = keyOf(item); const q = `?lang=${encodeURIComponent((item.langs ?? ['zh', 'en']).join(','))}${item.terms?.length ? `&terms=${encodeURIComponent(item.terms.join(','))}` : ''}`;
      let r; try { r = await call(`/api/cases/${encodeURIComponent(item.caseId)}/audio/${encodeURIComponent(serverKey)}${q}`, { method: 'PUT', body: bytes, headers: { 'content-type': item.mime ?? 'audio/webm', ...consentHeaders(item.consent) } }); }
      catch { await vault.patch(itemId, { status: 'LOCAL', blocked: 'OFFLINE' }); return { ok: false, state: 'BLOCKED', reasons: ['OFFLINE'] }; } // connection lost mid-send: kept, to be sent again
      if (r.status === 202 || r.status === 200) { await vault.patch(itemId, { status: r.body?.status === 'TRANSCRIBED' ? 'SENT' : 'SENT', serverKey, sentAt: now(), blocked: null, expiry: r.body?.expiry ?? null }); return { ok: true, state: 'SENT', serverKey }; }
      const reason = r.status === 428 ? 'CONSENT_OUTDATED' : r.status === 503 ? 'SERVICE_UNAVAILABLE' : r.status === 409 ? 'CASE_NOT_ON_SERVER' : r.status === 403 ? 'FORBIDDEN' : r.status === 401 ? 'NOT_SIGNED_IN' : 'REFUSED';
      await vault.patch(itemId, { status: 'LOCAL', blocked: reason, serverError: r.body?.error ?? r.status }); return { ok: false, state: 'BLOCKED', reasons: [reason], detail: r.body?.error };
    } finally { sending.delete(itemId); }
  }

  /** One look at the server record of a sent recording. @returns { state: 'PENDING'|'TRANSCRIBED'|'FAILED'|'GONE'|'UNREACHABLE', record? } */
  async function check(itemId) {
    const item = await vault.get(itemId); if (!item?.serverKey) return { state: 'GONE' };
    let r; try { r = await call(server({ ...item })); } catch { return { state: 'UNREACHABLE' }; }
    if (r.status === 404) return { state: 'GONE' };
    if (!r.ok) return { state: 'UNREACHABLE', httpStatus: r.status };
    const rec = r.body;
    if (rec.status === 'TRANSCRIBED' && rec.import?.segments) return { state: 'TRANSCRIBED', record: rec };
    if (rec.status === 'TRANSCRIBED') return { state: 'GONE', record: rec };
    if (['FAILED', 'EXPIRED', 'ERASED', 'DELETED'].includes(rec.status)) return { state: 'FAILED', record: rec };
    return { state: 'PENDING', record: rec };
  }
  async function retry(itemId) { const item = await vault.get(itemId); if (!item?.serverKey) return { ok: false }; const r = await call(`${server(item)}/transcribe`, { method: 'POST' }); return { ok: r.status === 202, status: r.status, error: r.body?.error }; }
  /** Server-side actions on a kept audio. */
  async function replayUrl(itemId) { const item = await vault.get(itemId); const r = await call(`${server(item)}/audio`); if (!r.ok) return { ok: false, status: r.status }; return { ok: true, blob: await r.res.blob() }; }
  async function erase(itemId, scope) { const item = await vault.get(itemId); const r = await call(`${server(item)}?scope=${scope}`, { method: 'DELETE' }); return { ok: r.ok, status: r.status, body: r.body }; }
  return { send, check, retry, readiness, replayUrl, erase, keyOf };
}
