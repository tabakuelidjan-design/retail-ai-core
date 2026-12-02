// Analytics "← Accueil Nordla": the Nordla home comes from NORDLA_HOME_URL (https origin only, no path, no credentials) and is served by a public
// configuration route with no merchant data. No configured or malformed value means no link.
import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { createAnalyticsPremiumApp } from '../src/analytics-premium/server/app.js';
import { nordlaHomeOf } from '../src/analytics-premium/server/serve.js';

test('HL-1 nordlaHomeOf accepts only a clean https origin', () => {
  assert.equal(nordlaHomeOf({ NORDLA_HOME_URL: 'https://nordla.example.app' }), 'https://nordla.example.app');
  assert.equal(nordlaHomeOf({ NORDLA_HOME_URL: 'https://nordla.example.app/' }), 'https://nordla.example.app');
  for (const bad of ['http://nordla.example.app', 'https://nordla.example.app/x', 'https://u:p@nordla.example.app', 'not a url', '']) assert.equal(nordlaHomeOf({ NORDLA_HOME_URL: bad }), null, bad);
  assert.equal(nordlaHomeOf({}), null);
});

const serve = (homeUrl) => new Promise((resolve) => {
  const app = createAnalyticsPremiumApp({ reportsDir: new URL('../reports/', import.meta.url), guard: undefined, syncStatus: async () => ({}), reportStatus: () => ({}), ask: async () => ({}), homeUrl });
  const s = http.createServer(app).listen(0, '127.0.0.1', () => resolve(s));
});
const get = (s, path) => new Promise((resolve, reject) => {
  http.get({ host: '127.0.0.1', port: s.address().port, path }, (res) => { let b = ''; res.on('data', (c) => { b += c; }); res.on('end', () => resolve({ status: res.statusCode, body: b, type: res.headers['content-type'] })); }).on('error', reject);
});

test('HL-2 /api/app-config returns the configured home, and null when none is configured; it carries nothing else', async () => {
  const on = await serve('https://nordla.example.app');
  try { const r = await get(on, '/api/app-config'); assert.equal(r.status, 200); assert.deepEqual(JSON.parse(r.body), { homeUrl: 'https://nordla.example.app' }); } finally { on.close(); }
  const off = await serve(null);
  try { const r = await get(off, '/api/app-config'); assert.deepEqual(JSON.parse(r.body), { homeUrl: null }); } finally { off.close(); }
});

// Behind the Core gateway the dashboard is served under <base href="/analyses/">: an absolute '/api/app-config' bypasses the base and hits the Core root (404 in production).
test('HL-3 every API fetch of the dashboard UI is relative, so it follows <base href> under the gateway', async () => {
  const { readFile } = await import('node:fs/promises');
  const src = await readFile(new URL('../src/analytics-premium/ui/app.js', import.meta.url), 'utf8');
  const absolute = [...src.matchAll(/fetch\(\s*['"`]\/api\//g)];
  assert.equal(absolute.length, 0, 'absolute /api/ fetch found');
  assert.match(src, /fetch\('api\/app-config'\)/);
});
