// normalizeSpoken must never corrupt an amount or a product reference (defect measured 2026-10-19: "3.2 dollars" -> "3.$2" = price 2; "RB-980HB" -> "RB 980HB"; "20-25 days" -> "20 25 days").
import test from 'node:test';
import assert from 'node:assert/strict';
import { normalizeSpoken } from '../src/sourcing/core/extract/spoken.js';
import { extractFacts } from '../src/sourcing/core/extract/index.js';

const facts = (t, key) => extractFacts({ text: normalizeSpoken(t) }).candidates.filter((c) => c.key === key);

test('decimal amounts before "dollars" keep their decimals', () => {
  for (const [said, out] of [['unit price 3.2 dollars', 'unit price $3.2'], ['2.9 dollars', '$2.9'], ['3.5 dollars for the one thousand', '$3.5 for the 1000'], ['three point five dollars', '$3.5'], ['3 dollars', '$3'], ['1000 pieces at 2.9 dollars', '1000 pieces at $2.9']]) assert.equal(normalizeSpoken(said), out);
});
test('integer-plus-cents forms still work', () => {
  assert.equal(normalizeSpoken('seven dollars twenty'), '$7.20'); assert.equal(normalizeSpoken('6 dollars and 80'), '$6.80'); assert.equal(normalizeSpoken('price $7 20'), 'price $7.20');
});
test('extracted unit prices are the spoken ones (3.2 stays 3.2, never 2 or 5)', () => {
  assert.deepEqual(facts('The unit price is 3.2 dollars', 'quote.unitPrice').map((c) => c.value), ['3.2']);
  assert.deepEqual(facts('the price is 3.5 dollars', 'quote.unitPrice').map((c) => c.value), ['3.5']);
  assert.deepEqual(facts('the unit price is three point five dollars', 'quote.unitPrice').map((c) => c.value), ['3.5']);
  assert.deepEqual(facts('the unit price is 2.9 dollars', 'quote.unitPrice').map((c) => c.value), ['2.9']);
  assert.equal(facts('the unit price is 3.2 dollars', 'quote.currency')[0].value, 'USD');
});
test('other currencies pass through unchanged: EUR, yuan, 元, 块', () => {
  for (const t of ['unit price 3.2 euros', 'unit price 23 yuan', 'unit price 3.2 EUR', '单价23元', '单价 3.5 块']) assert.equal(normalizeSpoken(t), t);
  assert.deepEqual(facts('unit price 3.2 euros', 'quote.currency').map((c) => c.value), ['EUR']);
  assert.deepEqual(facts('单价23元', 'quote.currency').map((c) => c.value), ['CNY']);
  assert.deepEqual(facts('单价23元', 'quote.unitPrice').map((c) => c.value), ['23']);
});
test('product references are never altered nor read as numbers', () => {
  for (const id of ['RB-980HB', 'ZF-024', 'ZF-041', '8755C']) { assert.equal(normalizeSpoken(`the model is ${id}`), `the model is ${id}`); assert.equal(normalizeSpoken(`model ${id}, price 3.2 dollars`), `model ${id}, price $3.2`); }
  assert.deepEqual(facts('the model is RB-980HB', 'identifier.model').map((c) => c.value), ['RB-980HB']);
  assert.equal(facts('the model is ZF-024', 'quote.unitPrice').length, 0);
  assert.equal(facts('the model is ZF-024', 'quote.moq').length, 0);
});
test('hyphens: spoken compound numbers still join, ranges and references keep theirs', () => {
  assert.equal(normalizeSpoken('twenty-five days'), '25 days'); assert.equal(normalizeSpoken('lead time 20-25 days'), 'lead time 20-25 days');
});
