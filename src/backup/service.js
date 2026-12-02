// Nordla backup service (its own Railway service, its own volume). It never holds a way to OPEN a backup: only the owner's public key.
//   - every day: pg_dump of the production database (chosen schemas) + every Supabase Storage object -> one sealed archive in <root>/database/
//   - POST /push/<source> : an archive already sealed by another service (nordla-app seals its own volume) -> <root>/volumes/
//   - GET /archives, GET /archives/<kind>/<name> : the sealed files, for the owner's PC (read token). Ciphertext only, ever.
// Every archive is checked when it is written or received (format intact, sealed for the configured key). Old copies are pruned per kind.
import { spawn } from 'node:child_process';
import { createHash, timingSafeEqual } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { mkdir, readdir, readFile, rename, rm, stat, writeFile } from 'node:fs/promises';
import http from 'node:http';
import { join } from 'node:path';
import { BackupCryptoError, checkPublicKey, fingerprintOf, inspectBundle, sealBundle } from './nbk.js';

const sha256 = (b) => createHash('sha256').update(b).digest('hex');
const NAME = /^[a-z0-9][a-z0-9-]{0,40}-\d{8}T\d{6}Z\.nbk$/;
const KINDS = ['database', 'volumes'];
const stamp = (d) => d.toISOString().replace(/[-:]/g, '').replace(/\.\d+Z$/, 'Z');

/** Settings from the environment. Missing pieces are named; no value is ever printed. */
export function backupConfig(env = process.env) {
  const missing = [];
  const need = (k, min = 1) => { const v = String(env[k] ?? '').trim(); if (v.length < min) missing.push(k); return v; };
  const publicKeyPem = String(env.NORDLA_BACKUP_PUBLIC_KEY ?? '').replace(/\\n/g, '\n').trim();
  if (!publicKeyPem) missing.push('NORDLA_BACKUP_PUBLIC_KEY');
  const cfg = {
    root: String(env.NORDLA_BACKUP_DIR ?? '/backups').trim(),
    databaseUrl: need('NORDLA_BACKUP_DATABASE_URL', 10),
    schemas: String(env.NORDLA_BACKUP_SCHEMAS ?? 'public,auth,storage,supabase_migrations').split(',').map((s) => s.trim()).filter((s) => /^[a-z_][a-z0-9_]*$/.test(s)),
    supabaseUrl: need('SUPABASE_URL', 10), serviceKey: need('SUPABASE_SERVICE_ROLE_KEY', 20),
    readToken: need('NORDLA_BACKUP_READ_TOKEN', 32), pushToken: need('NORDLA_BACKUP_PUSH_TOKEN', 32),
    keep: Math.min(90, Math.max(2, Number.parseInt(env.NORDLA_BACKUP_KEEP ?? '14', 10) || 14)),
    hourUtc: Math.min(23, Math.max(0, Number.parseInt(env.NORDLA_BACKUP_HOUR_UTC ?? '2', 10) || 0)),
    port: Number(env.PORT || 8080),
  };
  if (missing.length) return { ok: false, missing };
  if (cfg.readToken === cfg.pushToken) return { ok: false, missing: ['NORDLA_BACKUP_READ_TOKEN != NORDLA_BACKUP_PUSH_TOKEN'] };
  try { cfg.publicKeyPem = checkPublicKey(publicKeyPem); cfg.fingerprint = fingerprintOf(cfg.publicKeyPem); } catch (e) { return { ok: false, missing: [e.code] }; }
  return { ok: true, cfg };
}

/** pg_dump in custom format. The URL is split into libpq variables so the password is never on a command line. */
export function dumpDatabase({ databaseUrl, schemas, spawnImpl = spawn, bin = 'pg_dump' }) {
  const u = new URL(databaseUrl);
  const env = { ...process.env, PGHOST: u.hostname, PGPORT: u.port || '5432', PGUSER: decodeURIComponent(u.username), PGPASSWORD: decodeURIComponent(u.password), PGDATABASE: decodeURIComponent(u.pathname.slice(1) || 'postgres'), PGSSLMODE: u.searchParams.get('sslmode') || 'require', PGCONNECT_TIMEOUT: '20' };
  const args = ['--format=custom', '--no-owner', '--no-privileges', ...schemas.map((s) => `--schema=${s}`)];
  return new Promise((resolve, reject) => {
    const p = spawnImpl(bin, args, { env, stdio: ['ignore', 'pipe', 'pipe'] });
    const out = []; let err = '';
    p.stdout.on('data', (c) => out.push(c)); p.stderr.on('data', (c) => { err = (err + c).slice(-2000); });
    p.on('error', (e) => reject(Object.assign(new Error(`pg_dump could not start: ${e.message}`), { code: 'PG_DUMP_MISSING' })));
    p.on('close', (code) => (code === 0 ? resolve(Buffer.concat(out)) : reject(Object.assign(new Error(`pg_dump failed (exit ${code}): ${err.replace(/postgres(ql)?:\/\/[^\s]+/g, '<url>').trim().split('\n').pop()}`), { code: 'PG_DUMP_FAILED' }))));
  });
}

/** Every object of every Supabase Storage bucket (service role, read only). */
export async function collectStorage({ supabaseUrl, serviceKey, fetchImpl = fetch }) {
  const base = supabaseUrl.replace(/\/$/, '') + '/storage/v1';
  const h = { apikey: serviceKey, authorization: `Bearer ${serviceKey}` };
  const ok = async (r, what) => { if (!r.ok) throw Object.assign(new Error(`storage ${what}: HTTP ${r.status}`), { code: 'STORAGE_READ_FAILED' }); return r; };
  const buckets = await (await ok(await fetchImpl(`${base}/bucket`, { headers: h }), 'buckets')).json();
  const files = [];
  for (const b of buckets) {
    const walk = async (prefix) => {
      for (let offset = 0; ; offset += 100) {
        const page = await (await ok(await fetchImpl(`${base}/object/list/${encodeURIComponent(b.id)}`, { method: 'POST', headers: { ...h, 'content-type': 'application/json' }, body: JSON.stringify({ prefix, limit: 100, offset, sortBy: { column: 'name', order: 'asc' } }) }), 'list')).json();
        for (const o of page) {
          const path = prefix ? `${prefix}/${o.name}` : o.name;
          if (o.id === null) await walk(path); // a folder
          else { const r = await ok(await fetchImpl(`${base}/object/${encodeURIComponent(b.id)}/${path.split('/').map(encodeURIComponent).join('/')}`, { headers: h }), 'download'); files.push({ path: `storage/${b.id}/${path}`, data: Buffer.from(await r.arrayBuffer()) }); }
        }
        if (page.length < 100) break;
      }
    };
    await walk('');
  }
  return { buckets: buckets.map((b) => ({ id: b.id, public: Boolean(b.public) })), files };
}

async function writeArchive(dir, name, buf) {
  await mkdir(dir, { recursive: true });
  const tmp = join(dir, `${name}.tmp`); await writeFile(tmp, buf); await rename(tmp, join(dir, name));
  await writeFile(join(dir, `${name}.sha256`), `${sha256(buf)}  ${name}\n`);
}
export async function prune(dir, keep) {
  const names = (await readdir(dir).catch(() => [])).filter((n) => NAME.test(n)).sort();
  for (const n of names.slice(0, Math.max(0, names.length - keep))) { await rm(join(dir, n), { force: true }); await rm(join(dir, `${n}.sha256`), { force: true }); }
}

/** One database + storage archive. Returns counts only (no names, no data) for the log. */
export async function runDatabaseBackup(cfg, { dump = dumpDatabase, storage = collectStorage, now = () => new Date() } = {}) {
  const db = await dump({ databaseUrl: cfg.databaseUrl, schemas: cfg.schemas });
  const st = await storage({ supabaseUrl: cfg.supabaseUrl, serviceKey: cfg.serviceKey });
  const info = { schemas: cfg.schemas, storage_buckets: st.buckets, storage_objects: st.files.length, made_at: now().toISOString(), tool: 'pg_dump --format=custom --no-owner --no-privileges' };
  const sealed = sealBundle([{ path: 'database/nordla.dump', data: db }, { path: 'database/README.json', data: Buffer.from(JSON.stringify(info, null, 1)) }, ...st.files], cfg.publicKeyPem, { source: 'database', now: now() });
  const check = inspectBundle(sealed); if (!check.intact || check.key_fingerprint !== cfg.fingerprint) throw Object.assign(new Error('the new archive did not pass its own check'), { code: 'SEAL_CHECK_FAILED' });
  const name = `nordla-db-${stamp(now())}.nbk`;
  await writeArchive(join(cfg.root, 'database'), name, sealed); await prune(join(cfg.root, 'database'), cfg.keep);
  return { name, bytes: sealed.length, dump_bytes: db.length, storage_objects: st.files.length };
}

const bearer = (req) => String(req.headers.authorization ?? '').replace(/^Bearer /, '');
const same = (a, b) => { const x = createHash('sha256').update(String(a)).digest(); const y = createHash('sha256').update(String(b)).digest(); return timingSafeEqual(x, y) && String(a).length > 0; };

/** The HTTP side. Never returns plaintext, never a path outside <root>. */
export function createBackupHandler(cfg, { log = () => {}, maxPushBytes = 1024 * 1024 * 1024, now = () => new Date() } = {}) {
  const json = (res, status, body) => { res.writeHead(status, { 'content-type': 'application/json', 'cache-control': 'no-store' }); res.end(JSON.stringify(body)); };
  return async (req, res) => {
    const url = new URL(req.url, 'http://x'); const p = url.pathname;
    if (p === '/healthz') return json(res, 200, { ok: true, key_fingerprint: cfg.fingerprint });
    if (req.method === 'POST' && /^\/push\/[a-z0-9][a-z0-9-]{0,40}$/.test(p)) {
      if (!same(bearer(req), cfg.pushToken)) return json(res, 401, { error: 'UNAUTHORIZED' });
      const chunks = []; let n = 0;
      for await (const c of req) { n += c.length; if (n > maxPushBytes) return json(res, 413, { error: 'TOO_LARGE' }); chunks.push(c); }
      const buf = Buffer.concat(chunks); let info;
      try { info = inspectBundle(buf); } catch (e) { return json(res, 400, { error: e.code ?? 'NOT_A_BACKUP' }); }
      if (!info.intact) return json(res, 400, { error: 'BACKUP_DAMAGED' });
      if (info.key_fingerprint !== cfg.fingerprint) return json(res, 400, { error: 'WRONG_KEY' });
      const source = p.slice('/push/'.length); const name = `${source}-${stamp(now())}.nbk`;
      await writeArchive(join(cfg.root, 'volumes'), name, buf); await prune(join(cfg.root, 'volumes'), cfg.keep);
      log(`Volume backup received from ${source}: ${info.file_count} file(s), ${Math.round(buf.length / 1024)} KiB sealed.`);
      return json(res, 201, { stored: name, bytes: buf.length });
    }
    if (req.method !== 'GET') return json(res, 405, { error: 'METHOD_NOT_ALLOWED' });
    if (!same(bearer(req), cfg.readToken)) return json(res, 401, { error: 'UNAUTHORIZED' });
    if (p === '/archives') {
      const list = [];
      for (const kind of KINDS) for (const name of (await readdir(join(cfg.root, kind)).catch(() => [])).filter((x) => NAME.test(x)).sort()) { const s = await stat(join(cfg.root, kind, name)); const sum = (await readFile(join(cfg.root, kind, `${name}.sha256`), 'utf8').catch(() => '')).split(' ')[0]; list.push({ kind, name, bytes: s.size, sha256: sum || null }); }
      return json(res, 200, { key_fingerprint: cfg.fingerprint, archives: list });
    }
    const m = p.match(/^\/archives\/(database|volumes)\/([^/]+)$/);
    if (m && NAME.test(m[2])) {
      const file = join(cfg.root, m[1], m[2]);
      try { const s = await stat(file); res.writeHead(200, { 'content-type': 'application/octet-stream', 'content-length': s.size, 'cache-control': 'no-store' }); createReadStream(file).pipe(res); return; } catch { return json(res, 404, { error: 'NOT_FOUND' }); }
    }
    return json(res, 404, { error: 'NOT_FOUND' });
  };
}

/** Next run time: every day at hourUtc:00 (UTC). */
export function nextRunAt(now, hourUtc) { const d = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate(), hourUtc, 0, 0)); if (d <= now) d.setUTCDate(d.getUTCDate() + 1); return d; }

export { BackupCryptoError };
