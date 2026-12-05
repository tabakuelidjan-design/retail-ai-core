// HOSTED China Sourcing behind the Core identity (ADR 0004 identity, Core C4 HTTP security). The development token is NOT accepted here:
// on a public address a person signs in with the e-mail / password of their Supabase Auth account, must be an ACTIVE member of THIS
// merchant (the server's NORDLA_MERCHANT_ID, never a request value) with the 'sourcing' module ACTIVE, and gets a Nordla session:
//   __Host-nordla_sourcing_sid   HttpOnly; Secure; SameSite=Lax; Path=/   (opaque token, only its hash is stored)
//   __Host-nordla_sourcing_csrf  Secure; SameSite=Lax; Path=/             (read by the page, sent back as x-nordla-csrf on every change)
// Every /api route then needs that session, re-checked on each call (membership and module re-read: a suspended person is out at once);
// every change (PUT / POST / DELETE) also needs the exact same-origin Origin and the CSRF pair. Login answers are the identity layer's
// public ones (one LOGIN_FAILED for every refusal, RATE_LIMITED, UNAVAILABLE), with a minimum duration so timing does not tell them apart.
//
//   POST /api/auth/login    { email, password }       -> 200 { ok: true, role } + cookies | 401 / 429 / 503 public refusal
//   GET  /api/auth/session                             -> 200 { mode: 'session', authenticated, role? } (never an error: the page needs it)
//   POST /api/auth/logout                              -> 200 { ok: true } ; the session is revoked server-side, both cookies cleared
//   authorize(req) for every other /api route          -> { ok: true, access } | { ok: false, status, body }

const json = (res, status, body, headers = {}) => { res.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', ...headers }); res.end(JSON.stringify(body)); };
const SAFE = ['GET', 'HEAD'];
const MFA_EXEMPT = /^\/api\/(security|auth)(\/|$)/; // enrolling the second factor and signing in stay reachable

// features.ssoOnly (Growth, NORDLA_SSO_ONLY=1): the public session state says so (a boolean, no secret, no account), so the page can show
// the single-sign-on message instead of a sign-in form. features.recovery: the e-mail recovery entry is offered. Absent by default: other servers' answers are unchanged.
export function createSessionGate({ identity, security, moduleCode = 'sourcing', mfaRule = null, sessionAssurance = null, features = {} }) {
  if (!identity || typeof identity.authenticateAndOpenSession !== 'function' || typeof identity.resolveAccessSession !== 'function') throw new TypeError('createSessionGate needs the identity service of this server (createIdentityService)');
  if (!security || typeof security.guardMutation !== 'function') throw new TypeError('createSessionGate needs the HTTP security of this server (createHttpSecurity)');
  // the default stays 'sourcing' (this server); another hosted module (the Creator) names its own, and BOTH collaborators must be built for exactly that module
  if (identity.context?.module !== moduleCode || security.module !== moduleCode) throw new TypeError(`the identity and the HTTP security must both be built for the "${moduleCode}" module`);
  const refusal = (r) => ({ ok: false, status: r.response?.status ?? 403, body: r.response ?? { error: 'FORBIDDEN' } });
  const cookiesFor = (token) => [security.cookies.sessionCookie(token), security.cookies.csrfCookie(security.csrfTokenFor(token))];
  const cleared = () => [security.cookies.clearSessionCookie(), security.cookies.clearCsrfCookie()];

  /** The /api/auth/* routes. Returns true when the request was one of them (and answered). */
  async function handle(req, res, pathname) {
    if (pathname === '/api/auth/session') {
      const g = security.guardRead(req); if (!g.ok) { json(res, g.response.status, g.response); return true; }
      const token = security.cookies.read(req.headers.cookie).session;
      const a = token ? await identity.resolveAccessSession(token) : null;
      const flags = { ...(features.recovery ? { recovery: true } : {}), ...(features.ssoOnly === true ? { ssoOnly: true } : {}) };
      // A valid session whose CSRF cookie is missing or wrong (cleared by the browser, an old tab, a partial sign-out) would refuse every change with a bare
      // FORBIDDEN and no way out but signing in again: put the CSRF cookie back. It is derived from this very session cookie (HMAC), so nothing new is granted,
      // and the change check itself (exact Origin, cookie = header = expected token) is untouched.
      const have = security.cookies.read(req.headers.cookie).csrf; const expected = a?.ok ? security.csrfTokenFor(token) : null;
      const reissue = expected && have !== expected ? { 'set-cookie': [security.cookies.csrfCookie(expected)] } : {};
      json(res, 200, a?.ok ? { mode: 'session', authenticated: true, role: a.role, ...flags } : { mode: 'session', authenticated: false, ...flags }, reissue);
      return true;
    }
    if (pathname === '/api/auth/login') {
      const g = security.guardLogin(req); if (!g.ok) { json(res, g.response.status, g.response); return true; }
      let body; try { body = await security.readLoginBody(req); } catch (e) { const p = security.publicError(e, { requestId: g.ctx.requestId }); json(res, p.status, p); return true; }
      const r = await security.normalizeLogin(() => identity.authenticateAndOpenSession({ email: body.email, password: body.password, ...(body.code ? { code: body.code } : {}), ipAddress: g.ctx.clientIp }));
      if (!r || r.ok !== true) { const p = r ?? { error: 'UNAVAILABLE', status: 503 }; json(res, p.status ?? 401, { error: p.error, message: p.message }); return true; }
      json(res, 200, { ok: true, role: r.session?.role ?? null }, { 'set-cookie': cookiesFor(r.token) });
      return true;
    }
    if (pathname === '/api/auth/logout') {
      const g = await security.guardMutation(req, identity.resolveAccessSession);
      if (g.ok) await identity.logoutSession?.(g.sessionToken);
      json(res, 200, { ok: true }, { 'set-cookie': cleared() }); // cookies cleared even for a stale session: nothing to keep on the phone
      return true;
    }
    return false;
  }

  /** Every other /api route: a valid session; for a change also the same-origin and CSRF checks. */
  async function authorize(req) {
    const result = await authorizeBase(req);
    if (!result.ok) return result;
    // The two checks depend only on the resolved access, so they run in parallel; the refusals keep the same order (assurance first, then MFA).
    // N0 consolidation: the MFA-exempt paths (Shopify line: where the second factor is set up) stay exempt from the role's MFA rule.
    const mfaExempt = Boolean(String(req.url ?? '').split('?')[0].match(MFA_EXEMPT));
    const assurance = sessionAssurance ? sessionAssurance.check({...result.access,module:moduleCode}) : null;
    const mfa = mfaRule && !mfaExempt ? Promise.resolve().then(() => mfaRule.blocked(result.access)).then((blocked) => ({ blocked }), () => ({ failed: true })) : null;
    if (assurance) { const source = await assurance; if (!source.ok) return {ok:false,status:source.code==='SESSION_ASSURANCE_UNAVAILABLE'?503:401,body:{error:{code:source.code}}}; }
    if (!mfa) return result;
    const policy = await mfa;
    if (policy.failed) return { ok: false, status: 503, body: { error: { code: 'MFA_POLICY_UNAVAILABLE', message: 'La verification de securite est temporairement indisponible. Reessayez plus tard.' } } };
    if (policy.blocked) return { ok: false, status: 403, body: { error: { code: 'MFA_REQUIRED_FOR_ROLE', message: 'Votre rôle exige la double authentification. Activez-la dans Paramètres › Sécurité pour retrouver l’accès.' } } };
    return result;
  }
  async function authorizeBase(req) {
    const method = String(req.method ?? '').toUpperCase();
    if (SAFE.includes(method)) {
      const g = security.guardRead(req); if (!g.ok) return refusal(g);
      const token = security.cookies.read(req.headers.cookie).session;
      const a = token ? await identity.resolveAccessSession(token) : null;
      return a?.ok ? { ok: true, access: a } : { ok: false, status: 401, body: { error: 'SESSION_INVALID', message: 'Votre session n\'est plus valide. Reconnectez-vous.' } };
    }
    const g = await security.guardMutation(req, identity.resolveAccessSession);
    if (!g.ok) return g.code === 'SESSION_INVALID' || g.code === 'CSRF_NO_SESSION' ? { ok: false, status: 401, body: { error: 'SESSION_INVALID', message: 'Votre session n\'est plus valide. Reconnectez-vous.' } } : refusal(g);
    return { ok: true, access: g.access };
  }

  /** Public (no session) POST routes of the same origin, e.g. password recovery: same Origin / Host checks as the login. */
  const guardPublicPost = (req) => security.guardLogin(req);
  return Object.freeze({ mode: 'session', handle, authorize, guardPublicPost, mfaRule, readBody: (req) => security.readJsonBody?.bind(null, req) });
}
