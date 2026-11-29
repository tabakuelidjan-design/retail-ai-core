// A/B B2: a LOWER ceiling for one run (--max-spend-eur), part of the plan, so that two runs under one dedicated envelope cannot exceed it (each run gets its share). OFFLINE (plan only).
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const png = () => { const sig = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]); const ihdr = Buffer.alloc(25); ihdr.writeUInt32BE(13, 0); ihdr.write('IHDR', 4); ihdr.writeUInt32BE(8, 8); ihdr.writeUInt32BE(8, 12); return Buffer.concat([sig, ihdr]); };
const plan = (extra) => {
  const dir = mkdtempSync(join(tmpdir(), 'b2-cap-')); const photo = join(dir, 'p.png'); writeFileSync(photo, png());
  const env = { ...process.env }; for (const k of Object.keys(env)) if (/^(ALIBABA_|NORDLA_)/.test(k)) delete env[k]; delete env.NODE_OPTIONS;
  return spawnSync(process.execPath, [join(ROOT, 'scripts/creative-autonomy-trial.mjs'), '--plan', '--scene', '--out', join(dir, 'out'), '--product', 'remax-fc02', '--photo', photo, ...extra], { env, cwd: ROOT, encoding: 'utf8', timeout: 120_000 });
};

test('the per-run ceiling is in the plan and changes the plan id; the default stays 0.60', () => {
  const base = JSON.parse(plan([]).stdout); const capped = JSON.parse(plan(['--max-spend-eur', '0.26']).stdout);
  assert.equal(base.limits.max_spend_eur, 0.6); assert.equal(base.money.CEILING_application_eur, 0.6);
  assert.equal(capped.limits.max_spend_eur, 0.26); assert.equal(capped.money.CEILING_application_eur, 0.26);
  assert.notEqual(capped.plan_id, base.plan_id);
});

test('a ceiling above the scene ceiling, a non-number or a missing --scene is refused', () => {
  for (const extra of [['--max-spend-eur', '0.7'], ['--max-spend-eur', 'x'], ['--max-spend-eur', '0']]) { const r = plan(extra); assert.notEqual(r.status, 0, extra.join(' ')); assert.match(r.stderr, /--max-spend-eur needs --scene and a value in \(0, 0\.6\]/); }
});
