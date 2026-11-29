import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { scopedMerge } from '../src/creative-autonomy/run.js';
import { planPatches, applyPatches, PATCH_REJECT } from '../src/creative-autonomy/repair-patch.js';

// The RAW answers of the four real attempts that failed before the image stage (trial-17dc8f264f54f107, c22941c889c823b0, e978153cba57d9ce, 66252cf3e6c1cfdd):
// the first ART_DIRECT answer and the repair the real model gave. Files copied byte for byte from the trial folders.
const fx = (name) => readFileSync(new URL(`./fixtures/creative-autonomy/art-repair-failures/${name}`, import.meta.url), 'utf8');
const NE = 'art_direction.narrative_elements';
const RUNS = {
  run1: { fields: [`${NE}[1].element`], elements: [3, 2] },
  run2: { fields: [`${NE}[0].element`], elements: [3, 2] },
  run3: { fields: [`${NE}[2].element`], elements: [3, 3] },
  run4: { fields: [`${NE}[1].element`, `${NE}[3].element`, `${NE}[1].reason`], elements: [4, 3] },
};
const elementsOf = (text) => JSON.parse(text).narrative_elements;

test('the fixtures are the real raw responses (lengths of the narrative_elements before / in the repair)', () => {
  for (const [run, r] of Object.entries(RUNS)) assert.deepEqual([elementsOf(fx(`${run}.original.json`)).length, elementsOf(fx(`${run}.repair.json`)).length], r.elements, run);
});

for (const run of ['run1', 'run2', 'run4']) {
  test(`REAL ${run}: the repair the model gave deleted an element (${RUNS[run].elements.join(' -> ')}); the new contract REJECTS it, nothing is applied`, () => {
    const m = scopedMerge(fx(`${run}.original.json`), fx(`${run}.repair.json`), RUNS[run].fields);
    assert.equal(m.applied, false);
    assert.equal(m.reason, 'REPAIR_REJECTED');
    assert.equal(m.rejected.code, PATCH_REJECT.LENGTH_CHANGED);
    assert.deepEqual([m.rejected.detail.before, m.rejected.detail.after], RUNS[run].elements);
  });
}

test('REAL run3: same length, the refused element is replaced and NOTHING else of the previous answer changes (the other rewritten elements are discarded)', () => {
  const original = fx('run3.original.json');
  const m = scopedMerge(original, fx('run3.repair.json'), RUNS.run3.fields);
  assert.equal(m.applied, true, JSON.stringify(m.rejected));
  const before = JSON.parse(original); const after = JSON.parse(m.text);
  assert.equal(after.narrative_elements.length, before.narrative_elements.length);
  assert.notEqual(after.narrative_elements[2].element, before.narrative_elements[2].element);
  const strip = (o) => { const c = structuredClone(o); c.narrative_elements[2].element = null; return c; };
  assert.deepEqual(strip(after), strip(before), 'every other field, in every other element, is exactly the previous answer');
});

// a faithful answer to the new format, built on the real run-4 original (4 elements, 3 violating fields)
const R4 = JSON.parse(fx('run4.original.json'));
const req4 = RUNS.run4.fields.map((f) => ({ field: f, path: ['narrative_elements', Number(/\[(\d)\]/.exec(f)[1]), f.split('.').at(-1)] }));
const resolve = (f) => f.replace(/^art_direction\./, '').split(/\.|\[(\d+)\]/).filter(Boolean).map((t) => (/^\d+$/.test(t) ? Number(t) : t));
const fixes4 = { [`${NE}[1].element`]: 'Une main fine tendue vers un point dans l’air', [`${NE}[3].element`]: 'Un reflet de lumière sur le pavé mouillé', [`${NE}[1].reason`]: 'Fait écho à la saisie en mouvement du concept' };
const patchList = (over = (l) => l) => ({ patches: over(Object.entries(fixes4).map(([path, value]) => ({ path, value }))) });
const plan = (reply) => planPatches({ original: R4, reply, required: req4, resolve });

test('run4 again, in the new format: one patch per violating field -> applied; the array keeps its length, order and every other element', () => {
  const p = plan(patchList()); assert.equal(p.ok, true);
  const out = applyPatches(R4, p.patches);
  assert.equal(out.narrative_elements.length, 4);
  assert.deepEqual(out.narrative_elements.map((e) => e.zone), R4.narrative_elements.map((e) => e.zone), 'order and zones kept');
  assert.deepEqual(out.narrative_elements[0], R4.narrative_elements[0]); assert.deepEqual(out.narrative_elements[2], R4.narrative_elements[2]);
  assert.equal(out.narrative_elements[3].reason, R4.narrative_elements[3].reason, 'the reason of element 3 was not listed: untouched');
  assert.ok(out.narrative_elements.every((e) => e.element && e.reason && e.zone), 'no incomplete element');
});

const REJECTS = [
  ['a deleted element: the patch of element 3 is missing', patchList((l) => l.filter((p) => !p.path.includes('[3]'))), PATCH_REJECT.MISSING_PATCH],
  ['an incomplete element: the whole item 3 as a patch value without its element', patchList((l) => [...l.filter((p) => !p.path.includes('[3]')), { path: `${NE}[3]`, value: { reason: 'x', zone: 'FOREGROUND' } }]), PATCH_REJECT.UNEXPECTED_PATH],
  ['a duplicated element: the fix of [3] copies element 2', patchList((l) => l.map((p) => (p.path.endsWith('[3].element') ? { ...p, value: R4.narrative_elements[2].element } : p))), PATCH_REJECT.DUPLICATED_ITEM],
  ['a duplicated patch', patchList((l) => [...l, l[0]]), PATCH_REJECT.DUPLICATE_PATH],
  ['a patch addressed to a reordered index (element 2 instead of 3)', patchList((l) => l.map((p) => (p.path.endsWith('[3].element') ? { ...p, path: `${NE}[2].element` } : p))), PATCH_REJECT.UNEXPECTED_PATH],
  ['a value that is not text', patchList((l) => l.map((p, i) => (i === 0 ? { ...p, value: ['a'] } : p))), PATCH_REJECT.WRONG_KIND],
  ['an undefined / null value', patchList((l) => l.map((p, i) => (i === 0 ? { path: p.path, value: null } : p))), PATCH_REJECT.MALFORMED],
  ['a patch without value', patchList((l) => l.map((p, i) => (i === 0 ? { path: p.path } : p))), PATCH_REJECT.MALFORMED],
  ['an unknown property in a patch', patchList((l) => l.map((p, i) => (i === 0 ? { ...p, note: 'x' } : p))), PATCH_REJECT.MALFORMED],
];
for (const [name, reply, code] of REJECTS) test(`run4 patch format, ${name} -> rejected ${code}, nothing applied`, () => {
  const p = plan(reply); assert.equal(p.ok, false); assert.equal(p.reject.code, code);
});

test('whole-answer tolerance never deletes: a reordered, truncated, padded or key-less array is rejected', () => {
  const fixed = () => { const w = structuredClone(R4); for (const [f, v] of Object.entries(fixes4)) { const m = /\[(\d)\]\.(\w+)/.exec(f); w.narrative_elements[m[1]][m[2]] = v; } return w; };
  assert.equal(plan(fixed()).ok, true, 'the faithful whole answer is tolerated');
  const cases = [
    [(w) => w.narrative_elements.pop(), PATCH_REJECT.LENGTH_CHANGED],
    [(w) => w.narrative_elements.push(structuredClone(w.narrative_elements[0])), PATCH_REJECT.LENGTH_CHANGED],
    [(w) => { delete w.narrative_elements[3].element; }, PATCH_REJECT.MISSING_PATCH],
    [(w) => { w.narrative_elements[3] = null; }, PATCH_REJECT.ITEM_MISSING],
    [(w) => { [w.narrative_elements[0], w.narrative_elements[1]] = [w.narrative_elements[1], w.narrative_elements[0]]; }, PATCH_REJECT.IDENTITY_LOST],
    [(w) => { w.narrative_elements[3].element = w.narrative_elements[2].element; }, PATCH_REJECT.DUPLICATED_ITEM],
    [(w) => { w.narrative_elements = {}; }, PATCH_REJECT.NOT_ADDRESSABLE],
  ];
  for (const [mutate, code] of cases) { const w = fixed(); mutate(w); const p = plan(w); assert.equal(p.ok, false, code); assert.equal(p.reject.code, code); }
});

test('an explicit delete patch removes a listed KEY only (never an array item) and stays explicit', () => {
  const orig = { props: [{ shape: 'PANEL', word: 'NAMUR' }] };
  const req = [{ field: 'props[0].word', path: ['props', 0, 'word'] }];
  const ok = planPatches({ original: orig, reply: { patches: [{ path: 'props[0].word', delete: true }] }, required: req, resolve: (f) => ['props', 0, 'word'] });
  assert.equal(ok.ok, true); assert.deepEqual(applyPatches(orig, ok.patches), { props: [{ shape: 'PANEL' }] });
  assert.equal(planPatches({ original: orig, reply: { props: [{ shape: 'PANEL' }] }, required: req, resolve: () => ['props', 0, 'word'] }).reject.code, PATCH_REJECT.MISSING_PATCH, 'an absent key in a regenerated answer is not a deletion');
});
