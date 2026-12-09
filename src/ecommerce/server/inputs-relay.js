// Nordla E-commerce -> Croissance: the relay of the merchant's declared inputs to the service that runs Market Opportunity.
// Same pattern and same guarantees as the commercial context (identity/context-envelope.js): signed by the Core for the person, bound to the merchant,
// 5 minutes at most, read only, relayed by the page on the same Nordla origin (no new secret, no server-to-server channel, no Core cookie given to a module).
// The payload is already stripped of every cost by agentInputsOf(); this file also refuses anything that is not that kind of payload.
import { signContext, createContextVerifier, CONTEXT_MAX_BYTES } from '../../identity/context-envelope.js';
import { agentInputsOf } from '../core/agent-inputs.js';

export const INPUTS_KIND = 'ecommerce-agent-inputs';
const MAX_BODY = 96 * 1024;
const MAX_PEOPLE = 200;

/** Core side. Throws CONTEXT_TOO_LARGE when the snapshot does not fit (the caller says so; the agent then uses Shopify data only). */
export function signAgentInputs({ secret, merchantId, userId, inputs, now = () => Date.now() }) {
  return signContext({ secret, merchantId, userId, ttlSeconds: 300, now, context: { merchantId, kind: INPUTS_KIND, inputs: agentInputsOf(inputs) } });
}

/** Growth side: verifies the envelope for THIS merchant and THIS person, keeps the snapshot in memory until it expires. Nothing is written to disk. */
export function createInputsRelayStore({ secret, merchantId, now = () => Date.now() }) {
  const verifier = createContextVerifier({ secret, merchantId, now });
  const kept = new Map(); // userId -> { inputs, expiresAt }
  const prune = () => { const t = now(); for (const [k, v] of kept) if (v.expiresAt < t) kept.delete(k); while (kept.size > MAX_PEOPLE) kept.delete(kept.keys().next().value); };
  return Object.freeze({
    accept(envelope, { userId }) {
      const v = verifier.verify(envelope, { userId });
      if (!v.ok) return v;
      if (v.context.kind !== INPUTS_KIND) return { ok: false, code: 'CONTEXT_WRONG_KIND' }; // a commercial-context envelope can never pass for this
      const inputs = agentInputsOf(v.context.inputs); // stripped again here: the server never trusts a snapshot to be clean
      prune(); kept.set(String(userId).toLowerCase(), { inputs, expiresAt: v.expiresAt });
      return { ok: true, expiresAt: new Date(v.expiresAt).toISOString() };
    },
    /** The verified snapshot of this person, or null (none relayed, or expired). */
    inputsOf(userId) {
      const k = String(userId ?? '').toLowerCase(); const e = kept.get(k);
      if (!e) return null;
      if (e.expiresAt < now()) { kept.delete(k); return null; }
      return e.inputs;
    },
  });
}

/** POST /api/growth/ecommerce-inputs { envelope } — the person's own session only (`access` comes from the session gate). */
export async function handleInputsRelay(req, res, { access, store, json }) {
  if (!store) return json(res, 200, { state: 'NOT_CONNECTED', reason: 'INPUTS_RELAY_NOT_CONFIGURED' });
  if (req.method !== 'POST') return json(res, 405, { error: { code: 'METHOD_NOT_ALLOWED' } });
  if (!String(req.headers['content-type'] ?? '').startsWith('application/json')) return json(res, 415, { error: { code: 'BAD_CONTENT_TYPE' } });
  const chunks = []; let n = 0;
  for await (const c of req) { n += c.length; if (n > MAX_BODY) return json(res, 413, { error: { code: 'BODY_TOO_LARGE' } }); chunks.push(c); }
  let body; try { body = JSON.parse(Buffer.concat(chunks).toString('utf8')); } catch { return json(res, 400, { error: { code: 'BAD_REQUEST' } }); }
  const r = store.accept(body?.envelope, { userId: access.userId });
  if (!r.ok) return json(res, 400, { error: { code: r.code } }); // the code only, never the content
  return json(res, 200, { state: 'AVAILABLE', expiresAt: r.expiresAt });
}

export { CONTEXT_MAX_BYTES };
