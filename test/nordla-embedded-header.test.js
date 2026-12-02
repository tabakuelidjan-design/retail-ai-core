// The Core rail script tells a module whether it is displayed inside the Core frame (module header branding is dropped there only).
// The real-browser proof of every module is test/e2e/embedded-headers.e2e.js and test/e2e/settings-frame.e2e.js (check 7).
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

const src = readFileSync(new URL('../src/shared/nordla-core-rail.js', import.meta.url), 'utf8');
function run({ search = '', framed = false, parentThrows = false }) {
  const classes = new Set();
  const win = {};
  win.parent = framed ? { document: parentThrows ? undefined : {} } : win;
  if (framed && parentThrows) Object.defineProperty(win.parent, 'document', { get() { throw new Error('cross-origin'); } });
  const ctx = { window: win, location: { search, pathname: '/x' }, URLSearchParams, document: { readyState: 'loading', addEventListener() {}, documentElement: { classList: { add: (c) => classes.add(c) } } } };
  vm.runInNewContext(src, ctx);
  return { rail: win.NordlaCoreRail, classes };
}

test('standalone page: not embedded, no class', () => { const r = run({}); assert.equal(r.rail.isEmbedded(), false); assert.equal(r.classes.has('nordla-embedded'), false); });
test('?embedded=1 or a same-origin parent frame: embedded, class set', () => {
  assert.equal(run({ search: '?embedded=1' }).rail.isEmbedded(), true);
  const r = run({ framed: true }); assert.equal(r.rail.isEmbedded(), true); assert.equal(r.classes.has('nordla-embedded'), true);
});
test('a cross-origin parent is not the Core frame', () => { assert.equal(run({ framed: true, parentThrows: true }).rail.isEmbedded(), false); });

test('each module drops its header branding behind the embedded test (source guard)', () => {
  const read = (p) => readFileSync(new URL(`../src/${p}`, import.meta.url), 'utf8');
  assert.doesNotMatch(read('sourcing/ui/app.js'), /<section class="nx-module-view"><h1>/, 'no module title above the Core frame');
  assert.match(read('analytics-premium/ui/app.js'), /embedded \? null : h\('div', \{ class: 'topbar-title'/);
  assert.match(read('growth/ui/app.js'), /EMBEDDED \? null : h\('div', \{ class: 'topbar-title'/);
  for (const f of ['settings-general/ui/shell.js', 'connections/ui/connections.js']) assert.doesNotMatch(read(f), /cx-module-title/, f);
});
