// Nordla inter-module exchange contracts (step 2 of the single-application plan). ONE declared list of every exchange the apps may perform.
// Default deny: anything not listed here is refused. Core is the only issuer of access tickets and hand-offs; a module never calls another module.
//
//   kind     SSO_TICKET  Core issues a one-time signed ticket (sso-contract.js / handoff.js) that opens the module's own dashboard
//            HANDOFF     Core issues a one-time signed hand-off to Growth (identity/handoff.js), Growth re-checks access at use time
//            READER      Core reads a module's data in-process (Parle à Nordla, inbox) - only when the person and merchant may open that module
//   to       the module the exchange reaches; `module` is the entitlement it needs (module-catalog.js)
//   audience the ticket audience (never shared between modules)
//
// The list is a contract, not a route table: each entry names the existing route or reader that implements it (tests check it).

import { SSO_CONTRACT } from './sso-contract.js';
import { ANALYTICS_SSO_AUDIENCE } from '../finance/sso-ticket.js';
import { HANDOFF_AUDIENCE } from './handoff.js';

export const EXCHANGE_KINDS = Object.freeze({ SSO_TICKET: 'SSO_TICKET', HANDOFF: 'HANDOFF', READER: 'READER' });

export const EXCHANGES = Object.freeze([
  Object.freeze({ id: 'core-to-finance-dashboard', from: 'core', to: 'finance', kind: EXCHANGE_KINDS.SSO_TICKET, audience: SSO_CONTRACT.audienceOf.finance, module: 'finance', route: '/api/core/finance/open', purpose: 'open the Finance dashboard with the signed-in person' }),
  Object.freeze({ id: 'core-to-analytics-dashboard', from: 'core', to: 'analytics', kind: EXCHANGE_KINDS.SSO_TICKET, audience: ANALYTICS_SSO_AUDIENCE, module: 'analytics', route: '/api/core/analytics/open', purpose: 'open the Analytics dashboard with the signed-in person' }),
  Object.freeze({ id: 'core-to-growth', from: 'core', to: 'growth', kind: EXCHANGE_KINDS.HANDOFF, audience: HANDOFF_AUDIENCE, module: 'growth', route: '/api/core/growth/open', purpose: 'open Growth with the signed-in person (Growth re-checks membership, module and role)' }),
  Object.freeze({ id: 'core-reads-finance', from: 'core', to: 'finance', kind: EXCHANGE_KINDS.READER, audience: null, module: 'finance', route: 'Parle à Nordla / GET /api/core/finance/inbox', purpose: 'Core answers questions and lists the inbox from Finance data' }),
  Object.freeze({ id: 'core-reads-analytics', from: 'core', to: 'analytics', kind: EXCHANGE_KINDS.READER, audience: null, module: 'analytics', route: 'Parle à Nordla', purpose: 'Core answers sales questions from Analyses data' }),
]);

/** The declared exchange from one side to another of a given kind, or null (default deny). */
export function exchangeOf({ from, to, kind }) {
  return EXCHANGES.find((e) => e.from === from && e.to === to && e.kind === kind) ?? null;
}
