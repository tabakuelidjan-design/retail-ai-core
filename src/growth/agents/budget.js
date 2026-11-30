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
//   - Stores: memory (tests, local) and an atomic JSON file (one process; a restart keeps the month). Amounts are integer micro-euros.
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';

export const BUDGET_STATE = Object.freeze({ OK: 'OK', NOT_CONFIGURED: 'NOT_CONFIGURED', EXHAUSTED: 'EXHAUSTED' });
export const CHARS_PER_TOKEN_FLOOR = 2; // a conservative bound: fewer characters per token than any real tokenizer gives on French or JSON
const MICRO = 1_000_000;

export class BudgetError extends Error { constructor(code, status = 402) { super(code); this.code = code; this.status = status; } }

const num = (v) => { const t = String(v ?? '').trim(); if (!t) return null; const n = Number(t.replace(',', '.')); return Number.isFinite(n) && n >= 0 ? n : null; }; // empty = NOT declared (never 0)

/** The budget configuration from the server environment (values are numbers, never secrets). */
export function budgetConfigFromEnv(env = process.env) {
  const ceilingEur = num(env.GROWTH_AI_MONTHLY_BUDGET_EUR); const inEur = num(env.GROWTH_AI_PRICE_IN_EUR_PER_MTOK); const outEur = num(env.GROWTH_AI_PRICE_OUT_EUR_PER_MTOK);
  const missing = [];
  if (ceilingEur === null) missing.push('GROWTH_AI_MONTHLY_BUDGET_EUR');
  if (inEur === null) missing.push('GROWTH_AI_PRICE_IN_EUR_PER_MTOK');
  if (outEur === null) missing.push('GROWTH_AI_PRICE_OUT_EUR_PER_MTOK');
  return { ceilingEur, inEurPerMTok: inEur, outEurPerMTok: outEur, missing };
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
  const costMicro = (inTok, outTok) => Math.ceil((inTok * config.inEurPerMTok + outTok * config.outEurPerMTok)); // EUR per million tokens x tokens = micro-euros

  function status(scope) {
    if (!configured) return { state: BUDGET_STATE.NOT_CONFIGURED, missing: config?.missing ?? ['GROWTH_AI_MONTHLY_BUDGET_EUR'] };
    const r = store.read(key(scope)); const used = r.spentMicro + r.reservedMicro;
    return { state: used >= ceilingMicro ? BUDGET_STATE.EXHAUSTED : BUDGET_STATE.OK, month: month(), ceilingEur: config.ceilingEur, spentEur: r.spentMicro / MICRO, reservedEur: r.reservedMicro / MICRO, remainingEur: Math.max(0, ceilingMicro - used) / MICRO, calls: r.calls, durable: store.durable === true };
  }

  /** Reserve the worst case of ONE call. @returns a ticket to settle. Throws BudgetError when not configured or over the ceiling. */
  function reserve(scope, { inputChars, maxOutputTokens }) {
    if (!configured) throw new BudgetError('AI_BUDGET_NOT_CONFIGURED', 503);
    const inTok = Math.ceil(Math.max(0, inputChars) / CHARS_PER_TOKEN_FLOOR); const outTok = Math.max(0, Math.trunc(maxOutputTokens));
    const worst = costMicro(inTok, outTok);
    const k = key(scope); const r = store.read(k);
    if (r.spentMicro + r.reservedMicro + worst > ceilingMicro) throw new BudgetError('AI_BUDGET_EXCEEDED', 402);
    store.write(k, { ...r, reservedMicro: r.reservedMicro + worst });
    return { key: k, worst, settled: false };
  }

  /** Settle a reservation with the reported usage ({ input_tokens, output_tokens }) or keep the worst case when none is reported. */
  function settle(ticket, usage = null) {
    if (!ticket || ticket.settled) return null;
    ticket.settled = true;
    const real = usage && Number.isInteger(usage.input_tokens) && Number.isInteger(usage.output_tokens) ? Math.min(costMicro(usage.input_tokens, usage.output_tokens), ticket.worst) : ticket.worst;
    const r = store.read(ticket.key);
    store.write(ticket.key, { reservedMicro: Math.max(0, r.reservedMicro - ticket.worst), spentMicro: r.spentMicro + real, calls: r.calls + 1 });
    return real / MICRO;
  }

  /** A call that never reached the provider (refused before sending) releases its reservation entirely. */
  function release(ticket) {
    if (!ticket || ticket.settled) return; ticket.settled = true;
    const r = store.read(ticket.key); store.write(ticket.key, { ...r, reservedMicro: Math.max(0, r.reservedMicro - ticket.worst) });
  }
  return Object.freeze({ status, reserve, settle, release, configured });
}
