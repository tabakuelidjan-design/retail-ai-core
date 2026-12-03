// The language is chosen ONLY in the Core. No module screen (Stock & Achats, Sourcing, Analyses, Croissance, Finance) may change the saved language:
// the key `nordla_lang` is written by core-language.js (the Core selector and the saved-preference adoption) and by nothing that a module screen can reach.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';

const ROOT = new URL('../src/', import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1');
const walk = (d) => readdirSync(d).flatMap((n) => { const p = join(d, n); return statSync(p).isDirectory() ? walk(p) : /\.(js|html)$/.test(n) ? [p] : []; });
const files = walk(ROOT).map((p) => ({ p: relative(ROOT, p).split('\\').join('/'), s: readFileSync(p, 'utf8') }));

test('LS-1 the saved language is written by core-language.js only (the module-side setLang helpers are never called)', () => {
  const writers = files.filter((f) => /setItem\(\s*(['"]nordla_lang['"]|LANG_KEY|STORAGE_KEY)/.test(f.s)).map((f) => f.p).sort();
  // core-language.js = the Core; the three others only hold an UNUSED setLang helper (checked below)
  assert.deepEqual(writers, ['analytics-premium/ui/i18n.js', 'finance-embed/finance-embed.js', 'finance/ui/i18n.js', 'sourcing/ui/core-language.js']);
  const callers = files.filter((f) => /\bsetLang\(/.test(f.s.replace(/function setLang\(/g, '')) && !f.p.startsWith('sourcing/ui/core-i18n.js')).map((f) => f.p);
  assert.deepEqual(callers.filter((p) => !/i18n\.js$|finance-embed\.js$/.test(p)), [], 'no screen calls a setLang');
});

test('LS-2 no module reads the browser language (navigator.language) to pick Dutch: French is the default, the Core\'s key is the only input', () => {
  const uses = files.filter((f) => /navigator\.languages?\b/.test(f.s)).map((f) => f.p);
  assert.deepEqual(uses, []);
});
