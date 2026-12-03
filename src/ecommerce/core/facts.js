// Nordla E-commerce - facts of the merchant's EXISTING products and sales, from the rows Core already synced (loadDataset). Pure.
// Sales figures use Nordla sales semantics A (metrics/net-sales.js): the same figures as the other Growth pages. A product's price is the
// price observed on its sales (the catalogue price is not synced yet) or the one the merchant declares; its cost is the synced cost.
import { buildLedger } from '../../metrics/ledger.js';
import { orderNetFacts, netSalesByProduct, netSalesInWindow } from '../../metrics/net-sales.js';
import { isOnlineChannel, isPosChannel } from '../../metrics/channels.js';
import { resolveUnitCost } from '../../metrics/costs.js';
import { FAMILY_KEYS, suggestFamily } from './channels.js';

const DAY = 86400000;
export const PERIOD_DAYS = 365;
const median = (list) => { if (!list.length) return null; const s = [...list].sort((a, b) => a - b); const m = Math.floor(s.length / 2); return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };
const cents = (v) => Math.round(v * 100) / 100;

export function ecommerceFacts({ data, now, config, inputs }) {
  const ledger = buildLedger(data, { config });
  const currency = ledger.currency;
  const window = { start: new Date(now.getTime() - PERIOD_DAYS * DAY), end: new Date(now.getTime() + 1) };
  const orderFacts = orderNetFacts(ledger, config);
  const orderById = new Map(data.orders.map((o) => [o.id, o]));
  const placeOf = (orderId) => { const o = orderById.get(orderId); const h = o?.channel_handle || o?.source_name; return isPosChannel(h, config) ? 'store' : isOnlineChannel(h, config) ? 'online' : 'other'; };
  const places = ['online', 'store', 'other'];
  const totals = Object.fromEntries(places.map((p) => [p, netSalesInWindow(orderFacts, window, (o) => placeOf(o.orderId) === p)]));
  const byProduct = Object.fromEntries(places.map((p) => [p, netSalesByProduct(orderFacts, window, (o) => placeOf(o.orderId) === p)]));

  // net sales per month (the last 12), online and store: only months the business existed in
  const months = [];
  for (let i = 11; i >= 0; i -= 1) {
    const start = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - i, 1)); const end = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - i + 1, 1));
    if (data.firstOrderAt && end <= new Date(data.firstOrderAt)) continue;
    const of = (p) => netSalesInWindow(orderFacts, { start, end }, (o) => placeOf(o.orderId) === p);
    months.push({ month: start.toISOString().slice(0, 7), online: of('online').net, store: of('store').net, onlineOrders: of('online').orders, partial: i === 0 });
  }

  // observed consumer price (VAT included) per variant, from the countable orders of the period
  const priceByVariant = new Map();
  const countable = new Set(ledger.orders.filter((o) => { const d = new Date(o.orderedAt); return d >= window.start && d < window.end; }).map((o) => o.id));
  for (const l of data.orderLines) {
    const o = orderById.get(l.order_id);
    if (!o || !countable.has(o.id) || o.currency !== currency || !(Number(l.unit_price) > 0)) continue;
    const gross = o.taxes_included === false ? (l.tax_rate_bp != null ? Number(l.unit_price) * (1 + Number(l.tax_rate_bp) / 10000) : null) : Number(l.unit_price);
    if (gross === null) continue;
    (priceByVariant.get(l.variant_id) ?? priceByVariant.set(l.variant_id, []).get(l.variant_id)).push(cents(gross));
  }

  const costRows = new Map(); for (const c of data.costs) (costRows.get(c.variant_id) ?? costRows.set(c.variant_id, []).get(c.variant_id)).push(c);
  const latest = new Map(); // newest snapshot per variant and location
  for (const s of data.snapshots) { const k = `${s.variant_id}|${s.location_id}`; const cur = latest.get(k); if (!cur || s.synced_at > cur.synced_at) latest.set(k, s); }
  const stockByVariant = new Map(); for (const s of latest.values()) stockByVariant.set(s.variant_id, (stockByVariant.get(s.variant_id) ?? 0) + Number(s.quantity));
  const variantsByProduct = new Map(); for (const v of data.variants) (variantsByProduct.get(v.product_id) ?? variantsByProduct.set(v.product_id, []).get(v.product_id)).push(v);

  const products = data.products.filter((p) => !p.source_status || String(p.source_status).toUpperCase() === 'ACTIVE').map((p) => {
    const vs = variantsByProduct.get(p.id) ?? [];
    const own = inputs.products?.[p.id] ?? {};
    const prices = vs.flatMap((v) => priceByVariant.get(v.id) ?? []);
    const observed = median(prices);
    const resolved = vs.map((v) => resolveUnitCost(costRows.get(v.id), now, currency)).filter((c) => c.unit_cost > 0);
    const synced = median(resolved.map((c) => c.unit_cost));
    const stocks = vs.map((v) => stockByVariant.get(v.id)).filter((q) => q !== undefined);
    const family = FAMILY_KEYS.includes(own.family) ? own.family : suggestFamily(p.product_type, p.title);
    const sold = (place) => byProduct[place].get(p.id) ?? { net: 0, units: 0, orders: 0 };
    return {
      id: p.id, title: p.title, imageUrl: /^https:\/\//.test(p.image_url ?? '') ? p.image_url : null, family, familyConfirmed: FAMILY_KEYS.includes(own.family),
      priceEur: own.priceEur ?? (observed === null ? null : cents(observed)), priceSource: own.priceEur != null ? 'DECLARED' : observed === null ? 'MISSING' : 'OBSERVED_ON_SALES',
      unitCostEur: own.unitCostEur ?? (synced === null ? null : cents(synced)),
      costSource: own.unitCostEur != null ? 'DECLARED' : synced === null ? 'MISSING' : resolved.every((c) => c.status === 'VERIFIED') && resolved.length === vs.length ? 'VERIFIED' : 'UNVERIFIED',
      stock: stocks.length ? stocks.reduce((a, b) => a + b, 0) : null, stockComplete: vs.length > 0 && stocks.length === vs.length,
      online: { units: sold('online').units, net: sold('online').net }, store: { units: sold('store').units, net: sold('store').net },
    };
  });
  return {
    currency, period: { start: window.start.toISOString().slice(0, 10), end: now.toISOString().slice(0, 10), days: PERIOD_DAYS },
    totals, months, products, stockReadAt: data.inventoryWindow?.newestSyncedAt ?? null,
  };
}
