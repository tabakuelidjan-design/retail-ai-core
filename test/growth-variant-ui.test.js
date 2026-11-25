// Focused test of the product-sheet variant section (src/growth/ui/potential.js: ppVariantsSection).
// Loads ONLY potential.js and the French dictionary into a sandbox, with minimal stand-ins for the app.js helpers
// (h, t, num, chip, hashParam). No other Growth screen (guide, pipeline, inbox, opportunities) is loaded.
import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const UI = new URL('../src/growth/ui/', import.meta.url);
const textOf = (n) => (n == null || n === false ? '' : typeof n !== 'object' ? String(n) : (n.text ?? '') + (n.children ?? []).map(textOf).join(' '));

function sandbox() {
  const ctx = { window: {}, console };
  ctx.window.NORDLA_DICTS = {};
  vm.createContext(ctx);
  vm.runInContext(readFileSync(fileURLToPath(new URL('lang-fr.js', UI)), 'utf8'), ctx);
  const dict = ctx.window.NORDLA_DICTS.fr;
  ctx.tag = () => 'fr-BE';
  ctx.num = (v) => String(v);
  ctx.location = { hash: '#/potential' };
  // same logic as hashParam in src/growth/ui/app.js (kept identical so this test uses the app's behaviour)
  ctx.hashParam = (name) => { const q = ctx.location.hash.split('?')[1]; if (!q) return null;
    for (const part of q.split('&')) { const [k, v = ''] = part.split('='); if (k === name) { try { return decodeURIComponent(v); } catch { return null; } } }
    return null; };
  ctx.URLSearchParams = URLSearchParams;
  ctx.chip = (label, cls) => ({ tag: 'span', cls, text: label, children: [] });
  ctx.h = (tag, attrs, ...children) => ({ tag, attrs, children: children.flat().filter((c) => c != null && c !== false), text: '' });
  ctx.t = (key, ...args) => String((dict[key] ?? key)).replace(/\{(\d+)\}/g, (_, i) => String(args[Number(i)]));
  vm.runInContext(readFileSync(fileURLToPath(new URL('potential.js', UI)), 'utf8') + '\n;globalThis.__pp = { ppVariantsSection };', ctx);
  return ctx.__pp;
}

const d = { variantWindow: { since: '2026-07-19T00:00:00Z', until: '2026-11-15T00:00:00Z' }, window: { weeks: 17 } };
const usable = { id: 'v1', title: 'Remax RB-300HB Bleu', unitsNet: 4, unitsGross: 5, unitsRefunded: 1, unitsCancelled: 0,
  stock: { usable: true, units: 6, state: 'OK', snapshotAt: '2026-11-15T10:00:00Z', locations: [{ name: 'Namur' }] }, cover: { status: 'CALCULATED', weeks: 3 } };
const unknown = { id: 'v2', title: 'Variante sans relevé', unitsNet: 0, unitsGross: 0, unitsRefunded: 0, unitsCancelled: 0,
  stock: { usable: false, state: 'UNKNOWN', locations: [] }, cover: { status: 'NOT_CALCULATED' } };

test('variant section: exact window, net units with deductions, sellable stock with snapshot date and location', () => {
  const { ppVariantsSection } = sandbox();
  const out = textOf(ppVariantsSection({ variants: [usable] }, d));
  assert.match(out, /Détail par variante/);
  assert.match(out, /Remax RB-300HB Bleu/);
  assert.match(out, /4 vendues nettes/);
  assert.match(out, /5 commandées · 1 remboursées · 0 annulées/);
  assert.match(out, /En stock : 6/);
  assert.match(out, /Namur/);
  assert.match(out, /Relevé du/);
});

test('variant section: an unknown stock is a reason, never a quantity', () => {
  const { ppVariantsSection } = sandbox();
  const out = textOf(ppVariantsSection({ variants: [unknown] }, d));
  assert.match(out, /Stock inconnu \(aucun relevé\)/);
  assert.doesNotMatch(out, /En stock : 0/);
});

test('variant section: a calculated cover with no weeks value shows no number (never 0 semaines)', () => {
  const { ppVariantsSection } = sandbox();
  const v = { ...usable, cover: { status: 'CALCULATED', weeks: null } };
  assert.doesNotMatch(textOf(ppVariantsSection({ variants: [v] }, d)), /Couverture :/);
});

test('variant section: no variant synced says so; no variant window means nothing is drawn', () => {
  const { ppVariantsSection } = sandbox();
  assert.match(textOf(ppVariantsSection({ variants: [] }, d)), /Aucune variante synchronisée/);
  assert.equal(ppVariantsSection({ variants: [usable] }, { window: { weeks: 17 } }), null);
});
