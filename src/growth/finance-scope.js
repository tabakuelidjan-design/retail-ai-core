// NORDLA NOW - who may read the Finance section of the Core's commercial context inside Croissance.
// The Core builds the context under the Finance door of ONE person. Inside Croissance it is used three ways:
//   - by an agent the registry authorises (`finance: true`), run by that same person: it receives the Finance indicators, and its draft
//     is marked `confidentiality: 'finance'` so the server shows it only to people whose own context has Finance AVAILABLE;
//   - by any other agent, or by a mission (one record per merchant, read by every Growth member): the section is WITHHELD.
// Fail closed: a person without a relayed context, or whose context says REFUSED / NOT_CONNECTED / UNKNOWN, has no Finance right here.

export const FINANCE_CONFIDENTIALITY = 'finance';

/** True when THIS context (one person's, verified) carries Finance figures the Core allowed that person to read. */
export function financeAvailable(context) {
  return Boolean(context && typeof context === 'object' && context.sections && context.sections.finance && context.sections.finance.state === 'AVAILABLE');
}

/** The same context with its Finance section replaced by a WITHHELD state (no figure). Never mutates the original. */
export function withholdFinance(context) {
  if (!context || typeof context !== 'object' || !context.sections || !context.sections.finance) return context ?? null;
  const f = context.sections.finance;
  const finance = f.state === 'AVAILABLE' ? { state: 'WITHHELD', reason: 'FINANCE_NOT_SHARED', source: f.source ?? 'Finance' } : f;
  return { ...context, sections: { ...context.sections, finance } };
}
