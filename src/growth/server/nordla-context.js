// NORDLA NOW N1 - the Core's commercial context on the Growth side.
// The Growth page (served on the Nordla origin) fetches GET /api/core/context/growth with the person's Core session, then posts the signed
// envelope here. This server verifies it (context-envelope.js: signature, audience, merchant, lifetime) AND that it was signed for the person
// of THIS Growth session, then keeps it in memory for that person until it expires. Agents read it as the `nordla` source; nothing is stored
// on disk, nothing is sent anywhere, and an expired or missing context is NOT_CONNECTED (never an old figure presented as current).
import { createContextVerifier } from '../../identity/context-envelope.js';

/**
 * What may leave the person's own view: agents (their drafts can be kept for the whole merchant team, and the text goes to the AI
 * provider) and missions (one record per merchant, read by every Growth member). The Finance section is withheld there: it was built
 * under THIS person's Finance rights, and a colleague without them must not read payables or treasury through a draft or a mission.
 * The person still reads the full context on GET /api/growth/nordla-context (their own) and in the Core.
 */
export function contextForSharedUse(context) {
  if (!context || typeof context !== 'object' || !context.sections || !context.sections.finance) return context ?? null;
  const f = context.sections.finance;
  const finance = f.state === 'AVAILABLE' ? { state: 'WITHHELD', reason: 'FINANCE_NOT_SHARED', source: f.source ?? 'Finance' } : f;
  return { ...context, sections: { ...context.sections, finance } };
}

const MAX_BODY = 96 * 1024;
const MAX_PEOPLE = 200;

export function createNordlaContextStore({ secret, merchantId, now = () => Date.now() }) {
  const verifier = createContextVerifier({ secret, merchantId, now });
  const kept = new Map(); // userId -> { context, expiresAt }
  const prune = () => { const t = now(); for (const [k, v] of kept) if (v.expiresAt < t) kept.delete(k); while (kept.size > MAX_PEOPLE) kept.delete(kept.keys().next().value); };
  return Object.freeze({
    /** @returns {{ ok: true, summary } | { ok: false, code }} */
    accept(envelope, { userId }) {
      const v = verifier.verify(envelope, { userId });
      if (!v.ok) return v;
      prune(); kept.set(String(userId).toLowerCase(), { context: v.context, expiresAt: v.expiresAt });
      return { ok: true, expiresAt: new Date(v.expiresAt).toISOString(), summary: v.context.summary ?? null };
    },
    /** The verified context of this person, or null (none relayed, or expired). */
    contextOf(userId) {
      const e = kept.get(String(userId ?? '').toLowerCase());
      if (!e) return null;
      if (e.expiresAt < now()) { kept.delete(String(userId).toLowerCase()); return null; }
      return e.context;
    },
  });
}

/** POST /api/growth/nordla-context { envelope } and GET (the person's own verified context). `access` comes from the session gate. */
export async function handleNordlaContext(req, res, { access, store, json }) {
  if (!store) return json(res, 200, { state: 'NOT_CONNECTED', reason: 'CONTEXT_LINK_NOT_CONFIGURED' });
  if (req.method === 'GET') { const c = store.contextOf(access.userId); return json(res, 200, c ? { state: 'AVAILABLE', context: c } : { state: 'NOT_CONNECTED', reason: 'NO_CONTEXT_RELAYED' }); }
  if (req.method !== 'POST') return json(res, 405, { error: { code: 'METHOD_NOT_ALLOWED' } });
  const ct = String(req.headers['content-type'] ?? '');
  if (!ct.startsWith('application/json')) return json(res, 415, { error: { code: 'BAD_CONTENT_TYPE' } });
  const chunks = []; let n = 0;
  for await (const c of req) { n += c.length; if (n > MAX_BODY) return json(res, 413, { error: { code: 'BODY_TOO_LARGE' } }); chunks.push(c); }
  let body; try { body = JSON.parse(Buffer.concat(chunks).toString('utf8')); } catch { return json(res, 400, { error: { code: 'BAD_REQUEST' } }); }
  const r = store.accept(body?.envelope, { userId: access.userId });
  if (!r.ok) return json(res, 400, { error: { code: r.code } }); // the code only: which check failed, never the content
  return json(res, 200, { state: 'AVAILABLE', expiresAt: r.expiresAt, summary: r.summary });
}
