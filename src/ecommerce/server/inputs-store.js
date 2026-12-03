// Nordla E-commerce - the merchant's declared inputs (costs, VAT, channel proofs), kept on the Core's own volume. No table, no migration, no Growth.
// Same contract as the Growth follow-up store that the routes were written for: list(merchantId) and a versioned put (a write names the version it read;
// another current version is refused with VERSION_CONFLICT). One JSON file; every write is atomic (temp file + rename) and queued, so two saves never interleave.
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

const MAX_VALUE_BYTES = 256 * 1024;
const MAX_ENTRIES = 200;

export function createFileInputsStore(dir, { file = 'ecommerce-inputs.json' } = {}) {
  const path = join(dir, file);
  let queue = Promise.resolve();
  const read = async () => { try { const j = JSON.parse(await readFile(path, 'utf8')); return j && typeof j === 'object' && !Array.isArray(j) ? j : {}; } catch (e) { if (e?.code === 'ENOENT') return {}; throw e; } };
  const locked = (fn) => { const run = queue.then(fn, fn); queue = run.catch(() => {}); return run; };
  return {
    async list(merchantId) {
      const all = await read();
      return Object.entries(all[merchantId] ?? {}).map(([key, r]) => ({ key, value: structuredClone(r.value), version: r.version, updated_at: r.updated_at }));
    },
    put(merchantId, key, value, expectedVersion, userId, now = new Date()) {
      return locked(async () => {
        if (typeof merchantId !== 'string' || !merchantId || typeof key !== 'string' || !key) return { ok: false, code: 'VALUE_INVALID' };
        if (Buffer.byteLength(JSON.stringify(value ?? null)) > MAX_VALUE_BYTES) return { ok: false, code: 'VALUE_TOO_LARGE' };
        const all = await read(); const mine = all[merchantId] ?? {}; const cur = mine[key];
        if ((cur?.version ?? 0) !== expectedVersion) return { ok: false, code: 'VERSION_CONFLICT', current: cur ? { value: structuredClone(cur.value), version: cur.version } : null };
        if (!cur && Object.keys(mine).length >= MAX_ENTRIES) return { ok: false, code: 'TOO_MANY_ENTRIES' };
        const version = (cur?.version ?? 0) + 1;
        all[merchantId] = { ...mine, [key]: { value, version, updated_at: now.toISOString(), updated_by: userId ?? null } };
        await mkdir(dir, { recursive: true });
        const tmp = `${path}.${process.pid}.tmp`; await writeFile(tmp, JSON.stringify(all), { mode: 0o600 }); await rename(tmp, path);
        return { ok: true, version };
      });
    },
  };
}
