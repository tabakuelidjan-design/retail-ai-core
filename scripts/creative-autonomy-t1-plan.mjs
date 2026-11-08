// "Qwen full power" T1: the PLAN for authorisation. No network, no key, no spend, no image leaves the machine.
//   node scripts/creative-autonomy-t1-plan.mjs --frame <frame_t1.png> --meta <frame_t1.json> --out <plan_t1.json>
// There is NO --execute here: the executing path is built only AFTER the owner has authorised this exact plan, and it must refuse to run unless the plan id it recomputes equals the authorised one.
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { buildT1Plan } from '../src/creative-autonomy/full-power-tower.js';

const argv = process.argv.slice(2);
const arg = (k) => { const i = argv.indexOf(`--${k}`); return i >= 0 ? argv[i + 1] : null; };
const frame = arg('frame'); const meta = arg('meta'); const out = arg('out');
if (!frame || !meta) throw new Error('usage: --frame <png> --meta <json> [--out <plan.json>]');
const fileSha = (url) => createHash('sha256').update(readFileSync(fileURLToPath(new URL(url, import.meta.url)))).digest('hex');
const plan = buildT1Plan({
  frameBytes: readFileSync(frame), frameMeta: JSON.parse(readFileSync(meta, 'utf8')),
  builderSha256: fileSha('../src/creative-autonomy/full-power-tower.js'), adapterSha256: fileSha('../src/marketing-creative/alibaba/qwen-image-edit.js'), runnerSha256: fileSha('../src/creative-autonomy/full-power-tower-run.js'),
});
if (out) writeFileSync(out, JSON.stringify(plan, null, 1));
console.log(JSON.stringify({ plan_id: plan.plan_id, money: plan.money, frame: plan.frame, parameters: plan.identity.parameters, region: plan.identity.region, scope: plan.identity.scope, prompt_chars: plan.request.prompt.length, negative_prompt: plan.request.negative_prompt, written: out ?? null }, null, 1));
