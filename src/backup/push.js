// nordla-app side: seal the server's data directory for the owner's PUBLIC key and hand it to the backup service. Nothing here can open it.
//   NORDLA_BACKUP_PUBLIC_KEY  the owner's public key (PEM; not a secret)
//   NORDLA_BACKUP_PUSH_URL    the backup service: https://..., or http://<name>.railway.internal:<port> on Railway's private network
//   NORDLA_BACKUP_PUSH_TOKEN  write-only token of the backup service (32+ characters)
import { readdir, readFile } from 'node:fs/promises';
import { join, relative, sep } from 'node:path';
import { checkPublicKey, sealBundle } from './nbk.js';

export function pushConfig(env = process.env) {
  const key = String(env.NORDLA_BACKUP_PUBLIC_KEY ?? '').replace(/\\n/g, '\n').trim(); const url = String(env.NORDLA_BACKUP_PUSH_URL ?? '').trim(); const token = String(env.NORDLA_BACKUP_PUSH_TOKEN ?? '').trim();
  if (!key || !url || token.length < 32) return null;
  let u; try { u = new URL(url); } catch { return null; }
  const privateNet = u.protocol === 'http:' && (u.hostname.endsWith('.railway.internal') || u.hostname === '127.0.0.1' || u.hostname === 'localhost');
  if (u.protocol !== 'https:' && !privateNet) return null; // never plain http over the internet
  return { publicKeyPem: checkPublicKey(key), url: u.origin, token };
}

async function* walk(root, dir = root) {
  for (const e of (await readdir(dir, { withFileTypes: true })).sort((a, b) => (a.name < b.name ? -1 : 1))) {
    const full = join(dir, e.name);
    if (e.isDirectory()) yield* walk(root, full);
    else if (e.isFile() && !e.name.endsWith('.tmp') && !e.name.endsWith('.lock')) yield full;
  }
}

/** Seals every file of `dir` and POSTs it to <url>/push/<source>. Returns counts and the stored name (never file names or data). */
export async function pushVolumeBackup({ dir, env = process.env, source = 'nordla-app', fetchImpl = fetch, now = () => new Date() }) {
  const cfg = pushConfig(env); if (!cfg) throw Object.assign(new Error('volume backup push is not configured'), { code: 'BACKUP_PUSH_NOT_CONFIGURED' });
  const files = [];
  for await (const f of walk(dir)) files.push({ path: relative(dir, f).split(sep).join('/'), data: await readFile(f) });
  const sealed = sealBundle(files, cfg.publicKeyPem, { source: `${source}-volume`, now: now() });
  const r = await fetchImpl(`${cfg.url}/push/${source}`, { method: 'POST', headers: { authorization: `Bearer ${cfg.token}`, 'content-type': 'application/octet-stream' }, body: sealed });
  if (r.status !== 201) throw Object.assign(new Error(`the backup service refused the archive (HTTP ${r.status})`), { code: 'BACKUP_PUSH_REFUSED' });
  const body = await r.json().catch(() => ({}));
  return { files: files.length, bytes: sealed.length, stored: body.stored ?? null };
}
