#!/usr/bin/env node
// Nordla Créateur — FREE, READ-ONLY check of the HABB Shopify catalog access (no Alibaba call, no image downloaded, no write).
// Usage: node scripts/creator-live-check-catalog.mjs [path-to-env-file] [--max-variants N]
// It reports: can the catalog be read, how many ACTIVE products/variants, and for each variant whether the verified-photo rule
// (product-media.js, variant-exact) resolves ONE photo or refuses (and why). Credentials are read from the file and never printed.
import { readFileSync } from 'node:fs';
import { loadShopifyEnv, createLiveShopify } from '../src/creative-autonomy/creator/live-shopify.js';
import { createShopifyCatalog } from '../src/creative-autonomy/creator/shopify-catalog.js';
import { resolveVerifiedShopifyMedia } from '../src/creative-autonomy/product-media.js';

const args = process.argv.slice(2);
const maxIdx = args.indexOf('--max-variants'); const max = maxIdx >= 0 ? Number(args[maxIdx + 1]) : 80;
const file = args.find((a, i) => !a.startsWith('--') && args[i - 1] !== '--max-variants') ?? 'C:/Users/etaba/Desktop/retail-ai-core/.env';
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
