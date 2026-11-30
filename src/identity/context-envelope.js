// NORDLA NOW N1 - the Core's commercial context, signed for Croissance.
// The Core builds the context for the signed-in person (module door rules applied there), then signs it. The Growth page, served on the
// SAME Nordla origin, relays the envelope to the Growth server, which verifies it before its agents read it. Why a relay and not a call:
// the gateway never gives a Core cookie to a module (isolation), and no new server-to-server channel or secret is opened.
//   - HMAC-SHA256, key derived from the server-side secret both servers already hold for the Growth hand-off (GROWTH_SSO_SECRET),
//     under a DIFFERENT label and audience: a context envelope can never be used as a hand-off ticket, and the reverse.
//   - bound to the merchant, to the person (u) and to a short lifetime (5 minutes at most); size-limited; read-only data.
//   - no replay register: the payload is read-only information the same person may read again; it opens nothing.
import { createHash, createHmac, timingSafeEqual } from 'node:crypto';

export const CONTEXT_AUDIENCE = 'nordla-growth-context';
export const CONTEXT_MAX_TTL_SECONDS = 300;
export const CONTEXT_MIN_SECRET_LENGTH = 24;
export const CONTEXT_MAX_BYTES = 64 * 1024;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const b64u = (buf) => Buffer.from(buf).toString('base64url');
const keyOf = (secret) => createHash('sha256').update(`nordla-core-context-v1:${String(secret)}`).digest();
const sign = (secret, body) => createHmac('sha256', keyOf(secret)).update(body).digest();
const secretOk = (secret) => typeof secret === 'string' && secret.length >= CONTEXT_MIN_SECRET_LENGTH;
const fail = (code, message) => Object.assign(new Error(message ?? code), { code });

/** @returns {string} `<payload>.<signature>` (base64url) */
export function signContext({ secret, merchantId, userId, context, ttlSeconds = 120, now = () => Date.now() }) {
  if (!secretOk(secret)) throw fail('CONTEXT_NOT_CONFIGURED', 'the shared Growth secret is missing or shorter than 24 characters');
  if (typeof merchantId !== 'string' || !merchantId) throw fail('CONTEXT_MERCHANT_REQUIRED');
  if (typeof userId !== 'string' || !UUID.test(userId)) throw fail('CONTEXT_USER_REQUIRED');
  if (!context || typeof context !== 'object' || String(context.merchantId ?? '').toLowerCase() !== merchantId.toLowerCase()) throw fail('CONTEXT_MERCHANT_MISMATCH');
  const ttl = Math.min(Math.max(1, Math.trunc(ttlSeconds)), CONTEXT_MAX_TTL_SECONDS);
  const iat = Math.floor(now() / 1000);
  const body = b64u(JSON.stringify({ v: 1, aud: CONTEXT_AUDIENCE, m: merchantId, u: userId.toLowerCase(), iat, exp: iat + ttl, ctx: context }));
  if (body.length > CONTEXT_MAX_BYTES * 1.4) throw fail('CONTEXT_TOO_LARGE');
  return `${body}.${b64u(sign(secret, body))}`;
}

/** Growth side. @returns {{ ok: true, userId, context, expiresAt } | { ok: false, code }} - never throws on a bad envelope. */
export function createContextVerifier({ secret, merchantId, now = () => Date.now(), skewSeconds = 30 }) {
  if (!secretOk(secret)) throw fail('CONTEXT_NOT_CONFIGURED', 'the shared Growth secret is missing or shorter than 24 characters');
  function verify(envelope, { userId = null } = {}) {
    const parts = typeof envelope === 'string' && envelope.length <= CONTEXT_MAX_BYTES * 1.4 + 100 ? envelope.split('.') : [];
    if (parts.length !== 2 || !/^[A-Za-z0-9_-]+$/.test(parts[0]) || !/^[A-Za-z0-9_-]+$/.test(parts[1])) return { ok: false, code: 'CONTEXT_MALFORMED' };
    const expected = sign(secret, parts[0]); const given = Buffer.from(parts[1], 'base64url');
    if (given.length !== expected.length || !timingSafeEqual(given, expected)) return { ok: false, code: 'CONTEXT_BAD_SIGNATURE' };
    let p; try { p = JSON.parse(Buffer.from(parts[0], 'base64url').toString('utf8')); } catch { return { ok: false, code: 'CONTEXT_INVALID' }; }
    if (!p || p.v !== 1 || p.aud !== CONTEXT_AUDIENCE || typeof p.m !== 'string' || typeof p.u !== 'string' || !UUID.test(p.u) || !Number.isInteger(p.iat) || !Number.isInteger(p.exp)
        || p.exp <= p.iat || p.exp - p.iat > CONTEXT_MAX_TTL_SECONDS || !p.ctx || typeof p.ctx !== 'object') return { ok: false, code: 'CONTEXT_INVALID' };
    const nowS = Math.floor(now() / 1000);
    if (p.iat > nowS + skewSeconds) return { ok: false, code: 'CONTEXT_NOT_YET_VALID' };
    if (p.exp < nowS) return { ok: false, code: 'CONTEXT_EXPIRED' };
    if (p.m.toLowerCase() !== String(merchantId).toLowerCase() || String(p.ctx.merchantId ?? '').toLowerCase() !== String(merchantId).toLowerCase()) return { ok: false, code: 'CONTEXT_WRONG_MERCHANT' };
    if (userId !== null && p.u !== String(userId).toLowerCase()) return { ok: false, code: 'CONTEXT_WRONG_PERSON' };
    return { ok: true, userId: p.u, context: p.ctx, expiresAt: p.exp * 1000 };
  }
  return Object.freeze({ verify });
}
