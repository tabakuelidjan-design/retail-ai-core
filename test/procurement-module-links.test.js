// Stock & Achats: the two links to Finance and Croissance (the common Core menu is hidden inside the Core frame, so the owner had nothing to click).
// Pure decision + the page structure + the routes (kept equal to the common menu) + the translations + the Stock freshness fix that must stay in place.
// The real-browser clicks (computer, phone, keyboard) are in test/e2e/procurement-modnav.e2e.js.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { MODULE_LINKS, moduleLinkOutcome } from '../src/procurement/ui/logic.js';
import { PATTERNS, ROWS } from '../src/procurement/ui/i18n-rows.js';
import { shouldWriteInventorySnapshot } from '../src/sync/normalize.js';
import { createShopifyStockReader } from '../src/procurement/shopify-stock.js';

const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8');
const html = read('src/procurement/ui/index.html');
const app = read('src/procurement/ui/app.js');
const rail = read('src/shared/nordla-core-rail.js');

// What /api/core/modules answers for HABB today (production 2026-12-04): Finance not enabled, no Croissance row at all.
const HABB = [
  { key: 'core', state: 'DISPONIBLE' },
  { key: 'finance', state: 'NON ACTIVÉ', dashboard: false },
  { key: 'analytics', state: 'LECTURE SEULE', dashboard: true },
  { key: 'procurement', state: 'DISPONIBLE' },
];

test('ML-1 HABB today: both links lead to an explicit message, never to a silent click', () => {
  const f = moduleLinkOutcome('finance', HABB);
  assert.equal(f.go, false); assert.equal(f.reason, 'NOT_ENABLED');
  assert.equal(f.message, 'Finance n’est pas activé pour votre entreprise. Demandez au propriétaire de l’activer.');
  const g = moduleLinkOutcome('growth', HABB);
  assert.equal(g.go, false); assert.equal(g.reason, 'NOT_ON_SERVER');
  assert.equal(g.message, 'Développement des ventes (Croissance) n’est pas disponible sur ce serveur.');
});

test('ML-2 a module the Core opens for this person goes to the route of the common menu', () => {
  const open = [{ key: 'finance', state: 'LECTURE SEULE', dashboard: true }, { key: 'growth', state: 'DISPONIBLE', growth_inframe: true }];
  assert.deepEqual(moduleLinkOutcome('finance', open), { go: true, href: '/?ouvrir=finance' });
  assert.deepEqual(moduleLinkOutcome('growth', open), { go: true, href: '/?ouvrir=growth' });
});

test('ML-3 the rights are never bypassed: refused role, enabled but not connected, not enabled', () => {
  assert.equal(moduleLinkOutcome('finance', [{ key: 'finance', state: 'ACCÈS RÉSERVÉ', dashboard: false }]).reason, 'FORBIDDEN');
  assert.equal(moduleLinkOutcome('finance', [{ key: 'finance', state: 'ACCÈS RÉSERVÉ', dashboard: false }]).message, 'Votre rôle ne permet pas d’ouvrir Finance.');
  assert.equal(moduleLinkOutcome('finance', [{ key: 'finance', state: 'NON RACCORDÉ', dashboard: false }]).reason, 'NOT_CONNECTED');
  assert.equal(moduleLinkOutcome('growth', [{ key: 'growth', state: 'DISPONIBLE' }]).reason, 'NOT_CONNECTED'); // activated, but its screen is not served inside Nordla
  assert.equal(moduleLinkOutcome('growth', [{ key: 'growth', state: 'NON ACTIVÉ' }]).reason, 'NOT_ENABLED');
  // a state label alone never opens a module: the Core must say the door is open (dashboard / growth_inframe)
  assert.equal(moduleLinkOutcome('finance', [{ key: 'finance', state: 'DISPONIBLE' }]).go, false);
  assert.equal(moduleLinkOutcome('growth', [{ key: 'growth', state: 'DISPONIBLE', growth_inframe: 'true' }]).go, false);
});

test('ML-4 the list could not be read: a message that says so, no navigation; an unknown module key opens nothing', () => {
  for (const bad of [null, undefined, {}, 'x']) {
    const r = moduleLinkOutcome('finance', bad);
    assert.equal(r.go, false); assert.equal(r.reason, 'STATE_UNKNOWN'); assert.match(r.message, /n’a pas pu être vérifié/);
  }
  assert.equal(moduleLinkOutcome('hack', HABB).go, false);
});

test('ML-5 the links are in the page: an anchor per module, target _top, hidden until the script runs, a message area, the tabs untouched, no absolute address in the served HTML', () => {
  assert.match(html, /<nav class="modnav" id="modnav" aria-label="Autres modules Nordla" hidden>/);
  const a = (id) => new RegExp(`<a class="modnav-link" id="${id}" data-module="(\\w+)" target="_top"`).exec(html);
  const fin = a('go-finance'); const gro = a('go-growth');
  assert.ok(fin && gro, 'both anchors exist');
  assert.equal(fin[1], 'finance'); assert.equal(gro[1], 'growth');
  assert.doesNotMatch(html, /(?:src|href)="\/(?!nordla-core-rail\.(?:js|css)")/, 'the guard of test/procurement-hosted.test.js: the routes and icons are written by the script');
  assert.match(html, /<span>Finance<\/span>/); assert.match(html, /<span>Croissance<\/span>/);
  assert.match(html, /id="modnav-msg" class="banner modnav-msg" role="status" aria-live="polite" hidden/);
  assert.match(html, /id="modnav-close"/);
  assert.match(html, /<nav class="tabs" aria-label="Navigation">/); assert.match(html, /data-tab="stock"/); // the existing screen is unchanged
  assert.ok(html.indexOf('id="modnav"') > html.indexOf('</header>') && html.indexOf('id="modnav"') < html.indexOf('<nav class="tabs"'), 'between the header and the tabs');
});

test('ML-6 the destinations are routes the Core really handles (nothing invented): Finance = the common menu route, Croissance = the Core opener with a ticket', () => {
  const route = (key) => new RegExp(`\\{ key: '${key}', label: '[^']+', path: '([^']+)'`).exec(rail)?.[1];
  assert.equal(route('finance'), MODULE_LINKS.finance.href);
  const coreLink = read('src/sourcing/ui/core-link.js');
  const handled = /\[(['a-z, -]+)\]\.includes\(want\)/.exec(coreLink)?.[1] ?? '';
  const target = (href) => new URL(href, 'https://x').searchParams.get('ouvrir');
  assert.ok(handled.includes(`'${target(MODULE_LINKS.growth.href)}'`), `core-link.js opens ?ouvrir=${target(MODULE_LINKS.growth.href)} (list: ${handled})`);
  assert.match(coreLink, /want === 'parle'|\{ finance: 'nx-open-finance' \}/); // Finance's own handler is the other branch of the same function
  assert.equal(target(MODULE_LINKS.finance.href), 'finance'); assert.equal(MODULE_LINKS.growth.href, '/?ouvrir=growth');
  // the plain /growth/ page is NOT the link: in SSO-only mode it has no sign-in of its own and says "open it from Nordla"
  assert.notEqual(MODULE_LINKS.growth.href, '/growth/');
});

test('ML-7 the page script wires them: hosted only, plain browser behaviour kept for new tabs, the rights decision comes from the Core', () => {
  assert.match(app, /moduleLinkOutcome/);
  assert.match(app, /if \(HOSTED && \$\('modnav'\)\)/);
  assert.match(app, /querySelectorAll\('#modnav a\[data-module\]'\)/);
  assert.match(app, /ev\.metaKey \|\| ev\.ctrlKey \|\| ev\.shiftKey \|\| ev\.altKey/);
  assert.match(app, /fetch\('\/api\/core\/modules'/);
  assert.match(app, /showModuleMessage\(out\.message\)/);
  assert.doesNotMatch(app, /modnav[^\n]*innerHTML/); // text only
});

test('ML-8 the icons the links use exist in the shared sprite the page already loads, and the script writes route + icon from MODULE_LINKS', () => {
  const sprite = read('src/shared/assets/nordla/icons/sprite.svg');
  for (const l of Object.values(MODULE_LINKS)) assert.match(sprite, new RegExp(`id="${l.icon}"`), l.icon);
  assert.match(app, /a\.setAttribute\('href', link\.href\); a\.prepend\(moduleIcon\(link\.icon\)\)/);
  assert.match(app, /sprite\.svg#\$\{id\}/);
});

test('ML-9 every message is translated (NL / EN) by the page dictionary, for both modules', () => {
  const messages = [];
  for (const key of ['finance', 'growth']) for (const mods of [null, [], [{ key, state: 'NON ACTIVÉ' }], [{ key, state: 'ACCÈS RÉSERVÉ' }], [{ key, state: 'DISPONIBLE' }]]) { const r = moduleLinkOutcome(key, mods); if (!r.go) messages.push(r.message); }
  assert.equal(new Set(messages).size, 10);
  for (const m of messages) { const p = PATTERNS.find(([re]) => re.test(m)); assert.ok(p, `no translation pattern for: ${m}`); assert.ok(p[1] && p[2]); }
  for (const w of ['Aller à', 'Fermer']) assert.ok(ROWS.find((r) => r[0] === w && r[1] && r[2]), w);
});

test('ML-10 the Stock freshness fix is still there (sync rule, reader checkedAt, "Vérifié le" on the screen)', async () => {
  const at = '2026-12-04T09:00:00.000Z'; const later = new Date('2026-12-04T14:00:00.000Z');
  assert.equal(shouldWriteInventorySnapshot({ synced_at: at, quantity: 8 }, later, 'Europe/Brussels', 7), true, 'a changed quantity writes a snapshot the same day');
  assert.equal(shouldWriteInventorySnapshot({ synced_at: at, quantity: 8 }, later, 'Europe/Brussels', 8), false, 'an unchanged quantity does not');
  const loc = { id: 'l1', name: 'Habb', source_id: 'gid://shopify/Location/1' };
  const sb = {
    async select(t) { if (t === 'locations') return [loc]; if (t === 'sync_runs') return [{ finished_at: '2026-12-04T15:58:00Z' }]; throw new Error(t); },
    async selectAll(t) { return { inventory_snapshots: [{ variant_id: 'v1', quantity: 7, synced_at: '2026-12-04T09:00:00Z' }], variants: [{ id: 'v1', sku: 'S', title: 'Default Title', product_id: 'p1' }], products: [{ id: 'p1', title: 'Boîte' }] }[t]; },
  };
  const r = await createShopifyStockReader({ supabase: sb, merchantId: 'm', now: () => new Date('2026-12-04T16:00:00Z') }).read();
  assert.equal(r.available, true); assert.equal(r.checkedAt, '2026-12-04T15:58:00.000Z'); assert.equal(r.syncedAt, '2026-12-04T09:00:00.000Z');
  assert.match(app, /data-k': 'shopify-checked'/); assert.match(app, /Vérifié le /);
});
