#!/usr/bin/env node
// Nordla Créateur — the LIVE_LOCAL screen over SIMULATED providers (npm run creator:live-sim). Same code path as creator-live.mjs (live world, durable ledger, access guard, two-step
// authorisation), but the Shopify catalog is a demonstration product and the providers are a fetch double: NO network, NO key, NO cost. It is what the tests drive, and what you
// can open to see the real screen without any spending. Loopback only; the link with its one-time key is printed at start.
import { spawn } from 'node:child_process';
import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import http from 'node:http';
import { execFileSync } from 'node:child_process';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const PY = process.env.NORDLA_PYTHON || (process.platform === 'win32' ? 'python' : 'python3');

if (!process.env.NORDLA_CREATOR_SIM_CHILD) {
  const work = mkdtempSync(join(tmpdir(), 'nordla-creator-live-sim-'));
  const env = { ...process.env, NORDLA_CREATOR_SIM_CHILD: '1', NORDLA_CREATOR_SIM_DIR: work, NORDLA_SCENE_DOUBLE_DIR: work, NORDLA_PYTHON: PY };
  delete env.NODE_OPTIONS; delete env.NORDLA_MEDIA_AUTHORIZATION_FILE; delete env.NORDLA_SCENE_MEDIA_AUTHORIZATION_FILE;
  const child = spawn(process.execPath, ['--import', new URL('../test/fixtures/creative-autonomy/scene-fetch-double-preload.mjs', import.meta.url).href, fileURLToPath(import.meta.url), ...process.argv.slice(2)], { env, stdio: 'inherit', cwd: ROOT });
  for (const s of ['SIGINT', 'SIGTERM']) process.on(s, () => child.kill(s));
  child.on('exit', (code) => process.exit(code ?? 1));
} else {
  const { createCreatorApp } = await import('../src/creative-autonomy/creator/app.js');
  const { createLiveGuard } = await import('../src/creative-autonomy/creator/live-guard.js');
  const { createLiveWorld, buildStandingPolicy } = await import('../src/creative-autonomy/creator/live-world.js');
  const work = process.env.NORDLA_CREATOR_SIM_DIR;
  const M = '00000000-0000-4000-8000-0000000000ab'; const ADMIN = '00000000-0000-4000-8000-0000000000a1';
  const photoPath = join(work, 'demo-gourde.jpg'); execFileSync(PY, [join(ROOT, 'test/helpers/scene_fixtures.py'), 'photo', photoPath]); const photo = readFileSync(photoPath);
  const REAL_CATALOG = process.argv.includes('--habb') || process.env.CREATOR_LIVE_SIM_HABB === '1'; // the REAL HABB catalog (Shopify, read-only) with SIMULATED providers
  const AD_ROUTE = process.argv.includes('--route') && process.argv[process.argv.indexOf('--route') + 1] === 'ad'; // the advertisement route needs a product with a validated sheet: the demo gourde takes the real TYESO identity
  const PID = AD_ROUTE ? 'gid://shopify/Product/15514012254556' : 'gid://shopify/Product/990000000001'; const BLACK = 'gid://shopify/ProductVariant/990000000101'; const WHITE = 'gid://shopify/ProductVariant/990000000102';
  const CDN = 'https://cdn.shopify.com/s/files/1/0000/0000/files/';
  const img = (id, file, alt) => ({ id: `gid://shopify/MediaImage/99${id}`, alt, image: { url: CDN + file, width: 900, height: 1200, altText: alt } });
  const black500 = img(1, 'TEST_gourde_demo_noir_500ml.jpg', 'TEST gourde démo noire 500 ml'); const black350 = img(2, 'TEST_gourde_demo_noir_350ml.jpg', 'TEST gourde démo noire 350 ml');
  const page = (nodes) => ({ nodes, pageInfo: { hasNextPage: false } });
  const VARIANTS = [{ id: BLACK, title: 'Noir', price: '19.90', inventoryQuantity: 4, media: [black500] }, { id: WHITE, title: 'Blanc', price: '19.90', inventoryQuantity: 2, media: [] }];
  const product = { id: PID, title: 'TEST — Gourde démo 500 ml', status: 'ACTIVE', description: 'Produit de démonstration Nordla : gourde de 500 ml.', productType: 'Gourde', tags: ['test'],
    hasOnlyDefaultVariant: false, variants: page(VARIANTS.map(({ media, ...v }) => v)), media: page([black350, black500]) };
  const shopify = { kind: 'shopify', merchantId: M, async state() { return 'CONFIGURED'; },
    async graphql(_q, { productId, variantId }) { const v = VARIANTS.find((x) => x.id === variantId);
      return { product: productId === PID ? product : null, productVariant: v ? { id: v.id, title: v.title, price: v.price, inventoryQuantity: v.inventoryQuantity, product: { id: PID }, selectedOptions: [{ name: 'Couleur', value: v.title }], media: page(v.media) } : null }; } };
  const catalogFn = async () => [{ product_id: PID, title: product.title, variants: VARIANTS.map((v) => ({ variant_id: v.id, title: v.title, price: `${v.price.replace('.', ',')} €` })) }];
  const cdnFetch = async (url) => (String(url).startsWith(CDN) ? new Response(photo) : new Response('', { status: 404 }));
  const policy = buildStandingPolicy({ merchantId: M, at: new Date().toISOString() });
  const env = { ...process.env, ALIBABA_MODEL_STUDIO_API_KEY: 'sk-test-double-0000000000', ALIBABA_MODEL_STUDIO_WORKSPACE_ID: 'ws-test-text-eu', ALIBABA_MODEL_STUDIO_IMAGE_API_KEY: 'sk-test-image-0000000000', ALIBABA_MODEL_STUDIO_IMAGE_WORKSPACE_ID: 'ws-test-image-global' };
  let useShopify = shopify; let useCatalog = catalogFn; let useCdn = cdnFetch;
  if (REAL_CATALOG) { // Shopify + its CDN through the REAL fetch (read-only); Alibaba stays on the double
    const { loadShopifyEnv, createLiveShopify } = await import('../src/creative-autonomy/creator/live-shopify.js');
    const file = process.env.CREATOR_SHOPIFY_ENV_FILE || 'C:/Users/etaba/Desktop/retail-ai-core/.env';
    useShopify = createLiveShopify({ env: loadShopifyEnv(readFileSync(file, 'utf8')), merchantId: M, fetchImpl: globalThis.__realFetch }); useCatalog = null; useCdn = (u, i) => globalThis.__realFetch(u, i);
  }
  const world = await createLiveWorld({ merchantId: M, adminId: ADMIN, dataDir: join(work, 'data'), policy, shopify: useShopify, env, simulatedProviders: true, adRoute: AD_ROUTE, catalogFn: useCatalog, cdnFetch: useCdn, brandKey: 'habb' });
  const inner = createCreatorApp({ integration: world.integration, catalog: world.catalog, mode: 'LIVE_LOCAL', live: world.live, actor: { id: ADMIN, role: 'OWNER' }, tenantName: REAL_CATALOG ? 'HABB — catalogue réel, fournisseurs SIMULÉS' : 'HABB — SIMULATION (aucun fournisseur réel)', revisions: world.revisions, persistDir: join(work, 'data', 'history') });
  const port = Number(process.env.CREATOR_LIVE_SIM_PORT || 4431);
  const { handler, startKey } = createLiveGuard({ inner, port });
  const server = http.createServer(handler); server.keepAliveTimeout = 65_000;
  server.listen(port, '127.0.0.1', () => { console.log(`Nordla Créateur — LIVE_LOCAL sur fournisseurs SIMULÉS (aucune dépense) : http://127.0.0.1:${port}/?k=${startKey}`); console.log(`LEDGER_FILE=${join(work, 'data', 'ledger.json')}`); });
}
