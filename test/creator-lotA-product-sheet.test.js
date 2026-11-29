// Lot A, subject 1: the product sheet (what may be said, with its status and source) and the readability signal. OFFLINE, free, no Python.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { FACT_STATUS, buildProductSheet, promiseAllowed } from '../src/creative-autonomy/product-sheet.js';
import { readabilityFlag, READABILITY_ALERT } from '../src/creative-autonomy/review-pack.js';

const FX = join(dirname(fileURLToPath(import.meta.url)), 'fixtures', 'creative-autonomy');
const J = (f) => JSON.parse(readFileSync(join(FX, f), 'utf8'));
const def = (n) => J(`product-sheets/${n}.json`);
const snaps = { 'shopify-remax-fc02-20261107.json': J('shopify-remax-fc02-20261107.json'), 'shopify-batterie-mini-noir-20261105.json': J('shopify-batterie-mini-noir-20261105.json'), 'shopify-batterie-mini-noir.json': J('shopify-batterie-mini-noir.json'), 'shopify-gourde-tyeso.json': J('shopify-gourde-tyeso.json') };

test('Remax: four outputs are the OWNER\'s confirmation (kept with date and statement), the Shopify "trois sorties" is reported, never used, never edited', () => {
  const s = buildProductSheet({ definition: def('remax-fc02'), snapshots: snaps });
  const outputs = s.facts.find((f) => f.id === 'outputs_count');
  assert.equal(outputs.status, FACT_STATUS.OWNER_CONFIRMED); assert.equal(outputs.claim, 'quatre sorties au total');
  assert.equal(outputs.sources[0].confirmed_on, '2026-11-07'); assert.match(outputs.sources[0].statement, /quatre sorties au total/);
  assert.equal(s.listing_corrections.length, 1); assert.equal(s.listing_corrections[0].listing_says, 'trois sorties'); assert.match(s.listing_corrections[0].action, /rien n'est modifié/);
  assert.ok(promiseAllowed(s, 'outputs_count')); assert.ok(s.promises.held_wordings.includes('trois sorties'));
  for (const id of ['capacity', 'power', 'integrated_cables', 'digital_display']) assert.ok(promiseAllowed(s, id), id);
  assert.ok(s.invariants.pending.length >= 10 && s.invariants.confirmed.length === 0, 'the invariants stay PENDING until the owner confirms them');
});

test('Mini noire: the contradictory information is signalled and the uncertain promises stay ON HOLD', () => {
  const s = buildProductSheet({ definition: def('mini-noire'), snapshots: snaps });
  assert.deepEqual(s.conflicts.map((c) => c.id), ['integrated_cables', 'neck_cord']);
  const cables = s.conflicts[0]; assert.equal(cables.observations.length, 3); assert.ok(cables.observations.some((o) => o.snapshot === 'shopify-batterie-mini-noir.json') && cables.observations.some((o) => o.snapshot === 'shopify-batterie-mini-noir-20261105.json'));
  for (const id of ['integrated_cables', 'neck_cord', 'led_display']) assert.ok(!promiseAllowed(s, id), `${id} is on hold`);
  assert.ok(s.promises.on_hold.some((f) => f.id === 'led_display' && /NON VISIBLE/.test(f.reason)));
  for (const id of ['capacity', 'compact', 'fast_charge']) assert.ok(promiseAllowed(s, id), `${id} is agreed by both snapshots`);
  assert.ok(['deux câbles intégrés', 'un câble USB-C intégré', 'cordon tour de cou', 'affichage LED'].every((w) => s.promises.held_wordings.includes(w)));
});

test('gourde: the missing full-resolution photo and the missing coverage are stated, nothing is invented', () => {
  const s = buildProductSheet({ definition: def('gourde-tyeso'), snapshots: snaps });
  assert.equal(s.photo.status, 'MISSING_FULL_RESOLUTION'); assert.match(s.photo.note, /accord du propriétaire/);
  assert.ok(s.coverage_missing.length >= 4 && s.coverage_missing.some((c) => /archivées/.test(c)));
  assert.equal(s.measured, null); assert.ok(!promiseAllowed(s, 'colour_choice'));
});

test('a Shopify quote that does not occur in the snapshot is refused; an incomplete owner confirmation is refused', () => {
  const d = def('remax-fc02'); d.facts[0].source.excerpt = '30 000 mAh';
  assert.throws(() => buildProductSheet({ definition: d, snapshots: snaps }), (e) => e.code === 'EXCERPT_NOT_IN_SNAPSHOT');
  const d2 = def('remax-fc02'); delete d2.confirmations[0].statement;
  assert.throws(() => buildProductSheet({ definition: d2, snapshots: snaps }), (e) => e.code === 'CONFIRMATION_INCOMPLETE');
  const d3 = def('remax-fc02'); d3.confirmations[0].contradicts.excerpt = 'cinq sorties';
  assert.throws(() => buildProductSheet({ definition: d3, snapshots: snaps }), (e) => e.code === 'EXCERPT_NOT_IN_SNAPSHOT');
});

test('the sheet carries the measured facts of the examination (tonality, lit side, hanging part)', () => {
  const exam = { tonal_class: 'CLAIR', luminance: { mean: 0.73, p10: 0.55, p90: 0.93 }, lit_side: { lr: 0.104, side: 'LEFT' }, ground_contact: { drop: 0.1655 }, is_dark_object: false };
  const s = buildProductSheet({ definition: def('remax-fc02'), snapshots: snaps, exam });
  assert.equal(s.measured.tonal_class, 'CLAIR'); assert.equal(s.measured.lit_side.side, 'LEFT'); assert.equal(s.measured.hanging_part_share_of_height, 0.1655);
  assert.match(s.sheet_sha256, /^[0-9a-f]{64}$/); assert.equal(buildProductSheet({ definition: def('remax-fc02'), snapshots: snaps, exam }).sheet_sha256, s.sheet_sha256, 'stable');
});

test('readability signal: it FLAGS for the owner, it never rejects; bright and colourful decors are not flagged (calibration of 2026-11-07)', () => {
  const sec = (share, median, weak) => ({ 'ensemble hors base': { px: 1000, share_dE_ge_15: share, median_dE: median, p10_dE: 5, share_dE_lt_8: weak } });
  // measured cases of the calibration table
  const cases = { 'B0 v2 (pale disc behind the top)': [sec(0.44, 13.4, 0.23), true], 'pale blue on pale blue': [sec(0.34, 11.3, 0.30), true], 'B0 v1': [sec(0.56, 16.8, 0.13), false],
    'D3 terracotta': [sec(1.0, 61.2, 0.0), false], 'coral': [sec(1.0, 73.9, 0.0), false], 'yellow': [sec(1.0, 90.1, 0.0), false], 'mint': [sec(1.0, 45.1, 0.0), false], 'white': [sec(0.82, 26.7, 0.11), false], 'pale pink': [sec(0.92, 26.1, 0.0), false] };
  for (const [name, [measure, flagged]] of Object.entries(cases)) { const f = readabilityFlag(measure); assert.equal(f.flagged, flagged, name); assert.equal(f.status, flagged ? 'À vérifier par le propriétaire' : 'Contour lisible (signal automatique)', name); assert.equal(f.rejects, false); }
  assert.equal(readabilityFlag(null).status, 'Non mesurée'); assert.ok(READABILITY_ALERT.share_below === 0.5 && READABILITY_ALERT.median_below === 13 && READABILITY_ALERT.weak_above === 0.25);
});

// ---- the Python measures (skipped when no interpreter with numpy / Pillow / scipy is available)
import { execFileSync } from 'node:child_process';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
const PY = process.env.NORDLA_PYTHON && process.env.NORDLA_PYTHON !== 'none' ? process.env.NORDLA_PYTHON : (process.env.NORDLA_PYTHON === 'none' ? null : (process.platform === 'win32' ? 'python' : 'python3'));
const ready = (() => { if (!PY) return false; try { execFileSync(PY, ['-c', 'import numpy, PIL, scipy'], { stdio: 'ignore' }); return true; } catch { return false; } })();
test('readability.py: the SAME product reads on a bright coral decor and is flagged on a decor of its own value and hue', { skip: !ready && 'needs numpy, Pillow, scipy', timeout: 120_000 }, () => {
  const out = mkdtempSync(join(tmpdir(), 'read-'));
  const script = `
import sys, json, numpy as np
from PIL import Image
sys.path.insert(0, sys.argv[2])
import readability as RD
H, W = 400, 300
yy, xx = np.mgrid[0:H, 0:W]
mask = ((xx > 90) & (xx < 210) & (yy > 80) & (yy < 330)).astype(np.float32)
out = {}
for name, col in (('coral', (240, 112, 92)), ('same', (205, 222, 245))):
    img = np.ones((H, W, 3), np.float32) * (np.array(col, np.float32) / 255)
    img[mask > 0] = np.array((205, 222, 245), np.float32) / 255        # the product: a pale blue
    out[name] = RD.separation(img, mask)['ensemble hors base']
print(json.dumps(out))`;
  const r = JSON.parse(execFileSync(PY, ['-c', script, '-', join(dirname(fileURLToPath(import.meta.url)), '..', 'scripts', 'creative-autonomy')]).toString().trim());
  assert.ok(r.coral.share_dE_ge_15 > 0.95 && r.coral.median_dE > 40, JSON.stringify(r.coral));
  assert.ok(r.same.share_dE_ge_15 < 0.1, JSON.stringify(r.same));
  const flag = (m) => readabilityFlag({ 'ensemble hors base': m });
  assert.equal(flag(r.coral).flagged, false); assert.equal(flag(r.same).flagged, true); assert.equal(flag(r.same).rejects, false);
});
