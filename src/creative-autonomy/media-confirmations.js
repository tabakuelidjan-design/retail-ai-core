// Owner confirmation of "this catalogue image shows THIS variant", kept as a LOCAL durable file (never written to Shopify).
// It is only consulted when Shopify itself links no image to the variant; every contradiction check of product-media.js still applies,
// and the image bytes must still hash to the confirmed SHA-256 (a replaced catalogue file is refused, not trusted).
// General: any product, any variant. Changing the image later = confirm again (the previous entry is kept in `history`).
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';

const GID = { product: /^gid:\/\/shopify\/Product\/\d+$/, variant: /^gid:\/\/shopify\/ProductVariant\/\d+$/, media: /^gid:\/\/shopify\/MediaImage\/\d+$/ };
const SHA = /^[0-9a-f]{64}$/;

export function validateConfirmation(c) {
  const problems = [];
  if (!GID.product.test(c?.product_id ?? '')) problems.push('product_id');
  if (!GID.variant.test(c?.variant_id ?? '')) problems.push('variant_id');
  if (!GID.media.test(c?.media_id ?? '')) problems.push('media_id');
  if (!SHA.test(c?.sha256 ?? '')) problems.push('sha256');
  if (c?.confirmed_by !== 'OWNER') problems.push('confirmed_by');
  if (Number.isNaN(Date.parse(c?.confirmed_at ?? ''))) problems.push('confirmed_at');
  return problems;
}

export function createMediaConfirmations({ file, now = () => new Date() }) {
  const read = () => {
    if (!existsSync(file)) return { version: 1, confirmations: [], history: [] };
    const d = JSON.parse(readFileSync(file, 'utf8'));
    if (d?.version !== 1 || !Array.isArray(d.confirmations)) throw new Error('MEDIA_CONFIRMATIONS_FILE_INVALID');
    return { version: 1, confirmations: d.confirmations, history: Array.isArray(d.history) ? d.history : [] };
  };
  const write = (d) => { mkdirSync(dirname(file), { recursive: true }); const tmp = `${file}.tmp`; writeFileSync(tmp, JSON.stringify(d, null, 1), { mode: 0o600 }); renameSync(tmp, file); };
  return {
    file,
    /** the confirmation of this exact product+variant, or null; an invalid stored entry is ignored (fails closed). */
    find(productId, variantId) {
      const c = read().confirmations.find((x) => x.product_id === productId && x.variant_id === variantId);
      return c && validateConfirmation(c).length === 0 ? c : null;
    },
    list: () => read().confirmations,
    /** record (or replace) the owner's confirmation; the replaced one goes to `history`. */
    set({ product_id, variant_id, variant_title = null, media_id, sha256, width_px = null, height_px = null, image_file = null, note = null }) {
      const entry = { product_id, variant_id, variant_title, media_id, sha256, width_px, height_px, image_file, confirmed_by: 'OWNER', confirmed_at: now().toISOString(), note };
      const problems = validateConfirmation(entry);
      if (problems.length) throw new Error(`MEDIA_CONFIRMATION_INVALID ${problems.join(',')}`);
      const d = read();
      const prev = d.confirmations.find((x) => x.product_id === product_id && x.variant_id === variant_id);
      if (prev) d.history.push({ ...prev, replaced_at: entry.confirmed_at });
      d.confirmations = d.confirmations.filter((x) => x !== prev).concat(entry);
      write(d);
      return entry;
    },
  };
}
