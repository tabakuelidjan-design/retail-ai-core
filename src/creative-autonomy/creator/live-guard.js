// LIVE_LOCAL access control: the real Creator is for the HABB administrator, on this computer only. Wrapped around the Creator handler, it enforces, in this order:
//   1. the TCP peer is a loopback address (never a LAN or public one, even if the server were bound wider by mistake);
//   2. the Host header is exactly 127.0.0.1:<port> or localhost:<port> (blocks DNS-rebinding from a web page);
//   3. an administrator session: opening  http://127.0.0.1:<port>/?k=<one-time start key>  (printed in the terminal, never stored) sets an HttpOnly, SameSite=Strict cookie;
//      no other request is served without it;
//   4. every change (POST) carries the CSRF token (cookie nordla_dev_creator_csrf, header x-nordla-csrf).
// There is no password and no account: possession of this terminal IS the administrator proof. The key is random per start (256 bits).
import { randomBytes, timingSafeEqual } from 'node:crypto';

const LOOPBACK = new Set(['127.0.0.1', '::1', '::ffff:127.0.0.1']);
export const ADMIN_COOKIE = 'nordla_live_admin';
export const CSRF_COOKIE = 'nordla_dev_creator_csrf'; // the name creator.js already reads
const safeEq = (a, b) => { const x = Buffer.from(String(a)); const y = Buffer.from(String(b)); return x.length === y.length && timingSafeEqual(x, y); };
const cookies = (req) => Object.fromEntries(String(req.headers.cookie ?? '').split(';').map((p) => { const i = p.indexOf('='); return i > 0 ? [p.slice(0, i).trim(), p.slice(i + 1).trim()] : null; }).filter(Boolean));

/** @returns {{ handler, startKey: string }} */
export function createLiveGuard({ inner, port, startKey = randomBytes(32).toString('hex') }) {
  const session = randomBytes(32).toString('hex'); const csrf = randomBytes(24).toString('hex');
  const hostOk = (h) => h === `127.0.0.1:${port}` || h === `localhost:${port}`;
  const deny = (res, status, code) => { res.writeHead(status, { 'content-type': 'application/json', 'cache-control': 'no-store', 'x-content-type-options': 'nosniff' }); res.end(JSON.stringify({ error: { code } })); };
  const handler = async (req, res) => {
    if (!LOOPBACK.has(req.socket?.remoteAddress ?? '')) return deny(res, 403, 'LOCAL_ONLY');
    if (!hostOk(String(req.headers.host ?? ''))) return deny(res, 403, 'HOST_NOT_ALLOWED');
    const url = new URL(req.url, 'http://localhost');
    if (req.method === 'GET' && url.pathname === '/' && url.searchParams.has('k')) {
      if (!safeEq(url.searchParams.get('k'), startKey)) return deny(res, 401, 'ADMIN_KEY_INVALID');
      res.writeHead(302, { location: '/', 'cache-control': 'no-store', 'set-cookie': [`${ADMIN_COOKIE}=${session}; HttpOnly; SameSite=Strict; Path=/`, `${CSRF_COOKIE}=${csrf}; SameSite=Strict; Path=/`] });
      return res.end();
    }
    const c = cookies(req);
    if (!c[ADMIN_COOKIE] || !safeEq(c[ADMIN_COOKIE], session)) {
      if (req.method === 'GET' && url.pathname === '/') { res.writeHead(401, { 'content-type': 'text/plain; charset=utf-8', 'cache-control': 'no-store' }); return res.end('Accès réservé à l’administrateur. Ouvrez le lien affiché dans le terminal au démarrage de Nordla Créateur.'); }
      return deny(res, 401, 'ADMIN_ONLY');
    }
    if (req.method !== 'GET' && req.method !== 'HEAD') {
      if (!c[CSRF_COOKIE] || !safeEq(c[CSRF_COOKIE], csrf) || !safeEq(req.headers['x-nordla-csrf'] ?? '', csrf)) return deny(res, 403, 'CSRF_INVALID');
    }
    return inner(req, res);
  };
  return { handler, startKey };
}
