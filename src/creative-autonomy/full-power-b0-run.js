// "Qwen pleins pouvoirs" B0: the EXECUTOR core. It sends nothing by itself: the caller injects the provider (fetchImpl). Tests inject a fake one.
// The single safety rule here: the plan id is RECOMPUTED from the real bytes and the real code, and compared with the id the owner authorised.
// A different id (a changed prompt, frame, cut-out, parameter, model, region, ceiling or source file) blocks the call BEFORE any key is read, any budget reserved and any byte sent.
import { editProductImage } from '../marketing-creative/alibaba/qwen-image-edit.js';
import { SpendGuard } from '../marketing-creative/alibaba/budget.js';
import { B0, buildB0Plan } from './full-power-b0.js';

export const B0_FRAME_ASSET_REF = 'asset://habb/remax-fc02-b0/frame';

/**
 * @param {object} input
 *   frameBytes, frameMeta        the frame (PNG bytes) and its meta (frame_b0.json)
 *   authorizedPlanId             the plan id the owner authorised (never read from the plan file itself)
 *   builderSha256, adapterSha256, runnerSha256   the SHA-256 of the three source files that build, run and send the request
 *   config, authorization, journal, outputStore, fetchImpl, now         as editProductImage
 */
export async function runB0({ frameBytes, frameMeta, authorizedPlanId, builderSha256, adapterSha256, runnerSha256 = null, config, authorization, journal = null, outputStore, fetchImpl, now }) {
  const plan = buildB0Plan({ frameBytes, frameMeta, builderSha256, adapterSha256, runnerSha256 });
  if (typeof authorizedPlanId !== 'string' || plan.plan_id !== authorizedPlanId) {
    throw Object.assign(new Error(`PLAN_ID_MISMATCH: the plan recomputed from the real frame, cut-out, prompt, parameters and code is ${plan.plan_id}, not the authorised ${authorizedPlanId ?? '(none)'}; nothing was sent`), { code: 'PLAN_ID_MISMATCH', recomputed_plan_id: plan.plan_id });
  }
  // the SpendGuard refuses, BEFORE the call, any reservation above the ceiling of THIS attempt (0.10 EUR) and any image count above n
  const budget = new SpendGuard({ maxSpendEur: B0.ceiling_eur, maxImages: B0.n, maxVideoSeconds: 0 });
  const result = await editProductImage({
    config, authorization, asset: { ref: B0_FRAME_ASSET_REF, bytes: frameBytes, media_type: 'image/png' },
    request: plan.request, budget, journal, outputStore, ...(fetchImpl ? { fetchImpl } : {}), ...(now ? { now } : {}),
  });
  const outputs = [];
  for (const stored of result.outputs) outputs.push(await outputStore.readBytes(stored));
  return Object.freeze({ plan, result, outputs, budget: budget.snapshot() });
}
