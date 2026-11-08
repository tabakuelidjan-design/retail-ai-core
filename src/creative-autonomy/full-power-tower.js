// "Qwen full power" test T1: direction A "Pierre bleue" (owner request 2026-11-07: reach the level of the OpenAI reference image; the disc-of-light ad is refused).
// PURE module, same discipline as full-power-b0.js: it builds the exact request and the plan (prompt, image, parameters, cost, stable plan id). No network, no key, no file written.
//
// T1 = ONE image-edit call, n = 2 variants of the SAME request, ONE input image (the frame: the authentic cut-out on grey, 38 % of the frame height), prompt_extend OFF, fixed seed.
// The scene asked for is derived from a study of the reference (stacked blocks, layered depth, rich materials, haze shafts of light, a counterweight on the right), translated to the Remax and HABB:
// Belgian blue limestone instead of the reference's pitted concrete, one terracotta accent, light from the UPPER LEFT because the real photo is lit from the left.
import { createHash } from 'node:crypto';
import { priceImagesEur } from '../marketing-creative/alibaba/budget.js';
import { IMAGE_EDIT_MODEL, IMAGE_EDIT_PROVIDER_ID } from '../marketing-creative/alibaba/qwen-image-edit.js';
import { B0_NEGATIVE } from './full-power-b0.js';

const sha = (v) => createHash('sha256').update(v).digest('hex');

export const T1 = Object.freeze({
  id: 'T1', direction: 'A', direction_name: 'Pierre bleue',
  model: IMAGE_EDIT_MODEL, provider: IMAGE_EDIT_PROVIDER_ID, region: 'eu-central-1', scope: 'GLOBAL',
  operation: 'IMAGE_EDIT', purpose: 'NORDLA_SCENE_PRODUCTION',
  n: 2, size: '1080*1350', seed: 424242, input_images: 1,
  product_height_share: 0.38,
  ceiling_eur: 0.10,
});

/** The scene text. Order of section 10 of PROPOSITION-QWEN-PLEINS-POUVOIRS.md: idea, useful geometry, light and depth, materials, invariants, real prohibitions. One language (English), no empty words. */
export function buildT1Prompt({ canvas = [1080, 1350], baseTipY = 837 } = {}) {
  const [, H] = canvas; const pct = (y) => Math.round((y / H) * 100);
  const tip = pct(baseTipY); const edge = tip + 2; const cubeFace = tip + 12; const blockFace = tip + 22;
  return [
    // 1. THE IDEA
    'Premium advertising photograph, 4:5 portrait, for a Belgian gift and tech store, in the spirit of a high-end architectural product still life.',
    'Idea: the pale blue power bank of image 1 is presented like a precious object on a stacked stone pedestal in a monumental room, while a low sun enters from the upper left through haze and sweeps soft diagonal shafts of light across the walls toward it.',
    // 2. THE USEFUL GEOMETRY
    'Keep the frame, the proportions, and the exact position and size of the product in image 1: the product is about 38% of the frame height.',
    `The product stands on the flat top of a dark navy matte cube with a fine leather-like grain; the straight front edge of the cube top is at about ${edge}% of the frame height, just in front of the lowest point of the product's base (about ${tip}%), and the plain front face of the cube continues down to about ${cubeFace}%. The product's cable hangs over that edge, in front of the plain face. The cube rests on a wider, lower block of honed blue-grey Belgian limestone, whose front face runs down to about ${blockFace}%.`,
    'Camera slightly above the top of the cube, medium-wide framing, with the perspective already present in image 1 (the product seen from a three-quarter, slightly raised view).',
    // 3. LIGHT AND DEPTH
    'Light: one low sun from the upper left, softened by haze. Three or four soft-edged diagonal shafts of light cross the wall behind the pedestal from the top left toward the lower right. The same soft, wide, directional light reaches the product from the left, as on image 1, with a gentle falloff to the right. The wall directly behind the product stays in deep shadow so that the pale product reads clearly; the brightest patch of light lies on the wall at the left. A soft contact shadow under the product and a soft shadow of the hanging cable on the cube face, both falling to the right; the stack casts a long soft shadow to the right on the floor.',
    'Depth in three planes. Foreground: a honed dark stone floor with a faint wet-polish reflection and one long raking streak of light. Middle ground: the two-block stack. Background: a tall wall of large blue-grey limestone slabs with one vertical joint, and on the right a large circular opening through which a sunlit terracotta plaster wall is seen.',
    // 4. THE MATERIALS
    'Materials: honed limestone with fine pale fossil flecks and small pores, a matte fine-grain navy cube, matte stone walls, a little haze in the air. Cool blue-grey shadows and warm white highlights; low saturation everywhere except the terracotta seen through the opening.',
    `Keep the lowest ${100 - 86}% of the frame calm, dark and uncluttered, for a title added later.`,
    // 5. THE INVARIANTS
    'Image 1 is the only reference for the product. Keep the product exactly as in image 1: its shape and proportions, its pale blue colour, its angle of view, the printed marks "45W", "REMAX" and "20000mAh", the ring text "FAST CHARGING POWER BANK 20000mAh", the display showing "100%" with its green bolt, the two ports on top (USB-C and orange USB-A), the side socket, the woven loop cable at the top left and the hanging cable with its USB-C connector. Do not redraw, recolour, relight, move or retouch the product.',
    // 6. THE PROHIBITIONS THAT ARE REALLY NEEDED
    'Add no brand marks, inscriptions, letters, numbers or watermark beyond those already printed on the product. No second product, no hands, no people, no plants.',
  ].join(' ');
}

export function buildT1Request({ canvas, baseTipY } = {}) {
  const prompt = buildT1Prompt({ canvas, baseTipY });
  return Object.freeze({
    kind: 'PRODUCT_IN_SCENE', request_id: `t1-${sha(prompt).slice(0, 12)}`, capability: 'IMAGE_EDIT', text_policy: 'NO_CRITICAL_TEXT',
    purpose: T1.purpose, size: T1.size, n: T1.n, seed: T1.seed,
    prompt, negative_prompt: B0_NEGATIVE,
  });
}

/** The plan for authorisation: content-addressed id (prompt, negative prompt, parameters, frame and cut-out bytes, model, region, ceiling, and the builder / runner / adapter sources). */
export function buildT1Plan({ frameBytes, frameMeta, builderSha256, adapterSha256, runnerSha256 = null, usdToEur = 0.92 }) {
  if (!frameBytes?.length) throw new TypeError('frameBytes is required');
  const request = buildT1Request({ canvas: frameMeta?.canvas, baseTipY: frameMeta?.planned_body_lowest_point_y });
  const usd = priceImagesEur({ n: T1.n, size: T1.size.replace('*', 'x'), usdToEur: 1, inputImages: T1.input_images });
  const money = {
    image_call_usd: Math.round(usd * 1e5) / 1e5, calls: 1, output_images: T1.n, input_images: T1.input_images, text_calls: 0, vision_calls: 0,
    breakdown: `${T1.n} x 0.03438 USD (1K tier: 1080*1350 = 1,458,000 px <= 2,250,000) + ${T1.input_images} x 0.00275 USD (input image)`,
    MAX_authorised_eur_ledger_basis: Math.round(usd * 1e4) / 1e4,
    ESTIMATE_eur_at_0_92: Math.round(usd * usdToEur * 1e4) / 1e4,
    CEILING_application_eur: T1.ceiling_eur, CEILING_fits: usd <= T1.ceiling_eur, no_automatic_retry: true,
    note: 'Nothing else is billed: no text call, no vision call. The invoice is read in the Alibaba console after the attempt.',
  };
  const identity = {
    model: T1.model, provider: T1.provider, region: T1.region, scope: T1.scope, operation: T1.operation, purpose: T1.purpose,
    prompt_sha256: sha(request.prompt), negative_prompt_sha256: sha(request.negative_prompt),
    parameters: { n: T1.n, size: T1.size, seed: T1.seed, prompt_extend: false, watermark: false }, input_image_sha256: sha(frameBytes),
    product_cutout_sha256: frameMeta?.product_cutout_sha256 ?? null, ceiling_eur: T1.ceiling_eur, builder_sha256: builderSha256, adapter_sha256: adapterSha256, runner_sha256: runnerSha256,
  };
  const plan_id = `t1-${sha(JSON.stringify(identity)).slice(0, 16)}`;
  return Object.freeze({ plan_id, config: T1.id, direction: `${T1.direction} (${T1.direction_name})`, identity, request, money, frame: { bytes: frameBytes.length, sha256: sha(frameBytes), canvas: frameMeta?.canvas ?? null, placement: frameMeta?.placement ?? null, background_grey: frameMeta?.background_grey ?? null, product_height_share: T1.product_height_share } });
}
