// Nordla encrypted backups (NBK2). The servers hold ONLY the owner's PUBLIC key: they can seal an archive, never open one.
// The owner's private key lives in a file on the owner's PC, itself encrypted with a passphrase that only the owner types
// (never stored in code, variables, logs or command lines). Opening an archive needs that file AND that passphrase.
//
// Archive  = 'NBK2' | u32 header length | header JSON (no file names, no data) | AES-256-GCM ciphertext | 16-byte tag
//   header = { format, version, created_at, source, key_fingerprint, wrapped_key (RSA-OAEP-SHA256 of a fresh 32-byte key), iv,
//              file_count, plain_bytes, ciphertext_sha256 }   (the header is authenticated as GCM additional data)
//   plain  = gzip(JSON { files: [{ path, sha256, data (base64) }] })  - names and contents are only ever inside the ciphertext.
// Owner key file = JSON { format: 'nordla-owner-key', version, public_key (PEM), fingerprint, kdf: scrypt params + salt, iv, tag, ciphertext }
//   where ciphertext = AES-256-GCM(scrypt(passphrase), PKCS#8 DER of the RSA-4096 private key).
import { createCipheriv, createDecipheriv, createHash, createPrivateKey, createPublicKey, generateKeyPairSync, privateDecrypt, publicEncrypt, randomBytes, scryptSync, constants } from 'node:crypto';
import { gunzipSync, gzipSync } from 'node:zlib';

export class BackupCryptoError extends Error { constructor(code, message) { super(message); this.name = 'BackupCryptoError'; this.code = code; } }
const MAGIC = Buffer.from('NBK2'); const FORMAT = 'nordla-backup'; const VERSION = 2; const KEY_FORMAT = 'nordla-owner-key';
export const MIN_PASSPHRASE = 16;
const SCRYPT = { N: 1 << 17, r: 8, p: 1, maxmem: 256 * 1024 * 1024 };
const sha256 = (b) => createHash('sha256').update(b).digest('hex');
const OAEP = (key) => ({ key, padding: constants.RSA_PKCS1_OAEP_PADDING, oaepHash: 'sha256' });

/** Short, stable identifier of a public key (what an archive says it was sealed for). */
export function fingerprintOf(publicKeyPem) { return sha256(createPublicKey(publicKeyPem).export({ type: 'spki', format: 'der' })).slice(0, 32); }

/** A public key given to a server: must be an RSA key of at least 3072 bits, PEM. Returns the normalised PEM or throws. */
export function checkPublicKey(pem) {
  let k; try { k = createPublicKey(String(pem ?? '')); } catch { throw new BackupCryptoError('BACKUP_PUBLIC_KEY_INVALID', 'the backup public key is not a valid PEM public key'); }
  if (k.asymmetricKeyType !== 'rsa' || (k.asymmetricKeyDetails?.modulusLength ?? 0) < 3072) throw new BackupCryptoError('BACKUP_PUBLIC_KEY_WEAK', 'the backup public key must be RSA, 3072 bits or more');
  return k.export({ type: 'spki', format: 'pem' });
}

/** Owner key pair. The passphrase is used here and forgotten: only its scrypt-derived key encrypts the private key. */
export function createOwnerKey(passphrase) {
  if (typeof passphrase !== 'string' || passphrase.length < MIN_PASSPHRASE) throw new BackupCryptoError('PASSPHRASE_TOO_SHORT', `the passphrase must have at least ${MIN_PASSPHRASE} characters`);
  const { publicKey, privateKey } = generateKeyPairSync('rsa', { modulusLength: 4096 });
  const publicPem = publicKey.export({ type: 'spki', format: 'pem' });
  const salt = randomBytes(16); const iv = randomBytes(12);
  const kek = scryptSync(passphrase, salt, 32, SCRYPT);
  const c = createCipheriv('aes-256-gcm', kek, iv); c.setAAD(Buffer.from(KEY_FORMAT));
  const ct = Buffer.concat([c.update(privateKey.export({ type: 'pkcs8', format: 'der' })), c.final()]);
  const file = { format: KEY_FORMAT, version: 1, public_key: publicPem, fingerprint: fingerprintOf(publicPem), kdf: { name: 'scrypt', N: SCRYPT.N, r: SCRYPT.r, p: SCRYPT.p, salt: salt.toString('base64') }, cipher: 'aes-256-gcm', iv: iv.toString('base64'), tag: c.getAuthTag().toString('base64'), ciphertext: ct.toString('base64') };
  return { publicKeyPem: publicPem, fingerprint: file.fingerprint, keyFileText: `${JSON.stringify(file, null, 1)}\n` };
}

/** The private key from the owner's key file and passphrase. A wrong passphrase or a changed file is refused (GCM). */
export function unlockOwnerKey(keyFileText, passphrase) {
  let f; try { f = JSON.parse(String(keyFileText)); } catch { throw new BackupCryptoError('KEY_FILE_INVALID', 'the key file is not a Nordla owner key'); }
  if (f?.format !== KEY_FORMAT || f.kdf?.name !== 'scrypt') throw new BackupCryptoError('KEY_FILE_INVALID', 'the key file is not a Nordla owner key');
  const kek = scryptSync(String(passphrase ?? ''), Buffer.from(f.kdf.salt, 'base64'), 32, { N: f.kdf.N, r: f.kdf.r, p: f.kdf.p, maxmem: SCRYPT.maxmem });
  try {
    const d = createDecipheriv('aes-256-gcm', kek, Buffer.from(f.iv, 'base64')); d.setAAD(Buffer.from(KEY_FORMAT)); d.setAuthTag(Buffer.from(f.tag, 'base64'));
    const der = Buffer.concat([d.update(Buffer.from(f.ciphertext, 'base64')), d.final()]);
    const key = createPrivateKey({ key: der, format: 'der', type: 'pkcs8' });
    if (fingerprintOf(createPublicKey(key).export({ type: 'spki', format: 'pem' })) !== f.fingerprint) throw new Error('fingerprint');
    return { key, fingerprint: f.fingerprint };
  } catch { throw new BackupCryptoError('WRONG_PASSPHRASE', 'wrong passphrase, or the key file was changed: nothing was opened'); }
}

/** Seals files for the owner's public key. `files` = [{ path, data: Buffer }]. `source` = a short label (e.g. 'database', 'nordla-app-volume'). */
export function sealBundle(files, publicKeyPem, { source = 'unknown', now = new Date() } = {}) {
  const pub = checkPublicKey(publicKeyPem);
  const list = files.map((f) => { if (typeof f.path !== 'string' || !f.path || f.path.includes('..') || f.path.startsWith('/') || /^[A-Za-z]:/.test(f.path)) throw new BackupCryptoError('BAD_PATH', 'a bundled path must be relative, without ..'); const data = Buffer.from(f.data); return { path: f.path.replace(/\\/g, '/'), sha256: sha256(data), data: data.toString('base64') }; });
  const plain = gzipSync(Buffer.from(JSON.stringify({ files: list })));
  const dataKey = randomBytes(32); const iv = randomBytes(12);
  const head = { format: FORMAT, version: VERSION, created_at: now.toISOString(), source: String(source).slice(0, 64), key_fingerprint: fingerprintOf(pub), wrapped_key: publicEncrypt(OAEP(createPublicKey(pub)), dataKey).toString('base64'), iv: iv.toString('base64'), file_count: list.length, plain_bytes: list.reduce((s, f) => s + Buffer.byteLength(f.data, 'base64'), 0) };
  // the ciphertext hash cannot be in the authenticated header (it depends on it): it is written in a second, unauthenticated field below
  const aad = Buffer.from(JSON.stringify(head));
  const c = createCipheriv('aes-256-gcm', dataKey, iv); c.setAAD(aad);
  const ct = Buffer.concat([c.update(plain), c.final()]); const tag = c.getAuthTag();
  const header = Buffer.from(JSON.stringify({ ...head, ciphertext_sha256: sha256(Buffer.concat([ct, tag])) }));
  const len = Buffer.alloc(4); len.writeUInt32BE(header.length);
  return Buffer.concat([MAGIC, len, header, ct, tag]);
}

function parse(buf) {
  if (!Buffer.isBuffer(buf) || buf.length < 8 || !buf.subarray(0, 4).equals(MAGIC)) throw new BackupCryptoError('NOT_A_BACKUP', 'this file is not a Nordla backup (NBK2)');
  const n = buf.readUInt32BE(4); if (n > 64 * 1024 || 8 + n + 16 > buf.length) throw new BackupCryptoError('BACKUP_DAMAGED', 'the backup header is damaged');
  let header; try { header = JSON.parse(buf.subarray(8, 8 + n).toString('utf8')); } catch { throw new BackupCryptoError('BACKUP_DAMAGED', 'the backup header is damaged'); }
  if (header.format !== FORMAT || header.version !== VERSION) throw new BackupCryptoError('NOT_A_BACKUP', 'unknown backup format');
  const body = buf.subarray(8 + n); return { header, ct: body.subarray(0, body.length - 16), tag: body.subarray(body.length - 16), body };
}

/** What can be checked WITHOUT the key or the passphrase: format, date, source, key fingerprint, size, and that no byte changed since it was sealed. */
export function inspectBundle(buf) {
  const { header, body } = parse(buf);
  const intact = sha256(body) === header.ciphertext_sha256;
  return { intact, created_at: header.created_at, source: header.source, key_fingerprint: header.key_fingerprint, file_count: header.file_count, plain_bytes: header.plain_bytes, bytes: buf.length };
}

/** Opens a bundle with the unlocked private key. Every file is checked against its SHA-256; any change anywhere is refused, nothing half-returned. */
export function openBundle(buf, privateKey) {
  const { header, ct, tag } = parse(buf);
  const { ciphertext_sha256: _skip, ...head } = header;
  let dataKey; try { dataKey = privateDecrypt(OAEP(privateKey.key ?? privateKey), Buffer.from(header.wrapped_key, 'base64')); } catch { throw new BackupCryptoError('WRONG_KEY', `this backup was sealed for another key (${header.key_fingerprint})`); }
  let plain; try { const d = createDecipheriv('aes-256-gcm', dataKey, Buffer.from(header.iv, 'base64')); d.setAAD(Buffer.from(JSON.stringify(head))); d.setAuthTag(tag); plain = Buffer.concat([d.update(ct), d.final()]); } catch { throw new BackupCryptoError('BACKUP_DAMAGED', 'the backup was changed or damaged: nothing was opened'); }
  const { files } = JSON.parse(gunzipSync(plain).toString('utf8'));
  const out = files.map((f) => { const data = Buffer.from(f.data, 'base64'); if (sha256(data) !== f.sha256) throw new BackupCryptoError('BACKUP_DAMAGED', `checksum mismatch: ${f.path}`); return { path: f.path, sha256: f.sha256, data }; });
  if (out.length !== header.file_count) throw new BackupCryptoError('BACKUP_DAMAGED', 'file count mismatch');
  return { header: { created_at: header.created_at, source: header.source, key_fingerprint: header.key_fingerprint }, files: out };
}
