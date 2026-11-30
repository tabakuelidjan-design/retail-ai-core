// NORDLA NOW N1 - the commercial context of ONE merchant, as the Core can read it for ONE person.
// Read-only aggregation of the readers the Core already runs for Parle à Nordla (finance-reader, analytics-reader, the Stock / Achats
// assistant tools, the Core case store, the Général service). Nothing is recomputed here and nothing is written: every figure is the
// owning module's own answer, with its source and its freshness. Each section carries ONE explicit state:
//   AVAILABLE      the module answered for this person
//   UNKNOWN        the module is connected but its answer could not be read now (error, timeout, no report yet) - never a zero
//   NOT_CONNECTED  no reader for this module on this server
//   REFUSED        the module exists but this person or this merchant may not read it (the module door rule, module-catalog.js)
// The Shopify catalogue, prices and stock are NOT copied here: Croissance reads them from the Core's Shopify sync tables (one source).

export const CONTEXT_STATES = Object.freeze({ AVAILABLE: 'AVAILABLE', UNKNOWN: 'UNKNOWN', NOT_CONNECTED: 'NOT_CONNECTED', REFUSED: 'REFUSED' });
export const CONTEXT_SECTIONS = Object.freeze(['finance', 'analytics', 'stock', 'sourcing', 'objectives', 'shopify']);
export const CONTEXT_VERSION = 1;
const DEFAULT_TIMEOUT_MS = 4000;
const MAX_LIST = 10;

/** The module door that guards each section (module-catalog.js keys). Objectives are the merchant's own settings (Paramètres > Général, part of the Core), read by any member. */
// Stock / Achats and Sourcing share ONE entitlement ('sourcing'), as at the server gate and in the Core module list.
export const SECTION_DOOR = Object.freeze({ finance: 'finance', analytics: 'analytics', stock: 'sourcing', sourcing: 'sourcing', objectives: null, shopify: null });

const S = CONTEXT_STATES;
const withTimeout = (p, ms) => Promise.race([p, new Promise((_, rej) => setTimeout(() => rej(Object.assign(new Error('timeout'), { code: 'TIMEOUT' })), ms))]);
const codeOf = (e) => String(e?.code ?? 'READ_FAILED').replace(/[^A-Z0-9_]/gi, '').slice(0, 40) || 'READ_FAILED';

/** Finance: what is owed to suppliers and the treasury position, Finance's own figures (cents, per currency, never converted). */
async function financeSection(finance) {
  const [p, t] = await Promise.all([finance.payables(), finance.treasury({ horizonDays: 30 }).catch((e) => ({ error: codeOf(e) }))]);
  return {
    source: p.source ?? finance.source ?? 'Finance', asOf: p.asOf ?? null,
    data: {
      payables: { openCount: p.items.length, overdue: p.overdue, dueSoon: p.dueSoon, notYetValidated: p.notYetValidated, remainingCentsByCurrency: p.totals },
      treasury: t.error ? { state: S.UNKNOWN, reason: t.error } : { state: S.AVAILABLE, horizonDays: t.horizonDays, position: t.position ?? null, warnings: (t.warnings ?? []).length, undatedItems: t.undated ?? 0 },
    },
  };
}

/** Analyses: net sales of the last 30 days and the engine's own comparison (no estimate, freshness and completeness kept). */
async function analyticsSection(analytics) {
  const r = await analytics.salesOverview({ periodKey: 'last_30_days' });
  if (!r.ok) return { unknown: r.error ?? 'DATA_UNAVAILABLE', source: r.source ?? analytics.source ?? 'Analyses' };
  return { source: r.source, asOf: r.freshness?.reportGeneratedAt ?? r.freshness?.asOf ?? null, data: { period: r.period, currency: r.currency, values: r.values, comparison: r.comparison, freshness: r.freshness, completeness: r.completeness, channels: (r.channels ?? []).slice(0, MAX_LIST) } };
}

/** Stock / Achats: positions, goods expected, open and late purchase orders, reorder alerts - the assistant's READ tools only. */
async function stockSection(procurement) {
  const call = async (name) => { const r = await procurement.call(name, {}); if (!r || r.status !== 'OK') throw Object.assign(new Error(name), { code: r?.code ?? r?.status ?? 'READ_FAILED' }); return r; };
  const [ov, tr, po, late, ro] = await Promise.all([call('stock_overview'), call('goods_in_transit'), call('open_purchase_orders'), call('delayed_orders'), call('reorder_alerts')]);
  const positions = Array.isArray(ov.positions) ? ov.positions : [];
  const orders = po.orders ?? [];
  const byStatus = {}; for (const o of orders) byStatus[o.status] = (byStatus[o.status] ?? 0) + 1;
  const alerts = Array.isArray(ro.alerts) ? ro.alerts : [];
  const onr = tr.orderedNotReceived ?? null;
  return {
    source: 'Stock et Achats', asOf: null,
    data: {
      items: positions.length,
      valuation: ov.valuation ?? null, // moving weighted average; units without a known cost are counted, never valued
      reorderAlerts: { count: alerts.length, stockouts: alerts.filter((a) => a.level === 'STOCKOUT').length, items: alerts.slice(0, MAX_LIST).map((a) => ({ sku: a.sku ?? null, level: a.level ?? null, available: a.available ?? null, incoming: a.incoming ?? null, reorderPoint: a.reorderPoint ?? null, suggestedQty: a.suggestedQty ?? null })) },
      orderedNotReceived: onr ? { units: onr.units ?? null, goodsValueMinorByCurrency: onr.goodsValueMinorByCurrency ?? {} } : null,
      purchaseOrders: { open: orders.length, byStatus, delayed: Array.isArray(late.delayed) ? late.delayed.length : null },
    },
  };
}

/** Sourcing: counts only (supplier files are confidential: no name, price or document leaves the module through this context). */
async function sourcingSection(store) {
  const cases = await store.list();
  const list = Array.isArray(cases) ? cases : [];
  const byStatus = {}; for (const c of list) { const s = String(c?.status ?? c?.stage ?? 'UNKNOWN'); byStatus[s] = (byStatus[s] ?? 0) + 1; }
  return { source: 'Sourcing (dossiers fournisseurs)', asOf: null, data: { cases: list.length, byStatus } };
}

/** Objectives: what the merchant set in Paramètres > Général for Croissance (priority, expected result, deadline, featured offers, constraints). */
async function objectivesSection(general, merchantId) {
  const c = await general.contextFor({ tenant: { merchantId }, module: 'growth' });
  const o = c.objectives ?? {};
  const set = Object.values(o).some((v) => v !== null && v !== undefined && !(Array.isArray(v) && v.length === 0));
  return { source: 'Paramètres > Général', asOf: null, empty: !set, data: { objectives: o, activity: c.activity ?? null } };
}

/**
 * @param o.readers   { finance?, analytics?, procurement?, store?, general? } - the readers the Core already has (null = not connected)
 * @param o.decide    (doorKey) => { ok: true } | { ok: false, state: string, code: string } - the module door for THIS person and merchant
 * @param o.merchantId the merchant of this server (never taken from a request)
 */
export function createCommercialContext({ readers = {}, decide, merchantId, now = () => new Date(), timeoutMs = DEFAULT_TIMEOUT_MS }) {
  if (typeof decide !== 'function') throw new TypeError('createCommercialContext: decide is required (module door rule)');
  if (typeof merchantId !== 'string' || !merchantId) throw new TypeError('createCommercialContext: merchantId is required');
  const build = {
    finance: () => (readers.finance ? financeSection(readers.finance) : null),
    analytics: () => (readers.analytics ? analyticsSection(readers.analytics) : null),
    stock: () => (readers.procurement ? stockSection(readers.procurement) : null),
    sourcing: () => (readers.store ? sourcingSection(readers.store) : null),
    objectives: () => (readers.general ? objectivesSection(readers.general, merchantId) : null),
  };

  async function section(key) {
    if (key === 'shopify') return { state: S.NOT_CONNECTED, source: 'Synchronisation Shopify du Core', reason: 'READ_BY_GROWTH', note: 'Le catalogue, les prix et le stock Shopify sont lus par Croissance depuis la synchronisation du Core (une seule source) ; ce contexte ne les recopie pas.' };
    const door = SECTION_DOOR[key];
    if (door) { const d = await decide(door); if (!d?.ok) return { state: S.REFUSED, reason: d?.code ?? 'REFUSED', refusal: d?.state ?? null }; }
    const start = build[key];
    if (!start) return { state: S.UNKNOWN, reason: 'SECTION_UNKNOWN' };
    let r;
    try { r = await withTimeout(Promise.resolve().then(start), timeoutMs); } catch (e) { return { state: S.UNKNOWN, reason: codeOf(e) }; }
    if (r === null) return { state: S.NOT_CONNECTED, reason: 'NO_READER' };
    if (r.unknown) return { state: S.UNKNOWN, reason: String(r.unknown), source: r.source ?? null };
    return { state: r.empty ? S.UNKNOWN : S.AVAILABLE, ...(r.empty ? { reason: 'NOT_SET_BY_MERCHANT' } : {}), source: r.source, asOf: r.asOf ?? null, data: r.data };
  }

  /** The whole context for this person: every section has a state; nothing is ever filled in when a module does not answer. */
  async function snapshot() {
    const entries = await Promise.all(CONTEXT_SECTIONS.map(async (k) => [k, await section(k)]));
    const sections = Object.fromEntries(entries);
    const summary = Object.fromEntries(Object.values(S).map((st) => [st, CONTEXT_SECTIONS.filter((k) => sections[k].state === st)]));
    return { v: CONTEXT_VERSION, merchantId, generatedAt: now().toISOString(), sections, summary };
  }
  return Object.freeze({ snapshot, section });
}
