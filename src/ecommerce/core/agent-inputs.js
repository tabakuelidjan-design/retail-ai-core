// Nordla E-commerce - what the Market Opportunity agent may know of the merchant's DECLARED inputs.
// The merchant declares costs, VAT, capacities, prices and sourced proofs in E-commerce (stored on the Core's volume). The agent runs in Croissance,
// which cannot read that volume, so the Core relays a SNAPSHOT (src/ecommerce/server/inputs-relay.js). This pure function decides what the snapshot holds:
// NEVER a cost, a commission, a VAT rate or a margin input (the agent has no Finance right and must not be able to rebuild a margin).
//   kept: the sourced proofs (demand, competitor prices, platform conditions), the weekly capacity of a family or product, the selling price and family of a product,
//         and whether the merchant confirmed a channel's compliance.
//   dropped: unitCostEur, shippingCostEur, shippingChargedEur, commissionPct, paymentPct, paymentFixedEur, packagingEur, monthlyFeeEur, personalisationEur, vatRatePct.
import { emptyInputs } from './inputs.js';

const keep = (obj, names) => Object.fromEntries(names.filter((n) => obj && Object.hasOwn(obj, n) && obj[n] !== undefined && obj[n] !== null).map((n) => [n, obj[n]]));
const entries = (o) => (o && typeof o === 'object' && !Array.isArray(o) ? Object.entries(o).filter(([k]) => k !== '__proto__') : []);

/** @returns {object} an inputs object of the same shape as emptyInputs(), without any cost. */
export function agentInputsOf(inputs) {
  const src = inputs && inputs.v === 1 ? inputs : emptyInputs();
  const out = emptyInputs();
  for (const [id, c] of entries(src.channels)) if (c?.compliance === true) out.channels[id] = { compliance: true };
  for (const [id, f] of entries(src.families)) { const k = keep(f, ['weeklyCapacity']); if (Object.keys(k).length) out.families[id] = k; }
  for (const [id, p] of entries(src.products)) { const k = keep(p, ['priceEur', 'family', 'weeklyCapacity']); if (Object.keys(k).length) out.products[id] = k; }
  out.evidence = (Array.isArray(src.evidence) ? src.evidence : []).map((e) => keep(e, ['id', 'url', 'title', 'publisher', 'date', 'country', 'proof_type', 'channel', 'family', 'priceEur']));
  return out;
}

/** What the agent's view says about the merchant's own entries, so that neither the person nor the model has to guess whether they arrived. */
export function declaredInputsSummary(inputs, relayed) {
  if (!relayed) return { source: 'NOT_RELAYED', meaning: 'Les saisies faites dans E-commerce n’ont pas été transmises : seules les données Shopify sont utilisées.' };
  return {
    source: 'ECOMMERCE_RELAYED',
    meaning: 'Saisies E-commerce du commerçant transmises par Nordla, sans aucun coût ni marge.',
    proofs: inputs.evidence.length, familiesWithCapacity: Object.keys(inputs.families), productsWithDeclaredPriceOrFamily: Object.keys(inputs.products).length,
    channelsConfirmedCompliant: Object.keys(inputs.channels),
  };
}
