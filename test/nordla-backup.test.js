// Nordla encrypted backups (owner public key): key file, sealed archives, backup service, nordla-app volume push, owner CLI.
// SYNTHETIC data only. The test passphrase below is a test value, never a real one.
import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { mkdtemp, mkdir, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createOwnerKey, fingerprintOf, inspectBundle, openBundle, sealBundle, unlockOwnerKey } from '../src/backup/nbk.js';
import { backupConfig, createBackupHandler, nextRunAt, prune, runDatabaseBackup } from '../src/backup/service.js';
import { pushConfig, pushVolumeBackup } from '../src/backup/push.js';
import { scheduleBackups } from '../src/sourcing/server/index.js';
import { keygen, pull, readHidden, restore, verify } from '../tools/nordla-backup/cli.mjs';

const PASS = 'synthetic test passphrase - not a real one';
const OWNER = createOwnerKey(PASS);
const OTHER = createOwnerKey('another synthetic passphrase 0123');
const tmp = (p) => mkdtemp(join(tmpdir(), p));
const listen = (handler) => new Promise((r) => { const s = http.createServer(handler).listen(0, '127.0.0.1', () => r({ s, url: `http://127.0.0.1:${s.address().port}` })); });
const quiet = () => {};

test('BK-1 owner key: the passphrase opens it, a wrong one does not; the file holds neither the passphrase nor a readable private key', () => {
  assert.equal(unlockOwnerKey(OWNER.keyFileText, PASS).fingerprint, OWNER.fingerprint);
  assert.throws(() => unlockOwnerKey(OWNER.keyFileText, `${PASS}x`), { code: 'WRONG_PASSPHRASE' });
  assert.throws(() => createOwnerKey('too short'), { code: 'PASSPHRASE_TOO_SHORT' });
  assert.ok(!OWNER.keyFileText.includes(PASS) && !OWNER.keyFileText.includes('PRIVATE KEY'));
  const changed = JSON.parse(OWNER.keyFileText); changed.ciphertext = `A${changed.ciphertext.slice(1)}`;
  assert.throws(() => unlockOwnerKey(JSON.stringify(changed), PASS), { code: 'WRONG_PASSPHRASE' });
});

test('BK-2 archive: sealed with the public key only, opened with key + passphrase; names and data never in clear; any change refused', () => {
  const files = [{ path: 'database/nordla.dump', data: Buffer.from('synthetic dump bytes') }, { path: 'storage/finance-inbox/facture-test.pdf', data: Buffer.from('%PDF synthetic') }];
  const buf = sealBundle(files, OWNER.publicKeyPem, { source: 'database' });
  assert.ok(!buf.includes(Buffer.from('facture-test')) && !buf.includes(Buffer.from('synthetic dump')), 'no file name or content in clear');
  const info = inspectBundle(buf);
  assert.deepEqual({ intact: info.intact, source: info.source, key: info.key_fingerprint, n: info.file_count }, { intact: true, source: 'database', key: OWNER.fingerprint, n: 2 });
  const opened = openBundle(buf, unlockOwnerKey(OWNER.keyFileText, PASS));
  assert.deepEqual(opened.files.map((f) => [f.path, f.data.toString()]), files.map((f) => [f.path, f.data.toString()]));
  const bad = Buffer.from(buf); bad[bad.length - 40] ^= 1;
  assert.equal(inspectBundle(bad).intact, false);
  assert.throws(() => openBundle(bad, unlockOwnerKey(OWNER.keyFileText, PASS)), { code: 'BACKUP_DAMAGED' });
  assert.throws(() => openBundle(buf, unlockOwnerKey(OTHER.keyFileText, 'another synthetic passphrase 0123')), { code: 'WRONG_KEY' });
  assert.throws(() => sealBundle([{ path: '../x', data: Buffer.from('a') }], OWNER.publicKeyPem), { code: 'BAD_PATH' });
});

function serviceEnv(root, extra = {}) {
  return { NORDLA_BACKUP_DIR: root, NORDLA_BACKUP_PUBLIC_KEY: OWNER.publicKeyPem, NORDLA_BACKUP_DATABASE_URL: 'postgresql://user:secret@db.invalid:5432/postgres', SUPABASE_URL: 'https://ref.supabase.invalid', SUPABASE_SERVICE_ROLE_KEY: 'service-role-synthetic-0123456789', NORDLA_BACKUP_READ_TOKEN: 'r'.repeat(40), NORDLA_BACKUP_PUSH_TOKEN: 'p'.repeat(40), NORDLA_BACKUP_KEEP: '2', ...extra };
}

test('BK-3 service settings: every missing piece is named, values never; same token for read and push refused', () => {
  const c = backupConfig({});
  assert.equal(c.ok, false); for (const k of ['NORDLA_BACKUP_PUBLIC_KEY', 'NORDLA_BACKUP_DATABASE_URL', 'NORDLA_BACKUP_READ_TOKEN', 'NORDLA_BACKUP_PUSH_TOKEN']) assert.ok(c.missing.includes(k), k);
  assert.equal(backupConfig(serviceEnv('/b', { NORDLA_BACKUP_PUSH_TOKEN: 'r'.repeat(40) })).ok, false);
  assert.equal(backupConfig(serviceEnv('/b')).cfg.fingerprint, OWNER.fingerprint);
  assert.equal(nextRunAt(new Date('2026-12-03T01:00:00Z'), 2).toISOString(), '2026-12-03T02:00:00.000Z');
  assert.equal(nextRunAt(new Date('2026-12-03T03:00:00Z'), 2).toISOString(), '2026-12-04T02:00:00.000Z');
});

test('BK-4 database run: dump + every storage object sealed into one archive; only the newest N kept', async () => {
  const root = await tmp('bk-root-');
  // a fake Supabase Storage: one bucket, a folder, two objects
  const store = { 'finance-inbox': { '': [{ name: 'inbox', id: null }, { name: 'a.pdf', id: '1' }], inbox: [{ name: 'b.pdf', id: '2' }] } };
  const { s, url } = await listen(async (req, res) => {
    if (req.headers.authorization !== 'Bearer service-role-synthetic-0123456789') { res.writeHead(401); return res.end(); }
    if (req.url === '/storage/v1/bucket') { res.end(JSON.stringify([{ id: 'finance-inbox', public: false }])); return; }
    if (req.url.startsWith('/storage/v1/object/list/')) { let b = ''; for await (const c of req) b += c; const { prefix, offset } = JSON.parse(b); res.end(JSON.stringify(offset ? [] : store['finance-inbox'][prefix] ?? [])); return; }
    if (req.url.startsWith('/storage/v1/object/finance-inbox/')) { res.end(`content of ${decodeURIComponent(req.url.split('/finance-inbox/')[1])}`); return; }
    res.writeHead(404); res.end();
  });
  try {
    const cfg = backupConfig(serviceEnv(root, { SUPABASE_URL: url })).cfg;
    let t = Date.parse('2026-12-03T02:00:00Z');
    for (let i = 0; i < 3; i += 1) { t += 1000; await runDatabaseBackup(cfg, { dump: async ({ schemas }) => Buffer.from(`PGDMP synthetic ${schemas.join(',')}`), now: () => new Date(t) }); }
    const names = (await readdir(join(root, 'database'))).filter((n) => n.endsWith('.nbk'));
    assert.equal(names.length, 2, 'keeps the newest 2');
    const opened = openBundle(await readFile(join(root, 'database', names.sort().at(-1))), unlockOwnerKey(OWNER.keyFileText, PASS));
    const paths = opened.files.map((f) => f.path).sort();
    assert.deepEqual(paths, ['database/README.json', 'database/nordla.dump', 'storage/finance-inbox/a.pdf', 'storage/finance-inbox/inbox/b.pdf']);
    assert.equal(opened.files.find((f) => f.path === 'storage/finance-inbox/inbox/b.pdf').data.toString(), 'content of inbox/b.pdf');
    assert.match(opened.files.find((f) => f.path === 'database/nordla.dump').data.toString(), /public,auth,storage,supabase_migrations/);
  } finally { s.close(); await rm(root, { recursive: true, force: true }); }
});

test('BK-5 service HTTP: push needs the push token and a sound archive for THIS key; reading needs the read token; ciphertext only', async () => {
  const root = await tmp('bk-http-');
  const cfg = backupConfig(serviceEnv(root)).cfg;
  const { s, url } = await listen(createBackupHandler(cfg, { now: () => new Date('2026-12-03T02:00:00Z') }));
  const call = (path, { method = 'GET', token, body } = {}) => fetch(url + path, { method, headers: token ? { authorization: `Bearer ${token}` } : {}, body });
  try {
    const good = sealBundle([{ path: 'cases/c1.json', data: Buffer.from('{"synthetic":true}') }], OWNER.publicKeyPem, { source: 'nordla-app-volume' });
    assert.equal((await call('/push/nordla-app', { method: 'POST', body: good })).status, 401);
    assert.equal((await call('/push/nordla-app', { method: 'POST', token: 'r'.repeat(40), body: good })).status, 401, 'the read token cannot write');
    assert.equal((await call('/push/nordla-app', { method: 'POST', token: 'p'.repeat(40), body: Buffer.from('plain text') })).status, 400);
    assert.equal((await call('/push/nordla-app', { method: 'POST', token: 'p'.repeat(40), body: sealBundle([{ path: 'x', data: Buffer.from('x') }], OTHER.publicKeyPem) })).status, 400, 'sealed for another key');
    const ok = await call('/push/nordla-app', { method: 'POST', token: 'p'.repeat(40), body: good }); assert.equal(ok.status, 201);
    assert.equal((await call('/archives')).status, 401); assert.equal((await call('/archives', { token: 'p'.repeat(40) })).status, 401, 'the push token cannot read');
    const list = await (await call('/archives', { token: 'r'.repeat(40) })).json();
    assert.equal(list.archives.length, 1); assert.equal(list.key_fingerprint, OWNER.fingerprint);
    const dl = Buffer.from(await (await call(`/archives/volumes/${list.archives[0].name}`, { token: 'r'.repeat(40) })).arrayBuffer());
    assert.ok(dl.equals(good), 'the stored bytes are exactly the sealed archive');
    assert.equal((await call('/archives/volumes/..%2F..%2Fetc%2Fpasswd', { token: 'r'.repeat(40) })).status, 404);
    assert.equal((await call('/healthz')).status, 200);
  } finally { s.close(); await rm(root, { recursive: true, force: true }); }
});

test('BK-6 nordla-app: its data directory is sealed for the public key and received by the backup service; the scheduler uses that mode without any passphrase', async () => {
  const root = await tmp('bk-svc-'); const data = await tmp('bk-data-');
  await mkdir(join(data, 'cases'), { recursive: true }); await writeFile(join(data, 'cases', 'c1.json'), '{"synthetic":1}'); await writeFile(join(data, 'workspace.json'), '{"rev":3}'); await writeFile(join(data, 'x.tmp'), 'ignored');
  const cfg = backupConfig(serviceEnv(root)).cfg;
  const { s, url } = await listen(createBackupHandler(cfg));
  const env = { NORDLA_BACKUP_PUBLIC_KEY: OWNER.publicKeyPem, NORDLA_BACKUP_PUSH_URL: url, NORDLA_BACKUP_PUSH_TOKEN: 'p'.repeat(40) };
  try {
    assert.equal(pushConfig({ ...env, NORDLA_BACKUP_PUSH_URL: 'http://backup.example.com' }), null, 'plain http over the internet is refused');
    assert.ok(pushConfig({ ...env, NORDLA_BACKUP_PUSH_URL: 'http://nordla-backup.railway.internal:8080' }), 'Railway private network allowed');
    const r = await pushVolumeBackup({ dir: data, env });
    assert.equal(r.files, 2);
    const logs = []; const sch = scheduleBackups({ env, dir: data, log: (m) => logs.push(m), firstDelayMs: 3_600_000, everyMs: 86_400_000 });
    try { assert.match(logs.join('\n'), /sealed for the owner's public key/); const again = await sch.runNow(); assert.equal(again.files, 2); } finally { sch.stop(); }
    const names = (await readdir(join(root, 'volumes'))).filter((n) => n.endsWith('.nbk')).sort();
    assert.ok(names.length >= 1);
    const opened = openBundle(await readFile(join(root, 'volumes', names.at(-1))), unlockOwnerKey(OWNER.keyFileText, PASS));
    assert.deepEqual(opened.files.map((f) => f.path).sort(), ['cases/c1.json', 'workspace.json']);
    const none = []; scheduleBackups({ env: {}, dir: data, log: (m) => none.push(m) }); assert.match(none.join(''), /NOT scheduled/);
  } finally { s.close(); await rm(root, { recursive: true, force: true }); await rm(data, { recursive: true, force: true }); }
});

test('BK-7 owner CLI: keygen (typed twice, never overwrites), verify without passphrase, restore into an empty folder only, pull new archives', async () => {
  const keys = await tmp('bk-keys-'); const pc = await tmp('bk-pc-'); const root = await tmp('bk-root2-'); const out = await tmp('bk-out-');
  try {
    const typed = [PASS, PASS]; const k = await keygen(keys, { ask: async () => typed.shift(), log: quiet });
    await assert.rejects(keygen(keys, { ask: async () => PASS, log: quiet }), { code: 'KEY_EXISTS' });
    const mism = [PASS, `${PASS}!`]; await assert.rejects(keygen(await tmp('bk-k2-'), { ask: async () => mism.shift(), log: quiet }), { code: 'PASSPHRASE_MISMATCH' });
    const pub = await readFile(k.pub, 'utf8'); assert.equal(fingerprintOf(pub), k.fingerprint);
    // a service sealed for THIS new key, and the PC pulls from it
    const cfg = backupConfig(serviceEnv(root, { NORDLA_BACKUP_PUBLIC_KEY: pub })).cfg;
    const { s, url } = await listen(createBackupHandler(cfg));
    try {
      const sealed = sealBundle([{ path: 'cases/c1.json', data: Buffer.from('{"synthetic":1}') }], pub, { source: 'nordla-app-volume' });
      assert.equal((await fetch(`${url}/push/nordla-app`, { method: 'POST', headers: { authorization: `Bearer ${'p'.repeat(40)}` }, body: sealed })).status, 201);
      const env = { NORDLA_BACKUP_READ_TOKEN: 'r'.repeat(40), NORDLA_BACKUP_URL: url };
      assert.equal((await pull(join(pc, 'archives'), { env, log: quiet })).got, 1);
      assert.equal((await pull(join(pc, 'archives'), { env, log: quiet })).got, 0, 'nothing downloaded twice');
      await assert.rejects(pull(join(pc, 'archives'), { env: { NORDLA_BACKUP_URL: url }, log: quiet }), { code: 'NOT_CONFIGURED' });
    } finally { s.close(); }
    const v = await verify([join(pc, 'archives')], { log: quiet }); assert.equal(v.bad, 0); assert.equal(v.rows.length, 1);
    const file = v.rows[0].file;
    const r = await restore(file, join(out, 'r1'), k.priv, { ask: async () => PASS, log: quiet });
    assert.equal(r.files, 1); assert.equal(await readFile(join(out, 'r1', 'cases', 'c1.json'), 'utf8'), '{"synthetic":1}');
    await assert.rejects(restore(file, join(out, 'r1'), k.priv, { ask: async () => PASS, log: quiet }), { code: 'TARGET_NOT_EMPTY' });
    await assert.rejects(restore(file, join(out, 'r2'), k.priv, { ask: async () => 'wrong passphrase, synthetic', log: quiet }), { code: 'WRONG_PASSPHRASE' });
    assert.equal(existsSync(join(out, 'r2', 'cases')), false, 'nothing written on a refusal');
    // the passphrase is only ever typed: no pipe, no file, no argument
    await assert.rejects(readHidden('x', { stdin: { isTTY: false }, stdout: { write: () => {} } }), { code: 'NOT_A_TERMINAL' });
    // nothing in the PC folder or the key folder contains the passphrase
    for (const d of [keys, pc]) for (const f of await readdir(d, { recursive: true })) { const p = join(d, f); if (p.endsWith('.json') || p.endsWith('.pem') || p.endsWith('.sha256')) assert.ok(!(await readFile(p, 'utf8')).includes(PASS), p); }
  } finally { for (const d of [keys, pc, root, out]) await rm(d, { recursive: true, force: true }); }
});

test('BK-8 prune ignores anything that is not an archive name', async () => {
  const d = await tmp('bk-prune-');
  try { for (const n of ['nordla-db-20261201T020000Z.nbk', 'nordla-db-20261202T020000Z.nbk', 'nordla-db-20261203T020000Z.nbk', 'notes.txt']) await writeFile(join(d, n), 'x'); await prune(d, 1); assert.deepEqual((await readdir(d)).sort(), ['nordla-db-20261203T020000Z.nbk', 'notes.txt']); }
  finally { await rm(d, { recursive: true, force: true }); }
});

