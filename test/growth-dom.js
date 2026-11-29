// Test helper (not a test file): renders the Growth UI (router, sidebar, pages) in a minimal fake DOM with the demo payloads.
import vm from 'node:vm';
import { readFile } from 'node:fs/promises';
import { buildOverview } from '../src/growth/server/overview.js';
import { buildPriorities } from '../src/growth/priorities/priorities.js';
import { productPotentialFacts } from '../src/growth/products/facts.js';
import { buildProductPotential } from '../src/growth/products/potential.js';
import { makeDemandData, NOW as DEMAND_NOW, TZ as DEMAND_TZ, CONFIG as DEMAND_CONFIG } from './fixtures/demand-sample.js';
import { audienceFacts } from '../src/growth/audience/facts.js';
import { buildAudience } from '../src/growth/audience/audience.js';
import { contentFacts } from '../src/growth/content/facts.js';
import { storeFacts } from '../src/growth/store/facts.js';
import { buildStore } from '../src/growth/store/store.js';
import { makeStoreData, FULL as STORE_FULL, NOW as STORE_NOW, TZ as STORE_TZ, CONFIG as STORE_CONFIG } from './fixtures/store-sample.js';
import { buildContent } from '../src/growth/content/content.js';
import { makeContentData, NOW as CONTENT_NOW, TZ as CONTENT_TZ, CONFIG as CONTENT_CONFIG } from './fixtures/content-sample.js';
import { makeAudienceData, FULL as AUDIENCE_FULL, NOW as AUDIENCE_NOW, TZ as AUDIENCE_TZ, CONFIG as AUDIENCE_CONFIG } from './fixtures/audience-sample.js';

const UI = new URL('../src/growth/ui/', import.meta.url);
const ANALYTICS_UI = new URL('../src/analytics-premium/ui/', import.meta.url);
export const NOW = new Date('2026-09-26T10:00:00Z');

// DOM behaviour: append() / replaceChildren() turn a plain string into a text node (the harness used to keep the raw string, which text() could not read).
const asNode = (c) => (typeof c === 'string' || typeof c === 'number' ? { nodeType: 3, data: String(c) } : c);
export class Node { constructor(tag) { this.tagName = String(tag).toUpperCase(); this.nodeType = 1; this.children = []; this.attrs = {}; this.className = ''; this.style = { cssText: '' }; this.listeners = {}; }
  setAttribute(k, v) { this.attrs[k] = String(v); } getAttribute(k) { return this.attrs[k] ?? null; }
  append(...c) { this.children.push(...c.map(asNode)); } appendChild(c) { this.children.push(c); return c; } replaceChildren(...c) { this.children = c.map(asNode); }
  addEventListener(e, f) { (this.listeners[e] ||= []).push(f); } replaceWith() {} insertBefore(c, ref) { const i = this.children.indexOf(ref); if (i < 0) this.children.push(c); else this.children.splice(i, 0, c); return c; } remove() {} }
export const text = (n) => (n.nodeType === 3 ? n.data : (n.children || []).map(text).join(''));
export const all = (n, pred, out = []) => { if (n.nodeType === 1) { if (pred(n)) out.push(n); n.children.forEach((c) => all(c, pred, out)); } return out; };
export const hasClass = (n, c) => ` ${n.className} `.includes(` ${c} `);

/** Potentiel produits payload from the synthetic demand fixture (the page has no demo data: tests use a synthetic dataset). */
export function potentialPayload(data = makeDemandData()) {
  const f = productPotentialFacts({ data, now: DEMAND_NOW, timeZone: DEMAND_TZ, config: DEMAND_CONFIG });
  return { generatedAt: DEMAND_NOW.toISOString(), ...buildProductPotential(f.facts, { config: DEMAND_CONFIG, currency: f.currency, window: f.window, dataQuality: f.dataQuality }) };
}

/** Audience payload from the synthetic customer fixture (the page has no demo data). */
export function audiencePayload(data = makeAudienceData(AUDIENCE_FULL)) {
  const f = audienceFacts({ data, now: AUDIENCE_NOW, timeZone: AUDIENCE_TZ, config: AUDIENCE_CONFIG });
  return { generatedAt: AUDIENCE_NOW.toISOString(), ...buildAudience({ orders: f.orders, window: f.window, historyStart: f.historyStart, config: AUDIENCE_CONFIG, currency: f.currency }) };
}

/** Contenu payload from the synthetic catalog fixture. */
export const CONTENT_SPECS = [
  { id: 'a', title: 'Baskets', type: 'Chaussures', collection: true, units: 12, imageSynced: true },
  { id: 'b', title: 'Veste', type: 'Vêtements', image: 'https://cdn.shopify.com/b.jpg', collection: true, units: 5 },
  { id: 'c', title: 'Sac', image: 'https://cdn.shopify.com/c.jpg', alt: 'Sac', collection: true, units: 2 },
  { id: 'd', title: 'Gourde', type: 'Accessoires', image: 'https://cdn.shopify.com/d.jpg', alt: 'Gourde', collection: true, units: 1 },
  { id: 'e', title: 'Casquette', type: 'Accessoires', skus: [null], units: 0 },
];
export function contentPayload(data = makeContentData(CONTENT_SPECS)) {
  const f = contentFacts({ data, now: CONTENT_NOW, timeZone: CONTENT_TZ, config: CONTENT_CONFIG });
  return { generatedAt: CONTENT_NOW.toISOString(), ...buildContent(f) };
}

/** Croissance magasin payload from the synthetic store fixture (guards passed explicitly, as the server does). */
export function storePayload(data = makeStoreData(STORE_FULL), potential = new Map()) {
  const f = storeFacts({ data, now: STORE_NOW, timeZone: STORE_TZ, config: STORE_CONFIG });
  return { generatedAt: STORE_NOW.toISOString(), ...buildStore({ ...f, potential, config: STORE_CONFIG }) };
}

/** Opportunités payload: the priorities aggregated from the four synthetic engine payloads (no demonstration data). */
export function prioritiesPayload({ products = potentialPayload(), audience = audiencePayload(), content = contentPayload(), store = storePayload() } = {}) {
  return buildPriorities({ products, audience, content, store, now: NOW });
}

/** What the server sends for Vue d'ensemble (server/overview.js): real store sales + the priorities; null = unavailable. */
export function overviewPayload({ store = storePayload(), priorities = prioritiesPayload() } = {}) {
  return buildOverview({ now: NOW, store, priorities });
}

export async function growthDom(hash, { products = potentialPayload(), productsStatus = 200, audience = audiencePayload(), audienceStatus = 200, content = contentPayload(), contentStatus = 200, store = storePayload(), storeStatus = 200, overview = overviewPayload(), opportunities = prioritiesPayload(), lang = 'fr', review = null, dropoff = null } = {}) {
  const root = new Node('div');
  const bodyHost = new Node('body'); bodyHost.children.push(root); root.parentNode = bodyHost; // the app root sits in a page body, as in the browser
  const errors = [];
  const listeners = {};
  const doc = { createElement: (t) => new Node(t), createElementNS: (_, t) => new Node(t), createTextNode: (s) => ({ nodeType: 3, data: s }), getElementById: () => root, querySelector: () => null, documentElement: { lang: '' }, head: new Node('head'), body: bodyHost };
  const payloads = { '/api/growth/overview': overview, '/api/growth/opportunities': opportunities, '/api/growth/products': products, '/api/growth/audience': audience, '/api/growth/content': content, '/api/growth/store': store, '/api/growth/dropoff': dropoff };
  const el = () => new Node('div');
  const ctx = {
    document: doc, location: { hash, pathname: '/', search: '' }, console: { error: (...a) => errors.push(a.join(' ')), log() {} },
    localStorage: { getItem: () => lang, setItem() {} }, Intl, Math, Date, JSON, Object, Array, Set, Number, String, Error, Promise, setTimeout,
    fetch: async (u) => (String(u).startsWith('/api/growth/review') ? (review ? { ok: true, json: async () => JSON.parse(JSON.stringify(typeof review === 'function' ? await review(u) : review)) } : { ok: false, status: 503, json: async () => ({ error: { code: 'DATA_UNAVAILABLE' } }) }) : ((u === '/api/growth/products' && productsStatus !== 200) || (u === '/api/growth/audience' && audienceStatus !== 200) || (u === '/api/growth/content' && contentStatus !== 200) || (u === '/api/growth/store' && storeStatus !== 200) ? { ok: false, status: productsStatus, json: async () => ({ error: { code: 'TENANT_NOT_CONFIGURED' } }) } : { ok: true, json: async () => JSON.parse(JSON.stringify(payloads[u])) })),
    NordlaIcon: { semantic: (n) => Object.assign(new Node('img'), { className: `nordla-icon official ${n}` }), parle: () => new Node('img') },
    NordlaCharts: { head: el, trendLines: el, trendLine: el, sparkline: el, insufficient: el, donut: el, comparison: el },
  };
  ctx.window = ctx; ctx.window.addEventListener = (e, f) => { listeners[e] = f; }; ctx.window.scrollTo = () => {};
  vm.createContext(ctx);
  for (const f of [new URL('i18n.js', ANALYTICS_UI), new URL('lang-fr.js', UI), new URL('lang-nl.js', UI), new URL('lang-en.js', UI), new URL('persist.js', UI), new URL('guide.js', UI), new URL('pipeline.js', UI), new URL('inbox.js', UI), new URL('opportunities.js', UI), new URL('potential.js', UI), new URL('audience.js', UI), new URL('content.js', UI), new URL('store.js', UI), new URL('dropoff.js', UI), new URL('lang-agents.js', UI), new URL('agents.js', UI), new URL('app.js', UI)]) vm.runInContext(await readFile(f, 'utf8'), ctx, { filename: f.pathname });
  await new Promise((r) => setTimeout(r, 20));
  const navigate = async (h) => { ctx.location.hash = h; await listeners.hashchange(); };
  return { root, errors, navigate, ctx };
}
export const navState = (root) => all(root, (n) => hasClass(n, 'nav-item')).map((n) => ({ label: text(n), active: hasClass(n, 'active'), href: n.getAttribute('href'), inert: hasClass(n, 'inert') }));
export const title = (root) => text(all(root, (n) => hasClass(n, 'ex-title'))[0]);
