// Nordla E-commerce - HTTP routes, behind the Growth session gate (hosted.js): merchant and person come from the session.
//   GET  /api/growth/ecommerce              facts of the existing products, opportunities, channels, the merchant's declared inputs
//   PUT  /api/growth/ecommerce/inputs       { change, version }   writers only; cost values also need the right to see costs
//   POST /api/growth/ecommerce/missions     { opportunityId }     writers only: prepares ONE Croissance mission (the single missions system)
// Storage: the existing Growth follow-up table, under its own versioned key that the browser's generic follow-up route can NOT write.
// Costs and margins are Finance data: shown only to OWNER / ADMIN / ACCOUNTANT, or to a person whose verified context has Finance AVAILABLE.
// No paid call, no AI, nothing published, no connection opened.
import { ecommerceFacts } from '../core/facts.js';
import { buildOpportunities, missionInputFor, agentView } from '../core/engine.js';
import { economicsView } from '../core/economic-intelligence.js';
import { channelById } from '../core/channels.js';
import { agentInputsOf, declaredInputsSummary } from '../core/agent-inputs.js';
import { CHANNELS, FAMILIES } from '../core/channels.js';
import { applyChange, emptyInputs, InputError, PROOF_TYPES } from '../core/inputs.js';
import { MissionError } from '../../growth/missions/mission.js';

const MAX_BODY = 32 * 1024;
const COST_ROLES = new Set(['OWNER', 'ADMIN', 'ACCOUNTANT']);
export const ecommerceKey = (scope) => `nordla.growth.ecommerce.v1:${scope}`;

async function body(req) {
  if (!String(req.headers['content-type'] ?? '').startsWith('application/json')) throw Object.assign(new InputError('BAD_CONTENT_TYPE'), { status: 415 });
  const chunks = []; let n = 0; for await (const c of req) { n += c.length; if (n > MAX_BODY) throw Object.assign(new InputError('BODY_TOO_LARGE'), { status: 413 }); chunks.push(c); }
  try { return JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}'); } catch { throw new InputError('BODY_INVALID'); }
}

/** What a person without the right to see costs receives: no cost, no margin, no declared amount. */
function withholdCosts(payload) {
  const product = (p) => ({ ...p, unitCostEur: null, costSource: 'WITHHELD' });
  return { ...payload,
    products: payload.products.map(product),
    opportunities: payload.opportunities.map((o) => ({ ...o, product: product(o.product), rentability: 'WITHHELD', axes: { ...o.axes, economics: 'réservé' }, economics: { status: 'WITHHELD' }, todo: o.todo.filter((t) => !t.startsWith('À saisir :')) })),
    inputs: { evidence: payload.inputs.evidence, vatRatePct: null, channels: {}, families: {}, products: {} },
  };
}

export function createEcommerceRoutes({ source, store, missions, merchantId, historyScope, writers, now = () => new Date() }) {
  const key = ecommerceKey(historyScope);
  async function stored() { const row = (await store.list(merchantId)).find((r) => r.key === key) ?? null; return { inputs: row?.value?.v === 1 ? { ...emptyInputs(), ...row.value } : emptyInputs(), version: row?.version ?? 0 }; }
  async function compute(inputs) {
    const { data, config } = await source();
    const facts = ecommerceFacts({ data, now: now(), config, inputs });
    return { facts, opportunities: buildOpportunities({ facts, inputs }) };
  }
  const originOf = (m) => (m.origin?.kind === 'ecommerce' ? m.origin.ref : null);
  const summary = (m) => ({ id: m.id, ref: originOf(m), status: m.status, statusLabel: m.statusLabel, objective: m.content.objective, channels: m.content.channels, results: m.results.length, missing: m.missing });

  /** The outlets view of this merchant for Market Opportunity (no cost, no margin amount). Null = no data source. */
  const forAgent = async (relayedInputs = null) => {
    if (!source) return null;
    const inputs = relayedInputs ?? (await stored()).inputs; // relayed = the Core's snapshot (already without any cost); otherwise this service's own (empty on a hosted Growth: the volume is the Core's)
    return { ...agentView({ ...(await compute(inputs)), inputs }), declaredInputs: declaredInputsSummary(inputs, relayedInputs !== null) };
  };

  const handle = async function handle(req, res, { pathname, access, canSeeCosts, json }) {
    if (!source) return json(res, 200, { state: 'NOT_CONNECTED', reason: 'TENANT_NOT_CONFIGURED' });
    const costs = canSeeCosts === true || COST_ROLES.has(access.role);
    const writer = writers.has(access.role);
    const actor = { id: access.userId, role: access.role, kind: 'human' };
    try {
      if (pathname === '/api/growth/ecommerce') {
        if (req.method !== 'GET') return json(res, 405, { error: { code: 'METHOD_NOT_ALLOWED' } });
        const { inputs, version } = await stored();
        const { facts, opportunities } = await compute(inputs);
        let list = null; try { list = (await missions.list()).filter(originOf).map(summary); } catch { list = null; } // unavailable is said, never shown as "none"
        const payload = { state: 'OK', generatedAt: now().toISOString(), currency: facts.currency, period: facts.period, stockReadAt: facts.stockReadAt, totals: facts.totals, months: facts.months, products: facts.products, opportunities, inputs, version, families: FAMILIES, proofTypes: PROOF_TYPES,
          channels: CHANNELS.map((c) => ({ id: c.id, label: c.label, kind: c.kind, countries: c.countries, facts: c.facts, needs: c.needs, monthlyFeeEur: c.monthlyFeeEur, sellsOnOwnStore: c.sellsOnOwnStore === true, electronicsRule: c.electronicsRule === true, source: c.source })),
          missions: list, canEdit: writer, canSeeCosts: costs };
        return json(res, 200, costs ? payload : withholdCosts(payload));
      }
      if (pathname === '/api/growth/ecommerce/inputs') {
        if (req.method !== 'PUT') return json(res, 405, { error: { code: 'METHOD_NOT_ALLOWED' } });
        if (!writer) return json(res, 403, { error: { code: 'FORBIDDEN_ROLE' } });
        const b = await body(req);
        const c = b.change ?? {};
        if (!costs && (c.channel || c.family || c.vatRatePct !== undefined || c.hourlyCostEur !== undefined || c.product?.unitCostEur !== undefined || c.product?.priceEur !== undefined)) return json(res, 403, { error: { code: 'COSTS_FORBIDDEN' } });
        if (!Number.isInteger(b.version) || b.version < 0) return json(res, 400, { error: { code: 'VERSION_REQUIRED' } });
        const { inputs } = await stored();
        const next = applyChange(inputs, c);
        // a product change from a person who cannot see costs keeps the amounts already declared for that product
        if (!costs && c.product) { const before = inputs.products[c.product.id] ?? {}; const kept = Object.fromEntries(Object.entries(before).filter(([k]) => k !== 'family')); const merged = { ...(next.products[c.product.id] ?? {}), ...kept }; if (Object.keys(merged).length) next.products[c.product.id] = merged; }
        const r = await store.put(merchantId, key, next, b.version, access.userId, now());
        if (!r.ok) return json(res, 409, { error: { code: r.code } });
        return json(res, 200, { ok: true, version: r.version });
      }
      if (pathname === '/api/growth/ecommerce/missions') {
        if (req.method !== 'POST') return json(res, 405, { error: { code: 'METHOD_NOT_ALLOWED' } });
        if (!writer) return json(res, 403, { error: { code: 'FORBIDDEN_ROLE' } });
        const b = await body(req);
        const { opportunities } = await compute((await stored()).inputs);
        const o = opportunities.find((x) => x.id === b.opportunityId); // the content comes from the server's own computation, never from the request
        if (!o) return json(res, 404, { error: { code: 'OPPORTUNITY_NOT_FOUND' } });
        const input = missionInputFor(o);
        if (!input) return json(res, 422, { error: { code: 'OPPORTUNITY_ADVISED_AGAINST' } });
        const open = (await missions.list()).find((m) => originOf(m) === o.id && m.status !== 'CLOSED');
        if (open) return json(res, 200, { mission: summary(open), existing: true });
        const m = await missions.create({ input, facts: { ecommerce: { verdict: o.verdict, axes: o.axes, rentability: o.rentability, computedAt: now().toISOString() } }, origin: { kind: 'ecommerce', ref: o.id }, actor });
        return json(res, 201, { mission: summary(m), existing: false });
      }
      return json(res, 404, { error: { code: 'NOT_FOUND' } });
    } catch (e) {
      if (e instanceof InputError) return json(res, e.status, { error: { code: e.code, ...(e.field ? { field: e.field } : {}) } });
      if (e instanceof MissionError) return json(res, e.status ?? 400, { error: { code: e.code } });
      throw e;
    }
  };
  handle.forAgent = forAgent;
  /** Core side: the declared inputs of this merchant, without any cost, for the relay to the agent's service. */
  handle.agentInputs = async () => agentInputsOf((await stored()).inputs);
  /** Core side: DERIVED economics (contribution, floor price, maximum discount, certainty, missing costs) of the best sellers, for the authorised experts. Never a raw cost. Null without a data source. */
  handle.economics = async () => {
    if (!source) return null;
    const { inputs } = await stored();
    return economicsView({ facts: (await compute(inputs)).facts, inputs, channel: channelById('own_store'), max: 12 });
  };
  return handle;
}
