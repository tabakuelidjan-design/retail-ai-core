// Microphone recorder for a supplier conversation. Each chunk goes to the encrypted local vault while recording (audio-vault.js), so nothing depends on the end of the recording.
// It checks the microphone for real (a live level meter and a "no sound" warning), names every failure (denied, none, busy, unplugged, storage), and never uploads anything.
// All browser objects are injected (tests drive it with fakes; the browser end-to-end test drives the real ones with a synthetic audio file as the fake microphone).
const MIME_CHOICES = ['audio/webm;codecs=opus', 'audio/webm', 'audio/mp4', 'audio/ogg;codecs=opus'];
export const MAX_SECONDS = 30 * 60; export const CHUNK_MS = 4000;
export const ERRORS = Object.freeze({
  NO_API: "Ce navigateur ne permet pas d'enregistrer (microphone indisponible).",
  INSECURE: "L'enregistrement exige une page sécurisée (HTTPS).",
  MIC_DENIED: "Le microphone est refusé. Autorisez-le pour ce site dans les réglages du navigateur, puis réessayez.",
  NO_MIC: "Aucun microphone n'a été trouvé sur cet appareil.",
  MIC_BUSY: "Le microphone est utilisé par une autre application. Fermez-la, puis réessayez.",
  MIC_ERROR: "Le microphone n'a pas pu démarrer.",
  NO_RECORDER: "Ce navigateur ne sait pas enregistrer l'audio.",
  STORAGE_FAILED: "Le stockage protégé du téléphone a échoué : l'enregistrement est arrêté, ce qui a été gardé reste récupérable.",
});
const errCode = (e) => { const n = e?.name; return n === 'NotAllowedError' || n === 'SecurityError' || n === 'PermissionDeniedError' ? 'MIC_DENIED' : n === 'NotFoundError' || n === 'OverconstrainedError' || n === 'DevicesNotFoundError' ? 'NO_MIC' : n === 'NotReadableError' || n === 'TrackStartError' || n === 'AbortError' ? 'MIC_BUSY' : 'MIC_ERROR'; };

export function createRecorder({ vault, nav = globalThis.navigator, MediaRecorderCtor = globalThis.MediaRecorder, AudioContextCtor = globalThis.AudioContext ?? globalThis.webkitAudioContext, secure = globalThis.isSecureContext, now = () => Date.now(), setTimer = setInterval, clearTimer = clearInterval, onUpdate = () => {}, maxSeconds = MAX_SECONDS, chunkMs = CHUNK_MS, noSignalAfterMs = 6000 } = {}) {
  const st = { state: 'idle', error: null, level: 0, micOk: false, noSignal: false, elapsedSec: 0, id: null, mime: null, interrupted: false };
  let stream = null; let rec = null; let ctx = null; let analyser = null; let timer = null; let t0 = 0; let seq = 0; let queue = Promise.resolve(); let storageFailed = false; let finishing = null; let buf = null;
  const emit = () => onUpdate({ ...st });
  const fail = (code) => { st.state = 'error'; st.error = code; emit(); return { ok: false, error: code, message: ERRORS[code] }; };

  function cleanup() {
    if (timer) clearTimer(timer); timer = null;
    try { stream?.getTracks().forEach((t) => { t.onended = null; t.stop(); }); } catch { /* already stopped */ }
    try { ctx?.close?.(); } catch { /* closed */ }
    stream = null; rec = null; ctx = null; analyser = null;
  }
  function tick() {
    st.elapsedSec = Math.floor((now() - t0) / 1000);
    if (analyser) { analyser.getByteTimeDomainData(buf); let s = 0; for (const v of buf) { const x = (v - 128) / 128; s += x * x; } st.level = Math.min(1, Math.sqrt(s / buf.length) * 4); if (st.level > 0.02) st.micOk = true; }
    st.noSignal = !st.micOk && now() - t0 > noSignalAfterMs;
    if (st.elapsedSec >= maxSeconds) void stop('MAX_DURATION');
    emit();
  }

  /** Starts recording. `meta` = { caseId, consent } (the consent proof was captured BEFORE this call). */
  async function start(meta) {
    if (st.state === 'recording') return { ok: true };
    Object.assign(st, { state: 'asking', error: null, level: 0, micOk: false, noSignal: false, elapsedSec: 0, interrupted: false }); emit();
    if (!secure) return fail('INSECURE');
    if (!nav?.mediaDevices?.getUserMedia) return fail('NO_API');
    if (!MediaRecorderCtor) return fail('NO_RECORDER');
    try { stream = await nav.mediaDevices.getUserMedia({ audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false } }); } catch (e) { return fail(errCode(e)); }
    const mime = MIME_CHOICES.find((m) => MediaRecorderCtor.isTypeSupported?.(m)) ?? ''; st.mime = mime || 'audio/webm';
    try { rec = new MediaRecorderCtor(stream, mime ? { mimeType: mime } : undefined); } catch { cleanup(); return fail('NO_RECORDER'); }
    const row = await vault.begin({ ...meta, mime: st.mime }); st.id = row.id; seq = 0; storageFailed = false; queue = Promise.resolve();
    rec.ondataavailable = (ev) => {
      if (!ev.data || !ev.data.size) return; const n = seq++;
      queue = queue.then(async () => { if (storageFailed) return; try { await vault.appendChunk(st.id, n, await ev.data.arrayBuffer()); } catch { storageFailed = true; void stop('STORAGE_FAILED'); } });
    };
    stream.getTracks().forEach((t) => { t.onended = () => { st.interrupted = true; void stop('MIC_LOST'); }; }); // microphone unplugged, permission revoked, call taking over
    if (AudioContextCtor) { try { ctx = new AudioContextCtor(); const src = ctx.createMediaStreamSource(stream); analyser = ctx.createAnalyser(); analyser.fftSize = 1024; buf = new Uint8Array(analyser.fftSize); src.connect(analyser); } catch { analyser = null; } }
    rec.start(chunkMs); t0 = now(); st.state = 'recording'; timer = setTimer(tick, 250); emit();
    return { ok: true, id: st.id };
  }

  /** Stops, waits for the last chunk, seals the recording in the vault. Safe to call twice. @returns the vault row (status LOCAL). */
  function stop(reason = 'USER') {
    if (finishing) return finishing;
    if (st.state !== 'recording' || !rec) return Promise.resolve(null);
    st.state = 'stopping'; emit();
    finishing = (async () => {
      const r = rec; const dur = Math.max(1, Math.round((now() - t0) / 1000));
      await new Promise((res) => { const done = () => res(); r.onstop = done; try { if (r.state !== 'inactive') r.stop(); else done(); } catch { done(); } setTimeout(done, 3000); });
      await queue; cleanup();
      const row = await vault.finish(st.id, { durationSec: dur, mime: st.mime });
      Object.assign(st, { state: reason === 'STORAGE_FAILED' ? 'error' : 'stopped', error: reason === 'STORAGE_FAILED' ? 'STORAGE_FAILED' : null, stopReason: reason, elapsedSec: dur }); emit();
      finishing = null; return row;
    })();
    return finishing;
  }
  return { start, stop, get state() { return { ...st }; }, reset() { if (st.state === 'stopped' || st.state === 'error' || st.state === 'idle') { Object.assign(st, { state: 'idle', error: null, id: null, level: 0 }); emit(); } } };
}
