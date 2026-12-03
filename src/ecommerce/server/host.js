// Nordla E-commerce (D42) - the minimum Core host of the module: the static page under /ecommerce/ and nothing else.
// The page carries no data and no secret. Its only agent, Market Opportunity, runs in Growth (same registry, same monthly budget):
// the page opens Growth with the person's Nordla session (/api/core/growth/open, which checks role and the ACTIVE 'growth' entitlement)
// and calls it through the Core gateway (/growth/*), where Growth checks its own session, role, CSRF and merchant again.
import { readFile } from 'node:fs/promises';

const UI = new URL('../ui/', import.meta.url);
const FILES = Object.freeze({
  '/ecommerce/': ['index.html', 'text/html; charset=utf-8'],
  '/ecommerce/ecommerce.js': ['ecommerce.js', 'text/javascript; charset=utf-8'],
  '/ecommerce/ecommerce.css': ['ecommerce.css', 'text/css; charset=utf-8'],
});
const HEADERS = Object.freeze({
  'cache-control': 'no-cache', 'strict-transport-security': 'max-age=31536000', 'x-content-type-options': 'nosniff', 'referrer-policy': 'no-referrer', 'x-frame-options': 'SAMEORIGIN', // opened inside the Core frame (same origin only)
  
  'cross-origin-opener-policy': 'same-origin', 'cross-origin-embedder-policy': 'require-corp', 'cross-origin-resource-policy': 'same-origin',
  'content-security-policy': "default-src 'self'; img-src 'self' data: https://cdn.shopify.com; font-src 'self'; style-src 'self'; script-src 'self'; connect-src 'self'; frame-ancestors 'self'; base-uri 'none'; form-action 'none'",
});

export function createEcommerceHost() {
  return {
    /** @returns {Promise<boolean>} true when the request was an E-commerce page path (answered here). */
    async handle(req, res, url) {
      const p = url.pathname;
      if (p !== '/ecommerce' && !p.startsWith('/ecommerce/')) return false;
      const end = (status, headers, body) => { res.writeHead(status, { ...HEADERS, ...headers }); res.end(req.method === 'HEAD' ? undefined : body); return true; };
      if (req.method !== 'GET' && req.method !== 'HEAD') return end(405, { 'content-type': 'application/json' }, '{"error":"METHOD_NOT_ALLOWED"}');
      if (p === '/ecommerce') return end(301, { location: '/ecommerce/' + url.search });
      const f = Object.hasOwn(FILES, p) ? FILES[p] : null;
      if (!f) return end(404, { 'content-type': 'application/json' }, '{"error":"NOT_FOUND"}');
      return end(200, { 'content-type': f[1] }, await readFile(new URL(f[0], UI)));
    },
  };
}
