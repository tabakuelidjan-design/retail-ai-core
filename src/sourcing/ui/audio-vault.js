// LOCAL QUEUE of supplier-conversation recordings on the phone. Every recording is cut into chunks written to IndexedDB AS THEY ARE RECORDED (a crash, a call or a dead battery loses at most
// the last few seconds, and an interrupted recording is recovered, never silently dropped), and each chunk is encrypted with AES-GCM under a NON-EXTRACTABLE device key (WebCrypto) bound to
// its recording and position (additional data = id:seq), so a copied database file does not contain audio.
// What this does NOT protect against (said to the owner on screen): someone using the unlocked phone / this browser profile, or malware running in it, because the key lives on the same device
// (no passphrase). `selfTest()` checks the capability on THIS phone; when it fails, real recordings are refused.
// Nothing here talks to the network. A recording older than `localDays` is deleted (with a warning `warnDays` before); deleting is always reported, never silent.
export const LOCAL_DAYS = 7; export const WARN_DAYS = 2; const DAY = 86_400_000;
const DB = 'nordla-supplier-audio'; const STORES = ['meta', 'chunks', 'keys'];

/** Backend over IndexedDB. @param idb the IDBFactory (indexedDB) */
export function idbBackend(idb) {
  let dbp = null;
  const open = () => (dbp ??= new Promise((res, rej) => { const r = idb.open(DB, 1); r.onupgradeneeded = () => { for (const s of STORES) r.result.createObjectStore(s); }; r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); }));
  const tx = async (store, mode, fn) => { const db = await open(); return new Promise((res, rej) => { const t = db.transaction(store, mode); const req = fn(t.objectStore(store)); t.oncomplete = () => res(req.result); /* undefined for a missing key: NEVER the request object */ t.onerror = () => rej(t.error); t.onabort = () => rej(t.error ?? new Error('aborted')); }); };
  return {
    get: (store, key) => tx(store, 'readonly', (s) => s.get(key)),
    put: (store, key, val) => tx(store, 'readwrite', (s) => s.put(val, key)),
    del: (store, key) => tx(store, 'readwrite', (s) => s.delete(key)),
    keys: (store) => tx(store, 'readonly', (s) => s.getAllKeys()),
  };
}
/** In-memory backend (tests, and the fallback that makes recording REFUSED rather than insecure). */
export function memoryBackend() {
  const m = Object.fromEntries(STORES.map((s) => [s, new Map()]));
  return { get: async (st, k) => m[st].get(k), put: async (st, k, v) => { m[st].set(k, v); }, del: async (st, k) => { m[st].delete(k); }, keys: async (st) => [...m[st].keys()], _dump: m };
}

const enc = new TextEncoder();
export function createVault({ backend, subtle = globalThis.crypto?.subtle, random = (n) => globalThis.crypto.getRandomValues(new Uint8Array(n)), now = () => Date.now() } = {}) {
  if (!backend || !subtle) throw Object.assign(new Error('secure storage unavailable'), { code: 'STORAGE_UNAVAILABLE' });
  let keyP = null;
  const key = () => (keyP ??= (async () => {
    const have = await backend.get('keys', 'device-key-v1'); if (have) return have;
    const k = await subtle.generateKey({ name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']); // extractable = false
    await backend.put('keys', 'device-key-v1', k); return k;
  })());
  const aad = (id, seq) => enc.encode(`${id}:${seq}`);
  async function seal(id, seq, buf) { const iv = random(12); const data = await subtle.encrypt({ name: 'AES-GCM', iv, additionalData: aad(id, seq) }, await key(), buf); return { iv, data }; }
  async function open(id, seq, rec) { return subtle.decrypt({ name: 'AES-GCM', iv: rec.iv, additionalData: aad(id, seq) }, await key(), rec.data); }
  const metaOf = (id) => backend.get('meta', id);
  const patch = async (id, p) => { const m = await metaOf(id); if (!m) return null; const n = { ...m, ...p }; await backend.put('meta', id, n); return n; };
  const chunkKey = (id, seq) => `${id}:${String(seq).padStart(6, '0')}`;

  return {
    /** Starts a recording. `meta` carries the case id and the CONSENT PROOF captured before recording (wording shown + its hash + language + what was confirmed). */
    async begin(meta) {
      const id = `rec-${now().toString(36)}-${Array.from(random(4), (b) => b.toString(16).padStart(2, '0')).join('')}`;
      await key(); const m = { ...meta, id, status: 'RECORDING', createdAt: now(), chunks: 0, bytes: 0, durationSec: 0 }; await backend.put('meta', id, m); return m;
    },
    async appendChunk(id, seq, buf) { const rec = await seal(id, seq, buf); await backend.put('chunks', chunkKey(id, seq), rec); const m = await metaOf(id); await backend.put('meta', id, { ...m, chunks: Math.max(m.chunks, seq + 1), bytes: m.bytes + buf.byteLength }); },
    async finish(id, { durationSec, mime }) { return patch(id, { status: 'LOCAL', durationSec, mime, finishedAt: now() }); },
    patch,
    get: metaOf,
    async list() { const out = []; for (const k of await backend.keys('meta')) out.push(await metaOf(k)); return out.filter(Boolean).sort((a, b) => b.createdAt - a.createdAt); },
    /** The decrypted recording as one ArrayBuffer, in order. Throws code 'DAMAGED' if a chunk is missing or fails authentication. */
    async readAudio(id) {
      const m = await metaOf(id); if (!m) throw Object.assign(new Error('unknown recording'), { code: 'NOT_FOUND' });
      const parts = [];
      for (let i = 0; i < m.chunks; i++) { const rec = await backend.get('chunks', chunkKey(id, i)); if (!rec) throw Object.assign(new Error(`chunk ${i} is missing`), { code: 'DAMAGED' }); try { parts.push(new Uint8Array(await open(id, i, rec))); } catch { throw Object.assign(new Error(`chunk ${i} cannot be decrypted`), { code: 'DAMAGED' }); } }
      const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0)); let o = 0; for (const p of parts) { out.set(p, o); o += p.length; } return out.buffer;
    },
    /** Deletes only the audio chunks (the row stays, flagged): used once the transcript is safely in the case. */
    async dropAudio(id) { const m = await metaOf(id); if (!m) return false; for (let i = 0; i < m.chunks; i++) await backend.del('chunks', chunkKey(id, i)); await patch(id, { audioLocal: false }); return true; },
    async remove(id) { const m = await metaOf(id); if (!m) return false; for (let i = 0; i < m.chunks; i++) await backend.del('chunks', chunkKey(id, i)); for (const k of await backend.keys('chunks')) if (String(k).startsWith(`${id}:`)) await backend.del('chunks', k); await backend.del('meta', id); return true; },
    /** A recording left in RECORDING (app killed, battery, crash) becomes a normal LOCAL recording flagged `recovered`; nothing is dropped. */
    async recoverInterrupted(chunkSec = 4) {
      const out = [];
      for (const m of await this.list()) if (m.status === 'RECORDING') out.push(await patch(m.id, { status: 'LOCAL', recovered: true, durationSec: m.durationSec || m.chunks * chunkSec, finishedAt: now() }));
      return out;
    },
    /** Deletes recordings older than LOCAL_DAYS. @returns the ones removed, so the screen can SAY so. */
    async purgeExpired(t = now()) {
      const gone = []; for (const m of await this.list()) if (m.status !== 'RECORDING' && t - m.createdAt > LOCAL_DAYS * DAY) { await this.remove(m.id); gone.push(m); } return gone;
    },
    expiry(m, t = now()) { const at = m.createdAt + LOCAL_DAYS * DAY; return { at, daysLeft: Math.max(0, Math.ceil((at - t) / DAY)), warning: at - t <= WARN_DAYS * DAY }; },
  };
}

/** Is protected storage really available on THIS phone? @returns { ok, reasons[] (why not), limits[] (what stays unprotected) }. Real recordings are refused unless ok. */
export async function selfTest({ backend, subtle = globalThis.crypto?.subtle, secure = globalThis.isSecureContext, storage = globalThis.navigator?.storage } = {}) {
  const reasons = []; const limits = [
    "Le chiffrement protège contre la copie des fichiers du navigateur ; il ne protège pas contre une personne qui utilise ce téléphone déverrouillé, ni contre un logiciel malveillant installé dessus (la clé reste sur le téléphone, sans mot de passe).",
  ];
  if (!secure) reasons.push('page non sécurisée (HTTPS requis)');
  if (!subtle) reasons.push('chiffrement indisponible dans ce navigateur');
  if (!backend) reasons.push('stockage du navigateur indisponible');
  if (!reasons.length) {
    try {
      const k = await subtle.generateKey({ name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
      if (k.extractable !== false) reasons.push('la clé pourrait être exportée');
      const iv = new Uint8Array(12); const msg = enc.encode('nordla-self-test'); const ct = await subtle.encrypt({ name: 'AES-GCM', iv }, k, msg); const back = new Uint8Array(await subtle.decrypt({ name: 'AES-GCM', iv }, k, ct));
      if (String.fromCharCode(...back) !== 'nordla-self-test') reasons.push('le chiffrement ne redonne pas le même texte');
      await backend.put('keys', 'self-test', k); const got = await backend.get('keys', 'self-test'); await backend.del('keys', 'self-test'); if (!got) reasons.push('le navigateur ne conserve pas la clé');
    } catch (e) { reasons.push(`échec du test de stockage protégé (${e?.name ?? 'erreur'})`); }
  }
  let persistent = null; try { persistent = storage?.persist ? await storage.persist() : null; } catch { /* unknown */ }
  if (persistent === false) limits.push("Le navigateur n'a pas garanti la conservation durable des données : en cas de manque de place, il peut les effacer. Envoyez les enregistrements dès que possible.");
  return { ok: reasons.length === 0, reasons, limits, persistent };
}
