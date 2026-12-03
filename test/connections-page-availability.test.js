// A Paramètres page that the server does not serve must show a clear message, never the browser's broken-page frame. The server's frame protections are NOT touched.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { settingsPageAvailable, unavailablePageHtml } from '../src/sourcing/ui/core-link.js';
import { nordlaHomeHtml } from '../src/sourcing/ui/screens/nordla-home.js';
import { translateCore } from '../src/sourcing/ui/core-i18n.js';

const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8');

test('availability: the server flag wins (no request); without a flag one GET decides; a failure or a 404 means unavailable', async () => {
  const calls = []; const f = (ok) => async (u) => { calls.push(u); return { ok }; };
  assert.equal(await settingsPageAvailable('/settings/connections', true, f(false)), true);
  assert.equal(await settingsPageAvailable('/settings/connections', false, f(true)), false);
  assert.equal(calls.length, 0, 'a known flag asks nothing (no request that ends in a 404)');
  assert.equal(await settingsPageAvailable('/settings/general', undefined, f(true)), true);
  assert.equal(await settingsPageAvailable('/settings/general', undefined, f(false)), false);
  assert.equal(await settingsPageAvailable('/settings/team', undefined, async () => { throw new Error('offline'); }), false);
  assert.deepEqual(calls, ['/settings/general', '/settings/general']);
});

test('the message says what is true, offers the pages that exist, escapes its title, and is translated', () => {
  const html = unavailablePageHtml('Con<b>x</b>');
  assert.match(html, /role="status"/); assert.match(html, /n’est pas activée pour votre commerce sur ce serveur/);
  assert.match(html, /href="\/\?ouvrir=settings"/); assert.match(html, /href="\/"/); assert.doesNotMatch(html, /<b>x/);
  for (const t of ['Cette page n’est pas activée pour votre commerce sur ce serveur.', 'Ouvrir Paramètres', 'Retour au tableau de bord', 'Non activé sur ce serveur'])
    for (const l of ['nl', 'en']) assert.notEqual(translateCore(t, l), t, `${l}: ${t}`);
});

test('the Connexions menu entry: a link where the server serves it (or while the list is unknown), inert with its reason where it does not', () => {
  const on = nordlaHomeHtml({ modules: [{ key: 'core', label: 'Nordla Core', state: 'DISPONIBLE', connections_screen: true }], linkConnections: true, online: true });
  const off = nordlaHomeHtml({ modules: [{ key: 'core', label: 'Nordla Core', state: 'DISPONIBLE' }], linkConnections: false, online: true });
  const unknown = nordlaHomeHtml({ modules: null, online: true });
  assert.match(on, /<a class="nx-h-nav" href="\/\?ouvrir=settings-connections"/); assert.doesNotMatch(on, /data-nx-connections-off/);
  assert.match(off, /data-nx-connections-off[^>]*title="Non activé sur ce serveur"[^>]*aria-disabled="true"/); assert.doesNotMatch(off, /<a class="nx-h-nav" href="\/\?ouvrir=settings-connections"/);
  assert.match(unknown, /<a class="nx-h-nav" href="\/\?ouvrir=settings-connections"/, 'while the module list is not known the entry is not guessed away');
});

test('the Core opener asks before framing any Paramètres sub-page, and routes the links inside a Paramètres page through itself; the server headers are unchanged', () => {
  const app = read('src/sourcing/ui/app.js');
  assert.match(app, /settingsPageAvailable\(moduleUrl\.replace/); assert.match(app, /unavailablePageHtml\(/);
  assert.match(app, /a\[href\]'\); if \(!a \|\| ev\.defaultPrevented/); assert.match(app, /openCoreModule\('settings', u\.pathname \+ u\.search\)/);
  const server = read('src/sourcing/server/app.js');
  assert.match(server, /frame-ancestors 'none'/, "the default 'none' frame protection is still there");
});
