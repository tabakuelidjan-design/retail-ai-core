// Nordla Growth - model providers, chosen from the SERVER environment only. Nothing is returned to the browser.
//   GROWTH_AI_PROVIDER   = "anthropic"            the default provider (the only adapter written today; any other value = no provider)
//   GROWTH_AI_API_KEY    = the provider key       (secret, server only; never logged, never returned)
//   GROWTH_AI_MODEL      = the default model      (required: nothing is guessed)
// Optional, per tier and per agent (a value is "<model>" on the default provider, or "<provider>:<model>"):
//   GROWTH_AI_MODEL_DEEP / GROWTH_AI_MODEL_STANDARD     the model of a tier (registry `tier`, or `deep` asked for a complex mission)
//   GROWTH_AI_MODEL_<AGENT ID IN CAPITALS>              the model of one agent (e.g. GROWTH_AI_MODEL_STORE=claude-sonnet-5-5)
//   GROWTH_AI_<PROVIDER>_API_KEY                        the key of another provider (e.g. GROWTH_AI_OPENAI_API_KEY), once its adapter exists
// Order of choice for one run: agent > tier > default. A model naming a provider without an adapter or without a key makes THAT run
// refuse (AI_NOT_CONFIGURED); nothing falls back silently to another provider. Without a complete default, provider is null.
// Adding a provider = one adapter in ADAPTERS below with the same `complete()` shape; no other file changes.

const ANTHROPIC_URL = 'https://api.anthropic.com/v1/messages';
const EFFORT = Object.freeze({ deep: 'high', standard: 'medium' }); // the reasoning depth asked of the model for each tier

/** Anthropic Messages API (anthropic-version 2026-10-21): structured output by JSON schema and an explicit effort (output_config). */
function anthropicAdapter({ key, fetchImpl }) {
  return async function complete({ model, system, user, maxTokens, signal, schema = null, effort = null }) {
    const output = { ...(effort ? { effort } : {}), ...(schema ? { format: { type: 'json_schema', schema } } : {}) };
    const r = await fetchImpl(ANTHROPIC_URL, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-api-key': key, 'anthropic-version': '2026-10-21' },
      body: JSON.stringify({ model, max_tokens: maxTokens, system, messages: [{ role: 'user', content: user }], ...(Object.keys(output).length ? { output_config: output } : {}) }),
      signal,
    });
    if (!r.ok) throw Object.assign(new Error('provider status'), { code: 'AI_PROVIDER_ERROR', status: r.status }); // no body, no key in the error
    const j = await r.json();
    if (j?.stop_reason === 'refusal') throw Object.assign(new Error('provider refusal'), { code: 'AI_PROVIDER_ERROR', status: 200 });
    if (j?.stop_reason === 'max_tokens') throw Object.assign(new Error('answer cut'), { code: 'AI_BAD_OUTPUT', status: 200 }); // a cut JSON is never used
    const text = (Array.isArray(j?.content) ? j.content : []).filter((b) => b?.type === 'text').map((b) => b.text).join('');
    // N2: the provider's reported usage settles the budget reservation (token counts only)
    const u = j?.usage; return { text, usage: u && Number.isInteger(u.input_tokens) && Number.isInteger(u.output_tokens) ? { input_tokens: u.input_tokens, output_tokens: u.output_tokens } : null };
  };
}
const ADAPTERS = Object.freeze({ anthropic: anthropicAdapter });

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

export function providerFromEnv(env = process.env, { fetchImpl = globalThis.fetch } = {}) {
  const { provider: defaultProvider } = providerConfigState(env);
  if (!defaultProvider) return null;
  const fallback = parseModelSpec(env.GROWTH_AI_MODEL, defaultProvider);
  const adapters = new Map();
  const adapterFor = (p) => {
    if (adapters.has(p)) return adapters.get(p);
    const key = keyFor(env, p, defaultProvider);
    const a = ADAPTERS[p] && key ? ADAPTERS[p]({ key, fetchImpl }) : null; adapters.set(p, a); return a;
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
    /** `model` / `providerName` default to the default model; an unknown or keyless provider refuses the call (no silent fallback). */
    async complete({ system, user, maxTokens = 1200, signal, model = fallback.model, providerName = fallback.provider, schema = null, effort = null }) {
      const adapter = adapterFor(providerName);
      if (!adapter) throw Object.assign(new Error('provider not configured'), { code: 'AI_NOT_CONFIGURED', status: 503 });
      return adapter({ model, system, user, maxTokens, signal, schema, effort });
    },
  };
}

/** What the admin page may show about the configuration: missing variable NAMES and whether the provider name is unknown. */
export function agentConfigFromEnv(env = process.env) {
  const s = providerConfigState(env);
  return { missing: s.missing, unknownProvider: Boolean(s.unknownProvider) };
}
