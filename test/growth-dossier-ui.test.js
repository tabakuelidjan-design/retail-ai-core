// Focused test of the correction dossier download action on the Opportunités page (src/growth/ui/opportunities.js: opDossierCard).
// Sandbox with minimal stand-ins for the app helpers (h, t) and the French dictionary. No other Growth screen is loaded.
import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const UI = new URL('../src/growth/ui/', import.meta.url);
const FR = readFileSync(fileURLToPath(new URL('lang-fr.js', UI)), 'utf8');
const OP = readFileSync(fileURLToPath(new URL('opportunities.js', UI)), 'utf8');
const textOf = (n) => (n == null || n === false ? '' : typeof n !== 'object' ? String(n) : (n.text ?? '') + (n.children ?? []).map(textOf).join(' '));

function sandbox() {
  const writes = []; const ctx = { window: { NORDLA_DICTS: {}, location: { href: '' } }, console, fetchCalls: [] };
  ctx.fetch = () => { ctx.fetchCalls.push(1); throw new Error('the dossier action must not call fetch'); };
  vm.createContext(ctx);
  vm.runInContext(FR, ctx);
  const dict = ctx.window.NORDLA_DICTS.fr;
  ctx.h = (tag, attrs, ...children) => ({ tag, attrs: attrs ?? {}, children: children.flat(Infinity).filter((c) => c != null && c !== false), text: '' });
  ctx.t = (key) => String(dict[key] ?? key);
  vm.runInContext(OP + '\n;globalThis.__op = { opDossierCard };', ctx);
  return { ctx, writes };
}
// Simulates the button's click on a node tree built by h(): finds the select and runs the click handler.
const findTag = (n, tag) => (n.tag === tag ? n : (n.children ?? []).map((c) => findTag(c, tag)).find(Boolean));

test('dossier action: the card has an "all categories" option and the seven correction categories, with translated labels', () => {
  const { ctx } = sandbox();
  const card = ctx.__op.opDossierCard();
  const options = (function collect(n) { return n.tag === 'option' ? [n] : (n.children ?? []).flatMap(collect); })(card);
  assert.equal(options.length, 8);
  assert.equal(options[0].attrs.value, 'all'); assert.equal(textOf(options[0]), 'Toutes les catégories');
  assert.deepEqual(options.slice(1).map((o) => o.attrs.value), ['purchaseCost', 'noImage', 'noAltText', 'noType', 'noCollection', 'missingSku', 'duplicateTitle']);
  assert.equal(textOf(options[3]), 'Image sans texte alternatif');
});

test('dossier action: clicking the button for a category downloads that category from the read-only route (no fetch, no write)', () => {
  const { ctx } = sandbox();
  const card = ctx.__op.opDossierCard();
  const button = findTag(card, 'button');
  const select = findTag(card, 'select');
  select.value = 'noImage';
  const parent = { querySelector: (q) => (q === 'select' ? select : null) };
  button.attrs.on.click({ currentTarget: { parentNode: parent } });
  assert.equal(ctx.window.location.href, '/api/growth/corrections?category=noImage');
  assert.equal(ctx.fetchCalls.length, 0);
});

test('dossier action: the default selection downloads the whole dossier', () => {
  const { ctx } = sandbox();
  const card = ctx.__op.opDossierCard();
  const button = findTag(card, 'button');
  const select = findTag(card, 'select');
  select.value = 'all';
  button.attrs.on.click({ currentTarget: { parentNode: { querySelector: () => select } } });
  assert.equal(ctx.window.location.href, '/api/growth/corrections?category=all');
});
