// Disaster-recovery REHEARSALS on SYNTHETIC data only (nothing real is read, nothing leaves this machine):
//   1. VOLUME: nordla-app's data directory -> sealed for the owner's public key -> opened on the PC with key + passphrase -> packed -> imported into an
//      EMPTY "new volume" -> every file identical. Refusals: non-empty target, changed byte, unsafe name, duplicate name.
//   2. DATABASE: a dump restored into a FRESH Supabase-like database (auth / storage schemas already present and empty, as in a new project) with the
//      exact pg_restore commands of docs/infrastructure/nordla-sauvegardes-chiffrees.md. Skipped when Docker or postgres:17 is not available.
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { gzipSync } from 'node:zlib';
import { mkdir, mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createOwnerKey, sealBundle } from '../src/backup/nbk.js';
import { dumpDatabase } from '../src/backup/service.js';
import { pushVolumeBackup } from '../src/backup/push.js';
import { checkBundle, importBundle, packFolder, VolumeImportError } from '../src/backup/volume-import.js';
import { restore, verify, volumePack } from '../tools/nordla-backup/cli.mjs';

const tree = async (root, rel = '') => { const out = {}; for (const e of await readdir(join(root, rel), { withFileTypes: true })) { const p = rel ? `${rel}/${e.name}` : e.name; if (e.isDirectory()) Object.assign(out, await tree(root, p)); else out[p] = (await readFile(join(root, p))).toString('base64'); } return out; };

test('VOLUME rehearsal: seal -> verify -> open on the PC -> pack -> import into an empty new volume -> identical tree', async () => {
  const base = await mkdtemp(join(tmpdir(), 'bk-vol-'));
  try {
    const data = join(base, 'old-volume'); await mkdir(join(data, 'cases', 'c1'), { recursive: true }); await mkdir(join(data, 'photos'), { recursive: true }); await mkdir(join(data, 'core'), { recursive: true });
    await writeFile(join(data, 'cases', 'c1', 'case.json'), JSON.stringify({ id: 'c1', note: 'synthetic é ü 漢' }));
    await writeFile(join(data, 'photos', 'p1.jpg'), Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 1, 2, 3, 250, 251, 252]));
    await writeFile(join(data, 'core', 'decision-journal.jsonl'), '{"n":1}\n{"n":2}\n');
    const passphrase = 'synthetic rehearsal passphrase 2026'; const k = createOwnerKey(passphrase);
    await writeFile(join(base, 'cle-privee-nordla.json'), k.keyFileText);
    // nordla-app side: only the PUBLIC key; the sealed archive goes to a stand-in "backup service"
    let sealed = null;
    const fetchImpl = async (url, init) => { sealed = Buffer.from(init.body); return { status: 201, json: async () => ({ stored: 'nordla-app-20261203T020000Z.nbk' }) }; };
    const pushed = await pushVolumeBackup({ dir: data, env: { NORDLA_BACKUP_PUBLIC_KEY: k.publicKeyPem, NORDLA_BACKUP_PUSH_URL: 'http://nordla-backup.railway.internal:8080', NORDLA_BACKUP_PUSH_TOKEN: 'x'.repeat(40) }, fetchImpl });
    assert.equal(pushed.files, 3);
    // PC side
    const file = join(base, 'nordla-app-20261203T020000Z.nbk'); await writeFile(file, sealed);
    assert.equal((await verify([file], { log: () => {} })).bad, 0, 'verified without the passphrase');
    const opened = join(base, 'opened'); await restore(file, opened, join(base, 'cle-privee-nordla.json'), { ask: async () => passphrase, log: () => {} });
    const bundle = join(base, 'volume.nvb'); await volumePack(opened, bundle, { log: () => {} });
    await assert.rejects(volumePack(opened, bundle, { log: () => {} }), (e) => e.code === 'BUNDLE_EXISTS', 'a bundle is never overwritten');
    // new volume (inside the container this is /app/data/sourcing, empty)
    const fresh = join(base, 'new-volume'); const r = await importBundle(await readFile(bundle), fresh);
    assert.equal(r.files, 3); assert.deepEqual(await tree(fresh), await tree(data), 'every file identical, photo bytes included');
    // a second import never overwrites
    await assert.rejects(importBundle(await readFile(bundle), fresh), (e) => e instanceof VolumeImportError && e.code === 'TARGET_NOT_EMPTY');
    // a wrong passphrase writes nothing
    await assert.rejects(restore(file, join(base, 'opened2'), join(base, 'cle-privee-nordla.json'), { ask: async () => 'wrong passphrase wrong passphrase', log: () => {} }));
  } finally { await rm(base, { recursive: true, force: true }); }
});

test('VOLUME restore through the real command lines (stdin pipe like `railway ssh ... < volume.nvb`): fingerprints match, a wrong or cut bundle writes nothing, --check writes nothing', async () => {
  const base = await mkdtemp(join(tmpdir(), 'bk-vol-cli-'));
  const run = (args, input) => new Promise((resolve) => { const p = spawn(process.execPath, ['src/backup/volume-import.js', ...args], { cwd: new URL('..', import.meta.url) }); let out = ''; let err = ''; p.stdout.on('data', (d) => { out += d; }); p.stderr.on('data', (d) => { err += d; }); p.on('close', (code) => resolve({ code, out, err })); if (input) p.stdin.end(input); else p.stdin.end(); });
  try {
    const data = join(base, 'old'); await mkdir(join(data, 'photos'), { recursive: true });
    await writeFile(join(data, 'a.json'), '{"synthetic":true}'); await writeFile(join(data, 'photos', 'p.bin'), Buffer.from(Array.from({ length: 4096 }, (_, i) => (i * 7) % 256)));
    const bundleFile = join(base, 'volume.nvb'); const packed = await volumePack(data, bundleFile, { log: () => {} });
    assert.equal(packed.files, 2); assert.match(packed.sha256, /^[0-9a-f]{64}$/); assert.match(packed.tree, /^[0-9a-f]{64}$/);
    const bundle = await readFile(bundleFile);
    const fresh = join(base, 'new');
    // --check: verifies, writes nothing
    const chk = await run(['-', fresh, '--check'], bundle); assert.equal(chk.code, 0, chk.err); assert.ok(chk.out.includes(packed.tree)); assert.deepEqual(await readdir(base).then((l) => l.includes('new')), false, 'check writes nothing');
    // a bundle cut on the way (truncated) or with another hash: refused, nothing written
    const cut = await run(['-', fresh, '--sha256', packed.sha256], bundle.subarray(0, bundle.length - 10)); assert.equal(cut.code, 1); assert.match(cut.err, /BUNDLE_SHA256/); assert.equal(await readdir(base).then((l) => l.includes('new')), false);
    const wrong = await run(['-', fresh, '--sha256', 'a'.repeat(64)], bundle); assert.equal(wrong.code, 1); assert.match(wrong.err, /BUNDLE_SHA256/);
    // the real import: same fingerprint as the one printed when packing, identical tree
    const ok = await run(['-', fresh, '--sha256', packed.sha256], bundle); assert.equal(ok.code, 0, ok.err); assert.ok(ok.out.includes(packed.tree), 'the import prints the pack fingerprint'); assert.deepEqual(await tree(fresh), await tree(data));
    // a second import into the now non-empty volume is refused
    const again = await run(['-', fresh, '--sha256', packed.sha256], bundle); assert.equal(again.code, 1); assert.match(again.err, /TARGET_NOT_EMPTY/);
  } finally { await rm(base, { recursive: true, force: true }); }
});

test('VOLUME bundle refusals: changed byte, unsafe name, duplicate name, not a bundle, empty folder', async () => {
  const base = await mkdtemp(join(tmpdir(), 'bk-vol2-'));
  try {
    const mk = (files) => gzipSync(Buffer.from(JSON.stringify({ format: 'nordla-volume-bundle', version: 1, created_at: '2026-12-03T00:00:00Z', files })));
    const sha = (b) => createHash('sha256').update(b).digest('hex');
    const good = Buffer.from('hello'); const f = (path, data = good) => ({ path, sha256: sha(data), data: data.toString('base64') });
    assert.equal(checkBundle(mk([f('a/b.txt')])).files.length, 1);
    assert.throws(() => checkBundle(mk([{ ...f('a.txt'), data: Buffer.from('hellp').toString('base64') }])), (e) => e.code === 'CHECKSUM');
    for (const bad of ['../x', '/etc/x', 'a/../../x', 'a\\b', 'a//b', '']) assert.throws(() => checkBundle(mk([f(bad)])), (e) => e.code === 'BAD_PATH', bad);
    assert.throws(() => checkBundle(mk([f('a.txt'), f('a.txt')])), (e) => e.code === 'DUPLICATE_PATH');
    assert.throws(() => checkBundle(Buffer.from('not gzip')), (e) => e.code === 'BUNDLE_UNREADABLE');
    assert.throws(() => checkBundle(gzipSync(Buffer.from('{"format":"other"}'))), (e) => e.code === 'BUNDLE_FORMAT');
    await mkdir(join(base, 'empty')); await assert.rejects(packFolder(join(base, 'empty')), (e) => e.code === 'EMPTY_FOLDER');
    const target = join(base, 'target'); await mkdir(target); await writeFile(join(target, 'keep.txt'), 'x');
    await assert.rejects(importBundle(mk([f('a.txt')]), target), (e) => e.code === 'TARGET_NOT_EMPTY');
    assert.deepEqual(await readdir(target), ['keep.txt'], 'nothing was written into a non-empty target');
  } finally { await rm(base, { recursive: true, force: true }); }
});

// ---------------------------------------------------------------- database
const docker = (args, input) => spawnSync('docker', args, { encoding: input === undefined ? 'utf8' : undefined, input, maxBuffer: 64 * 1024 * 1024 });
const hasDocker = docker(['image', 'inspect', 'postgres:17']).status === 0;
const C = `nordla-bk-scen-${process.pid}`; const PW = 'local-drill-only';
const psql = (db, sql) => { const r = docker(['exec', '-e', `PGPASSWORD=${PW}`, C, 'psql', '-U', 'postgres', '-d', db, '-v', 'ON_ERROR_STOP=1', '-At', '-c', sql]); if (r.status !== 0) throw new Error(String(r.stderr)); return String(r.stdout).trim(); };
const FRESH_SUPABASE = "create schema auth; create table auth.users (id uuid primary key, email text); create schema storage; create table storage.objects (id uuid primary key, bucket_id text, name text); create schema supabase_migrations;";

test('DATABASE rehearsal: dump -> seal -> open -> restore into a FRESH Supabase-like database (public with --clean, auth + storage data-only)', { skip: hasDocker ? false : 'Docker or postgres:17 not available', timeout: 180000 }, async () => {
  const dir = await mkdtemp(join(tmpdir(), 'bk-scen-'));
  assert.equal(docker(['run', '-d', '--rm', '--name', C, '-e', `POSTGRES_PASSWORD=${PW}`, 'postgres:17']).status, 0);
  try {
    for (let i = 0; i < 60 && docker(['exec', C, 'pg_isready', '-U', 'postgres']).status !== 0; i += 1) await new Promise((r) => setTimeout(r, 1000));
    await new Promise((r) => setTimeout(r, 1500));
    psql('postgres', 'create database src'); psql('postgres', 'create database newproject');
    psql('src', FRESH_SUPABASE);
    psql('src', "insert into auth.users values ('00000000-0000-4000-8000-000000000001', 'owner@example.test'); insert into storage.objects values ('00000000-0000-4000-8000-0000000000aa', 'finance-inbox', 'invoice-1.pdf');");
    psql('src', "create table public.merchant_members (merchant_id uuid, user_id uuid, role text); insert into public.merchant_members values ('00000000-0000-4000-8000-0000000000bb', '00000000-0000-4000-8000-000000000001', 'OWNER');");
    psql('src', 'create table public.orders (id serial primary key, net numeric(10,2)); insert into public.orders (net) select (g * 1.5)::numeric(10,2) from generate_series(1, 40) g;');
    const probe = (db) => psql(db, "select (select count(*) from public.orders) || '/' || (select sum(net) from public.orders) || '/' || (select role from public.merchant_members) || '/' || (select email from auth.users) || '/' || (select name from storage.objects)");
    const before = probe('src');
    const spawnImpl = (bin, args, opts) => spawn('docker', ['exec', ...['PGHOST', 'PGPORT', 'PGUSER', 'PGPASSWORD', 'PGDATABASE', 'PGSSLMODE'].flatMap((k) => ['-e', `${k}=${k === 'PGHOST' ? 'localhost' : opts.env[k]}`]), C, bin, ...args], { stdio: opts.stdio });
    const dump = await dumpDatabase({ databaseUrl: `postgresql://postgres:${PW}@db.local:5432/src?sslmode=disable`, schemas: ['public', 'auth', 'storage'], spawnImpl });
    const passphrase = 'synthetic rehearsal passphrase 2026'; const k = createOwnerKey(passphrase);
    await writeFile(join(dir, 'k.json'), k.keyFileText);
    const file = join(dir, 'nordla-db-20261203T020000Z.nbk'); await writeFile(file, sealBundle([{ path: 'database/nordla.dump', data: dump }, { path: 'storage/finance-inbox/invoice-1.pdf', data: Buffer.from('%PDF synthetic') }], k.publicKeyPem, { source: 'database' }));
    await restore(file, join(dir, 'out'), join(dir, 'k.json'), { ask: async () => passphrase, log: () => {} });
    assert.equal((await readFile(join(dir, 'out', 'storage', 'finance-inbox', 'invoice-1.pdf'))).toString(), '%PDF synthetic', 'storage objects come back as plain files, ready to upload to the same bucket');
    // a NEW project: auth / storage schemas exist and are empty (Supabase creates them); our public schema is absent
    psql('newproject', FRESH_SUPABASE);
    const restored = join(dir, 'out', 'database', 'nordla.dump');
    const run = (args) => { const r = docker(['exec', '-i', '-e', `PGPASSWORD=${PW}`, C, 'pg_restore', '-U', 'postgres', '-d', 'newproject', '--no-owner', ...args], dump); return r; };
    const r1 = run(['--clean', '--if-exists', '--schema=public', '--exit-on-error']); assert.equal(r1.status, 0, String(r1.stderr));
    const r2 = run(['--data-only', '--schema=auth', '--schema=storage', '--exit-on-error']); assert.equal(r2.status, 0, String(r2.stderr));
    assert.equal(probe('newproject'), before, 'same rows in public, auth and storage on the new project');
    assert.ok((await readFile(restored)).equals(dump));
  } finally { docker(['rm', '-f', C]); await rm(dir, { recursive: true, force: true }); }
});
