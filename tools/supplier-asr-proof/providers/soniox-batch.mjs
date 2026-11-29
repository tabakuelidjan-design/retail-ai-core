// Lab CLI wrapper over the SERVER adapter (src/sourcing/adapters/soniox.js: one implementation, tested once). Reads a local file and the owner's out-of-repo key. NEVER EXECUTED against the real service.
import { readFileSync } from 'node:fs';
import { basename } from 'node:path';
import { createSonioxTranscriber, buildCreateBody, toTokens } from '../../../src/sourcing/adapters/soniox.js';

export { buildCreateBody, toTokens };
/** EU: https://api.eu.soniox.com (region access must be approved in the Soniox console). Default: the US endpoint. */
export const apiBase = (env) => (env.SONIOX_API_BASE || 'https://api.soniox.com').replace(/\/$/, '');

export default {
  id: 'soniox-batch', simulated: false,
  async transcribe({ audioPath, env, languageHints, terms, text, keepRemote = false, pollMs = 2000, timeoutMs = 600000, fetchImpl = fetch, shouldStop }) {
    const key = env.SONIOX_API_KEY;
    if (!key) throw Object.assign(new Error('SONIOX_API_KEY missing'), { code: 'NO_KEY' });
    const t = createSonioxTranscriber({ apiKey: key, apiBase: apiBase(env), fetchImpl, pollMs, timeoutMs });
    const r = await t.transcribe({ bytes: readFileSync(audioPath), filename: basename(audioPath), languageHints, terms, text, keepRemote, shouldStop });
    return { provider: r.provider, model: r.model, tokens: r.tokens, simulated: false };
  },
};
