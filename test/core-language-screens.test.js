// Sourcing and Stock & Achats follow the Core's FR / NL / EN choice: their dictionaries are well-formed, translate by exact text, and never touch
// supplier-language text or data typed by the owner. (One selector only: the Core's; neither module has one.)
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { translateCore, registerRows } from '../src/sourcing/ui/core-i18n.js';
import '../src/sourcing/ui/screens/i18n-index.js';
import * as A from '../src/sourcing/ui/screens/i18n-group-a.js';
import * as B from '../src/sourcing/ui/screens/i18n-group-b.js';
import * as C from '../src/sourcing/ui/screens/i18n-group-c.js';
import * as D from '../src/sourcing/ui/screens/i18n-group-d.js';
import * as E from '../src/sourcing/ui/screens/i18n-group-e.js';
import * as P from '../src/procurement/ui/i18n-rows.js';

const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8');
const GROUPS = { A, B, C, D, E, 'Stock & Achats': P };

test('every dictionary is well-formed: rows are [source, NL, EN] with text in each cell, no duplicate source, patterns compile and only use their own captures', () => {
  for (const [name, g] of Object.entries(GROUPS)) {
    assert.ok(g.ROWS.length > 100, `${name}: not empty`);
    const seen = new Set();
    for (const r of g.ROWS) {
      assert.equal(r.length, 3, `${name}: ${JSON.stringify(r)}`);
      for (const cell of r) assert.ok(typeof cell === 'string' && cell.trim(), `${name}: empty cell in ${JSON.stringify(r)}`);
      assert.ok(!seen.has(r[0]), `${name}: duplicate ${r[0]}`); seen.add(r[0]);
    }
    for (const [re, nl, en] of g.PATTERNS) {
      assert.ok(re instanceof RegExp, `${name}: pattern ${re}`);
      const groups = new RegExp(`${re.source}|`).exec('').length - 1;
      for (const out of [nl, en]) for (const m of out.matchAll(/\$(\d)/g)) assert.ok(Number(m[1]) <= groups && Number(m[1]) >= 1, `${name}: ${re} uses $${m[1]} but has ${groups} group(s)`);
    }
  }
});

test('Sourcing screens: French UI text becomes Dutch and English; French stays untouched', () => {
  for (const [name, g] of Object.entries({ A, B, C, D })) {
    let same = 0;
    for (const [fr, nl] of g.ROWS) {
      const gotNl = translateCore(fr, 'nl'); const gotEn = translateCore(fr, 'en');
      assert.ok(gotNl.trim() && gotEn.trim(), `${name}: ${fr}`);
      assert.equal(translateCore(fr, 'fr'), fr);
      if (gotNl === nl) same++; // a sentence defined in two groups keeps the first translation
    }
    assert.ok(same > g.ROWS.length * 0.9, `${name}: the engine returns the group's own translation for most rows (${same}/${g.ROWS.length})`);
  }
});

test('English-source expert screens (group E): Dutch only; EN and FR show what they showed before', () => {
  const [en, nl] = E.ROWS[0];
  assert.equal(translateCore(en, 'nl'), nl); assert.equal(translateCore(en, 'en'), en); assert.equal(translateCore(en, 'fr'), en);
});

test('Stock & Achats rows translate; the module page registers them and loads the Core language engine (no selector of its own)', () => {
  const others = [A, B, C, D, E];
  const [fr, nl, en] = P.ROWS.find(([f]) => !others.some((g) => g.ROWS.some(([a]) => a === f)));
  registerRows(P.ROWS, P.PATTERNS);
  assert.equal(translateCore(fr, 'nl'), nl); assert.equal(translateCore(fr, 'en'), en);
  const app = read('src/procurement/ui/app.js');
  assert.match(app, /from '\.\/core-i18n\.js'/); assert.match(app, /registerRows\(I18N_ROWS, I18N_PATTERNS\); installCoreTranslation\(\);/);
  assert.doesNotMatch(read('src/procurement/ui/index.html') + app, /langswitch|langSwitch/);
  assert.match(read('src/procurement/server/app.js'), /CORE_LANGUAGE_JS/);
  assert.ok(existsSync(new URL('../src/sourcing/ui/core-i18n.js', import.meta.url)) && existsSync(new URL('../src/sourcing/ui/core-language.js', import.meta.url)));
});

test('what the owner typed and what the supplier reads are never translated', () => {
  for (const lang of ['nl', 'en']) {
    for (const t of ['Supplier A · Shenzhen', 'Magnetic water bottle', 'Zhejiang Fantastic Co., Ltd', 'Please confirm the MOQ and the lead time for 500 pcs.']) assert.equal(translateCore(t, lang), t, t);
  }
  const eng = read('src/sourcing/ui/core-i18n.js');
  for (const sel of ['lang="zh-Hans"', '[lang="en"]', '.zh', '.orig', '.fm-orig', 'textarea']) assert.ok(eng.includes(sel), `excluded zone ${sel}`);
});

test('neither Sourcing nor Stock & Achats has its own language selector: the Core selector is the only one', () => {
  for (const f of ['src/sourcing/ui/app.js', 'src/sourcing/ui/modules-panel.js', 'src/procurement/ui/app.js', 'src/procurement/ui/screens-v1.js']) assert.doesNotMatch(read(f), /langSwitch\(|class="langswitch"|class: 'langswitch'/, f);
});

test('dates formatted in French by the screens follow the language (month and day names only)', () => {
  assert.equal(translateCore('2 déc., 23:46', 'nl'), '2 dec., 23:46'); assert.equal(translateCore('2 déc., 23:46', 'en'), '2 Dec, 23:46');
  assert.equal(translateCore('lundi 5 décembre', 'nl'), 'maandag 5 december'); assert.equal(translateCore('12 mai', 'en'), '12 May');
  assert.equal(translateCore('2 déc., 23:46', 'fr'), '2 déc., 23:46');
  assert.equal(translateCore('Rien de mai à dire', 'nl'), 'Rien de mai à dire', 'a month word without a day number is not a date');
});

test('every module the Sourcing page imports is one the server serves (the static allow-list is unchanged)', () => {
  const allow = /^\/(?:screens\/)?[a-z0-9-]+\.js$/; // src/sourcing/server/app.js UI_MODULE
  assert.ok(read('src/sourcing/server/app.js').includes('const UI_MODULE = /^\\/(?:screens\\/)?[a-z0-9-]+\\.js$/;'), 'the allow-list is the same as before');
  for (const p of ['/core-i18n.js', '/core-language.js', '/screens/i18n-index.js', '/screens/i18n-group-a.js', '/screens/i18n-group-b.js', '/screens/i18n-group-c.js', '/screens/i18n-group-d.js', '/screens/i18n-group-e.js']) assert.match(p, allow, p);
});

test('the Core selector is not drawn inside a module frame (the Core page around it has it)', async () => {
  const { langSwitchHtml } = await import('../src/sourcing/ui/core-language.js');
  const keep = Object.getOwnPropertyDescriptor(globalThis, 'top');
  Object.defineProperty(globalThis, 'top', { value: {}, configurable: true });
  try { assert.equal(langSwitchHtml(), ''); } finally { if (keep) Object.defineProperty(globalThis, 'top', keep); else delete globalThis.top; }
  assert.match(langSwitchHtml(), /data-nx-langswitch/);
});

