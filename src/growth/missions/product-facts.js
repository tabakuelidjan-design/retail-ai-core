// NORDLA NOW N3 - the REAL product behind a mission, from the owner-confirmed product sheets of the advertisement route
// (config/creator/ad-products: registry.json -> sheets/*.json + read-only Shopify snapshots). Nothing is completed or guessed:
//   facts       claims WITH their source excerpt (the only product claims a brief may use)
//   invariants  what must never change in a visual (shape, mark, colour...) with its confirmation status
//   pending     what the owner still has to decide
//   variants    title, price and stock AS READ in the snapshot, with its date (to re-check in Shopify before anything is published)
import { readFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

export const AD_PRODUCTS_DIR = fileURLToPath(new URL('../../../config/creator/ad-products/', import.meta.url));
const readJson = (p) => JSON.parse(readFileSync(p, 'utf8'));

export function listAdProducts(dir = AD_PRODUCTS_DIR) {
  const reg = readJson(join(dir, 'registry.json'));
  return (reg.products ?? []).map((p) => ({ key: p.key, shopifyProductId: p.shopify_product_id ?? null }));
}

/** @returns the product facts, or null when the product has no confirmed sheet (it cannot be used in a brief). */
export function loadProductFacts(key, dir = AD_PRODUCTS_DIR) {
  const reg = readJson(join(dir, 'registry.json'));
  const entry = (reg.products ?? []).find((p) => p.key === key);
  if (!entry) return null;
  const sheetPath = join(dir, 'sheets', entry.sheet); if (!existsSync(sheetPath)) return null;
  const sheet = readJson(sheetPath);
  let snap = null; if (entry.snapshot && existsSync(join(dir, 'snapshots', entry.snapshot))) snap = readJson(join(dir, 'snapshots', entry.snapshot));
  const variants = (snap?.product?.variants?.nodes ?? []).map((v) => ({ title: v.title ?? null, priceEur: v.price != null ? Number(v.price) : null, stock: Number.isInteger(v.inventoryQuantity) ? v.inventoryQuantity : null }));
  return {
    key, shopifyProductId: entry.shopify_product_id ?? null, title: sheet.title ?? snap?.product?.title ?? null,
    facts: (sheet.facts ?? []).map((f) => ({ id: f.id, claim: f.claim, source: f.source?.snapshot ?? null, excerpt: f.source?.excerpt ?? null })),
    invariants: (sheet.invariants ?? []).map((i) => ({ id: i.id, kind: i.kind ?? null, item: i.item, status: i.status ?? null })),
    pending: (sheet.pending ?? []).map((p) => ({ id: p.id, claim: p.claim, why: p.why ?? null })),
    photo: { status: sheet.photo?.status ?? 'UNKNOWN', note: sheet.photo?.note ?? null },
    variants, snapshotReadAt: snap?.read_at ?? null,
    missing: [...(sheet.coverage_missing ?? []), ...(variants.length ? [] : ['variants_price_stock']), ...(sheet.photo?.status && sheet.photo.status !== 'OK' ? ['original_photo'] : [])],
  };
}
