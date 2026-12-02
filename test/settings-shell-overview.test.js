// "Vue d’ensemble" of the Paramètres menu must not open /settings: that page is served only where the Connections module is built (absent in production, 404).
// It uses the Core route instead, and leaves the frame because Core cannot be framed. Real-browser proof: test/e2e/settings-frame.e2e.js (scenario 6).
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const src = readFileSync(new URL('../src/settings-general/ui/shell.js', import.meta.url), 'utf8');
const entry = (id) => src.split('\n').find((l) => l.includes(`{ id: '${id}'`) && l.includes('href:'));

test('the overview entry goes through the valid Core route, not /settings', () => {
  const line = entry('overview'); assert.ok(line, 'overview entry found');
  assert.match(line, /href: '\/\?ouvrir=settings'/);
  assert.doesNotMatch(line, /href: '\/settings'/);
  assert.match(line, /top: true/, 'it leaves the frame');
});

test('only the overview leaves the frame; the other entries stay inside it', () => {
  for (const id of ['general', 'team', 'connections', 'notifications', 'preferences', 'security']) {
    const line = entry(id); assert.ok(line, id); assert.doesNotMatch(line, /top: true/, id); assert.match(line, new RegExp(`href: '/settings/${id}'`), id);
  }
});

test('the link is drawn with target _top only when the entry asks for it', () => {
  assert.match(src, /target: n\.top \? '_top' : null/);
});
