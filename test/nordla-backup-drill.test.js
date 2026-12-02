// Restore DRILL with a real PostgreSQL 17 (Docker, local only, SYNTHETIC rows): pg_dump through the backup service's own dumpDatabase,
// sealed for the owner's public key, opened with the key file + passphrase by the owner CLI, pg_restore into an EMPTY database, compared.
// Skipped when Docker or the postgres:17 image is not available. The passwords below are throwaway test values for a local container.
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createOwnerKey, sealBundle } from '../src/backup/nbk.js';
import { dumpDatabase } from '../src/backup/service.js';
import { restore, verify } from '../tools/nordla-backup/cli.mjs';

const docker = (args, input) => spawnSync('docker', args, { encoding: input === undefined ? 'utf8' : undefined, input, maxBuffer: 64 * 1024 * 1024 });
const hasDocker = docker(['image', 'inspect', 'postgres:17']).status === 0;
const C = `nordla-bk-drill-${process.pid}`; const PW = 'local-drill-only';
const psql = (db, sql) => { const r = docker(['exec', '-e', `PGPASSWORD=${PW}`, C, 'psql', '-U', 'postgres', '-d', db, '-v', 'ON_ERROR_STOP=1', '-At', '-c', sql]); if (r.status !== 0) throw new Error(r.stderr); return r.stdout.trim(); };

test('DRILL real PostgreSQL 17: dump -> seal -> verify -> open with key + passphrase -> pg_restore into an empty database -> same rows', { skip: hasDocker ? false : 'Docker or postgres:17 not available', timeout: 180_000 }, async () => {
  const dir = await mkdtemp(join(tmpdir(), 'bk-drill-'));
  assert.equal(docker(['run', '-d', '--rm', '--name', C, '-e', `POSTGRES_PASSWORD=${PW}`, 'postgres:17']).status, 0);
  try {
    for (let i = 0; i < 60 && docker(['exec', C, 'pg_isready', '-U', 'postgres']).status !== 0; i += 1) await new Promise((r) => setTimeout(r, 1000));
    await new Promise((r) => setTimeout(r, 1500));
    psql('postgres', 'create database src'); psql('postgres', 'create database dst');
    psql('src', "create schema auth; create table auth.users (id uuid primary key, email text); insert into auth.users values ('00000000-0000-4000-8000-000000000001', 'owner@example.test');");
    psql('src', 'create table public.orders (id serial primary key, net numeric(10,2), placed_at timestamptz default now()); insert into public.orders (net) select (g * 1.5)::numeric(10,2) from generate_series(1, 250) g;');
    psql('src', "create table public.notes (id int primary key, body text); insert into public.notes values (1, 'synthetic note é ü 漢');");
    const before = psql('src', 'select (select count(*) from public.orders) || \'/\' || (select sum(net) from public.orders) || \'/\' || (select count(*) from auth.users) || \'/\' || (select body from public.notes)');
    // the service's dumpDatabase, with pg_dump run inside the container (same arguments, same libpq variables)
    const spawnImpl = (bin, args, opts) => spawn('docker', ['exec', ...['PGHOST', 'PGPORT', 'PGUSER', 'PGPASSWORD', 'PGDATABASE', 'PGSSLMODE'].flatMap((k) => ['-e', `${k}=${k === 'PGHOST' ? 'localhost' : opts.env[k]}`]), C, bin, ...args], { stdio: opts.stdio });
    const dump = await dumpDatabase({ databaseUrl: `postgresql://postgres:${PW}@db.local:5432/src?sslmode=disable`, schemas: ['public', 'auth'], spawnImpl });
    assert.equal(dump.subarray(0, 5).toString(), 'PGDMP', 'a pg_dump custom-format archive');
    const passphrase = 'synthetic drill passphrase 2026'; const k = createOwnerKey(passphrase);
    await writeFile(join(dir, 'cle-privee-nordla.json'), k.keyFileText);
    const file = join(dir, 'nordla-db-20261203T020000Z.nbk');
    await writeFile(file, sealBundle([{ path: 'database/nordla.dump', data: dump }], k.publicKeyPem, { source: 'database' }));
    assert.equal((await verify([file], { log: () => {} })).bad, 0, 'checked without the passphrase');
    await restore(file, join(dir, 'out'), join(dir, 'cle-privee-nordla.json'), { ask: async () => passphrase, log: () => {} });
    const restored = await readFile(join(dir, 'out', 'database', 'nordla.dump'));
    assert.ok(restored.equals(dump), 'the opened dump is byte for byte the dumped one');
    const r = docker(['exec', '-i', '-e', `PGPASSWORD=${PW}`, C, 'pg_restore', '-U', 'postgres', '-d', 'dst', '--no-owner', '--clean', '--if-exists', '--exit-on-error'], restored);
    assert.equal(r.status, 0, String(r.stderr));
    const after = psql('dst', 'select (select count(*) from public.orders) || \'/\' || (select sum(net) from public.orders) || \'/\' || (select count(*) from auth.users) || \'/\' || (select body from public.notes)');
    assert.equal(after, before);
  } finally { docker(['rm', '-f', C]); await rm(dir, { recursive: true, force: true }); }
});
