// The dashboard title can be the merchant's name ("HABB") from the merchant record, read only, when the Général module is not there.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createMerchantNameIdentity } from '../src/sourcing/server/merchant-name.js';

test('MN-1 reads ONE row of the server\'s own merchant id and returns the name only; cached', async () => {
  const calls = []; let t = 0;
  const supabase = { async select(table, p) { calls.push([table, p]); return [{ name: '  HABB  ' }]; } };
  const read = createMerchantNameIdentity({ supabase, merchantId: 'm-1', now: () => t });
  assert.deepEqual(await read(), { name: 'HABB', context: null });
  await read(); assert.equal(calls.length, 1, 'cached');
  assert.deepEqual(calls[0], ['merchants', { select: 'name', id: 'eq.m-1', limit: '1' }]);
  t += 6 * 60_000; await read(); assert.equal(calls.length, 2, 'refreshed after the cache time');
});

test('MN-2 nothing readable = null (generic title): no connection, no row, empty name, an error', async () => {
  assert.equal(await createMerchantNameIdentity({ supabase: null, merchantId: 'm' })(), null);
  assert.equal(await createMerchantNameIdentity({ supabase: { select: async () => [] }, merchantId: 'm' })(), null);
  assert.equal(await createMerchantNameIdentity({ supabase: { select: async () => [{ name: '   ' }] }, merchantId: 'm' })(), null);
  assert.equal(await createMerchantNameIdentity({ supabase: { select: async () => { throw new Error('down'); } }, merchantId: 'm' })(), null);
});
