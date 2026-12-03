// Stock shown in Stock & Achats = the Shopify stock of the HABB STORE location, READ ONLY, through the connection Nordla already has:
// the Core's Shopify sync writes one `available` quantity per (variant, location) per day into inventory_snapshots (src/sync/inventory.js).
// Nothing here calls Shopify, writes a quantity, or touches the procurement ledger (which stays the tracking of purchases and receipts).
// Anything that cannot be proven (no Supabase, no store location, no recent snapshot, an error) answers { available: false } and the screen says
// "Stock Shopify indisponible": a quantity is never invented and never taken from another source.

export const SNAPSHOT_MAX_AGE_MS = 72 * 3600 * 1000; // the sync runs once a day: older than three days = the connection is not feeding us
const CACHE_MS = 60_000;

const unavailable = (reason) => ({ available: false, reason });

/**
 * @param {{ supabase: { select: Function, selectAll: Function }, merchantId: string, storeLocationSourceId?: string|null, now?: () => Date }} o
 * `storeLocationSourceId` = Shopify location id (gid) of the store; without it the merchant's only location is the store, and with several locations
 * the store is NOT guessed (answer LOCATION_UNDEFINED).
 */
export function createShopifyStockReader({ supabase, merchantId, storeLocationSourceId = null, now = () => new Date() }) {
  let cache = null;
  async function load() {
    if (!supabase || !merchantId) return unavailable('NOT_CONFIGURED');
    const at = now();
    const locations = await supabase.select('locations', { select: 'id,name,source_id', merchant_id: `eq.${merchantId}` });
    const wanted = String(storeLocationSourceId ?? '').trim();
    const loc = wanted ? locations.find((l) => l.source_id === wanted) : (locations.length === 1 ? locations[0] : null);
    if (!loc) return unavailable(wanted ? 'LOCATION_NOT_FOUND' : (locations.length ? 'LOCATION_UNDEFINED' : 'NO_LOCATION'));
    const since = new Date(at.getTime() - SNAPSHOT_MAX_AGE_MS).toISOString();
    const snaps = await supabase.selectAll('inventory_snapshots', { select: 'variant_id,quantity,synced_at', merchant_id: `eq.${merchantId}`, location_id: `eq.${loc.id}`, synced_at: `gte.${since}` });
    const latest = new Map();
    for (const s of snaps) { const c = latest.get(s.variant_id); if (!c || Date.parse(s.synced_at) > Date.parse(c.synced_at)) latest.set(s.variant_id, s); }
    if (!latest.size) return unavailable('NO_RECENT_SNAPSHOT');
    const [variants, products] = await Promise.all([
      supabase.selectAll('variants', { select: 'id,sku,title,product_id', merchant_id: `eq.${merchantId}` }),
      supabase.selectAll('products', { select: 'id,title', merchant_id: `eq.${merchantId}` }),
    ]);
    const titleOf = new Map(products.map((p) => [p.id, p.title]));
    const items = [];
    let syncedAt = 0;
    for (const v of variants) {
      const s = latest.get(v.id); if (!s || !Number.isFinite(Number(s.quantity))) continue;
      const base = titleOf.get(v.product_id) ?? v.sku ?? '';
      const name = v.title && v.title !== 'Default Title' && v.title !== base ? `${base} - ${v.title}` : base;
      items.push({ variantId: v.id, sku: v.sku ?? '', name, available: Number(s.quantity) });
      syncedAt = Math.max(syncedAt, Date.parse(s.synced_at));
    }
    if (!items.length) return unavailable('NO_RECENT_SNAPSHOT');
    items.sort((a, b) => a.name.localeCompare(b.name, 'fr'));
    // checkedAt = end of the last SUCCESSFUL sync run: proves the connection looked at Shopify even when no quantity changed (syncedAt = newest snapshot written). Never blocks the stock.
    let checkedAt = null;
    try {
      const [run] = await supabase.select('sync_runs', { select: 'finished_at', merchant_id: `eq.${merchantId}`, status: 'eq.SUCCESS', order: 'finished_at.desc', limit: '1' });
      if (run?.finished_at && Number.isFinite(Date.parse(run.finished_at))) checkedAt = new Date(run.finished_at).toISOString();
    } catch { checkedAt = null; }
    return { available: true, source: 'SHOPIFY', quantityType: 'available', location: { name: loc.name, sourceId: loc.source_id }, syncedAt: new Date(syncedAt).toISOString(), checkedAt, items };
  }
  return {
    /** @returns {Promise<{available:true,...}|{available:false,reason:string}>} never throws */
    async read() {
      if (cache && now().getTime() - cache.at < CACHE_MS) return cache.value;
      let value; try { value = await load(); } catch { value = unavailable('READ_FAILED'); }
      cache = { at: now().getTime(), value };
      return value;
    },
  };
}
