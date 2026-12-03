#!/usr/bin/env node
// Nordla backups, on the OWNER's PC. The passphrase is only ever TYPED here (hidden, never echoed): it is never an argument, an environment
// variable, a file or a log line, so it never reaches a terminal history, Railway or this repository.
//
//   node tools/nordla-backup/cli.mjs keygen  <folder>                        creates the owner key: <folder>/cle-privee-nordla.json (encrypted with
//                                                                            your passphrase) and <folder>/cle-publique-nordla.pem (give THIS one to Railway)
//   node tools/nordla-backup/cli.mjs verify  <file.nbk|folder> ...           checks archives WITHOUT the passphrase: format, date, key, no changed byte
//   node tools/nordla-backup/cli.mjs restore <file.nbk> <emptyFolder> --key <cle-privee-nordla.json>
//                                                                            asks the passphrase, opens, checks every file, writes into an EMPTY folder
//   node tools/nordla-backup/cli.mjs pull    <folder>                        downloads the archives the PC does not have yet, then verifies them
//                                                                            (run through `railway run ... -s nordla-backup`, which provides the read token)
import { existsSync } from 'node:fs';
import { mkdir, readdir, readFile, rename, stat, writeFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { dirname, join, resolve, sep } from 'node:path';
import { pathToFileURL } from 'node:url';
import { createOwnerKey, inspectBundle, MIN_PASSPHRASE, openBundle, unlockOwnerKey } from '../../src/backup/nbk.js';
import { packFolder, checkBundle, bundleSha256 } from '../../src/backup/volume-import.js';

const sha256 = (b) => createHash('sha256').update(b).digest('hex');
const NAME = /^[a-z0-9][a-z0-9-]{0,40}-\d{8}T\d{6}Z\.nbk$/;

/** Reads a secret from the keyboard without echo. Refuses anything but a real terminal (no pipe, no file, no argument). */
export function readHidden(question, { stdin = process.stdin, stdout = process.stdout } = {}) {
  if (!stdin.isTTY || typeof stdin.setRawMode !== 'function') return Promise.reject(Object.assign(new Error('the passphrase must be typed in a terminal window (no pipe, no file, no argument)'), { code: 'NOT_A_TERMINAL' }));
  return new Promise((resolveP, reject) => {
    let value = ''; stdout.write(question);
    const done = (err) => { stdin.setRawMode(false); stdin.pause(); stdin.off('data', onData); stdout.write('\n'); if (err) reject(err); else resolveP(value); };
    const onData = (buf) => {
      for (const ch of buf.toString('utf8')) {
        if (ch === '\r' || ch === '\n') return done();
        if (ch === '\u0003') return done(Object.assign(new Error('cancelled'), { code: 'CANCELLED' }));
        if (ch === '\u0008' || ch === '\u007f') { value = value.slice(0, -1); continue; }
        if (ch >= ' ') value += ch;
      }
    };
    stdin.setRawMode(true); stdin.resume(); stdin.on('data', onData);
  });
}

export async function keygen(folder, { ask = readHidden, log = console.log } = {}) {
  const dir = resolve(folder); const priv = join(dir, 'cle-privee-nordla.json'); const pub = join(dir, 'cle-publique-nordla.pem');
  if (existsSync(priv) || existsSync(pub)) throw Object.assign(new Error(`a key already exists in ${dir}: nothing overwritten (a new key could not open the old archives)`), { code: 'KEY_EXISTS' });
  log(`Choose a passphrase of at least ${MIN_PASSPHRASE} characters. Write it on paper and in your password manager: without it no archive can ever be opened.`);
  const a = await ask('Passphrase (hidden): '); const b = await ask('Same passphrase again (hidden): ');
  if (a !== b) throw Object.assign(new Error('the two entries differ: nothing created'), { code: 'PASSPHRASE_MISMATCH' });
  const k = createOwnerKey(a);
  await mkdir(dir, { recursive: true });
  await writeFile(priv, k.keyFileText, { flag: 'wx' }); await writeFile(pub, k.publicKeyPem, { flag: 'wx' });
  log(`Owner key created. Fingerprint: ${k.fingerprint}`);
  log(`  private (encrypted with your passphrase): ${priv}  - keep a second copy on a USB key; never upload it to a server`);
  log(`  public (give it to Railway as NORDLA_BACKUP_PUBLIC_KEY): ${pub}`);
  return { fingerprint: k.fingerprint, priv, pub };
}

async function archivesIn(target) {
  const s = await stat(target);
  if (!s.isDirectory()) return [target];
  const out = []; const walk = async (d) => { for (const e of await readdir(d, { withFileTypes: true })) { const f = join(d, e.name); if (e.isDirectory()) await walk(f); else if (e.name.endsWith('.nbk')) out.push(f); } };
  await walk(target); return out.sort();
}

export async function verify(targets, { log = console.log } = {}) {
  let bad = 0; const rows = [];
  for (const t of targets) for (const f of await archivesIn(resolve(t))) {
    const buf = await readFile(f); let r;
    try { r = inspectBundle(buf); } catch (e) { bad += 1; log(`BAD  ${f}: ${e.code}`); continue; }
    const side = await readFile(`${f}.sha256`, 'utf8').catch(() => null); const sideOk = side === null ? null : side.split(/\s+/)[0] === sha256(buf);
    const ok = r.intact && sideOk !== false; if (!ok) bad += 1;
    rows.push({ file: f, ...r, sidecar: sideOk });
    log(`${ok ? 'OK  ' : 'BAD '} ${f}  ${r.created_at}  ${r.source}  key ${r.key_fingerprint}  ${r.file_count} file(s)  ${Math.round(r.bytes / 1024)} KiB${sideOk === false ? '  (checksum file differs)' : ''}`);
  }
  return { bad, rows };
}

export async function restore(file, target, keyFile, { ask = readHidden, log = console.log } = {}) {
  const out = resolve(target);
  if (existsSync(out) && (await readdir(out)).length) throw Object.assign(new Error(`${out} is not empty: a restore never overwrites`), { code: 'TARGET_NOT_EMPTY' });
  const key = unlockOwnerKey(await readFile(resolve(keyFile), 'utf8'), await ask('Passphrase (hidden): '));
  const { header, files } = openBundle(await readFile(resolve(file)), key);
  for (const f of files) {
    const dest = resolve(out, ...f.path.split('/'));
    if (!dest.startsWith(out + sep)) throw Object.assign(new Error('a path leaves the target folder: refused'), { code: 'BAD_PATH' });
    await mkdir(dirname(dest), { recursive: true }); await writeFile(dest, f.data, { flag: 'wx' });
    if (sha256(await readFile(dest)) !== f.sha256) throw Object.assign(new Error(`written file differs: ${f.path}`), { code: 'WRITE_CHECK_FAILED' });
  }
  log(`Restored ${files.length} file(s) from ${header.source} (${header.created_at}) into ${out}; every file matches its checksum.`);
  return { files: files.length, header };
}

/** Packs a folder opened by `restore` (the nordla-app volume files) into ONE bundle for src/backup/volume-import.js. The bundle is PLAIN data: erase it after the import. Never overwrites. */
export async function volumePack(openedFolder, bundleFile, { log = console.log } = {}) {
  const out = resolve(bundleFile);
  if (existsSync(out)) throw Object.assign(new Error(`${out} already exists: nothing overwritten`), { code: 'BUNDLE_EXISTS' });
  const buf = await packFolder(openedFolder); await mkdir(dirname(out), { recursive: true }); await writeFile(out, buf, { flag: 'wx' });
  const { files, tree } = checkBundle(buf); const sha256 = bundleSha256(buf);
  log(`Bundle written: ${out} (${Math.round(buf.length / 1024)} KiB, ${files.length} file(s)). It is NOT encrypted: send it only through the restore step, then delete it.
Bundle SHA-256 (pass it to the import as --sha256): ${sha256}
Tree fingerprint (the import prints the same one): ${tree}`);
  return { file: out, bytes: buf.length, sha256, tree, files: files.length };
}

export async function pull(folder,{ env = process.env, fetchImpl = fetch, log = console.log } = {}) {
  const token = String(env.NORDLA_BACKUP_READ_TOKEN ?? ''); const host = String(env.NORDLA_BACKUP_URL ?? (env.RAILWAY_PUBLIC_DOMAIN ? `https://${env.RAILWAY_PUBLIC_DOMAIN}` : ''));
  if (token.length < 32 || !(/^https:\/\//.test(host) || /^http:\/\/(127\.0\.0\.1|localhost)(:\d+)?$/.test(host))) throw Object.assign(new Error('run this through `railway run -s nordla-backup ...` (it provides the read token and the service address)'), { code: 'NOT_CONFIGURED' });
  const h = { authorization: `Bearer ${token}` };
  const list = await fetchImpl(`${host}/archives`, { headers: h }); if (!list.ok) throw Object.assign(new Error(`archive list refused (HTTP ${list.status})`), { code: 'LIST_REFUSED' });
  const { archives, key_fingerprint: fp } = await list.json(); let got = 0;
  for (const a of archives) {
    if (!['database', 'volumes'].includes(a.kind) || !NAME.test(a.name)) continue;
    const dest = join(resolve(folder), a.kind, a.name); if (existsSync(dest)) continue;
    const r = await fetchImpl(`${host}/archives/${a.kind}/${a.name}`, { headers: h }); if (!r.ok) { log(`skip ${a.name}: HTTP ${r.status}`); continue; }
    const buf = Buffer.from(await r.arrayBuffer());
    if (a.sha256 && sha256(buf) !== a.sha256) { log(`BAD download ${a.name}: checksum differs, not kept`); continue; }
    const info = inspectBundle(buf); if (!info.intact || info.key_fingerprint !== fp) { log(`BAD download ${a.name}: not intact or other key, not kept`); continue; }
    await mkdir(dirname(dest), { recursive: true }); await writeFile(`${dest}.tmp`, buf); await rename(`${dest}.tmp`, dest); await writeFile(`${dest}.sha256`, `${sha256(buf)}  ${a.name}\n`);
    got += 1; log(`new  ${a.kind}/${a.name}  ${Math.round(buf.length / 1024)} KiB`);
  }
  log(`${got} new archive(s); ${archives.length} on the server (key ${fp}).`);
  return { got, total: archives.length };
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const [cmd, ...rest] = process.argv.slice(2);
  const run = async () => {
    if (cmd === 'keygen' && rest[0]) return keygen(rest[0]);
    if (cmd === 'verify' && rest.length) { const r = await verify(rest); if (r.bad) process.exitCode = 2; return r; }
    if (cmd === 'restore' && rest.length >= 4 && rest[2] === '--key') return restore(rest[0], rest[1], rest[3]);
    if (cmd === 'pull' && rest[0]) return pull(rest[0]);
    if (cmd === 'volume-pack' && rest.length >= 2) return volumePack(rest[0], rest[1]);
    console.log('usage: keygen <folder> | verify <file|folder>... | restore <file.nbk> <emptyFolder> --key <cle-privee-nordla.json> | pull <folder> | volume-pack <openedFolder> <bundle.nvb>'); process.exitCode = 1; return null;
  };
  run().catch((e) => { console.error(`Error (${e.code ?? 'ERROR'}): ${e.message}`); process.exitCode = 1; });
}
