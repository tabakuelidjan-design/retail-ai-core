// DURABLE DOCUMENT STORE for jobs and credits. One JSON document per key; every write is atomic (temp file, then rename), every update of one key is serialised, and a document that
// cannot be read back is an error, never an empty default. Two implementations of ONE contract:
//   createFileStore(dir)   durable across restarts of the process (the V1 store; ONE process owns the directory - see the production blocker in docs)
//   createMemoryStore()    tests only
// Contract: get(key) -> doc | null ; put(key, doc) ; update(key, fn(doc|null) -> doc) -> doc (atomic read-modify-write) ; keys(prefix) -> string[]
import { mkdirSync, readFileSync, writeFileSync, renameSync, readdirSync, existsSync } from 'node:fs';
import { join } from 'node:path';

const SAFE = /^[A-Za-z0-9._-]{1,120}$/;
const assertKey = (key) => { if (!SAFE.test(key) || key.includes('..')) throw new TypeError('unsafe store key'); return key; };

function serialised() {
  const tails = new Map();
  return (key, task) => {
    const run = (tails.get(key) ?? Promise.resolve()).then(task, task);
    tails.set(key, run.then(() => undefined, () => undefined));
    return run;
  };
}

export function createMemoryStore() {
  const docs = new Map(); const lock = serialised();
  return Object.freeze({
    durable: false,
    async get(key) { assertKey(key); return docs.has(key) ? structuredClone(docs.get(key)) : null; },
    async put(key, doc) { assertKey(key); docs.set(key, structuredClone(doc)); },
    update(key, fn) { assertKey(key); return lock(key, async () => { const next = fn(docs.has(key) ? structuredClone(docs.get(key)) : null); docs.set(key, structuredClone(next)); return structuredClone(next); }); },
    async keys(prefix = '') { return [...docs.keys()].filter((k) => k.startsWith(prefix)).sort(); },
  });
}

export function createFileStore(dir) {
  mkdirSync(dir, { recursive: true });
  const lock = serialised();
  const pathOf = (key) => join(dir, `${assertKey(key)}.json`);
  const read = (key) => {
    const p = pathOf(key);
    if (!existsSync(p)) return null;
    try { return JSON.parse(readFileSync(p, 'utf8')); } catch { throw Object.assign(new Error(`STORE_CORRUPT: ${key}`), { code: 'STORE_CORRUPT' }); }
  };
  const write = (key, doc) => { const p = pathOf(key); const tmp = `${p}.${process.pid}.tmp`; writeFileSync(tmp, JSON.stringify(doc, null, 1)); renameSync(tmp, p); };
  return Object.freeze({
    durable: true,
    async get(key) { return read(key); },
    async put(key, doc) { write(key, doc); },
    update(key, fn) { return lock(key, async () => { const next = fn(read(key)); write(key, next); return structuredClone(next); }); },
    async keys(prefix = '') { return readdirSync(dir).filter((f) => f.endsWith('.json')).map((f) => f.slice(0, -5)).filter((k) => k.startsWith(prefix)).sort(); },
  });
}
