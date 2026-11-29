// A/B comparison, ARM B: the executor core. It is arm A's executor (full-power-tower-run.js) with the plan of arm B: same asset reference, same SpendGuard (0.10 EUR, n = 2), same adapter call, same gate
// (the plan id is RECOMPUTED from the real bytes and the real code and compared with the id the owner authorised; a different id sends nothing, before any key is read). It sends nothing by itself.
import { editProductImage } from '../marketing-creative/alibaba/qwen-image-edit.js';
import { SpendGuard } from '../marketing-creative/alibaba/budget.js';
import { T1 } from './full-power-tower.js';
import { T1_FRAME_ASSET_REF } from './full-power-tower-run.js';
import { buildTbPlan } from './full-power-tower-b.js';

export async function runTb({ frameBytes, frameMeta, prompt, preparedSha256, authorizedPlanId, builderSha256, tbBuilderSha256, adapterSha256, runnerSha256 = null, config, authorization, journal = null, outputStore, fetchImpl, now }) {
  const plan = buildTbPlan({ frameBytes, frameMeta, prompt, preparedSha256, builderSha256, tbBuilderSha256, adapterSha256, runnerSha256 });
  if (typeof authorizedPlanId !== 'string' || plan.plan_id !== authorizedPlanId) {
    throw Object.assign(new Error(`PLAN_ID_MISMATCH: the plan recomputed from the real frame, cut-out, prompt, parameters and code is ${plan.plan_id}, not the authorised ${authorizedPlanId ?? '(none)'}; nothing was sent`), { code: 'PLAN_ID_MISMATCH', recomputed: plan.plan_id });
  }
  const budget = new SpendGuard({ maxSpendEur: T1.ceiling_eur, maxImages: T1.n, maxVideoSeconds: 0 });
  const result = await editProductImage({
    config, authorization, asset: { ref: T1_FRAME_ASSET_REF, bytes: frameBytes, media_type: 'image/png' },
    request: plan.request, budget, journal, outputStore, ...(fetchImpl ? { fetchImpl } : {}), ...(now ? { now } : {}),
  });
  const outputs = [];
  for (const stored of result.outputs) outputs.push(await outputStore.readBytes(stored));
  return Object.freeze({ plan, result, outputs, budget: budget.snapshot() });
}
