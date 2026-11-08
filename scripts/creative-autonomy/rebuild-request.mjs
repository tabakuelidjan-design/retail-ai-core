// OFFLINE (no network, no key, no spend): rebuild the product-visible request of an ARCHIVED text run with the free-decisions-first mode, and show what changed and why.
//   node scripts/creative-autonomy/rebuild-request.mjs --run <folder of a prepared run> --frame-meta <frame json> --examen <examen.json> --product remax-fc02 --out <dir outside the repo> [--ab]
// --ab: arm B conventions of the A/B comparison (the idea sentence is the model's English rationale, the invariants and prohibitions are arm A's).
// Reads <run>/<product>/trace.json (concept, art direction, stage of the chosen concept) and <run>/b_request.json (the request as it was built, for the BEFORE). Nothing is invented: every sentence of the AFTER comes from a decision.
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { buildProductSheet } from '../../src/creative-autonomy/product-sheet.js';
import { buildProductVisibleRequest, verifyTransmission } from '../../src/creative-autonomy/product-visible-request.js';
import { loadMerchantCreativeBrand, resolveBrandProfile } from '../../src/creative-autonomy/brand-profile.js';
import { abInvariantsText } from '../../src/creative-autonomy/full-power-tower-b.js';

const argv = process.argv.slice(2); const arg = (k) => { const i = argv.indexOf(`--${k}`); return i >= 0 ? argv[i + 1] : null; };
const run = arg('run'); const frameMetaPath = arg('frame-meta'); const examenPath = arg('examen'); const product = arg('product'); const out = arg('out'); const ab = argv.includes('--ab');
if (!run || !frameMetaPath || !examenPath || !product || !out) throw new Error('usage: --run <dir> --frame-meta <json> --examen <json> --product <key> --out <dir> [--ab]');
const FX = fileURLToPath(new URL('../../test/fixtures/creative-autonomy/', import.meta.url)); const J = (f) => JSON.parse(readFileSync(FX + f, 'utf8'));
const sha = (v) => createHash('sha256').update(v).digest('hex');
const trace = JSON.parse(readFileSync(join(run, product, 'trace.json'), 'utf8'));
const before = JSON.parse(readFileSync(join(run, 'b_request.json'), 'utf8'));
const cid = Object.keys(trace.art_directions).find((k) => before.concept?.concept_id === k || true); // one concept per prepared run
const concept = trace.concepts.find((c) => c.concept_id === cid); const art = trace.art_directions[cid]; const stage = trace.stages[cid];
const snaps = Object.fromEntries(['shopify-remax-fc02-20261107.json', 'shopify-batterie-mini-noir-20261105.json', 'shopify-batterie-mini-noir.json', 'shopify-gourde-tyeso.json'].map((f) => [f, J(f)]));
const sheet = buildProductSheet({ definition: J(`product-sheets/${product}.json`), snapshots: snaps, exam: JSON.parse(readFileSync(examenPath, 'utf8')) });
const frame = JSON.parse(readFileSync(frameMetaPath, 'utf8'));
const profile = resolveBrandProfile(loadMerchantCreativeBrand('habb'));
const common = { concept, artDirection: art, stage, sheet, profile, brief: { format: 'INSTAGRAM_FEED_4_5' }, frame: { canvas: frame.canvas, planned_body_lowest_point_y: frame.planned_body_lowest_point_y, placement: frame.placement }, ...(ab ? { ideaFromRationale: true, invariantsText: abInvariantsText() } : {}) };
const after = buildProductVisibleRequest({ ...common, freeDecisionsFirst: true });
const proof = verifyTransmission(after);

// sentence-level BEFORE / AFTER (sentences of the prompt, split on ". ")
const sentences = (p) => p.split(/(?<=[.!?])\s+(?=[A-Z"'])/).map((x) => x.trim()).filter(Boolean);
const b = sentences(before.final_prompt); const a = sentences(after.prompt);
const removed = b.filter((x) => !a.includes(x)); const added = a.filter((x) => !b.includes(x));
const provenance = (sentence) => { const e = before.transmission.find((t) => sentence.includes(t.prompt_excerpt.trim().replace(/\s+$/, '')) || t.prompt_excerpt.includes(sentence.slice(0, 40))); return e ? `${e.field} (${e.kind}: ${String(e.source_value).slice(0, 60)})` : 'builder fixed text'; };
const report = {
  mode: 'free-decisions-first, OFFLINE, nothing sent', run,
  before_sha256: sha(before.final_prompt), after_sha256: after.prompt_sha256, after_chars: after.prompt.length, before_chars: before.final_prompt.length,
  removed: removed.map((s) => ({ sentence: s, provenance: provenance(s) })), added: added.map((s) => ({ sentence: s, provenance: after.transmission.find((t) => s.includes(t.prompt_excerpt.trim()))?.field ?? 'builder' })),
  not_transmitted: after.not_transmitted, proof: { checked: proof.checked, ok: proof.ok }, warnings: after.warnings,
};
mkdirSync(out, { recursive: true });
writeFileSync(join(out, 'rebuilt_request.json'), JSON.stringify({ final_prompt: after.prompt, final_negative_prompt: before.final_negative_prompt, prompt_sha256: after.prompt_sha256, transmission: after.transmission, not_transmitted: after.not_transmitted, warnings: after.warnings, proof_of_transmission: { checked: proof.checked, ok: proof.ok }, source_run: run }, null, 1));
writeFileSync(join(out, 'before_after.json'), JSON.stringify(report, null, 1));
console.log(JSON.stringify(report, null, 1));
