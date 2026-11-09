#!/usr/bin/env node
// Nordla Créateur — LIVE_LOCAL launcher (npm run creator:live). REAL providers, for the HABB administrator, on THIS computer only.
//   first time:   npm run creator:live -- --accept-policy      (you read and accept the standing media/spend policy ONCE; nothing else happens)
//   every time:   npm run creator:live                          then open the link printed in the terminal (it carries a one-time key; keep it private)
// Nothing is contacted when the page is opened. A paid call only happens after you authorise a phase on the screen, and the 0,60 EUR ceiling covers the WHOLE attempt.
// Binds 127.0.0.1 only. The Alibaba and Shopify keys are read here, server side, and are never printed, logged or sent to the browser.
import http from 'node:http';
import { readFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { homedir } from 'node:os';
import { createCreatorApp } from '../src/creative-autonomy/creator/app.js';
import { createLiveGuard } from '../src/creative-autonomy/creator/live-guard.js';
import { createLiveWorld, buildStandingPolicy, readAcceptedPolicy, writeAcceptedPolicy, LIVE_CAPS } from '../src/creative-autonomy/creator/live-world.js';
import { createLiveShopify, loadShopifyEnv } from '../src/creative-autonomy/creator/live-shopify.js';

const argv = process.argv.slice(2);
const arg = (name, dflt) => { const i = argv.indexOf(name); return i >= 0 && argv[i + 1] && !argv[i + 1].startsWith('--') ? argv[i + 1] : dflt; };
const port = Number(arg('--port', process.env.CREATOR_LIVE_PORT || 4430));
const dataDir = arg('--data', join(homedir(), 'nordla-private', 'creator-live'));
const alibabaFile = arg('--env-alibaba', join(homedir(), 'nordla-private', 'alibaba.env'));
const shopifyFile = arg('--env-shopify', 'C:/Users/etaba/Desktop/retail-ai-core/.env');
const monthlyMax = Number(arg('--monthly-max', 5));
const MERCHANT = '00000000-0000-4000-8000-0000000000ab'; // the single local HABB tenant of this machine
const ADMIN = '00000000-0000-4000-8000-0000000000a1';
const policyFile = join(dataDir, 'policy-accepted.json');
const replayRun = arg('--replay-from', null); // a paid run (its id) judged again with the current rules, NO network, NO spend
const say = (s) => console.log(s);

if (argv.includes('--accept-policy')) {
  const at = new Date().toISOString();
  const policy = buildStandingPolicy({ merchantId: MERCHANT, at, monthlyMaxEur: monthlyMax });
  say('POLITIQUE PERMANENTE — à lire une seule fois');
  say(` • Photos produit HABB : celles du catalogue Shopify (vérifiées variante par variante) et celles que vous importez vous-même. Vous attestez détenir les droits sur ces photos et qu'elles ne montrent aucune personne.`);
  say(` • Traitement : Alibaba Cloud Model Studio, Francfort (texte et contrôle visuel : périmètre EU ; génération d'image : périmètre mondial, transfert hors UE possible).`);
  say(` • Conservation : jusqu'à 30 jours chez le fournisseur ; aucune garantie « zéro rétention ».`);
  say(` • Dépenses : ${String(LIVE_CAPS.attempt_eur).replace('.', ',')} € maximum par tentative (concept + image + contrôles), ${String(monthlyMax).replace('.', ',')} € par mois. Chaque phase payante est affichée et autorisée à l'écran avant d'être lancée.`);
  say(` • Rien n'est jamais publié automatiquement.`);
  writeAcceptedPolicy(policyFile, policy);
  say(`\nPolitique enregistrée (${policyFile}). Relancez sans --accept-policy pour démarrer Nordla Créateur.`);
  process.exit(0);
}

const policy = readAcceptedPolicy(policyFile);
if (!policy) { say('Aucune politique acceptée. Lancez une première fois :  npm run creator:live -- --accept-policy'); process.exit(2); }
if (!existsSync(alibabaFile)) { say(`Fichier de clés Alibaba introuvable (${alibabaFile}).`); process.exit(2); }
const parse = (text, re) => Object.fromEntries(String(text).split(/\r?\n/).map((l) => /^\s*([A-Z0-9_]+)\s*=\s*(.*?)\s*$/.exec(l)).filter((m) => m && re.test(m[1])).map((m) => [m[1], m[2].replace(/^(['"])(.*)\1$/, '$2')]));
const alibabaEnv = parse(readFileSync(alibabaFile, 'utf8'), /^(ALIBABA_|NORDLA_ALIBABA)/);
let shopifyEnv; try { shopifyEnv = loadShopifyEnv(readFileSync(shopifyFile, 'utf8')); } catch (e) { say(`Accès Shopify impossible (${String(e.message).slice(0, 80)}).`); process.exit(2); }

const shopify = createLiveShopify({ env: shopifyEnv, merchantId: MERCHANT });
const adRoute = arg('--route', null) === 'ad'; // EXPLICIT and reversible: the advertisement route (AD_V1) is used only when asked; the default route is unchanged
const world = await createLiveWorld({ merchantId: MERCHANT, adminId: ADMIN, dataDir, policy, shopify, env: { ...process.env, ...alibabaEnv }, adRoute, ...(replayRun ? { replay: { runDir: join(dataDir, 'runs', replayRun) } } : {}) });
const inner = createCreatorApp({ integration: world.integration, catalog: world.catalog, mode: 'LIVE_LOCAL', live: world.live, actor: { id: ADMIN, role: 'OWNER' }, tenantName: 'HABB (mode réel local)',
  revisions: world.revisions, persistDir: join(dataDir, 'history') });
const { handler, startKey } = createLiveGuard({ inner, port });
const server = http.createServer(handler);
server.keepAliveTimeout = 65_000;
server.listen(port, '127.0.0.1', () => {
  say(replayRun ? `Nordla Créateur — REJEU GRATUIT de ${replayRun} : AUCUN réseau, AUCUNE dépense (les réponses et les décors déjà payés sont rejoués dans la chaîne complète)` : 'Nordla Créateur — MODE RÉEL LOCAL (dépenses réelles, plafond 0,60 € par tentative, jamais de publication automatique)');
  say(`Ouvrez ce lien dans votre navigateur (il est valable pour cette session uniquement, ne le partagez pas) :`);
  say(`  http://127.0.0.1:${port}/?k=${startKey}`);
});
