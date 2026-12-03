// Nordla Growth - model providers, chosen from the SERVER environment only. Nothing is returned to the browser.
//   GROWTH_AI_PROVIDER   = "anthropic" | "openai" the default provider (adapters written: Anthropic Messages, OpenAI Responses; any other value = no provider)
//   GROWTH_AI_API_KEY    = the provider key       (secret, server only; never logged, never returned)
//   GROWTH_AI_MODEL      = the default model      (required: nothing is guessed)
// Optional, per tier and per agent (a value is "<model>" on the default provider, or "<provider>:<model>"):
//   GROWTH_AI_MODEL_DEEP / GROWTH_AI_MODEL_STANDARD     the model of a tier (registry `tier`, or `deep` asked for a complex mission)
//   GROWTH_AI_MODEL_<AGENT ID IN CAPITALS>              the model of one agent (e.g. GROWTH_AI_MODEL_STORE=claude-sonnet-5-5)
//   GROWTH_AI_<PROVIDER>_API_KEY                        the key of another provider (e.g. GROWTH_AI_OPENAI_API_KEY for "openai:gpt-6.2-sol")
// Order of choice for one run: agent > tier > default. A model naming a provider without an adapter or without a key makes THAT run
// refuse (AI_NOT_CONFIGURED); nothing falls back silently to another provider. Without a complete default, provider is null.
// Adding a provider = one adapter in ADAPTERS below with the same `complete()` shape; no other file changes.

import { MAX_SEARCH_CONTINUATIONS } from './registry.js';

const ANTHROPIC_URL = 'https://api.anthropic.com/v1/messages';
const EFFORT = Object.freeze({ deep: 'high', standard: 'medium' }); // the reasoning depth asked of the model for each tier

// Chantier 2 - provider unavailability. A provider HTTP error is classified by its status (kinds only, never a body):
//   RATE_LIMITED (429) and UNAVAILABLE (500, 502, 503, 504, 529) are retried ONCE, after the provider's retry-after (bounded) and only
//   while the caller has not aborted; AUTH (401, 403) and REJECTED (other 4xx) are configuration problems, never retried.
//   A non-2xx answer means the provider did not produce (nor bill) an answer: `billed: false` lets the budget release the reservation.
//   A network failure or a timeout is NOT marked: it may have reached the provider, so its worst case stays counted.
export const PROVIDER_ERROR_KIND = Object.freeze({ RATE_LIMITED: 'RATE_LIMITED', UNAVAILABLE: 'UNAVAILABLE', AUTH: 'AUTH', REJECTED: 'REJECTED' });
export function providerErrorKind(status) {
  if (status === 429) return PROVIDER_ERROR_KIND.RATE_LIMITED;
  if ([500, 502, 503, 504, 529].includes(status)) return PROVIDER_ERROR_KIND.UNAVAILABLE;
  if (status === 401 || status === 403) return PROVIDER_ERROR_KIND.AUTH;
  return PROVIDER_ERROR_KIND.REJECTED;
}
export const MAX_RETRY_WAIT_MS = 2_000;
const retryWaitMs = (headers) => { const s = Number(headers?.get?.('retry-after')); return Number.isFinite(s) && s >= 0 ? Math.min(s * 1000, MAX_RETRY_WAIT_MS) : 500; };
const defaultSleep = (ms, signal) => new Promise((resolve) => { const t = setTimeout(resolve, ms); signal?.addEventListener?.('abort', () => { clearTimeout(t); resolve(); }, { once: true }); });

/** Anthropic Messages API (anthropic-version 2026-10-21): structured output by JSON schema and an explicit effort (output_config). */
function anthropicAdapter({ key, fetchImpl, sleep = defaultSleep }) {
  return async function complete({ model, system, user, maxTokens, signal, schema = null, effort = null, webSearch = null }) {
    if (webSearch) return searchComplete({ key, fetchImpl, sleep, model, system, user, maxTokens, signal, effort, webSearch });
    const output = { ...(effort ? { effort } : {}), ...(schema ? { format: { type: 'json_schema', schema } } : {}) };
    const send = () => fetchImpl(ANTHROPIC_URL, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-api-key': key, 'anthropic-version': '2026-10-21' },
      body: JSON.stringify({ model, max_tokens: maxTokens, system, messages: [{ role: 'user', content: user }], ...(Object.keys(output).length ? { output_config: output } : {}) }),
      signal,
    });
    let r = await send();
    if (!r.ok) {
      const kind = providerErrorKind(r.status);
      if ((kind === PROVIDER_ERROR_KIND.RATE_LIMITED || kind === PROVIDER_ERROR_KIND.UNAVAILABLE) && !signal?.aborted) {
        await sleep(retryWaitMs(r.headers), signal);
        if (!signal?.aborted) r = await send();
      }
    }
    if (!r.ok) throw Object.assign(new Error('provider status'), { code: 'AI_PROVIDER_ERROR', status: r.status, kind: providerErrorKind(r.status), billed: false }); // no body, no key in the error
    const j = await r.json();
    if (j?.stop_reason === 'refusal') throw Object.assign(new Error('provider refusal'), { code: 'AI_PROVIDER_ERROR', status: 200 });
    if (j?.stop_reason === 'max_tokens') throw Object.assign(new Error('answer cut'), { code: 'AI_BAD_OUTPUT', status: 200 }); // a cut JSON is never used
    const text = (Array.isArray(j?.content) ? j.content : []).filter((b) => b?.type === 'text').map((b) => b.text).join('');
    // N2: the provider's reported usage settles the budget reservation (token counts only)
    const u = j?.usage; return { text, usage: u && Number.isInteger(u.input_tokens) && Number.isInteger(u.output_tokens) ? { input_tokens: u.input_tokens, output_tokens: u.output_tokens } : null };
  };
}
// The Anthropic web search server tool (basic version, called directly: predictable blocks and usage). Search citations cannot be
// combined with a JSON-schema output, so the agent asks for JSON in its prompt and the gateway parses it strictly. A long turn may stop
// with `pause_turn`: continued MAX_SEARCH_CONTINUATIONS times, then refused. Usage is summed over the requests and travels with an
// error too, so a billed but unusable answer is counted. Only the addresses returned by the tool are reported as sources.
export const WEB_SEARCH_TOOL = 'web_search_20250305';
async function searchComplete({ key, fetchImpl, sleep, model, system, user, maxTokens, signal, effort, webSearch }) {
  const messages = [{ role: 'user', content: user }];
  const content = []; const usage = { input_tokens: 0, output_tokens: 0, web_search_requests: 0 }; let billedRequests = 0; let reported = true;
  const tools = [{ type: WEB_SEARCH_TOOL, name: 'web_search', max_uses: webSearch.maxUses, user_location: { type: 'approximate', country: 'BE', timezone: 'Europe/Brussels' } }];
  const send = () => fetchImpl(ANTHROPIC_URL, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-api-key': key, 'anthropic-version': '2026-10-21' },
    body: JSON.stringify({ model, max_tokens: maxTokens, system, messages, tools, ...(effort ? { output_config: { effort } } : {}) }),
    signal,
  });
  const spent = () => (billedRequests && reported ? { ...usage } : null);
  for (let turn = 0; ; turn += 1) {
    let r = await send();
    if (!r.ok) {
      const kind = providerErrorKind(r.status);
      if ((kind === PROVIDER_ERROR_KIND.RATE_LIMITED || kind === PROVIDER_ERROR_KIND.UNAVAILABLE) && !signal?.aborted) { await sleep(retryWaitMs(r.headers), signal); if (!signal?.aborted) r = await send(); }
    }
    if (!r.ok) throw Object.assign(new Error('provider status'), { code: 'AI_PROVIDER_ERROR', status: r.status, kind: providerErrorKind(r.status), billed: billedRequests > 0, usage: spent() });
    const j = await r.json(); billedRequests += 1;
    const u = j?.usage;
    if (u && Number.isInteger(u.input_tokens) && Number.isInteger(u.output_tokens)) { usage.input_tokens += u.input_tokens; usage.output_tokens += u.output_tokens; usage.web_search_requests += Number(u.server_tool_use?.web_search_requests) || 0; } else reported = false;
    const blocks = Array.isArray(j?.content) ? j.content : []; content.push(...blocks);
    if (j?.stop_reason === 'refusal') throw Object.assign(new Error('provider refusal'), { code: 'AI_PROVIDER_ERROR', status: 200, usage: spent() });
    if (j?.stop_reason === 'pause_turn' && turn < MAX_SEARCH_CONTINUATIONS && !signal?.aborted) { messages.push({ role: 'assistant', content: blocks }); continue; }
    if (j?.stop_reason !== 'end_turn') throw Object.assign(new Error('answer cut'), { code: 'AI_BAD_OUTPUT', status: 200, usage: spent() });
    break;
  }
  const last = content.map((b) => b?.type).lastIndexOf('web_search_tool_result');
  const text = content.slice(last + 1).filter((b) => b?.type === 'text').map((b) => b.text).join('');
  // the provider's structured citations on the final text blocks (documented: type, url, title, cited_text): the only link between a statement and a source
  const segments = content.slice(last + 1).filter((b) => b?.type === 'text').map((b) => ({ text: String(b.text ?? ''), citations: (Array.isArray(b.citations) ? b.citations : []).filter((c) => c?.type === 'web_search_result_location' && /^https:\/\/\S+$/.test(c.url ?? '')).map((c) => ({ url: c.url, title: String(c.title ?? '').slice(0, 200), cited_text: String(c.cited_text ?? '').slice(0, 200) })) }));
  const searchResults = content.filter((b) => b?.type === 'web_search_tool_result' && Array.isArray(b.content)).flatMap((b) => b.content)
    .filter((x) => x?.type === 'web_search_result' && typeof x.url === 'string').map((x) => ({ url: x.url, title: String(x.title ?? ''), pageAge: typeof x.page_age === 'string' ? x.page_age : null }));
  return { text, usage: spent(), searchResults, segments };
}
/**
 * OpenAI Responses API (POST /v1/responses): structured output by strict JSON schema (text.format), explicit reasoning effort, and
 * `store: false` (the answer is not kept by the provider for later retrieval). Same shape and same rules as the Anthropic adapter:
 * a cut answer (incomplete: max_output_tokens) or a refusal is never used; an HTTP error is classified, retried once when transient,
 * and marked not billed. Reasoning tokens are part of output_tokens, so max_output_tokens bounds the whole answer (and its cost).
 */
const OPENAI_URL = 'https://api.openai.com/v1/responses';
function openaiAdapter({ key, fetchImpl, sleep = defaultSleep }) {
  return async function complete({ model, system, user, maxTokens, signal, schema = null, effort = null, webSearch = null }) {
    if (webSearch) throw Object.assign(new Error('no search tool for this provider'), { code: 'AI_NOT_CONFIGURED', status: 503 }); // nothing is sent: no silent run without sources
    const send = () => fetchImpl(OPENAI_URL, {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: `Bearer ${key}` },
      body: JSON.stringify({
        model, instructions: system, input: user, max_output_tokens: maxTokens, store: false,
        ...(effort ? { reasoning: { effort } } : {}),
        ...(schema ? { text: { format: { type: 'json_schema', name: 'nordla_draft', schema, strict: true } } } : {}),
      }),
      signal,
    });
    let r = await send();
    if (!r.ok) {
      const kind = providerErrorKind(r.status);
      if ((kind === PROVIDER_ERROR_KIND.RATE_LIMITED || kind === PROVIDER_ERROR_KIND.UNAVAILABLE) && !signal?.aborted) {
        await sleep(retryWaitMs(r.headers), signal);
        if (!signal?.aborted) r = await send();
      }
    }
    if (!r.ok) throw Object.assign(new Error('provider status'), { code: 'AI_PROVIDER_ERROR', status: r.status, kind: providerErrorKind(r.status), billed: false });
    const j = await r.json();
    const parts = (Array.isArray(j?.output) ? j.output : []).filter((o) => o?.type === 'message').flatMap((o) => (Array.isArray(o.content) ? o.content : []));
    if (j?.status === 'incomplete') throw Object.assign(new Error('answer cut'), { code: j?.incomplete_details?.reason === 'max_output_tokens' ? 'AI_BAD_OUTPUT' : 'AI_PROVIDER_ERROR', status: 200 });
    if (parts.some((p) => p?.type === 'refusal')) throw Object.assign(new Error('provider refusal'), { code: 'AI_PROVIDER_ERROR', status: 200 });
    const text = parts.filter((p) => p?.type === 'output_text').map((p) => p.text).join('');
    const u = j?.usage; return { text, usage: u && Number.isInteger(u.input_tokens) && Number.isInteger(u.output_tokens) ? { input_tokens: u.input_tokens, output_tokens: u.output_tokens } : null };
  };
}
const ADAPTERS = Object.freeze({ anthropic: anthropicAdapter, openai: openaiAdapter });

const keyFor = (env, provider, defaultProvider) => String((provider === defaultProvider ? env.GROWTH_AI_API_KEY : null) ?? env[`GROWTH_AI_${provider.toUpperCase()}_API_KEY`] ?? '').trim();
/** "<model>" or "<provider>:<model>" -> { provider, model } (null for an empty value). */
export function parseModelSpec(value, defaultProvider) {
  const v = String(value ?? '').trim(); if (!v) return null;
  const i = v.indexOf(':');
  return i > 0 ? { provider: v.slice(0, i).trim().toLowerCase(), model: v.slice(i + 1).trim() } : { provider: defaultProvider, model: v };
}

/** Which variables are missing for the default provider (names only, never values). */
export function providerConfigState(env = process.env) {
  const name = String(env.GROWTH_AI_PROVIDER ?? '').trim().toLowerCase();
  if (!name) return { provider: null, missing: ['GROWTH_AI_PROVIDER'] };
  if (!ADAPTERS[name]) return { provider: null, missing: [], unknownProvider: true };
  const missing = [];
  if (!String(env.GROWTH_AI_API_KEY ?? '').trim()) missing.push('GROWTH_AI_API_KEY');
  if (!String(env.GROWTH_AI_MODEL ?? '').trim()) missing.push('GROWTH_AI_MODEL');
  return { provider: missing.length ? null : name, missing };
}

export function providerFromEnv(env = process.env, { fetchImpl = globalThis.fetch, sleep = defaultSleep } = {}) {
  const { provider: defaultProvider } = providerConfigState(env);
  if (!defaultProvider) return null;
  const fallback = parseModelSpec(env.GROWTH_AI_MODEL, defaultProvider);
  const adapters = new Map();
  const adapterFor = (p) => {
    if (adapters.has(p)) return adapters.get(p);
    const key = keyFor(env, p, defaultProvider);
    const a = ADAPTERS[p] && key ? ADAPTERS[p]({ key, fetchImpl, sleep }) : null; adapters.set(p, a); return a;
  };
  /** The model of one run: agent > tier > default. */
  function modelFor(agentId, tier = 'standard') {
    const spec = parseModelSpec(env[`GROWTH_AI_MODEL_${String(agentId ?? '').toUpperCase()}`], defaultProvider)
      ?? parseModelSpec(env[`GROWTH_AI_MODEL_${String(tier).toUpperCase()}`], defaultProvider) ?? fallback;
    return { provider: spec.provider, model: spec.model, effort: EFFORT[tier] ?? EFFORT.standard };
  }
  return {
    name: defaultProvider,
    model: fallback.model,
    modelFor,
    /** Whether a run on this provider could be sent: an adapter with a key, and a search tool when asked (Anthropic only). Sends nothing. */
    supports: ({ providerName = fallback.provider, webSearch = false } = {}) => Boolean(adapterFor(providerName)) && (!webSearch || providerName === 'anthropic'),
    /** `model` / `providerName` default to the default model; an unknown or keyless provider refuses the call (no silent fallback). */
    async complete({ system, user, maxTokens = 1200, signal, model = fallback.model, providerName = fallback.provider, schema = null, effort = null, webSearch = null }) {
      const adapter = adapterFor(providerName);
      if (!adapter) throw Object.assign(new Error('provider not configured'), { code: 'AI_NOT_CONFIGURED', status: 503 });
      return adapter({ model, system, user, maxTokens, signal, schema, effort, ...(webSearch ? { webSearch } : {}) });
    },
  };
}

/** What the admin page may show about the configuration: missing variable NAMES and whether the provider name is unknown. */
export function agentConfigFromEnv(env = process.env) {
  const s = providerConfigState(env);
  return { missing: s.missing, unknownProvider: Boolean(s.unknownProvider) };
}
