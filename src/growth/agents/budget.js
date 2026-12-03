// NORDLA NOW N2 - the money budget of the Growth AI agents, per merchant and per calendar month (Europe/Brussels is the merchant's business,
// but months are counted in UTC here: a budget month is the provider's billing month). An APPLICATION ceiling, not provider billing.
//   - Fail closed: no ceiling, or no declared price, means NO call (status NOT_CONFIGURED). A price is never guessed.
//   - Before a call the WORST case is reserved (input bounded by the context size, output by max_tokens); the call is refused when the
//     reservation would cross the ceiling. After the call the reservation is settled with the provider's reported usage, or kept at the
//     worst case when the provider reports nothing (never under-counted).
//   - Configuration (server environment, EUR):
//       GROWTH_AI_MONTHLY_BUDGET_EUR     ceiling per merchant and month (e.g. 150)
//       GROWTH_AI_PRICE_IN_EUR_PER_MTOK  price of one million input tokens, in EUR, as read on the provider's price page
//       GROWTH_AI_PRICE_OUT_EUR_PER_MTOK price of one million output tokens, in EUR
//       GROWTH_AI_PRICES_EUR_PER_MTOK    optional, per model: JSON {"<model>": [in, out], ...} - a model used by an agent must have a price
//                                        (its own, or the default pair above); a model without any declared price is refused (no guess)
//   - Stores: memory (tests, local) and an atomic JSON file (one process; a restart keeps the month). Amounts are integer micro-euros.
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';

export const BUDGET_STATE = Object.freeze({ OK: 'OK', NOT_CONFIGURED: 'NOT_CONFIGURED', EXHAUSTED: 'EXHAUSTED' });
export const JOURNAL_MAX = 500; // run journal entries kept per merchant and month
export const CHARS_PER_TOKEN_FLOOR = 2; // a conservative bound: fewer characters per token than any real tokenizer gives on French or JSON
// Chantier 2 - the TRUE bound: a token covers at least one byte of UTF-8 text, so the input tokens of a request are at most its byte length,
// plus what the provider adds around it (roles, structured-output instructions): INPUT_OVERHEAD_TOKENS, generous on purpose.
export const INPUT_OVERHEAD_TOKENS = 2_000;
// Web search (E-commerce, Market Opportunity): the provider reads the results as input tokens and bills each search. Their size is not
// bounded by the request, so this allowance per search is a generous ESTIMATE (not a true bound); settlement counts the reported usage.
export const SEARCH_INPUT_ALLOWANCE_TOKENS = 30_000;
const MICRO = 1_000_000;

export class BudgetError extends Error { constructor(code, status = 402) { super(code); this.code = code; this.status = status; } }

const num = (v) => { const t = String(v ?? '').trim(); if (!t) return null; const n = Number(t.replace(',', '.')); return Number.isFinite(n) && n >= 0 ? n : null; }; // empty = NOT declared (never 0)

/** The budget configuration from the server environment (values are numbers, never secrets). */
export function budgetConfigFromEnv(env = process.env) {
  const ceilingEur = num(env.GROWTH_AI_MONTHLY_BUDGET_EUR); const inEur = num(env.GROWTH_AI_PRICE_IN_EUR_PER_MTOK); const outEur = num(env.GROWTH_AI_PRICE_OUT_EUR_PER_MTOK);
  const prices = {}; let pricesInvalid = false;
  const rawPrices = String(env.GROWTH_AI_PRICES_EUR_PER_MTOK ?? '').trim();
  if (rawPrices) {
    try {
      const obj = JSON.parse(rawPrices);
      for (const [model, pair] of Object.entries(obj ?? {})) {
        const a = Array.isArray(pair) ? pair.map((x) => num(x)) : [null, null];
        if (a.length !== 2 || a[0] === null || a[1] === null || !model.trim()) { pricesInvalid = true; continue; }
        prices[model.trim()] = { in: a[0], out: a[1] };
      }
    } catch { pricesInvalid = true; }
  }
  const missing = [];
  if (ceilingEur === null) missing.push('GROWTH_AI_MONTHLY_BUDGET_EUR');
  const hasDefault = inEur !== null && outEur !== null;
  if (!hasDefault && !Object.keys(prices).length) { if (inEur === null) missing.push('GROWTH_AI_PRICE_IN_EUR_PER_MTOK'); if (outEur === null) missing.push('GROWTH_AI_PRICE_OUT_EUR_PER_MTOK'); }
  if (pricesInvalid) missing.push('GROWTH_AI_PRICES_EUR_PER_MTOK'); // a malformed price list is not ignored: nothing runs until it is fixed
  // price of 1 000 web searches in EUR: only agents with a search tool need it; without it THEY are refused (the others are unchanged)
  return { ceilingEur, inEurPerMTok: inEur, outEurPerMTok: outEur, prices, searchEurPer1000: num(env.GROWTH_AI_SEARCH_PRICE_EUR_PER_1000), missing };
}

export function createMemoryBudgetStore() {
  const m = new Map();
  return { read: (k) => m.get(k) ?? { reservedMicro: 0, spentMicro: 0, calls: 0 }, write: (k, v) => { m.set(k, v); }, durable: false };
}

export function createFileBudgetStore(path) {
  const load = () => { try { return existsSync(path) ? JSON.parse(readFileSync(path, 'utf8')) : {}; } catch { return {}; } };
  return {
    read: (k) => load()[k] ?? { reservedMicro: 0, spentMicro: 0, calls: 0 },
    write: (k, v) => { const all = load(); all[k] = v; mkdirSync(dirname(path), { recursive: true }); const tmp = `${path}.${process.pid}.tmp`; writeFileSync(tmp, JSON.stringify(all, null, 2)); renameSync(tmp, path); },
    durable: true,
  };
}

/**
 * @param o.config  budgetConfigFromEnv(...)
 * @param o.store   memory or file store
 */
export function createAgentBudget({ config, store = createMemoryBudgetStore(), now = () => new Date() }) {
  const configured = config && !config.missing?.length && config.ceilingEur !== null;
  const ceilingMicro = configured ? Math.round(config.ceilingEur * MICRO) : 0;
  const month = () => now().toISOString().slice(0, 7);
  const key = (scope) => `${scope}|${month()}`;
  /** The declared price of a model: its own, else the default pair, else null (refused). */
  const priceOf = (model) => (model && config.prices?.[model]) || (config.inEurPerMTok !== null && config.outEurPerMTok !== null && config.inEurPerMTok !== undefined ? { in: config.inEurPerMTok, out: config.outEurPerMTok } : null);
  const costMicro = (inTok, outTok, p) => Math.ceil((inTok * p.in + outTok * p.out)); // EUR per million tokens x tokens = micro-euros

  function status(scope) {
    if (!configured) return { state: BUDGET_STATE.NOT_CONFIGURED, missing: config?.missing ?? ['GROWTH_AI_MONTHLY_BUDGET_EUR'] };
    const r = store.read(key(scope)); const used = r.spentMicro + r.reservedMicro;
    return { state: used >= ceilingMicro ? BUDGET_STATE.EXHAUSTED : BUDGET_STATE.OK, month: month(), ceilingEur: config.ceilingEur, spentEur: r.spentMicro / MICRO, reservedEur: r.reservedMicro / MICRO, remainingEur: Math.max(0, ceilingMicro - used) / MICRO, calls: r.calls, durable: store.durable === true };
  }

  const worstMicro = ({ inputChars = 0, inputBytes = null, maxOutputTokens, searches, price, searchPrice }) => {
    const searchMicro = searches > 0 ? Math.ceil(searches * searchPrice * 1000) : 0; // EUR per 1 000 searches x searches = micro-euros x 1000
    const inTok = (Number.isInteger(inputBytes) ? Math.max(0, inputBytes) + INPUT_OVERHEAD_TOKENS : Math.ceil(Math.max(0, inputChars) / CHARS_PER_TOKEN_FLOOR)) + searches * SEARCH_INPUT_ALLOWANCE_TOKENS; const outTok = Math.max(0, Math.trunc(maxOutputTokens));
    return costMicro(inTok, outTok, price) + searchMicro;
  };
  /** The smallest reservation any DECLARED model could need (undeclared search price counted as 0): a lower bound, or null when no price is declared. */
  function floor({ inputBytes = 0, maxOutputTokens, searches = 0 }) {
    if (!configured) return null;
    const declared = [...Object.values(config.prices ?? {}), ...(priceOf('__default__') ? [priceOf('__default__')] : [])];
    return declared.length ? Math.min(...declared.map((price) => worstMicro({ inputBytes, maxOutputTokens, searches, price, searchPrice: config.searchEurPer1000 ?? 0 }))) / MICRO : null;
  }
  /** The worst case of one call WITHOUT reserving anything: { worstEur | null, missing: ['MODEL_PRICE' | 'SEARCH_PRICE'] }. */
  function quote({ inputBytes = 0, maxOutputTokens, model = null, searches = 0 }) {
    if (!configured) return { worstEur: null, missing: [] };
    const price = priceOf(model); const searchPrice = config.searchEurPer1000 ?? null;
    const missing = [...(price ? [] : ['MODEL_PRICE']), ...(searches > 0 && searchPrice === null ? ['SEARCH_PRICE'] : [])];
    return { worstEur: missing.length ? null : worstMicro({ inputBytes, maxOutputTokens, searches, price, searchPrice }) / MICRO, missing };
  }

  /** Reserve the worst case of ONE call. @returns a ticket to settle. Throws BudgetError when not configured or over the ceiling. */
  function reserve(scope, { inputChars = 0, inputBytes = null, maxOutputTokens, model = null, searches = 0 }) { // inputBytes: the UTF-8 size of everything sent (true bound); inputChars: older estimate
    if (!configured) throw new BudgetError('AI_BUDGET_NOT_CONFIGURED', 503);
    const price = priceOf(model);
    if (!price) throw new BudgetError('AI_BUDGET_PRICE_UNKNOWN', 503); // a model nobody declared a price for is never called
    const searchPrice = config.searchEurPer1000 ?? null;
    if (searches > 0 && searchPrice === null) throw new BudgetError('AI_BUDGET_PRICE_UNKNOWN', 503); // a search nobody declared a price for is never sent
    const worst = worstMicro({ inputChars, inputBytes, maxOutputTokens, searches, price, searchPrice });
    const k = key(scope); const r = store.read(k);
    if (r.spentMicro + r.reservedMicro + worst > ceilingMicro) throw new BudgetError('AI_BUDGET_EXCEEDED', 402);
    store.write(k, { ...r, reservedMicro: r.reservedMicro + worst });
    return { key: k, worst, price, searchPrice, settled: false };
  }

  /** Settle a reservation with the reported usage ({ input_tokens, output_tokens }) or keep the worst case when none is reported. */
  function settle(ticket, usage = null) {
    if (!ticket || ticket.settled) return null;
    ticket.settled = true;
    // the provider's reported usage is what is billed: counted as reported, never capped by the estimate (Chantier 2: no under-count)
    const searched = Number.isInteger(usage?.web_search_requests) && ticket.searchPrice !== null ? Math.ceil(usage.web_search_requests * ticket.searchPrice * 1000) : 0;
    const real = usage && Number.isInteger(usage.input_tokens) && Number.isInteger(usage.output_tokens) ? costMicro(usage.input_tokens, usage.output_tokens, ticket.price) + searched : ticket.worst;
    const r = store.read(ticket.key);
    store.write(ticket.key, { reservedMicro: Math.max(0, r.reservedMicro - ticket.worst), spentMicro: r.spentMicro + real, calls: r.calls + 1 });
    return real / MICRO;
  }

  /** A call that never reached the provider (refused before sending) releases its reservation entirely. */
  function release(ticket) {
    if (!ticket || ticket.settled) return; ticket.settled = true;
    const r = store.read(ticket.key); store.write(ticket.key, { ...r, reservedMicro: Math.max(0, r.reservedMicro - ticket.worst) });
  }

  // Chantier 2 - the run journal of the month (traceability of every agent run, refused ones included). Kept in the same store, under
  // its own key, metadata only (the gateway never passes a question, a datum or a draft). At most JOURNAL_MAX entries per month.
  const journalKey = (scope) => `${scope}|${month()}|runs`;
  function record(scope, entry) {
    const k = journalKey(scope); const r = store.read(k);
    const runs = Array.isArray(r?.runs) ? r.runs : [];
    store.write(k, { runs: [...runs, entry].slice(-JOURNAL_MAX) });
  }
  /** The latest runs of the month, newest first. */
  function journal(scope, limit = 20) {
    const r = store.read(journalKey(scope)); const runs = Array.isArray(r?.runs) ? r.runs : [];
    return runs.slice(-Math.max(0, limit)).reverse();
  }
  return Object.freeze({ status, quote, floor, reserve, settle, release, record, journal, configured });
}
