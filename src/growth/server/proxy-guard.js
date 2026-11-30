// Growth behind the Core gateway: the Core adds x-nordla-proxy-secret to every request it forwards. With a secret configured, a request
// without the exact secret (a direct call to the module's own address) is refused before anything else. No secret configured: unchanged.
import { timingSafeEqual } from 'node:crypto';

export const MIN_PROXY_SECRET_LENGTH = 24;

export function proxySecretGuard(handler, secret) {
  const want = Buffer.from(String(secret ?? '').trim());
  if (want.length < MIN_PROXY_SECRET_LENGTH) return handler;
  return (req, res) => {
    const got = Buffer.from(String(req.headers['x-nordla-proxy-secret'] ?? ''));
    if (got.length !== want.length || !timingSafeEqual(got, want)) {
      res.writeHead(403, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' });
      return res.end(JSON.stringify({ error: 'PROXY_SECRET_REQUIRED' }));
    }
    // The Core passes the Nordla host in x-nordla-public-host (Railway overwrites x-forwarded-host on this hop). Trusted only now, after the secret check.
    const publicHost = req.headers['x-nordla-public-host'];
    if (publicHost) req.headers['x-forwarded-host'] = String(publicHost);
    // The gateway forwards an Origin only when the browser's was the Nordla origin (a foreign one is refused there), rewritten to this
    // module's own address. Growth checks Origin against the Nordla origin: it is put back, only now (after the secret), only when present.
    if (publicHost && req.headers.origin) req.headers.origin = `https://${String(publicHost)}`;
    // The Core checked ITS CSRF token in x-nordla-csrf and removed every x-nordla-* header; Growth's own token arrives in x-growth-csrf.
    // Trusted only now (after the secret check): it is put where Growth's CSRF check reads it, which still verifies it against Growth's session.
    const growthCsrf = req.headers['x-growth-csrf'];
    delete req.headers['x-growth-csrf'];
    if (typeof growthCsrf === 'string' && growthCsrf && req.headers['x-nordla-csrf'] === undefined) req.headers['x-nordla-csrf'] = growthCsrf;
    return handler(req, res);
  };
}
