#!/usr/bin/env node
// MAQUETTE locale « Missions » (Croissance) pour validation visuelle du fondateur - pas une fonctionnalité.
// node docs/maquettes/growth-missions/serve.mjs [port]  ->  http://127.0.0.1:4419/growth/#/missions
// Écoute sur la boucle locale uniquement. Sert la page Croissance réelle (mêmes fichiers, même rail Core, même barre horizontale)
// sous /growth/ pour être « dans Nordla », plus le script de maquette. Aucune source, aucune base, aucun appel externe :
// toutes les routes /growth/api/* répondent par l'application Croissance sans source (rien n'est lu ni écrit).
import http from 'node:http';
import { readFile } from 'node:fs/promises';
import { createGrowthApp } from '../../../src/growth/server/app.js';
import { readNordlaShared } from '../../../src/shared/nordla-static.js';

const HERE = new URL('./', import.meta.url);
const port = Number(process.argv[2] || 4419);
const growth = createGrowthApp({});
const HEADERS = {
  'Content-Security-Policy': "default-src 'self'; img-src 'self' data:; style-src 'self'; script-src 'self'; font-src 'self'; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'",
  'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'no-referrer', 'Cache-Control': 'no-store',
};
const send = (res, status, type, body) => { res.writeHead(status, { 'Content-Type': type, ...HEADERS }); res.end(body); };

http.createServer(async (req, res) => {
  try {
    const url = new URL(req.url, 'http://localhost');
    if (req.method !== 'GET' && req.method !== 'HEAD') return send(res, 405, 'application/json', '{"error":{"code":"METHOD_NOT_ALLOWED"}}');
    if (url.pathname === '/' || url.pathname === '/growth') { res.writeHead(302, { Location: '/growth/#/missions' }); return res.end(); }
    if (url.pathname === '/growth/' || url.pathname === '/growth/index.html') return send(res, 200, 'text/html; charset=utf-8', await readFile(new URL('index.html', HERE)));
    if (url.pathname === '/growth/maquette-missions.js') return send(res, 200, 'text/javascript; charset=utf-8', await readFile(new URL('maquette-missions.js', HERE)));
    if (url.pathname.startsWith('/growth/')) { req.url = url.pathname.slice('/growth'.length) + url.search; return growth(req, res); }
    const shared = await readNordlaShared(url.pathname);
    if (shared) return send(res, 200, shared.type, shared.body);
    return send(res, 404, 'application/json', '{"error":{"code":"NOT_FOUND"}}');
  } catch {
    return send(res, 500, 'application/json', '{"error":{"code":"INTERNAL"}}');
  }
}).listen(port, '127.0.0.1', () => console.log(`Maquette Missions : http://127.0.0.1:${port}/growth/#/missions`));
