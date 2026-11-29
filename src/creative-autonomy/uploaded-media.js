// LIVE_LOCAL V1: a product photo the tenant's ADMINISTRATOR imports from their own computer (simple upload, no media library).
// It produces the SAME staged shape as the Shopify-verified path (product-media.js), so the rest of the production route is untouched: the standing policy decides
// (origin ADMIN_UPLOAD_PRODUCT_PHOTO must be listed and attested in it), the ledger reserves the ceiling, the fidelity proofs run on these exact bytes.
// The administrator also states what the product IS (title, price, optional short features): those are the facts printed on the ad, nothing is invented.
import { createHash } from 'node:crypto';
import { mkdirSync, writeFileSync, existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { readImageInfo } from '../asset-library/image-info.js';
import { ADMIN_UPLOAD_ORIGIN } from './media-processing-policy.js';
import { CreativeMediaError, MEDIA_ERROR, MAX_MEDIA_BYTES, imageDecodes } from './product-media.js';

export const UPLOAD_MIN_SHORT_SIDE = 600;
export const UPLOAD_MAX_LONG_SIDE = 6000;
const tidy = (t, n) => String(t ?? '').replace(/[\u0000-\u001f\u007f]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, n);

/** Validates the bytes (type, dimensions, full decode) and the product facts typed by the administrator. Throws CreativeMediaError; never sends anything. */
export function inspectUpload({ bytes, decode = imageDecodes }) {
  if (!Buffer.isBuffer(bytes) || !bytes.length) throw new CreativeMediaError(MEDIA_ERROR.INVALID_IMAGE_BYTES, 'empty file');
  if (bytes.length > MAX_MEDIA_BYTES) throw new CreativeMediaError(MEDIA_ERROR.INVALID_IMAGE_BYTES, 'file exceeds byte limit');
  const info = readImageInfo(bytes);
  if (!info || !['image/png', 'image/jpeg', 'image/webp'].includes(info.media_type)) throw new CreativeMediaError(MEDIA_ERROR.INVALID_IMAGE_BYTES, 'only PNG, JPEG or WebP');
  if (Math.min(info.width_px, info.height_px) < UPLOAD_MIN_SHORT_SIDE || Math.max(info.width_px, info.height_px) > UPLOAD_MAX_LONG_SIDE) throw new CreativeMediaError(MEDIA_ERROR.INVALID_IMAGE_BYTES, `image must be at least ${UPLOAD_MIN_SHORT_SIDE} px on its short side and at most ${UPLOAD_MAX_LONG_SIDE} px on its long side`);
  const decoded = decode(bytes);
  if (!decoded || decoded.width_px !== info.width_px || decoded.height_px !== info.height_px) throw new CreativeMediaError(MEDIA_ERROR.INVALID_IMAGE_BYTES, 'image bytes do not decode completely');
  return { info, sha256: createHash('sha256').update(bytes).digest('hex') };
}

/** The facts the administrator typed, normalised: a title and a price are required; features are short and at most three. */
export function normaliseUploadFacts({ title, price, variant = null, features = [], description = '', headline = '', display_features = [] }) {
  const t = tidy(title, 120); if (!t) throw new CreativeMediaError(MEDIA_ERROR.INVALID_IMAGE_BYTES, 'UPLOAD_TITLE_REQUIRED');
  const p = Number(String(price ?? '').replace(',', '.').replace(/[^\d.]/g, '')); if (!(p > 0 && p < 100000)) throw new CreativeMediaError(MEDIA_ERROR.INVALID_IMAGE_BYTES, 'UPLOAD_PRICE_REQUIRED');
  return { title: t, price: p.toFixed(2), variant: tidy(variant, 60) || null, features: (Array.isArray(features) ? features : []).map((f) => tidy(f, 48)).filter(Boolean).slice(0, 3), description: tidy(description, 600), headline: tidy(headline, 60), display_features: (Array.isArray(display_features) ? display_features : []).map((f) => tidy(f, 48)).filter(Boolean).slice(0, 3) };
}

/** Same shape as stageVerifiedShopifyMedia: { photoPath, photoBytes, sha256, snapshot, identity, asset_ref, photoMeta, record }. */
export function stageAdminUpload({ bytes, facts, workdir, decode = imageDecodes, now = () => new Date() }) {
  const { info, sha256 } = inspectUpload({ bytes, decode });
  const f = normaliseUploadFacts(facts);
  const short = sha256.slice(0, 16);
  const ext = { 'image/png': 'png', 'image/jpeg': 'jpg', 'image/webp': 'webp' }[info.media_type];
  mkdirSync(workdir, { recursive: true, mode: 0o700 });
  const path = join(workdir, `source-${short}.${ext}`);
  if (!existsSync(path)) writeFileSync(path, bytes, { flag: 'wx', mode: 0o600 });
  else if (!readFileSync(path).equals(bytes)) throw new CreativeMediaError(MEDIA_ERROR.INVALID_IMAGE_BYTES, 'source on disk has changed');
  const readAt = now().toISOString();
  const identity = { product_id: `upload://${short}`, variant_id: `upload://${short}`, variant_title: f.variant ? f.variant : null };
  const product = { id: identity.product_id, title: f.title, status: 'ACTIVE', description: f.description, productType: '', tags: [], features: f.features,
    variants: { nodes: [{ id: identity.variant_id, title: f.variant ?? 'Default Title', price: f.price, inventoryQuantity: 1 }] } };
  const record = { ...identity, media_id: `upload-${short}`, sha256, width_px: info.width_px, height_px: info.height_px, media_type: info.media_type,
    evidence: 'ADMIN_UPLOAD', rejected_before: [], facts_read_at: readAt };
  writeFileSync(join(workdir, `source-media-selection-${short}.json`), JSON.stringify(record, null, 2), { mode: 0o600 });
  return { ownerCopy: (f.headline || f.display_features.length) ? { ...(f.headline ? { headline: f.headline } : {}), ...(f.display_features.length ? { features: f.display_features } : {}) } : null, photoPath: path, photoBytes: bytes, sha256, snapshot: { product, read_at: readAt }, identity, asset_ref: `asset://admin-upload/${short}`,
    photoMeta: { media_type: info.media_type, width_px: info.width_px, height_px: info.height_px, origin: ADMIN_UPLOAD_ORIGIN, rights_class: 'UNKNOWN' }, record };
}
