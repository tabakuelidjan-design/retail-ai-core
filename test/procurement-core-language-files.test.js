// Stock & Achats serves the Core language engine from the Core UI folder. If the engine imports a file that the Stock & Achats server does not serve,
// the whole module graph of the page fails (found on staging with a real session: ./home-bar-text.js answered 404 under /procurement/, so the page's
// JavaScript never ran: no translation, framed header kept). This test follows every relative import, like the browser does.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8');

test('every file the Core language engine imports (recursively) is served under /procurement/', () => {
  const server = read('src/procurement/server/app.js');
  const mapLine = server.split('\n').find((l) => l.startsWith('const CORE_LANGUAGE_JS'));
  assert.ok(mapLine, 'the map of served Core files exists');
  const listed = new Set([...mapLine.matchAll(/\['([a-z0-9-]+\.js)', new URL\('\.\.\/\.\.\/sourcing\/ui\/([a-z0-9-]+\.js)'/g)].filter((m) => m[1] === m[2]).map((m) => m[1]));
  assert.ok(listed.has('core-i18n.js') && listed.has('core-language.js'));
  const todo = ['core-i18n.js']; const seen = new Set();
  while (todo.length) {
    const f = todo.pop(); if (seen.has(f)) continue; seen.add(f);
    for (const m of read(`src/sourcing/ui/${f}`).matchAll(/^import[^'\n]*from '\.\/([a-z0-9-]+\.js)'/gm)) {
      assert.ok(listed.has(m[1]), `${f} imports ./${m[1]}, which the Stock & Achats server does not serve`);
      todo.push(m[1]);
    }
  }
  assert.ok(seen.size >= 3, `followed: ${[...seen].join(', ')}`);
});

test('the Stock & Achats page imports only files that exist beside it or are served from the Core language map', () => {
  const app = read('src/procurement/ui/app.js');
  for (const m of app.matchAll(/^import[^'\n]*from '\.\/([a-z0-9-]+\.js)'/gm)) {
    const own = (() => { try { read(`src/procurement/ui/${m[1]}`); return true; } catch { return false; } })();
    assert.ok(own || ['core-i18n.js', 'core-language.js'].includes(m[1]), `./${m[1]} is neither in the Stock & Achats folder nor served from the Core`);
  }
});
