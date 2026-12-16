// Nordla E-commerce - what the MERCHANT declares (costs per channel and per family, product price or family, sourced evidence).
// Pure validation: an unknown field, an out-of-range number or an incomplete source is refused. An empty value means UNKNOWN, never 0.
import { CHANNEL_IDS, FAMILY_KEYS } from './channels.js';
import { isCompleteWebResult } from '../../brand-strategist/web-research-port.js';

export const PROOF_TYPES = Object.freeze({ demand: 'Demande', competitor_price: 'Prix d’un concurrent', conditions: 'Conditions de la plateforme' });
export const MAX_EVIDENCE = 120;
export const MAX_PRODUCT_INPUTS = 400;
export const MAX_VALUE_BYTES = 220 * 1024; // under the follow-up table limit

const CHANNEL_FIELDS = { shippingCostEur: 500, shippingChargedEur: 500, commissionPct: 90, paymentPct: 30, paymentFixedEur: 50, packagingEur: 200, monthlyFeeEur: 5000 };
const FAMILY_FIELDS = { personalisationEur: 500, weeklyCapacity: 100000, productionMinutes: 600 };
const PRODUCT_FIELDS = { priceEur: 100000, unitCostEur: 100000, weeklyCapacity: 100000 };

export class InputError extends Error { constructor(code, field = null) { super(code); this.code = code; this.field = field; this.status = 400; } }
export const emptyInputs = () => ({ v: 1, vatRatePct: null, channels: {}, families: {}, products: {}, evidence: [] });

function numberOrNull(v, max, field) {
  if (v === null || v === undefined || v === '') return null;
  const n = typeof v === 'number' ? v : Number(String(v).trim().replace(',', '.'));
  if (!Number.isFinite(n) || n < 0 || n > max) throw new InputError('VALUE_OUT_OF_RANGE', field);
  return Math.round(n * 100) / 100;
}
function fields(input, spec, where) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) throw new InputError('VALUE_INVALID', where);
  const out = {};
  for (const [k, v] of Object.entries(input)) {
    if (!Object.hasOwn(spec, k)) throw new InputError('FIELD_UNKNOWN', `${where}.${k}`);
    const n = numberOrNull(v, spec[k], `${where}.${k}`); if (n !== null) out[k] = n;
  }
  return out;
}

/** Applies one change set to the stored inputs and returns the new value (the stored one is not mutated). */
export function applyChange(current, change) {
  const next = structuredClone(current && current.v === 1 ? current : emptyInputs());
  if (!change || typeof change !== 'object') throw new InputError('VALUE_INVALID');
  if (Object.hasOwn(change, 'vatRatePct')) next.vatRatePct = numberOrNull(change.vatRatePct, 30, 'vatRatePct');
  if (Object.hasOwn(change, 'hourlyCostEur')) next.hourlyCostEur = numberOrNull(change.hourlyCostEur, 500, 'hourlyCostEur'); // cost of an hour of production work; unset = unknown
  if (change.channel) {
    const { id, compliance, ...rest } = change.channel;
    if (!CHANNEL_IDS.includes(id)) throw new InputError('CHANNEL_UNKNOWN');
    const kept = next.channels[id]?.compliance;
    // a field that is NOT in the change is left as it was (a partial change can never erase data silently); a field sent empty becomes unknown again
    const untouchedCh = Object.fromEntries(Object.entries(next.channels[id] ?? {}).filter(([k]) => k !== 'compliance' && !Object.hasOwn(change.channel, k)));
    const clean = { ...untouchedCh, ...fields(rest, CHANNEL_FIELDS, `channel.${id}`) };
    const conf = compliance === undefined ? kept === true : compliance === true;
    next.channels[id] = { ...clean, ...(conf ? { compliance: true } : {}) };
  }
  if (change.family) {
    const { id, ...rest } = change.family;
    if (!FAMILY_KEYS.includes(id)) throw new InputError('FAMILY_UNKNOWN');
    // same rule as for a product: a field that is NOT in the change is left as it was; an emptied one becomes unknown again
    const untouchedFam = Object.fromEntries(Object.entries(next.families[id] ?? {}).filter(([k]) => !Object.hasOwn(change.family, k)));
    next.families[id] = { ...untouchedFam, ...fields(rest, FAMILY_FIELDS, `family.${id}`) };
  }
  if (change.product) {
    const { id, family, ...rest } = change.product;
    if (typeof id !== 'string' || !id || id.length > 80 || id === '__proto__') throw new InputError('PRODUCT_UNKNOWN');
    if (family !== undefined && family !== null && family !== '' && !FAMILY_KEYS.includes(family)) throw new InputError('FAMILY_UNKNOWN');
    // a field the form did not send is left as it was (a person without the cost right does not erase the costs); an emptied one becomes unknown
    const untouched = Object.fromEntries(Object.entries(next.products[id] ?? {}).filter(([k]) => !Object.hasOwn(change.product, k)));
    const clean = { ...untouched, ...fields(rest, PRODUCT_FIELDS, 'product'), ...(family ? { family } : {}) };
    if (Object.keys(clean).length) next.products[id] = clean; else delete next.products[id];
    if (Object.keys(next.products).length > MAX_PRODUCT_INPUTS) throw new InputError('PRODUCT_LIMIT');
  }
  if (change.addEvidence) next.evidence = [...next.evidence, evidenceOf(change.addEvidence, next.evidence)];
  if (change.removeEvidence !== undefined) next.evidence = next.evidence.filter((e) => e.id !== change.removeEvidence);
  if (Buffer.byteLength(JSON.stringify(next)) > MAX_VALUE_BYTES) throw new InputError('VALUE_TOO_LARGE');
  return next;
}

/** A source is kept only when complete (address, title, publisher, date, country, proof type) and about one channel and one family. */
function evidenceOf(input, existing) {
  if (existing.length >= MAX_EVIDENCE) throw new InputError('EVIDENCE_LIMIT');
  const s = (v, max) => (typeof v === 'string' ? v.trim().slice(0, max) : '');
  const e = { url: s(input.url, 500), title: s(input.title, 200), publisher: s(input.publisher, 120), date: s(input.date, 10), country: s(input.country, 2).toUpperCase(), proof_type: s(input.proof_type, 30) };
  if (!isCompleteWebResult(e) || !Object.hasOwn(PROOF_TYPES, e.proof_type)) throw new InputError('SOURCE_INCOMPLETE');
  const channel = s(input.channel, 30); const family = s(input.family, 30);
  if (!CHANNEL_IDS.includes(channel)) throw new InputError('CHANNEL_UNKNOWN');
  if (!FAMILY_KEYS.includes(family)) throw new InputError('FAMILY_UNKNOWN');
  const priceEur = e.proof_type === 'competitor_price' ? numberOrNull(input.priceEur, 100000, 'priceEur') : null;
  if (e.proof_type === 'competitor_price' && !(priceEur > 0)) throw new InputError('PRICE_REQUIRED');
  const n = existing.reduce((a, x) => Math.max(a, Number(String(x.id).slice(1)) || 0), 0) + 1;
  return { id: `e${n}`, ...e, channel, family, ...(priceEur ? { priceEur } : {}) };
}
