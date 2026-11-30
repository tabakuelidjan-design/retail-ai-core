#!/usr/bin/env node
// NORDLA NOW - offline demonstration of the first integrated commercial mission for HABB (§10 of the mandate), end to end through the REAL
// code paths: Core commercial context (module doors) -> signed envelope -> Growth verifies it -> agents see it -> mission prepared from the
// REAL product sheet -> owner validation (shared proposals) -> briefs for external tools -> creation imported -> results -> analysis.
// OFFLINE: no network, no AI call, no publication, no spending. Finance, Stock, Analyses figures, the agent answer and the results are
// SIMULATION data (labelled as such); the product (title, price, stock, facts) comes from the owner-confirmed sheet and its read-only
// Shopify snapshot. Usage: node scripts/nordla-now-demo.mjs --out <folder>
import { mkdirSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { randomBytes, createHash } from 'node:crypto';
import { createCoreHttp } from '../src/core-pilot/http.js';
import { createHostedGrowth } from '../src/growth/server/hosted.js';
import { createMemoryFollowUpStore } from '../src/growth/server/follow-up-store.js';
import { createNordlaContextStore } from '../src/growth/server/nordla-context.js';
import { createAgentGateway } from '../src/growth/agents/gateway.js';
import { createAgentBudget, budgetConfigFromEnv } from '../src/growth/agents/budget.js';
import { loadProductFacts } from '../src/growth/missions/product-facts.js';

const out = resolve(process.argv.includes('--out') ? process.argv[process.argv.indexOf('--out') + 1] : 'data/local/nordla-now-demo');
mkdirSync(out, { recursive: true });
const M = '7e570000-0000-4000-8000-00000000ab01'; // fictitious merchant id (the demo never touches HABB's real tenant)
const OWNER = { userId: '7e570000-0000-4000-8000-0000000000aa', role: 'OWNER', label: 'Propriétaire (démo)' };
const SECRET = randomBytes(32).toString('base64url'); // generated for this run only, never written anywhere
const PRODUCT = 'coque-personnalisee-apple-iphone-17';
let clock = Date.parse('2026-11-30T09:00:00Z'); const now = () => new Date(clock += 60_000);
const log = []; const say = (step, title, lines) => { log.push({ step, title, lines }); };

// ---- simulated module readers (the SHAPES are the real readers'; the VALUES are fictitious and said so) ----
const SIM = 'SIMULATION (données fictives de démonstration)';
const finance = { source: `Finance · ${SIM}`, payables: async () => ({ source: `Finance · ${SIM}`, asOf: '2026-11-30', items: [{ id: 'f1' }, { id: 'f2' }], totals: { EUR: 41250 }, overdue: 0, dueSoon: 1, notYetValidated: 1 }), treasury: async () => ({ horizonDays: 30, position: { observedCents: 185000, currency: 'EUR', basis: SIM }, warnings: [], undated: 0 }) };
const analytics = { source: `Analyses · ${SIM}`, salesOverview: async () => ({ ok: true, source: `Analyses · ${SIM}`, period: { from: '2026-10-31', to: '2026-11-29' }, currency: 'EUR', values: [{ key: 'net_sales_ex_tax', value: 612.4, unit: 'EUR' }, { key: 'order_count', value: 23, unit: 'count' }], comparison: { rows: [{ key: 'net_sales_ex_tax', previous: 705.1 }] }, freshness: { stale: false }, completeness: 'COMPLETE', channels: [{ name: 'Online Store' }, { name: 'Point of Sale' }] }) };
const facts = loadProductFacts(PRODUCT);
const stock7 = facts?.variants?.[0]?.stock ?? null;
const procurement = { call: async (name) => ({
  stock_overview: { status: 'OK', positions: [{ itemId: 'coq-ip17', sku: 'COQ-IP17', available: stock7 }], valuation: { confirmedEurMinor: null, basis: SIM } },
  goods_in_transit: { status: 'OK', orderedNotReceived: { units: 0, goodsValueMinorByCurrency: {} } },
  open_purchase_orders: { status: 'OK', orders: [] }, delayed_orders: { status: 'OK', delayed: [] },
  reorder_alerts: { status: 'OK', alerts: [] },
})[name] };
const store = { list: async () => [{ id: 'c1', status: 'OPEN' }] };
const general = { contextFor: async () => ({ module: 'growth', merchantId: M, objectives: { priority: { value: 'more_sales', label: 'Plus de ventes en ligne' }, expected_result: 'Vendre plus de coques personnalisées avant Noël', deadline: '2026-12-24', featured_offers: ['Coques personnalisées'], constraints: ['Budget publicitaire prévu 100–150 € par mois (aucune dépense autorisée pendant la démonstration)'] }, activity: { main: { value: 'gifts', label: 'Cadeaux personnalisés' } } }) };

async function main() {
  const res = () => { const r = { status: 0, headers: {}, body: '' }; r.writeHead = (s, h) => { r.status = s; r.headers = h ?? {}; }; r.end = (b) => { r.body = String(b ?? ''); }; return r; };
  const reqOf = (method, url, body) => { const d = body === undefined ? [] : [Buffer.from(JSON.stringify(body))]; return { method, url, headers: { 'content-type': 'application/json' }, async *[Symbol.asyncIterator]() { for (const x of d) yield x; } }; };
  const parse = (r) => { try { return JSON.parse(r.body); } catch { return r.body; } };

  // 1-3. The Core: Analyses, Stock and Finance read under the owner's module doors, then signed for Croissance
  const core = createCoreHttp({ runtime: null, store, finance, analytics, procurement, general, merchantId: M, entitlements: async () => new Set(['finance', 'analytics', 'sourcing', 'growth']), env: { GROWTH_PUBLIC_URL: 'https://growth.demo.invalid', GROWTH_SSO_SECRET: SECRET } });
  const r1 = res(); await core.handle({ method: 'GET', headers: {} }, r1, new URL('http://core/api/core/context/growth'), OWNER);
  const cg = parse(r1); const ctx = cg.context; if (!ctx) { console.error("core answered", r1.status, String(r1.body).slice(0, 300)); }
  say(1, 'Analyses identifie l’opportunité', [`Ventes nettes HT 30 jours : ${ctx.sections.analytics.data.values[0].value} € (période précédente ${ctx.sections.analytics.data.comparison.rows[0].previous} €) — ${SIM}`, 'Lecture : les ventes baissent avant la période des cadeaux ; l’offre mise en avant par le commerce est « Coques personnalisées » (Paramètres > Général).']);
  say(2, 'Stock confirme la disponibilité', [`Coque iPhone 17 : ${stock7} en stock (instantané Shopify du ${facts.snapshotReadAt}, lecture seule) ; aucune commande fournisseur ouverte (${SIM}).`, `État de la section stock : ${ctx.sections.stock.state}.`]);
  say(3, 'Finance vérifie les contraintes', [`Factures fournisseur ouvertes : ${ctx.sections.finance.data.payables.openCount} (aucune en retard) ; trésorerie ${ctx.sections.finance.data.treasury.position.observedCents / 100} € — ${SIM}.`, 'Contrainte retenue : budget publicitaire de la mission plafonné à 40 € (prévision 100–150 €/mois, aucune dépense cette nuit).']);

  // Croissance: the envelope is verified for THIS person, then the agents and the missions see the context
  const followUps = createMemoryFollowUpStore(); const scope = createHash('sha256').update(M).digest('hex');
  const nordlaContext = createNordlaContextStore({ secret: SECRET, merchantId: M }); // real time: the envelope is signed with the real clock
  const gate = { authorize: async () => ({ ok: true, access: { merchantId: M, userId: OWNER.userId, role: 'OWNER' } }), handle: async () => false };
  const growth = createHostedGrowth({ gate, merchantId: M, historyScope: scope, app: async (q, r) => { r.writeHead(404); r.end('{}'); }, store: followUps, nordlaContext, brandKey: 'habb', now });
  const g = async (method, url, body) => { const r = res(); await growth(reqOf(method, url, body), r); return { status: r.status, body: parse(r), headers: r.headers }; };
  const relay = await g('POST', '/api/growth/nordla-context', { envelope: cg.envelope });
  const forged = await g('POST', '/api/growth/nordla-context', { envelope: cg.envelope.replace(/.$/, (c) => (c === 'A' ? 'B' : 'A')) });

  // 4. Croissance prepares the strategy: the agents' gateway receives the verified context; money budget fails closed without a declared ceiling
  const closed = createAgentGateway({ provider: { name: 'offline', model: 'none', complete: async () => { throw new Error('never called'); } }, getters: {}, budget: createAgentBudget({ config: budgetConfigFromEnv({}) }) });
  let budgetRefusal = null; try { await closed.run({ agentId: 'strategist', scope, nordla: nordlaContext.contextOf(OWNER.userId) }); } catch (e) { budgetRefusal = e.code; }
  let seen = null;
  const offline = createAgentGateway({ provider: { name: 'offline-script', model: 'SIMULATION', complete: async ({ user }) => { seen = JSON.parse(user); return JSON.stringify({ draft: `[${SIM}] Plan en 3 étapes : 1) mettre en avant la coque iPhone 17 personnalisée (stock ${stock7}) ; 2) visuel produit réel + post Google Business ; 3) campagne Meta plafonnée à 40 € avec lien suivi.`, reason: 'Réponse scriptée hors ligne : aucune IA n’a été appelée.', limits: ['Aucun modèle appelé (démonstration hors ligne).'] }); } }, getters: {} });
  const draft = await offline.run({ agentId: 'strategist', scope, nordla: nordlaContext.contextOf(OWNER.userId) });
  say(4, 'Croissance prépare la stratégie', [`Contexte Nordla relayé et vérifié : ${relay.body.state} ; enveloppe altérée refusée : ${forged.body.error?.code}.`, `Budget des agents sans plafond déclaré : appel refusé (${budgetRefusal}) — aucun appel ne part sans budget.`, `Agent Stratège (fournisseur hors ligne scripté) : sources ${draft.sources.map((s) => `${s.key}=${s.status}`).join(', ')}.`, `Le fournisseur a reçu le contexte Nordla : ${seen.context.nordla.status}${seen.context.nordla.data ? ` (finance ${seen.context.nordla.data.sections.finance.state}, stock ${seen.context.nordla.data.sections.stock.state})` : seen.context.nordla.data_truncated ? ' (tronqué)' : ''}.`, draft.draft]);

  // the mission
  const prep = await g('POST', '/api/growth/missions', { prepare: { productKey: PRODUCT, channels: ['instagram', 'meta_ads', 'google_business'] } });
  const id = prep.body.mission.id;
  await g('POST', `/api/growth/missions/${id}/edit`, { input: { problem: 'Ventes en baisse avant les fêtes ; la coque personnalisée est peu visible en ligne.', audience: 'Parents et adolescents de Namur et environs, acheteurs de cadeaux de fin d’année', arguments: ['Une coque Apple personnalisable avec vos images', 'Mise en page créée directement à l’écran', 'Retrait possible en boutique à Namur'], budgetEur: 40, period: { from: '2026-12-01', to: '2026-12-20' }, tasks: ['Créer le visuel 4:5 et 9:16 à partir de la photo réelle', 'Publier le post Google Business', 'Lancer la campagne Meta plafonnée'] } });
  const submitted = await g('POST', `/api/growth/missions/${id}/submit`, {});

  // 5. Nordla generates the briefs (before validation, for review)
  const briefs = (await g('GET', `/api/growth/missions/${id}/briefs`)).body.briefs;
  say(5, 'Nordla génère les briefs', [`Mission ${id} : ${submitted.body.mission.statusLabel}.`, `Éléments manquants signalés : ${briefs.missing.join(', ')}.`, 'Brief complet : voir brief-mission.md (prompt ChatGPT, vidéo, Meta, Google Business, recherche).']);

  // 7. The founder validates THE version shown (before anything leaves Nordla)
  const validated = (await g('POST', `/api/growth/missions/${id}/decide`, { decision: 'approve', version: submitted.body.mission.version })).body.mission;
  const ext = (await g('POST', `/api/growth/missions/${id}/start-external`, {})).body.mission;
  writeFileSync(join(out, 'brief-mission.md'), ext.externalBriefs.markdown);
  say(7, 'Le fondateur valide', [`Validation de la version ${validated.version.slice(0, 12)} par le propriétaire : ${validated.statusLabel}.`, `Exécution externe ouverte pour cette version uniquement : ${ext.statusLabel}.`]);

  // 6. External tools (simulated import of the creation the founder would make with ChatGPT)
  const created = (await g('POST', `/api/growth/missions/${id}/creation`, { creation: { kind: 'image', tool: 'ChatGPT', file: 'coque-ip17-instagram-4x5.png', note: `${SIM} : fichier à produire à partir de la photo réelle`, approvedByOwner: true } })).body.mission;
  say(6, 'Visuels et vidéos réalisés avec des outils externes', [`Création importée : ${created.creations[0].file} (${created.creations[0].tool}) — ${SIM}.`]);

  // 8. Publication after authorisation (simulated: nothing is published)
  const done = (await g('POST', `/api/growth/missions/${id}/done`, { publishedOn: ['instagram', 'google_business'] })).body.mission;
  say(8, 'Publication après autorisation', [`${done.statusLabel} — ${SIM} : rien n’a été publié par Nordla ; le fondateur publie lui-même sur les plateformes.`]);

  // 9. Results recorded (fictitious), observed vs attributed kept apart
  await g('POST', `/api/growth/missions/${id}/result`, { result: { source: 'manual', period: { from: '2026-12-01', to: '2026-12-10' }, spendEur: 22.5, visits: 310, observed: { orders: 6, revenueEur: 150, newCustomers: 4 }, note: SIM } });
  const measured = (await g('POST', `/api/growth/missions/${id}/result`, { result: { source: 'shopify', period: { from: '2026-12-01', to: '2026-12-10' }, attributed: { trace: 'utm', traceValue: `nordla-${id}`, orders: 3, revenueEur: 75 }, margin: { knownCostEur: null }, note: SIM } })).body.mission;
  const k = measured.conclusions;
  say(9, 'Nordla enregistre les résultats', [`Observé : ${k.observed.orders} commandes, ${k.observed.revenueEur} € (${SIM}).`, `Attribué : ${k.attribution.state}${k.attribution.revenueEur != null ? `, ${k.attribution.revenueEur} € via ${k.attribution.traces.join(', ')}` : ''}.`, `Réellement supplémentaire : ${k.increment.state} — ${k.increment.reason ?? ''}`, `Marge : ${k.marginOnAttributedEur ?? 'non calculée'} — ${k.marginNote ?? ''}`]);

  // 10. Croissance analyses and prepares the next actions
  const closedM = (await g('POST', `/api/growth/missions/${id}/close`, { nextDecisions: ['Renseigner le coût d’achat des coques pour calculer la marge', 'Prévoir une période témoin pour mesurer l’effet réellement supplémentaire', 'Refaire la mission sur la coque iPhone 15 si le visuel 4:5 convertit mieux'], improve: true })).body.mission;
  say(10, 'Croissance analyse et prépare la suite', [`Mission ${closedM.statusLabel} ; prochaines décisions :`, ...closedM.nextDecisions.map((d) => `- ${d}`)]);

  const md = ['# NORDLA NOW — démonstration hors ligne de la première mission commerciale HABB', '', `Exécutée le ${new Date().toISOString()} ; aucun réseau, aucun appel IA, aucune publication, aucune dépense.`, `Produit réel : ${facts.title} — ${facts.variants.map((v) => `${v.priceEur} €, stock ${v.stock}`).join(' ; ')} (instantané Shopify du ${facts.snapshotReadAt}).`, '', ...log.sort((a, b) => a.step - b.step).flatMap((s) => [`## ${s.step}. ${s.title}`, ...s.lines.map((l) => (l.startsWith('- ') ? l : `- ${l}`)), '']), '## Historique de la mission', ...closedM.history.map((h) => `- ${h.at} · ${h.event} → ${h.status}`)].join('\n');
  writeFileSync(join(out, 'demo-mission-habb.md'), md);
  writeFileSync(join(out, 'mission.json'), JSON.stringify(closedM, null, 2));
  console.log(`demo written to ${out} (mission ${id}, final status ${closedM.status})`);
}
main().catch((e) => { console.error('demo failed:', e?.code ?? e?.message ?? e); process.exit(1); });
