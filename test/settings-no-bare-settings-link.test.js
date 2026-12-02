// /settings is served only where the Connections module is built (absent in production). Settings pages must not link to it:
// the "Paramètres" breadcrumb and fallback navigation go through the Core route /?ouvrir=settings and leave the frame (_top).
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const FILES = ['general/ui/general.js', 'security/ui/security.js', 'team/ui/team.js', 'preferences/ui/preferences.js', 'notifications/ui/notifications.js'];

for (const f of FILES) {
  test(`SL-${f}: no bare /settings link; the Paramètres crumb opens through the Core and leaves the frame`, async () => {
    const src = await readFile(new URL(`../src/settings-${f}`, import.meta.url), 'utf8');
    assert.equal([...src.matchAll(/href: '\/settings'/g)].length, 0, 'bare /settings href');
    assert.match(src, /href: '\/\?ouvrir=settings'/);
    for (const m of src.matchAll(/class: 'cx-link', href: '\/\?ouvrir=settings'([^)]*)\)/g)) assert.match(m[1], /target: '_top'/);
  });
}
