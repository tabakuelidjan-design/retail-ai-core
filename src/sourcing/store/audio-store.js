// Durable, SHORT-LIVED storage of supplier-conversation audio on the server (module disabled by default). One data directory per deployment = per merchant (same rule as the photo store).
//
// Rules:
//   - an audio belongs to exactly one case and carries the CONSENT given when it was sent (who, when, which wording version, whether keeping it was agreed);
//   - the bytes are written atomically (temp + rename), the SHA-256 is kept; writing the same bytes again is a no-op; different bytes under an existing key are NOT written over (AUDIO_CONFLICT);
//   - the bytes are temporary by policy (see supplier-audio-policy.js): they are deleted once transcribed unless keeping was consented to, and expire anyway. The metadata and the transcript record stay.
//   - there is NO route that returns the raw audio in this version (no replay): it can only be read back by this server to transcribe it.
import { createHash, randomUUID } from 'node:crypto';
import { mkdir, readFile, readdir, rename, writeFile, unlink } from 'node:fs/promises';
import { join } from 'node:path';
import { StoreError } from './file-store.js';

const SAFE = /^[A-Za-z0-9_-]{1,80}$/;
export const EXT = { 'audio/webm': 'webm', 'audio/ogg': 'ogg', 'audio/mp4': 'm4a', 'audio/wav': 'wav', 'audio/mpeg': 'mp3', 'audio/flac': 'flac' };
const sha256 = (b) => createHash('sha256').update(b).digest('hex');

export function createFileAudioStore(dir, { now = () => new Date() } = {}) {
  const id = (v, code) => { if (!SAFE.test(String(v))) throw new StoreError(code, 'letters, digits, - or _ only (max 80)'); return String(v); };
  const caseDir = (caseId) => join(dir, id(caseId, 'CASE_ID_INVALID'));
  const base = (caseId, key) => join(caseDir(caseId), id(key, 'AUDIO_KEY_INVALID'));
  const chains = new Map();
  const serial = (k, task) => { const run = (chains.get(k) ?? Promise.resolve()).catch(() => {}).then(task); const tail = run.catch(() => {}); chains.set(k, tail); tail.then(() => { if (chains.get(k) === tail) chains.delete(k); }); return run; };
  const atomic = async (path, data) => { const tmp = `${path}.${process.pid}.${randomUUID()}.tmp`; await writeFile(tmp, data); await rename(tmp, path); };
  const readMeta = async (caseId, key) => { try { return JSON.parse(await readFile(`${base(caseId, key)}.json`, 'utf8')); } catch (e) { if (e.code === 'ENOENT') return null; throw e; } };
  const log = (meta, type, extra = {}) => { meta.events = [...(meta.events ?? []), { at: now().toISOString(), type, ...extra }].slice(-50); };

  return {
    /** Stores one audio with its consent. @returns { status: 'STORED'|'UNCHANGED', meta } ; throws StoreError AUDIO_CONFLICT when other bytes already sit under the key. */
    put(caseId, key, { bytes, mime, consent, languageHints = null, terms = null }) {
      return serial(`${caseId}|${key}`, async () => {
        const hash = sha256(bytes); const prev = await readMeta(caseId, key);
        if (prev) {
          if (prev.sha256 === hash) return { status: 'UNCHANGED', meta: prev };
          throw new StoreError('AUDIO_CONFLICT', 'a different audio is already stored under this key; it is kept', { server: { sha256: prev.sha256, size: prev.size }, sent: { sha256: hash, size: bytes.length } });
        }
        await mkdir(caseDir(caseId), { recursive: true });
        const file = `${id(key, 'AUDIO_KEY_INVALID')}.${EXT[mime]}`;
        await atomic(join(caseDir(caseId), file), bytes);
        const meta = { schema: 1, caseId, key, mime, sha256: hash, size: bytes.length, file, storedAt: now().toISOString(), consent, status: 'STORED', error: null, languageHints, terms, audio: 'PRESENT', events: [] };
        log(meta, 'STORED'); await atomic(`${base(caseId, key)}.json`, JSON.stringify(meta)); // the meta is written LAST: an audio is listed only once its bytes are on disk
        return { status: 'STORED', meta };
      });
    },
    get: (caseId, key) => readMeta(caseId, key),
    async list(caseId) {
      let names; try { names = await readdir(caseDir(caseId)); } catch (e) { if (e.code === 'ENOENT') return []; throw e; }
      const out = []; for (const n of names.filter((x) => x.endsWith('.json')).sort()) out.push(await readMeta(caseId, n.slice(0, -5)));
      return out.filter(Boolean);
    },
    /** Applies `fn(meta)` (which may mutate it) under the key's lock and appends an event. */
    update(caseId, key, type, fn, extra = {}) {
      return serial(`${caseId}|${key}`, async () => { const meta = await readMeta(caseId, key); if (!meta) throw new StoreError('AUDIO_NOT_FOUND', 'no such audio'); fn(meta); log(meta, type, extra); await atomic(`${base(caseId, key)}.json`, JSON.stringify(meta)); return meta; });
    },
    async readBytes(caseId, key) { const m = await readMeta(caseId, key); if (!m || m.audio !== 'PRESENT') return null; try { return await readFile(join(caseDir(caseId), m.file)); } catch (e) { if (e.code === 'ENOENT') return null; throw e; } },
    /** Removes the audio bytes (the record, consent and transcript stay). Idempotent. */
    deleteBytes(caseId, key, reason) {
      return serial(`${caseId}|${key}`, async () => {
        const meta = await readMeta(caseId, key); if (!meta) return null;
        if (meta.audio === 'PRESENT') { try { await unlink(join(caseDir(caseId), meta.file)); } catch (e) { if (e.code !== 'ENOENT') throw e; } meta.audio = 'DELETED'; meta.audioDeletedAt = now().toISOString(); meta.audioDeletedReason = reason; log(meta, 'AUDIO_DELETED', { reason }); await atomic(`${base(caseId, key)}.json`, JSON.stringify(meta)); }
        return meta;
      });
    },
    /** Removes the whole record (and any remaining bytes): the end of the record retention period. */
    removeRecord(caseId, key) {
      return serial(`${caseId}|${key}`, async () => {
        const meta = await readMeta(caseId, key); if (!meta) return false;
        try { await unlink(join(caseDir(caseId), meta.file)); } catch (e) { if (e.code !== 'ENOENT') throw e; }
        try { await unlink(`${base(caseId, key)}.json`); } catch (e) { if (e.code !== 'ENOENT') throw e; }
        return true;
      });
    },
    /** Every record of the deployment (retention sweeps). */
    async listAll() {
      let cases; try { cases = await readdir(dir); } catch (e) { if (e.code === 'ENOENT') return []; throw e; }
      const out = []; for (const c of cases.filter((x) => SAFE.test(x))) out.push(...await this.list(c));
      return out;
    },
  };
}
