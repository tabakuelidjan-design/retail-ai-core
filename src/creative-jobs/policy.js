// NORDLA CRÉATEUR — COMMERCIAL JOB POLICY (V1, provisional, owner-set 2026-11-03). Pure data and pure functions: no clock, no I/O.
//
// A JOB is one customer request for one deliverable. Its bounds are enforced BEFORE every paid operation (service.js guards the text port and the image render with them):
//   time   8 minutes per attempt                 cost   EUR 0.25 per job in total, all attempts, failed work included (held amounts count as spent)
//   work   2 attempts, 2 image calls, 3 variants per image call, 2 repairs per attempt
// Cost arithmetic (budget.js prices, 1080x1350 = 1K tier): one image call of 3 variants = USD 0.03438 x 3 + 0.00275 = 0.106; text of a full run ~ 0.016 observed. So the worst case
// of a job is 2 image calls (0.212) + text (<= 0.038 left) = 0.25: a transient retry OR a regeneration fits, never both plus another attempt. The spend guard refuses anything beyond.
import { isRetrySafeImageError } from '../creative-autonomy/scene-engine.js';

export const JOB_POLICY = Object.freeze({
  deadline_ms: 8 * 60 * 1000,
  max_cost_eur: 0.25,
  max_attempts: 2,
  max_image_calls: 2,
  variants: 3,
  max_repairs: 3,
  // one of the repairs is reserved for the STAGE: no other stage can take it (real runs: IDEATE and ART_DIRECT spent the whole pool and the stage had none left)
  reserved_repairs: Object.freeze({ STAGE: 1 }),
  // dedicated headline calls (tiny, own output cap, outside the shared repair pool): used only when the model's headline and alternatives all break the hard rules
  max_headline_calls: 1,
  // a paid image call is not STARTED with less than this left: the provider timeout is 120 s, plus local checks and composing
  min_ms_before_image_call: 180 * 1000,
  // the least budget worth an attempt: one image call + the text of a run (0.106 + about 0.03)
  min_budget_for_attempt_eur: 0.14,
  // in-flight worst cases used to account honestly for a paid call whose outcome is unknown (crash during the call)
  worst_case_image_call_eur: 0.107,
  worst_case_text_call_eur: 0.01,
  max_revisions_per_job: 1,
  dispute_window_days: 7,
  max_disputes_per_job: 1,
});

export const SUPPORTED_SCOPE = Object.freeze({
  categories: Object.freeze(['POWER_BANK', 'TUMBLER', 'GIFT_BOX', 'UV_PERSONALIZED_GIFT']),
  locales: Object.freeze(['fr', 'en']),
});

export const JOB_STATE = Object.freeze({ QUEUED: 'QUEUED', RUNNING: 'RUNNING', DELIVERED: 'DELIVERED', FAILED: 'FAILED', REJECTED_INPUT: 'REJECTED_INPUT', CANCELLED: 'CANCELLED' });
export const TERMINAL = Object.freeze(new Set([JOB_STATE.DELIVERED, JOB_STATE.FAILED, JOB_STATE.REJECTED_INPUT, JOB_STATE.CANCELLED]));

/** Every failure belongs to exactly one category (metrics) and says whether a free retry may help. */
export const FAILURE = Object.freeze({
  INPUT: 'INPUT', SAFETY: 'SAFETY', CONTRACT: 'CONTRACT', PROVIDER: 'PROVIDER', QUALITY: 'QUALITY', BUDGET: 'BUDGET', TIMEOUT: 'TIMEOUT', INTERNAL: 'INTERNAL',
});

const RULES = [
  // [test on the error code, category, retryable]
  [/^(JOB_DEADLINE)/, FAILURE.TIMEOUT, true],
  [/^(JOB_BUDGET|IMAGE_LIMIT_EXCEEDED|BUDGET|SPEND|VIDEO_SECONDS)|exceed|CALL_LIMIT|SCENE_IMAGE_CALL_LIMIT/i, FAILURE.BUDGET, false],
  [/^(EXTERNAL_MEDIA|MEDIA_|CLEARANCE|CREATIVE_LEDGER_UNAVAILABLE|SOURCE_)|NOT_AUTHORI[SZ]ED|AUTHORI[SZ]ATION/i, FAILURE.SAFETY, false],
  [/^SCENE_(NO_VARIANT_PASSED|GEOMETRY)/, FAILURE.QUALITY, true],
  [/^(SCENE_NOT_MEASURABLE)/, FAILURE.INTERNAL, true],
  [/^STOPPED_NO_CONCEPT_SELECTED$/, FAILURE.QUALITY, true],
  [/^(STOPPED_BRIEF_INCOMPLETE|CONCEPTS_ONLY_ASSET_NOT_USABLE)$/, FAILURE.INPUT, false],
  [/^(BRAIN_PORT_FAILED|HTTP_|TIMEOUT|Throttling|INVALID_PROVIDER_RESPONSE|ECONN|ENOTFOUND|FETCH)/i, FAILURE.PROVIDER, true],
  [/^(BRAIN_|REPAIR_)/, FAILURE.CONTRACT, true],
];

/** { category, retryable } for an error code (or a run status). Unknown codes are INTERNAL and retryable once: never silently "safe". */
export function classifyFailure(code) {
  const c = String(code ?? '');
  for (const [re, category, retryable] of RULES) if (re.test(c)) return { category, retryable };
  return { category: FAILURE.INTERNAL, retryable: true };
}

export const isRetrySafeImage = isRetrySafeImageError;

/** The words the customer reads: never a code, never a stack, always what happens next and that nothing was charged. */
const MESSAGES = Object.freeze({
  fr: Object.freeze({
    DELIVERED: 'Votre visuel est prêt.',
    INPUT: 'Cette demande ne peut pas être traitée telle quelle (photo ou informations insuffisantes). Aucun crédit n’a été utilisé.',
    SAFETY: 'Nous n’avons pas pu produire ce visuel en respectant la fidélité de votre produit et vos règles. Aucun crédit n’a été utilisé.',
    CONTRACT: 'La création n’a pas abouti. Aucun crédit n’a été utilisé. Vous pouvez relancer sans rien ressaisir.',
    PROVIDER: 'Le service de création est momentanément indisponible. Aucun crédit n’a été utilisé. Vous pouvez relancer sans rien ressaisir.',
    QUALITY: 'Aucune des images produites ne respectait la fidélité de votre produit. Aucun crédit n’a été utilisé. Vous pouvez relancer sans rien ressaisir.',
    BUDGET: 'La création a atteint sa limite de ressources. Aucun crédit n’a été utilisé.',
    TIMEOUT: 'La création a pris trop de temps. Aucun crédit n’a été utilisé. Vous pouvez relancer sans rien ressaisir.',
    INTERNAL: 'Un incident technique est survenu. Aucun crédit n’a été utilisé. Vous pouvez relancer sans rien ressaisir.',
    NO_CREDIT: 'Votre solde de crédits est insuffisant.',
    UNSUPPORTED: 'Ce type de produit ou cette langue n’est pas encore pris en charge.',
  }),
  en: Object.freeze({
    DELIVERED: 'Your visual is ready.',
    INPUT: 'This request cannot be processed as it is (photo or information insufficient). No credit was used.',
    SAFETY: 'We could not produce this visual while keeping your product exact and respecting your rules. No credit was used.',
    CONTRACT: 'The creation did not complete. No credit was used. You can retry without re-entering anything.',
    PROVIDER: 'The creation service is temporarily unavailable. No credit was used. You can retry without re-entering anything.',
    QUALITY: 'None of the produced images kept your product exact. No credit was used. You can retry without re-entering anything.',
    BUDGET: 'The creation reached its resource limit. No credit was used.',
    TIMEOUT: 'The creation took too long. No credit was used. You can retry without re-entering anything.',
    INTERNAL: 'A technical incident occurred. No credit was used. You can retry without re-entering anything.',
    NO_CREDIT: 'Your credit balance is insufficient.',
    UNSUPPORTED: 'This product type or language is not supported yet.',
  }),
});
export const customerMessage = (key, locale = 'fr') => (MESSAGES[locale] ?? MESSAGES.fr)[key] ?? MESSAGES.fr.INTERNAL;

/** Revision and dispute policy (provisional, V1). Pure description, enforced by service.js. */
export const REVISION_DISPUTE_POLICY = Object.freeze({
  revision: 'ONE free revision per delivered job: deterministic adjustments inside the paid scene (text placement, text, framing that keeps the geometry). It costs no credit and no image call; a new scene is a new job and a new credit.',
  dispute: 'ONE dispute per delivered job, within 7 days of delivery. PRODUCT_ALTERED: credit refunded automatically and the job flagged for safety review. UNUSABLE_QUALITY, NOT_AS_BRIEFED, OTHER: reviewed by the operator within 2 working days; refund or reject, with a reason kept in the job history.',
});
export const DISPUTE_REASON = Object.freeze({ PRODUCT_ALTERED: 'PRODUCT_ALTERED', UNUSABLE_QUALITY: 'UNUSABLE_QUALITY', NOT_AS_BRIEFED: 'NOT_AS_BRIEFED', OTHER: 'OTHER' });
