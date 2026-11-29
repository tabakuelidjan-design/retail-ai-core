#!/usr/bin/env node
// Nordla Créateur — FREE, READ-ONLY check of the HABB Shopify catalog access (no Alibaba call, no image downloaded, no write).
// Usage: node scripts/creator-live-check-catalog.mjs [path-to-env-file] [--max-variants N] [--photos N]
//   --photos N also DOWNLOADS the verified photo of the first N resolvable variants and examines it with the LOCAL cut-out engine (free): how many HABB catalog photos are usable as they are.
// It reports: can the catalog be read, how many ACTIVE products/variants, and for each variant whether the verified-photo rule
// (product-media.js, variant-exact) resolves ONE photo or refuses (and why). Credentials are read from the file and never printed.
import { readFileSync } from 'node:fs';
import { loadShopifyEnv, createLiveShopify } from '../src/creative-autonomy/creator/live-shopify.js';
import { createShopifyCatalog } from '../src/creative-autonomy/creator/shopify-catalog.js';
import { resolveVerifiedShopifyMedia, stageVerifiedShopifyMedia } from '../src/creative-autonomy/product-media.js';
import { localEngines } from '../src/creative-autonomy/run.js';
import { mkdtempSync, mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const args = process.argv.slice(2);
const photosIdx = args.indexOf('--photos'); const photosN = photosIdx >= 0 ? Number(args[photosIdx + 1]) : 0;
const maxIdx = args.indexOf('--max-variants'); const max = maxIdx >= 0 ? Number(args[maxIdx + 1]) : 80;
const file = args.find((a, i) => !a.startsWith('--') && args[i - 1] !== '--max-variants' && args[i - 1] !== '--photos') ?? 'C:/Users/etaba/Desktop/retail-ai-core/.env';
let env;
try { env = loadShopifyEnv(readFileSync(file, 'utf8')); } catch (e) { console.log(JSON.stringify({ ok: false, step: 'READ_ENV_FILE', reason: String(e.message).slice(0, 120) })); process.exit(2); }
const shopify = createLiveShopify({ env, merchantId: 'habb-local' });
let catalog;
try { catalog = await createShopifyCatalog({ shopify })(); } catch (e) { console.log(JSON.stringify({ ok: false, step: 'CATALOG', code: e.code ?? 'ERROR', reason: String(e.message).slice(0, 160) })); process.exit(3); }
const variants = catalog.flatMap((p) => p.variants.map((v) => ({ p, v })));
const out = { ok: true, active_products: catalog.length, variants: variants.length, checked: 0, resolved: 0, refused: {}, examples_refused: [] };
for (const { p, v } of variants.slice(0, max)) {
  out.checked += 1;
  try { await resolveVerifiedShopifyMedia({ shopify, request: { merchantId: 'habb-local', productId: p.product_id, variantId: v.variant_id, expectedVariantTitle: v.title } }); out.resolved += 1; }
  catch (e) { const code = e.code ?? e.name ?? 'ERROR'; out.refused[code] = (out.refused[code] ?? 0) + 1; if (out.examples_refused.length < 8) out.examples_refused.push({ product: p.title.slice(0, 60), variant: v.title.slice(0, 40), code }); }
}
console.log(JSON.stringify(out, null, 1));
if (photosN > 0) {
  const local = localEngines(); const work = mkdtempSync(join(tmpdir(), 'habb-photo-check-')); const usable = []; const notUsable = []; let n = 0;
  for (const { p, v } of variants) {
    if (n >= photosN) break;
    try {
      const st = await stageVerifiedShopifyMedia({ shopify, request: { merchantId: 'habb-local', productId: p.product_id, variantId: v.variant_id, expectedVariantTitle: v.title }, workdir: join(work, String(n)) });
      n += 1; const exDir = join(work, `ex${n}`); mkdirSync(exDir, { recursive: true }); const r = await local.examine({ photoPath: st.photoPath, outDir: exDir });
      (r.status === 'CUT_OUT' ? usable : notUsable).push({ product: p.title.slice(0, 55), variant: v.title.slice(0, 30), status: r.status, size: `${st.photoMeta.width_px}x${st.photoMeta.height_px}` });
    } catch (e) { if (!/NO_VERIFIED|MEDIA|PRODUCT_MISMATCH/.test(String(e.code ?? e.message))) notUsable.push({ product: p.title.slice(0, 55), variant: v.title.slice(0, 30), status: `ERROR ${String(e.message).slice(0, 80)}` }); }
  }
  console.log(JSON.stringify({ photos_examined: n, usable: usable.length, not_usable: notUsable.length, usable_examples: usable.slice(0, 8), not_usable_examples: notUsable.slice(0, 5) }, null, 1));
}
