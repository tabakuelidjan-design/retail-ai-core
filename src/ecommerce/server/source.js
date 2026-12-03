// Nordla E-commerce - the synced data of ONE merchant, read only (same contract as the Growth sources): the merchant is fixed when the
// source is created and never taken from a request. No Shopify call: the rows Core already synced into Nordla. 5-minute cache.
import { loadDataset } from '../../metrics/load.js';
import { mergeConfig } from '../../metrics/config.js';

const DAY = 86400000;
export function createEcommerceSource({ supabase, merchantId, config = mergeConfig(), now = () => new Date(), cacheMs = 5 * 60_000 }) {
  if (typeof merchantId !== 'string' || !merchantId) throw new TypeError('createEcommerceSource: merchantId is required (server context)');
  let cached = null; let cachedAt = 0;
  return async function ecommerceData() {
    const t = now();
    if (!cached || t.getTime() - cachedAt >= cacheMs) { cached = await loadDataset(supabase, merchantId, { since: new Date(t.getTime() - 400 * DAY) }); cachedAt = t.getTime(); }
    return { data: cached, config };
  };
}
