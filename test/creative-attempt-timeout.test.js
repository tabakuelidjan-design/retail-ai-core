// A scene plan carries an ATTEMPT COUNTER that is part of its id (a used lock is never released: a run that ended without any provider answer needs a new plan id), and the text
// request timeouts are what the owner approved: at least 120 seconds. Offline: no network, no credential, no cost.
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { trialPlanId } from '../src/creative-autonomy/trial.js';
import { loadAlibabaCreativeConfig } from '../src/marketing-creative/alibaba/config.js';
import { BRAIN_PORT_LIMITS } from '../src/marketing-creative/alibaba/qwen-brain-port.js';

const ROOT = fileURLToPath(new URL('..', import.meta.url));

test('the scene plan carries an attempt counter inside its id: a new attempt number is a new plan id, and the budget, caps and repairs do not change with it', () => {
  const work = mkdtempSync(join(tmpdir(), 'plan-attempt-')); const photo = join(work, 'photo.png'); writeFileSync(photo, Buffer.from('not-a-real-photo'));
  const env = { ...process.env }; for (const k of Object.keys(env)) if (/^(ALIBABA_|NORDLA_)/.test(k)) delete env[k]; delete env.NODE_OPTIONS;
  const r = spawnSync(process.execPath, [join(ROOT, 'scripts/creative-autonomy-trial.mjs'), '--plan', '--scene', '--out', join(work, 'out'), '--product', 'batterie-noire', '--photo', photo], { env, cwd: ROOT, encoding: 'utf8', timeout: 120_000 });
  assert.equal(r.status, 0, r.stderr.slice(0, 400));
  const plan = JSON.parse(r.stdout);
  assert.ok(Number.isInteger(plan.limits.attempt) && plan.limits.attempt >= 2, 'the counter is 2 or more: attempt 1 ended without a provider answer (network)');
  const args = { model: plan.model, scope: plan.scope, limits: plan.limits };
  assert.equal(trialPlanId(args), plan.plan_id, 'the id is exactly the hash of the model, scope and limits INCLUDING the counter');
  assert.notEqual(trialPlanId({ ...args, limits: { ...plan.limits, attempt: plan.limits.attempt + 1 } }), plan.plan_id, 'another attempt number, another plan id');
  assert.notEqual(trialPlanId({ ...args, limits: { ...plan.limits, attempt: 1 } }), plan.plan_id);
  // nothing that spends or protects depends on the counter
  assert.equal(plan.money.CEILING_application_eur, 0.6); assert.equal(plan.limits.image.variants, 2); assert.equal(plan.limits.image.productless, true); assert.equal(plan.limits.max_repair_calls, 4);
  assert.equal(plan.money.CEILING_provable_max_fits, true);
});

test('text request timeouts: the Brain port waits at least 120 s per call (240 s by default), the provider config defaults to 120 s, and neither can be below the other', () => {
  assert.ok(BRAIN_PORT_LIMITS.timeout_ms >= 120_000, String(BRAIN_PORT_LIMITS.timeout_ms));
  const cfg = loadAlibabaCreativeConfig({ ALIBABA_MODEL_STUDIO_API_KEY: 'sk-test-double-0000000000', ALIBABA_MODEL_STUDIO_WORKSPACE_ID: 'ws-test-text-eu' });
  assert.equal(cfg.requestTimeoutMs, 120_000);
  // the effective wait of a Brain call is max(port, config) capped at 300 s (qwen-brain-port.js): never below 120 s
  const effective = Math.min(Math.max(BRAIN_PORT_LIMITS.timeout_ms, cfg.requestTimeoutMs), 300_000); assert.ok(effective >= 120_000);
});
