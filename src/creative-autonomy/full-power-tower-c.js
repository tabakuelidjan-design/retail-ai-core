// OPTION C (2026-11-08): a VISUAL REFERENCE sent to the generator together with the product frame. The same call as arms A and B (full-power-tower.js: model, region, scope, n, size, seed, prompt_extend, ceiling, negative prompt, restoration) with TWO input images:
//   image 1 = the product frame (authentic cut-out on grey: identity, perspective, position, cables)        image 2 = the owner's reference image, a QUALITY reference only (light, materials, proportions, depth), never a scene to copy.
// The brief is short; the generator designs the setting and the lighting. PURE module: no network, no key, no file written. The plan id is content-addressed: it changes with the prompt, BOTH images' bytes, the order, the parameters and the sources.
import { createHash } from 'node:crypto';
import { T1 } from './full-power-tower.js';
import { B0_NEGATIVE } from './full-power-b0.js';
import { abInvariantsText } from './full-power-tower-b.js';
import { priceImagesEur } from '../marketing-creative/alibaba/budget.js';

const sha = (v) => createHash('sha256').update(v).digest('hex');

export const TC = Object.freeze({ id: 'TC', reference_asset_ref: 'asset://habb/direction/r1-quality-reference', input_images: 2, ceiling_eur: 0.10, order: Object.freeze(['PRODUCT_FRAME', 'QUALITY_REFERENCE']) });

const ZONE_WORDS = { FOREGROUND: 'In the foreground', MIDGROUND: 'In the middle ground', BACKGROUND: 'In the background' };
const TEXT_ZONE_WORDS = { TOP_LEFT: 'upper left', TOP_RIGHT: 'upper right', LEFT_COLUMN: 'left column', RIGHT_COLUMN: 'right column', BOTTOM_LEFT: 'lower left', BOTTOM_RIGHT: 'lower right' };
const stripDot = (t) => String(t ?? '').trim().replace(/[.\s]+$/, '');
const THIRD = (cx, W) => (cx / W < 0.4 ? 'left third' : cx / W > 0.6 ? 'right third' : 'centre');

/** The exact text: brief, roles of the two images, geometry of the frame, palette, calm area, then the product invariants and prohibitions (arm A's own, the same words as in the A/B comparison). */
export function buildTcPrompt({ frameMeta, composition = null }) {
  const [W, H] = frameMeta?.canvas ?? [1080, 1350];
  const share = Math.round((frameMeta.placement.h / H) * 100); const tip = Math.round((frameMeta.planned_body_lowest_point_y / H) * 100); const third = THIRD(frameMeta.planned_body_center_x, W);
  return [
    'Premium advertising photograph, 4:5 portrait, for HABB, Namur.',
    'Brief: introduce the Remax FC-02 blue power bank to customers who want to recharge with its integrated cables, without carrying separate cables.',
    'Two images are given. Image 1 is the product photograph on a neutral grey frame. Image 2 is a visual reference for the quality of the photograph.',
    `Image 1: keep the frame, the proportions, and the exact position and size of the product: the product is about ${share}% of the frame height, on the ${third} of the frame, its lowest point at about ${tip}% of the frame height, with the perspective already present in image 1. Replace the grey around it with a scene.`,
    'Image 2: use it only as a reference for the quality of the photograph: its control of light, the tactility of its materials, its proportions and its depth. Do not copy its objects, its architecture or its layout: the scene you make is a different place, with its own composition.',
    ...(composition ? [
      `The scene to make. Idea: ${stripDot(composition.idea)}. Setting: ${stripDot(composition.setting)}. Layout: ${stripDot(composition.structure)}. Materials: ${stripDot(composition.materials)}. Atmosphere: ${stripDot(composition.atmosphere)}. Light: ${stripDot(composition.light)}.`,
      ...['FOREGROUND', 'MIDGROUND', 'BACKGROUND'].flatMap((z) => (composition.elements ?? []).filter((e) => e.zone === z).map((e) => `${ZONE_WORDS[z]}: ${stripDot(e.element)}.`)),
      'The light of the scene stays consistent with the soft and even light already on the product in image 1, which is never relit.',
      'Palette: deep navy, terracotta, cool greys, white and near-black; no beige, cream or sand.',
      `Calm area: ${stripDot(composition.text_reserve.description)}. Keep the ${TEXT_ZONE_WORDS[composition.text_reserve.zone] ?? 'upper'} part of the frame calm and uncluttered, for a title added later.`,
    ] : [
      'Design the setting and the lighting yourself, premium and restrained, consistent with the soft and even light already on the product in image 1, which is never relit.',
      'Palette: deep navy, terracotta, cool greys, white and near-black; no beige, cream or sand.',
      'Keep the upper left part of the frame calm and uncluttered, for a title added later.',
    ]),
    abInvariantsText(),
  ].join(' ');
}

/** The request: arm A's call parameters and negative prompt, the prompt of option C. */
export function buildTcRequest({ frameMeta, composition = null }) {
  const prompt = buildTcPrompt({ frameMeta, composition });
  return Object.freeze({
    kind: 'PRODUCT_IN_SCENE', request_id: `tc-${sha(prompt).slice(0, 12)}`, capability: 'IMAGE_EDIT', text_policy: 'NO_CRITICAL_TEXT',
    purpose: T1.purpose, size: T1.size, n: T1.n, seed: T1.seed, prompt, negative_prompt: B0_NEGATIVE,
  });
}

/**
 * @param {object} i  frameBytes, frameMeta, referenceBytes (PNG bytes of image 2)   builderSha256 (arm A's builder), tcBuilderSha256 (this file), adapterSha256, runnerSha256
 */
export function buildTcPlan({ frameBytes, frameMeta, referenceBytes, composition = null, builderSha256, tcBuilderSha256, adapterSha256, runnerSha256 = null, usdToEur = 0.92 }) {
  if (!frameBytes?.length) throw new TypeError('frameBytes is required');
  if (!referenceBytes?.length) throw new TypeError('referenceBytes is required: option C sends a reference image');
  const request = buildTcRequest({ frameMeta, composition });
  const usd = priceImagesEur({ n: T1.n, size: T1.size.replace('*', 'x'), usdToEur: 1, inputImages: TC.input_images });
  const money = {
    image_call_usd: Math.round(usd * 1e5) / 1e5, calls: 1, output_images: T1.n, input_images: TC.input_images, text_calls: 0, vision_calls: 0,
    breakdown: `${T1.n} x 0.03438 USD (1K tier) + ${TC.input_images} x 0.00275 USD (input images: the frame and the reference; the provider does not document how input images are priced, the price is the local table's)`,
    MAX_authorised_eur_ledger_basis: Math.round(usd * 1e4) / 1e4, ESTIMATE_eur_at_0_92: Math.round(usd * usdToEur * 1e4) / 1e4,
    CEILING_application_eur: TC.ceiling_eur, CEILING_fits: usd <= TC.ceiling_eur, no_automatic_retry: true,
    note: 'Nothing else is billed: no text call, no vision call. The invoice is read in the Alibaba console after the attempt.',
  };
  const identity = {
    model: T1.model, provider: T1.provider, region: T1.region, scope: T1.scope, operation: T1.operation, purpose: T1.purpose,
    prompt_sha256: sha(request.prompt), negative_prompt_sha256: sha(request.negative_prompt), composition_sha256: composition ? sha(JSON.stringify(composition)) : null,
    parameters: { n: T1.n, size: T1.size, seed: T1.seed, prompt_extend: false, watermark: false },
    input_images: [{ role: TC.order[0], sha256: sha(frameBytes) }, { role: TC.order[1], sha256: sha(referenceBytes) }],
    product_cutout_sha256: frameMeta?.product_cutout_sha256 ?? null, ceiling_eur: TC.ceiling_eur, builder_sha256: sha(`${builderSha256}:${tcBuilderSha256}`), adapter_sha256: adapterSha256, runner_sha256: runnerSha256,
  };
  const plan_id = `tc-${sha(JSON.stringify(identity)).slice(0, 16)}`;
  return Object.freeze({
    plan_id, config: TC.id, direction: 'C (a quality reference image sent with the frame; the generator designs the decor)', identity, request, money,
    frame: { bytes: frameBytes.length, sha256: sha(frameBytes), canvas: frameMeta?.canvas ?? null, placement: frameMeta?.placement ?? null },
    reference: { bytes: referenceBytes.length, sha256: sha(referenceBytes), asset_ref: TC.reference_asset_ref },
  });
}
