// Putting a restored volume back (disaster recovery of nordla-app's data directory).
// The owner opens the sealed archive ON THE PC (cli.mjs restore), packs the opened folder into ONE bundle file (cli.mjs volume-pack), and this script,
// run inside the nordla-app container (railway ssh), unpacks it into the EMPTY data directory. Nothing here can open a sealed archive: the bundle is
// plain data that exists only for the minutes of the restore (the PC copy is erased afterwards, see docs/infrastructure/nordla-sauvegardes-chiffrees.md).
//   bundle = gzip(JSON { format: 'nordla-volume-bundle', version: 1, created_at, files: [{ path, sha256, data (base64) }] })
//   node src/backup/volume-import.js <bundle|-> <targetDir>      ("-" = read the bundle from standard input)
import { createHash } from 'node:crypto';
import { existsSync } from 'node:fs';
import { mkdir, readdir, readFile, stat, writeFile } from 'node:fs/promises';
import { dirname, join, resolve, sep } from 'node:path';
import { pathToFileURL } from 'node:url';
import { gunzipSync, gzipSync } from 'node:zlib';

const FORMAT = 'nordla-volume-bundle'; const VERSION = 1; const MAX_FILES = 200_000;
const sha256 = (b) => createHash('sha256').update(b).digest('hex');
export class VolumeImportError extends Error { constructor(code, message) { super(message); this.name = 'VolumeImportError'; this.code = code; } }

async function listFiles(root) {
  const out = []; const walk = async (dir, rel) => { for (const e of (await readdir(dir, { withFileTypes: true })).sort((a, b) => (a.name < b.name ? -1 : 1))) { const p = rel ? `${rel}/${e.name}` : e.name; if (e.isDirectory()) await walk(join(dir, e.name), p); else if (e.isFile()) out.push(p); } };
  await walk(root, ''); return out;
}

/** The files of an (opened) folder as one bundle. Empty folders carry nothing; names never leave the folder. */
export async function packFolder(folder, { now = () => new Date() } = {}) {
  const root = resolve(folder); if (!(await stat(root)).isDirectory()) throw new VolumeImportError('NOT_A_FOLDER', `${root} is not a folder`);
  const files = [];
  for (const path of await listFiles(root)) { const data = await readFile(join(root, ...path.split('/'))); files.push({ path, sha256: sha256(data), data: data.toString('base64') }); }
  if (!files.length) throw new VolumeImportError('EMPTY_FOLDER', 'nothing to pack: the folder holds no file');
  return gzipSync(Buffer.from(JSON.stringify({ format: FORMAT, version: VERSION, created_at: now().toISOString(), files })));
}

/** Checks a bundle without writing anything: format, safe names, every checksum. Returns { files, bytes }. */
export function checkBundle(buf) {
  let doc; try { doc = JSON.parse(gunzipSync(buf).toString('utf8')); } catch { throw new VolumeImportError('BUNDLE_UNREADABLE', 'the bundle is not a readable volume bundle'); }
  if (doc?.format !== FORMAT || doc.version !== VERSION || !Array.isArray(doc.files)) throw new VolumeImportError('BUNDLE_FORMAT', 'not a Nordla volume bundle');
  if (!doc.files.length || doc.files.length > MAX_FILES) throw new VolumeImportError('BUNDLE_SIZE', 'the bundle holds no file or too many');
  const seen = new Set(); let bytes = 0; const files = [];
  for (const f of doc.files) {
    if (typeof f?.path !== 'string' || !f.path || f.path.startsWith('/') || f.path.includes('\\') || f.path.split('/').some((s) => s === '' || s === '.' || s === '..')) throw new VolumeImportError('BAD_PATH', `unsafe file name in the bundle: ${String(f?.path).slice(0, 80)}`);
    if (seen.has(f.path)) throw new VolumeImportError('DUPLICATE_PATH', `the same file twice: ${f.path}`); seen.add(f.path);
    const data = Buffer.from(String(f.data ?? ''), 'base64');
    if (sha256(data) !== f.sha256) throw new VolumeImportError('CHECKSUM', `a file does not match its checksum: ${f.path}`);
    bytes += data.length; files.push({ path: f.path, sha256: f.sha256, data });
  }
  return { files, bytes, created_at: doc.created_at ?? null };
}

/** Writes a checked bundle into an EMPTY (or missing) folder. Never overwrites, never leaves the folder. */
export async function importBundle(buf, target, { log = () => {} } = {}) {
  const out = resolve(target);
  if (existsSync(out) && (await readdir(out)).length) throw new VolumeImportError('TARGET_NOT_EMPTY', `${out} is not empty: an import never overwrites`);
  const { files, bytes, created_at } = checkBundle(buf);
  for (const f of files) {
    const dest = resolve(out, ...f.path.split('/'));
    if (!dest.startsWith(out + sep)) throw new VolumeImportError('BAD_PATH', 'a path leaves the target folder: refused');
    await mkdir(dirname(dest), { recursive: true }); await writeFile(dest, f.data, { flag: 'wx' });
    if (sha256(await readFile(dest)) !== f.sha256) throw new VolumeImportError('WRITE_CHECK_FAILED', `written file differs: ${f.path}`);
  }
  log(`Imported ${files.length} file(s), ${Math.round(bytes / 1024)} KiB (bundle of ${created_at ?? 'unknown date'}) into ${out}; every file matches its checksum.`);
  return { files: files.length, bytes };
}

async function readStdin() { const chunks = []; for await (const c of process.stdin) chunks.push(c); return Buffer.concat(chunks); }

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const [src, target] = process.argv.slice(2);
  (async () => {
    if (!src || !target) { console.log('usage: node src/backup/volume-import.js <bundle|-> <emptyTargetDir>'); process.exitCode = 1; return; }
    const buf = src === '-' ? await readStdin() : await readFile(resolve(src));
    await importBundle(buf, target, { log: console.log });
  })().catch((e) => { console.error(`Error (${e.code ?? 'ERROR'}): ${e.message}`); process.exitCode = 1; });
}
