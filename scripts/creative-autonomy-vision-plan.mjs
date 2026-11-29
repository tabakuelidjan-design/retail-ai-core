// The PLAN of the invariants vision call (lot A): no network, no key, no spend, nothing is sent.
//   node scripts/creative-autonomy-vision-plan.mjs --product remax-fc02|mini-noire|gourde-tyeso --photo <png> [--out <plan.json>]
// The claims to check are the HELD and PENDING facts of the product sheet (never the confirmed ones). There is no --execute: the executor is built only after the owner authorises this exact plan.
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { buildInvariantsPlan } from '../src/creative-autonomy/invariants-vision-request.js';
import { buildProductSheet } from '../src/creative-autonomy/product-sheet.js';

const argv = process.argv.slice(2); const arg = (k) => { const i = argv.indexOf(`--${k}`); return i >= 0 ? argv[i + 1] : null; };
const product = arg('product'); const photo = arg('photo'); const out = arg('out');
if (!product || !photo) throw new Error('usage: --product <remax-fc02|mini-noire|gourde-tyeso> --photo <png> [--out <plan.json>]');
const FX = fileURLToPath(new URL('../test/fixtures/creative-autonomy/', import.meta.url)); const J = (f) => JSON.parse(readFileSync(FX + f, 'utf8'));
const snapshots = Object.fromEntries(['shopify-remax-fc02-20261107.json', 'shopify-batterie-mini-noir-20261105.json', 'shopify-batterie-mini-noir.json', 'shopify-gourde-tyeso.json'].map((f) => [f, J(f)]));
const sheet = buildProductSheet({ definition: J(`product-sheets/${product}.json`), snapshots });
const claims = [...sheet.promises.on_hold.map((f) => f.claim), ...sheet.promises.held_wordings, ...sheet.facts.filter((f) => f.check_on_photo).map((f) => f.claim)].filter((c, i, a) => a.indexOf(c) === i);
const builderSha256 = createHash('sha256').update(readFileSync(fileURLToPath(new URL('../src/creative-autonomy/invariants-vision-request.js', import.meta.url)))).digest('hex');
const plan = buildInvariantsPlan({ imageBytes: readFileSync(photo), claims, builderSha256 });
if (out) writeFileSync(out, JSON.stringify(plan, null, 1));
console.log(JSON.stringify({ product, plan_id: plan.plan_id, claims_to_check: claims, money: plan.money, image: plan.image, model: plan.identity.model, region: plan.identity.region, scope: plan.identity.scope, purpose: plan.identity.purpose, written: out ?? null }, null, 1));
