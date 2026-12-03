// FICTITIOUS data for the E-commerce tests and the local bench: an invented shop, invented products, invented sales. No real merchant.
// The rows have the shape Core stores them in, and a small in-memory client answers the reads of loadDataset (merchant filter and in.()).
export const MERCHANT = '11111111-2222-4333-8444-555555555555';
const NOW = new Date('2026-12-01T12:00:00Z');
const daysAgo = (n) => new Date(NOW.getTime() - n * 86400000).toISOString();

const CATALOG = [
  // id, title, type, price TTC, cost, stock, online units, store units
  ['p1', 'Coque personnalisée Aurore', 'Coques', 22, 2.1, 40, 8, 30],
  ['p2', 'Coque personnalisée Brume', 'Coques', 22, 2.1, 12, 2, 9],
  ['p3', 'Plaque photo personnalisée', 'Impression UV', 34.9, 3.4, 15, 3, 22],
  ['p4', 'Gourde isotherme Fjord', 'Gourdes', 26.5, 6.2, 25, 1, 14],
  ['p5', 'Écouteurs sans fil Lumen', 'Écouteurs', 45, 9, 18, 0, 16],
  ['p6', 'Coffret cadeau kraft', 'Emballages', 6.5, null, 60, 4, 21],
  ['p7', 'Affiche jamais vendue', 'Impression', 19, 1.5, 8, 0, 0],
];

export function demoTables() {
  const tables = { products: [], variants: [], orders: [], order_lines: [], product_costs: [], product_collections: [], locations: [{ id: 'loc1', name: 'Boutique fictive', type: 'store', source_id: 'l1' }], order_attribution: [], refunds: [], refund_lines: [], inventory_snapshots: [] };
  let n = 0;
  for (const [id, title, type, price, cost, stock, online, store] of CATALOG) {
    const vid = `v-${id}`;
    tables.products.push({ id, title, handle: id, product_type: type, source_created_at: daysAgo(500), source_status: 'ACTIVE', image_url: null, image_alt_text: null, source_id: `gid-${id}` });
    tables.variants.push({ id: vid, product_id: id, sku: id.toUpperCase(), title: 'Standard', source_id: `gid-${vid}` });
    if (cost !== null) tables.product_costs.push({ variant_id: vid, unit_cost: cost, currency: 'EUR', effective_from: daysAgo(400), source: 'shopify', validation_status: 'unverified' });
    tables.inventory_snapshots.push({ id: `s-${id}`, variant_id: vid, location_id: 'loc1', quantity: stock, synced_at: daysAgo(0) });
    for (const [channel, units] of [['web', online], ['pos', store]]) {
      for (let u = 0; u < units; u += 1) {
        n += 1; const oid = `o${n}`;
        tables.orders.push({ id: oid, customer_key: null, ordered_at: daysAgo(3 + ((n * 11) % 330)), status: 'PAID', currency: 'EUR', taxes_included: true, location_id: channel === 'pos' ? 'loc1' : null, is_test: false, source_name: channel, channel_handle: channel, channel_name: null, sub_channel_name: null, customer_order_index: null, journey_ready: null, days_to_conversion: null, order_name: `#${n}`, shipping_price: 0, shipping_discount: 0, shipping_tax: 0, shipping_tax_rate_bp: null, cancelled_at: null, closed_at: null, lines_truncated: false });
        tables.order_lines.push({ id: `l${n}`, order_id: oid, variant_id: vid, title_snapshot: title, sku_snapshot: id.toUpperCase(), quantity: 1, unit_price: price, discount_amount: 0, tax_amount: Math.round((price - price / 1.21) * 100) / 100, tax_rate_bp: 2100 });
      }
    }
  }
  return tables;
}

export function demoSupabase(tables = demoTables(), calls = []) {
  const rows = (table, q = {}) => {
    calls.push({ table, q });
    let out = (tables[table] ?? []).map((r) => ({ ...r }));
    for (const [k, v] of Object.entries(q)) { const m = /^in\.\((.*)\)$/.exec(String(v)); if (m) { const set = new Set(m[1].split(',')); out = out.filter((r) => set.has(String(r[k]))); } }
    if (/\.asc$/.test(q.order ?? '')) { const col = q.order.split('.')[0]; out.sort((a, b) => String(a[col]).localeCompare(String(b[col]))); }
    if (q.limit) out = out.slice(0, Number(q.limit));
    return out;
  };
  return { calls, select: async (t, q) => rows(t, q), selectAll: async (t, q) => rows(t, q) };
}

export const demoNow = () => new Date(NOW);
