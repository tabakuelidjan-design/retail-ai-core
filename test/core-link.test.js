// Paramètres frame: (1) a deep link waits for the Core frame before opening the module, (2) the Paramètres entry opens a settings page the server really has.
// No browser here: the DOM pieces the module touches are small stubs. The real-browser proof is test/e2e/settings-frame.e2e.js.
import test from 'node:test';
import assert from 'node:assert/strict';
import { openFromLink, whenCoreFrameDrawn, whenModulesKnown, firstSettingsPage } from '../src/sourcing/ui/core-link.js';

function stubDom(search) {
  const drawn = new Set(); const events = []; const observers = []; const replaced = [];
  globalThis.location = { search };
  globalThis.history = { replaceState: (...a) => replaced.push(a[2]) };
  globalThis.MutationObserver = class { constructor(cb) { this.cb = cb; this.live = true; observers.push(this); } observe() {} disconnect() { this.live = false; } };
  globalThis.document = { body: {}, querySelector: (s) => (drawn.has(s) ? {} : null), dispatchEvent: (e) => { events.push(e); return true; } };
  const draw = (...sels) => { sels.forEach((s) => drawn.add(s)); observers.filter((o) => o.live).forEach((o) => o.cb()); };
  return { draw, events, replaced, observers };
}

test('deep link /settings/security: the module opens only once the Core frame is drawn', () => {
  const d = stubDom('?ouvrir=settings&path=%2Fsettings%2Fsecurity');
  openFromLink();
  assert.deepEqual(d.replaced, ['/'], 'the parameter is removed first (a reload must not repeat it)');
  assert.equal(d.events.length, 0, 'nothing is opened while the home is still being drawn');
  d.draw('.nx-home-side');
  assert.equal(d.events.length, 0, 'the side menu alone is not the whole frame');
  d.draw('.nx-h-top');
  assert.equal(d.events.length, 1);
  assert.equal(d.events[0].type, 'nordla:module');
  assert.deepEqual(d.events[0].detail, { module: 'settings', path: '/settings/security' });
  d.draw('.nx-h-top'); // a later redraw does not open it a second time
  assert.equal(d.events.length, 1);
});

test('deep link when the frame is already drawn: opens at once', () => {
  const d = stubDom('?ouvrir=settings-connections');
  d.draw('.nx-home-side', '.nx-h-top');
  openFromLink();
  assert.equal(d.events.length, 1);
  assert.equal(d.events[0].detail.module, 'settings-connections');
});

test('the frame never draws: the opener still runs after the delay, so the person sees its own message', async () => {
  const d = stubDom('');
  let ran = 0;
  whenCoreFrameDrawn(() => { ran += 1; }, 20);
  assert.equal(ran, 0);
  await new Promise((r) => setTimeout(r, 60));
  assert.equal(ran, 1);
  assert.ok(d.observers.every((o) => !o.live), 'the watcher is released');
});

test('other deep links keep their behaviour (no parameter -> nothing; parle -> its own event, no wait)', () => {
  const none = stubDom(''); openFromLink(); assert.equal(none.events.length, 0);
  const parle = stubDom('?ouvrir=parle'); openFromLink();
  assert.equal(parle.events.length, 1); assert.equal(parle.events[0].type, 'nordla:parle');
});

test('Paramètres entry: opens /settings where it exists', async () => {
  const asked = []; const url = await firstSettingsPage(async (p) => { asked.push(p); return { ok: true }; });
  assert.equal(url, '/settings?embedded=1'); assert.deepEqual(asked, ['/settings']);
});

test('Paramètres entry: /settings is absent (production, Connections module off) -> /settings/security', async () => {
  const asked = []; const url = await firstSettingsPage(async (p) => { asked.push(p); return { ok: p === '/settings/security' }; });
  assert.equal(url, '/settings/security?embedded=1'); assert.deepEqual(asked, ['/settings', '/settings/security']);
});

test('Paramètres entry: a network error on one page does not stop the search', async () => {
  const url = await firstSettingsPage(async (p) => { if (p === '/settings') throw new Error('offline'); return { ok: p === '/settings/security' }; });
  assert.equal(url, '/settings/security?embedded=1');
});

test('Paramètres entry: nothing answers -> the historical address (the frame then shows the server answer)', async () => {
  assert.equal(await firstSettingsPage(async () => ({ ok: false })), '/settings?embedded=1');
});


// The menu of the module frame is a COPY of the home menu taken when the module opens. Before the module list has answered every entry of the home is drawn inert,
// so a deep link (/?ouvrir=procurement) used to open a frame whose Analyses, Stock & Achats and E-commerce entries were dead (seen in production, 2026-12-04).
function stubModulesDom(search) {
  const d = stubDom(search); const listeners = {}; const html = { dataset: {} };
  globalThis.document.documentElement = html;
  globalThis.document.addEventListener = (t, f) => { listeners[t] = f; };
  globalThis.document.removeEventListener = (t) => { delete listeners[t]; };
  const modulesAnswered = (state = 'ready') => { html.dataset.nxModules = state; listeners['nordla:modules']?.(); };
  return { ...d, html, listeners, modulesAnswered };
}

test('deep link to a module: the frame being drawn is not enough, it waits until the home knows the module list', () => {
  const d = stubModulesDom('?ouvrir=procurement');
  d.draw('.nx-home-side', '.nx-h-top');
  openFromLink();
  assert.deepEqual(d.replaced, ['/'], 'the parameter is still removed first');
  assert.equal(d.events.length, 0, 'frame drawn, module list unknown: the menu copy would be inert');
  d.modulesAnswered();
  assert.equal(d.events.length, 1); assert.equal(d.events[0].detail.module, 'procurement');
  assert.equal(d.listeners['nordla:modules'], undefined, 'the listener is released');
});

test('deep link to a module: the list already known opens at once; a failed list opens too (the frame then says what it has)', () => {
  const known = stubModulesDom('?ouvrir=growth'); known.html.dataset.nxModules = 'ready'; known.draw('.nx-home-side', '.nx-h-top');
  openFromLink(); assert.equal(known.events.length, 1); assert.equal(known.events[0].detail.module, 'growth');
  const failed = stubModulesDom('?ouvrir=analytics'); failed.draw('.nx-home-side', '.nx-h-top');
  openFromLink(); assert.equal(failed.events.length, 0); failed.modulesAnswered('failed');
  assert.equal(failed.events.length, 1);
});

test('deep link to a module: the module list never answers, the module still opens after the delay', async () => {
  const d = stubModulesDom('');
  let ran = 0; whenModulesKnown(() => { ran += 1; }, 20);
  assert.equal(ran, 0); await new Promise((r) => setTimeout(r, 60)); assert.equal(ran, 1);
  assert.equal(d.listeners['nordla:modules'], undefined, 'the listener is released');
});
