// THE INVARIANTS VISION REQUEST (lot A, 2026-11-07): ONE vision call per product photograph that LISTS what is visible on it (marks, ports, cables, finish, colours, hanging parts) and says, for each claim of the
// product sheet that is still uncertain, whether the photograph shows it. The answer is only a DRAFT for the owner: every item stays PENDING_CONFIRMATION until the owner confirms it (product-sheet.js).
// PURE module: builds the request and the plan (prompt, image, parameters, worst-case and expected cost, content-addressed plan id). No network, no key, no file written. It sends nothing.
import { createHash } from 'node:crypto';
import { worstCaseCallEur } from './providers.js';
import { priceTextEur } from '../marketing-creative/alibaba/budget.js';

const sha = (v) => createHash('sha256').update(v).digest('hex');

export const VISION_INVARIANTS = Object.freeze({
  id: 'V1', model: 'qwen3-vl-plus', provider: 'alibaba-cloud-model-studio', region: 'eu-central-1', scope: 'EU',
  operation: 'VISION_CRITIQUE', purpose: 'NORDLA_PRODUCT_EXAMINATION', // a NEW purpose: the existing critic authorisation (NORDLA_CREATIVE_CRITIQUE) does not cover reading a photograph for invariants
  max_output_tokens: 1200, temperature: 0, ceiling_eur: 0.03,
});

export const ANSWER_SHAPE = Object.freeze({
  items: [{ kind: 'MARK|PORT|CABLE|SHAPE|MATERIAL|COLOUR|HANGING_PART', item: 'what is visible, in plain words', exact_text: 'the printed text exactly as written, or null', where: 'where on the product', size: 'LARGE|MEDIUM|FINE_PRINT', priority: 'PRIMARY|SECONDARY', confidence: 'HIGH|MEDIUM|LOW' }],
  claims: [{ claim: 'the claim as given', visible: 'VISIBLE|NOT_VISIBLE|CONTRADICTED|UNSURE', evidence: 'what the photograph shows' }],
  not_visible_faces: 'what the photograph cannot show (back, underside, sides)',
});

/** @param {{ claims: string[] }} input  the claims of the product sheet that are not yet confirmed (held wordings, pending facts): they are CHECKED, never asserted. */
export function buildInvariantsRequest({ claims = [] } = {}) {
  const system = [
    'You examine ONE product photograph for an advertising studio. You describe only what you can SEE; you never invent, never guess a feature from the product type, and you say UNSURE when you cannot tell.',
    'List every printed mark or inscription (copy the text exactly, letter by letter, and say whether it is large or fine print), every port, socket and button, every cable (how many, their path, their connectors), the materials and finish, the colours, and any part that hangs.',
    'Then, for each claim you are given, say whether the photograph shows it: VISIBLE, NOT_VISIBLE, CONTRADICTED or UNSURE, with the evidence. A claim being absent from the photograph does not make it false: say NOT_VISIBLE.',
    'Also say which faces of the product the photograph cannot show.',
    'Answer with ONE JSON object and nothing else, shaped exactly like this: ' + JSON.stringify(ANSWER_SHAPE),
  ].join('\n');
  const user = JSON.stringify({ task: 'examine the attached product photograph', claims_to_check: claims });
  return Object.freeze({ system, user, max_tokens: VISION_INVARIANTS.max_output_tokens, temperature: VISION_INVARIANTS.temperature });
}

/** The plan for authorisation: content-addressed id (the two texts, the photograph bytes, the model, the region, the limits). `imageBytes` must be a PNG (its header gives the size the provider prices). */
export function buildInvariantsPlan({ imageBytes, claims = [], builderSha256 = null }) {
  if (!imageBytes?.length) throw new TypeError('imageBytes is required');
  const request = buildInvariantsRequest({ claims });
  const worst = worstCaseCallEur({ texts: [request.system, request.user], images: [Buffer.from(imageBytes)], maxOutputTokens: VISION_INVARIANTS.max_output_tokens, usdToEur: 1 });
  const expected = priceTextEur({ inputTokens: Math.ceil((request.system.length + request.user.length) / 4) + 1500, outputTokens: 600, usdToEur: 1 });
  const money = {
    calls: 1, vision_calls: 1, text_calls: 0, images_sent: 1,
    MAX_authorised_eur_ledger_basis: Math.round(worst.eur * 1e4) / 1e4, worst_input_tokens: worst.inputTokens, max_output_tokens: VISION_INVARIANTS.max_output_tokens,
    ESTIMATE_expected_eur: Math.round(expected * 1e4) / 1e4, CEILING_application_eur: VISION_INVARIANTS.ceiling_eur, CEILING_fits: worst.eur <= VISION_INVARIANTS.ceiling_eur, no_automatic_retry: true,
    note: 'Priced with the repository\'s own worst-case function (settlement guard) at 1 USD = 1 EUR; the real cost is the usage the provider reports. A parse failure may be asked ONCE more (a second call) only on a separate authorisation.',
  };
  const identity = { ...{ model: VISION_INVARIANTS.model, provider: VISION_INVARIANTS.provider, region: VISION_INVARIANTS.region, scope: VISION_INVARIANTS.scope, operation: VISION_INVARIANTS.operation, purpose: VISION_INVARIANTS.purpose },
    system_sha256: sha(request.system), user_sha256: sha(request.user), image_sha256: sha(imageBytes), max_output_tokens: VISION_INVARIANTS.max_output_tokens, temperature: VISION_INVARIANTS.temperature, ceiling_eur: VISION_INVARIANTS.ceiling_eur, builder_sha256: builderSha256 };
  return Object.freeze({ plan_id: `v1-${sha(JSON.stringify(identity)).slice(0, 16)}`, identity, request, money, image: { bytes: imageBytes.length, sha256: sha(imageBytes) }, executor: 'NOT BUILT: it will reuse the existing vision port (qwen-vision.js) and must refuse unless the plan id it recomputes equals the authorised one' });
}
