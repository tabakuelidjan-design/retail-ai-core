// A/B comparison, ARM B: the SAME call as arm A (full-power-tower.js), with ONE difference, the photographic direction.
//   A: the direction was written by hand (buildT1Prompt).   B: the direction was produced by NORDLA (concept, art direction and stage -> buildProductVisibleRequest), prepared and read by the owner (prepared.json).
// Everything else is taken from arm A's constants and builder, never copied: model, region, scope, n, size, seed, prompt_extend, ceiling, the frame, the cut-out, the negative prompt (B0_NEGATIVE: the provider's own
// negative of the prepared request is NOT sent, so that the two arms differ by the direction only) and the restoration (restore_pair.py, run by the CLI after the call).
// PURE module, no network, no key, no file written. The plan id is content-addressed: it changes with the prompt, the prepared text run, the frame, the cut-out, the parameters and the sources of both builders.
import { createHash } from 'node:crypto';
import { T1, buildT1Plan, buildT1Prompt } from './full-power-tower.js';
import { B0_NEGATIVE } from './full-power-b0.js';

const sha = (v) => createHash('sha256').update(v).digest('hex');

/** The invariants and prohibitions of the comparison: arm A's own sections 5 and 6, taken from arm A's prompt (not copied), so that both requests carry the SAME text for them. */
export function abInvariantsText() {
  const p = buildT1Prompt(); const i = p.indexOf('Image 1 is the only reference for the product.');
  if (i < 0) throw new Error('arm A prompt has no invariants section');
  return p.slice(i);
}

/** The request of arm B: the prepared prompt, arm A's negative prompt and arm A's call parameters. */
export function buildTbRequest({ prompt }) {
  if (typeof prompt !== 'string' || prompt.length < 200) throw new TypeError('the prepared prompt is required');
  return Object.freeze({
    kind: 'PRODUCT_IN_SCENE', request_id: `tb-${sha(prompt).slice(0, 12)}`, capability: 'IMAGE_EDIT', text_policy: 'NO_CRITICAL_TEXT',
    purpose: T1.purpose, size: T1.size, n: T1.n, seed: T1.seed, prompt, negative_prompt: B0_NEGATIVE,
  });
}

/**
 * @param {object} i  frameBytes, frameMeta                        the SAME frame as arm A
 *                    prompt                                       the prepared final prompt (decor_request.json#final_prompt)
 *                    preparedSha256                               the SHA-256 of prepared.json (binds the text run that produced the direction)
 *                    builderSha256 (A), tbBuilderSha256 (this file), adapterSha256, runnerSha256 (B's runner)
 */
export function buildTbPlan({ frameBytes, frameMeta, prompt, preparedSha256, builderSha256, tbBuilderSha256, adapterSha256, runnerSha256 = null, usdToEur = 0.92 }) {
  if (!preparedSha256) throw new TypeError('preparedSha256 is required: arm B is only the direction that was prepared and read');
  const a = buildT1Plan({ frameBytes, frameMeta, builderSha256, adapterSha256, runnerSha256, usdToEur }); // same money, same frame, same parameters, same identity fields as arm A
  const request = buildTbRequest({ prompt });
  const identity = { ...a.identity, prompt_sha256: sha(request.prompt), negative_prompt_sha256: sha(request.negative_prompt), builder_sha256: sha(`${builderSha256}:${tbBuilderSha256}`), prepared_sha256: preparedSha256 };
  const plan_id = `tb-${sha(JSON.stringify(identity)).slice(0, 16)}`;
  return Object.freeze({ plan_id, config: 'TB', direction: 'B (direction produced by Nordla, prepared and read)', identity, request, money: a.money, frame: a.frame });
}
