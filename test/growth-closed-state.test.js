// Growth without the right: the Core says "Accès non activé" in place of the frame; the plain /growth/ page is never loaded as a fallback and no request is repeated.
// (Production finding 2026-12-05: without the growth right, /?ouvrir=growth got a 403 from /api/core/growth/open, then the Core loaded /growth/ in the frame, whose API answered 401 and sent the person
// back to the Core opener, again and again.) Source-level guard, like core-finance-inpage.test.js; the behaviour itself is proven in a real browser on staging.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { ROWS } from '../src/sourcing/ui/screens/i18n-group-d.js';

const app = await readFile(new URL('../src/sourcing/ui/app.js', import.meta.url), 'utf8');
const start = app.indexOf("if (module.ticket === 'growth') {");
const end = app.indexOf("} else if (key === 'settings' && moduleUrl === module.url) {", start);
const branch = app.slice(start, end);

test('the Growth branch exists and is bounded', () => { assert.ok(start > 0 && end > start, 'growth branch found'); });

test('a module list that says NON ACTIVÉ / ACCÈS RÉSERVÉ closes Growth before any request or frame address', () => {
  assert.match(branch, /growthRow = \(S\.nx\?\.homeModules \?\? \[\]\)\.find\(\(m\) => m\?\.key === 'growth'\)/);
  assert.match(branch, /state === 'NON ACTIVÉ' \|\| growthRow\.state === 'ACCÈS RÉSERVÉ'\)\) showGrowthClosed\(frame, true\)/);
  const guard = branch.indexOf('showGrowthClosed(frame, true)');
  assert.ok(guard > 0 && guard < branch.indexOf("'/api/core/growth/open'"), 'the guard comes before the ticket request');
});

test('after a 403 (or any failure) the Core shows the message and NEVER loads /growth/ as a fallback', () => {
  assert.match(branch, /\.catch\(\(e\) => showGrowthClosed\(frame, e\?\.status === 403\)\)/);
  assert.doesNotMatch(branch, /frame\.src = module\.url/, 'the old fallback that loaded /growth/#/opportunities is gone');
  const loads = [...branch.matchAll(/frame\.src = ([^;]+);/g)].map((m) => m[1].trim());
  assert.deepEqual(loads, ["'about:blank'", "'/growth/#/opportunities'"], 'the only addresses given to the frame: about:blank, then Opportunités once the session exists');
  assert.match(branch, /r\.ok \|\| r\.type === 'opaqueredirect'/, 'the frame opens only when the Growth session exchange really answered');
});

test('the message is a status block, removes the frame and does not call anything', () => {
  const fn = app.slice(app.indexOf('function showGrowthClosed'), app.indexOf('function openCoreModule'));
  assert.match(fn, /Accès non activé/);
  assert.match(fn, /role="status"/);
  assert.match(fn, /frame\.remove\(\)/);
  assert.doesNotMatch(fn, /fetch\(|api\(|location\.|frame\.src/);
});

test('the four new sentences are translated (FR -> NL, EN)', () => {
  for (const fr of ['Accès non activé', 'Ouverture impossible', 'Développement des ventes n’est pas activé pour votre entreprise. Demandez au propriétaire de l’activer.', 'Développement des ventes n’a pas pu s’ouvrir. Revenez à l’accueil et réessayez.']) {
    const row = ROWS.find((r) => r[0] === fr);
    assert.ok(row && row[1] && row[2] && row[1] !== fr && row[2] !== fr, `translated: ${fr}`);
  }
});
