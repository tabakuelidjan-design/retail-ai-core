// Pilot orders (source_id 'gid://shopify/Order/PILOT-<n>') never reach the indicators: the order queries of the metrics loader exclude them.
// Nothing is deleted. Stub client only: records the queries, returns no rows.
import test from 'node:test';
import assert from 'node:assert/strict';
import { loadDataset } from '../src/metrics/load.js';

test('pilot orders are excluded from every order query of the metrics loader, the rows are not deleted', async () => {
  const calls = [];
  const supabase = { selectAll: async (table, params) => { calls.push({ table, params }); return []; }, select: async () => [] };
  await loadDataset(supabase, 'm1', { since: new Date('2026-01-01T00:00:00Z') });
  const orderCalls = calls.filter((c) => c.table === 'orders');
  assert.ok(orderCalls.length >= 1);
  for (const c of orderCalls) assert.equal(c.params.source_id, 'not.like.*PILOT-*', 'every orders query excludes PILOT rows');
});
