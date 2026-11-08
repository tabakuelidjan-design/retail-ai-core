// OPTION C: the executor core. Arm B's executor (full-power-tower-b-run.js) with the plan of option C and a SECOND input image: same asset reference for the frame, same SpendGuard (0.10 EUR, n = 2), same adapter call
// (plus `references`), same gate (the plan id is RECOMPUTED from the real bytes of BOTH images and the real code and compared with the id the owner authorised; a different id sends nothing, before any key is read).
import { editProductImage } from '../marketing-creative/alibaba/qwen-image-edit.js';
import { SpendGuard } from '../marketing-creative/alibaba/budget.js';
import { T1 } from './full-power-tower.js';
import { T1_FRAME_ASSET_REF } from './full-power-tower-run.js';
import { buildTcPlan, TC } from './full-power-tower-c.js';

export async function runTc({ frameBytes, frameMeta, referenceBytes, composition = null, authorizedPlanId, builderSha256, tcBuilderSha256, adapterSha256, runnerSha256 = null, config, authorization, referenceAuthorization, journal = null, outputStore, fetchImpl, now }) {
  const plan = buildTcPlan({ frameBytes, frameMeta, referenceBytes, composition, builderSha256, tcBuilderSha256, adapterSha256, runnerSha256 });
  if (typeof authorizedPlanId !== 'string' || plan.plan_id !== authorizedPlanId) {
    throw Object.assign(new Error(`PLAN_ID_MISMATCH: the plan recomputed from the real frame, reference, prompt, parameters and code is ${plan.plan_id}, not the authorised ${authorizedPlanId ?? '(none)'}; nothing was sent`), { code: 'PLAN_ID_MISMATCH', recomputed: plan.plan_id });
  }
  const budget = new SpendGuard({ maxSpendEur: TC.ceiling_eur, maxImages: T1.n, maxVideoSeconds: 0 });
  const result = await editProductImage({
    config, authorization, asset: { ref: T1_FRAME_ASSET_REF, bytes: frameBytes, media_type: 'image/png' },
    references: [{ asset: { ref: TC.reference_asset_ref, bytes: referenceBytes, media_type: 'image/png' }, authorization: referenceAuthorization }],
    request: plan.request, budget, journal, outputStore, ...(fetchImpl ? { fetchImpl } : {}), ...(now ? { now } : {}),
  });
  const outputs = [];
  for (const stored of result.outputs) outputs.push(await outputStore.readBytes(stored));
  return Object.freeze({ plan, result, outputs, budget: budget.snapshot() });
}
