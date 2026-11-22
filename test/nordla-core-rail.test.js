// The shared Core menu: every entry, « Tableau de bord » included, resolves on the configured Nordla home (Core) and not on the origin of the
// module that shows it. Runs the classic script in a vm with a minimal DOM stub (no browser, no network).
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

function node(tag) {
  const n = { tagName: tag, children: [], attrs: {}, style: { setProperty() {} }, setAttribute(k, v) { this.attrs[k] = String(v); }, getAttribute(k) { return this.attrs[k] ?? null; }, appendChild(c) { this.children.push(c); return c; }, addEventListener() {}, classList: { add() {}, remove() {}, toggle() {} } };
  return n;
}
function load({ metaHome = null, origin = 'https://finance.example' } = {}) {
  const metas = metaHome ? [{ getAttribute: (k) => (k === 'content' ? metaHome : null) }] : [];
  const document = {
    readyState: 'complete', createElement: node, createElementNS: node, createTextNode: (t) => ({ text: String(t) }),
    querySelector: (sel) => (sel.startsWith('meta[name="nordla-core-home"]') ? metas[0] ?? null : null),
    addEventListener() {}, importNode: () => ({}),
  };
  const context = { URL, document, location: { origin, href: origin + '/' }, DOMParser: class { parseFromString() { return { documentElement: {} }; } }, window: {}, console };
  context.window = context;
  vm.runInNewContext(readFileSync(new URL('../src/shared/nordla-core-rail.js', import.meta.url), 'utf8'), context);
  return context.NordlaCoreRail;
}
function hrefs(n, out = {}) {
  if (n.tagName === 'a') out[n.children.find((c) => c.text !== undefined)?.text ?? 'a'] = n.attrs.href;
  for (const c of n.children) hrefs(c, out);
  return out;
}
const linksOf = (rail, options) => { const nav = rail.create(options); const map = {}; const walk = (x) => { if (x.tagName === 'a') map[x.attrs.href] = true; (x.children ?? []).forEach(walk); }; walk(nav); return Object.keys(map); };

test('Tableau de bord opens the configured Core home, not the module origin', () => {
  const rail = load({ metaHome: 'https://core.example' });
  const links = linksOf(rail, { current: 'finance', base: 'https://finance.example' });
  assert.ok(links.includes('https://core.example/'), 'dashboard on Core');
  assert.ok(!links.some((h) => h.startsWith('https://finance.example')), 'nothing points at the module origin');
});

test('every entry, not only the dashboard, lands on Core (Parle, Analyses, Stock, Paramètres)', () => {
  const rail = load({ metaHome: 'https://core.example' });
  const links = linksOf(rail, { current: 'finance' });
  assert.ok(links.includes('https://core.example/?ouvrir=parle'));
  assert.ok(links.includes('https://core.example/?ouvrir=analyses'));
  assert.ok(links.includes('https://core.example/procurement/'));
  assert.ok(links.includes('https://core.example/settings'));
});

test('an explicit coreHome wins over the meta tag and the page base', () => {
  const rail = load({ metaHome: 'https://meta.example', origin: 'https://module.example' });
  const links = linksOf(rail, { current: 'x', coreHome: 'https://explicit.example', base: 'https://module.example' });
  assert.ok(links.includes('https://explicit.example/'));
});

test('no configured home: the page base is used as before (same-origin gateway)', () => {
  const rail = load({ origin: 'https://core.example' });
  const links = linksOf(rail, { current: 'finance', base: 'https://core.example' });
  assert.ok(links.includes('https://core.example/'));
});

test('no staging domain is hard-coded in the shared menu', () => {
  const src = readFileSync(new URL('../src/shared/nordla-core-rail.js', import.meta.url), 'utf8');
  assert.ok(!/staging\.nordla\.app/.test(src));
});

test('no Nordla home configured: the dashboard is shown unavailable, never a link to the module root', () => {
  const rail = load({ origin: 'https://finance.example' });
  const nav = rail.create({ current: 'finance' });
  const links = linksOf(rail, { current: 'finance' });
  assert.ok(!links.some((h) => h === '/' || h.startsWith('https://finance.example')), 'no link to the module root');
  assert.ok(nav.children[2].children[0].children[0].attrs['aria-disabled'] === 'true');
});
