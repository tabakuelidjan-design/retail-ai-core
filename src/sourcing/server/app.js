// HTTP app for China Sourcing field mode. The decision logic lives in src/sourcing/core and runs IN THE BROWSER too (offline): this server only adds what a phone cannot do
// alone - cases kept on disk, the Safety Gate cache, PDF text, optional ECB rates and an optional AI provider. Every /api route needs the token.
import { procurementUserFor } from '../../procurement/server/hosted.js';
import { redirectTarget } from './canonical.js';
import { readNordlaShared } from '../../shared/nordla-static.js';
/** Shared static files the Core page loads (src/shared, standard graphique D45). Exact names; /nordla-assets/* is checked by readNordlaShared's own pattern. */
const CORE_SHARED_FILES = new Set(['/nordla-ds.css', '/nordla-tokens.css', '/nordla-charts.css', '/nordla-charts.js']);
import { WRITER_ROLES, READ_ONLY_POSTS as READ_ONLY_POSTS_LIST } from '../../identity/permissions.js';
import { randomUUID } from 'node:crypto';
import { readFile, readdir } from 'node:fs/promises';
import { timingSafeEqual } from 'node:crypto';
import { join, extname } from 'node:path';
import { matchSafetyGate } from '../core/safety.js';
import { compactAlert } from '../adapters/safety-gate.js';
import { pdfToText } from '../adapters/pdf.js';
import { fxFor } from '../adapters/fx.js';
import { callProvider, DATA_CLASS, ProviderPolicyError } from '../adapters/ai-provider.js';
import { StoreError } from '../store/file-store.js';
import { createVoiceAssets } from './voice-assets.js';

const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.svg': 'image/svg+xml', '.webmanifest': 'application/manifest+json', '.png': 'image/png', '.webp': 'image/webp', '.json': 'application/json' };
const MAX_BODY = 16 * 1024 * 1024;
const STATIC = { '/': 'index.html', '/sourcing': 'index.html','/index.html': 'index.html', '/app.js': 'app.js', '/app.css': 'app.css', '/field.css': 'field.css', '/salon.css': 'salon.css', '/nx.css': 'nx.css', '/nordla-home.css': 'nordla-home.css', '/sw.js': 'sw.js', '/manifest.webmanifest': 'manifest.webmanifest', '/icon.svg': 'icon.svg', '/storage.js': 'storage.js', '/icon-192.png': 'icon-192.png', '/icon-512.png': 'icon-512.png', '/icon-maskable-512.png': 'icon-maskable-512.png', '/apple-touch-icon.png': 'apple-touch-icon.png' };
const UI_ASSET = /^\/assets\/[a-z0-9-]+\.(?:svg|webp|png)$/;
const UI_MODULE = /^\/(?:screens\/)?[a-z0-9-]+\.js$/; // the UI is split into small modules (screens/*.js, dom.js, state.js...): only .js files directly under the UI folder
const CORE_FILE = /^\/core\/((?:(?:rulebook|extract|field)\/)?[a-z0-9-]+\.js)$/;

const sameToken = (a, b) => { const x = Buffer.from(String(a ?? '')); const y = Buffer.from(String(b)); return x.length === y.length && timingSafeEqual(x, y); };
// HSTS for this host only (no includeSubDomains / preload: other nordla.app names are not committed); browsers ignore it over plain HTTP (local mode)
const SEC = { 'strict-transport-security': 'max-age=31536000', 'x-content-type-options': 'nosniff', 'referrer-policy': 'no-referrer', 'x-frame-options': 'DENY', 'cross-origin-opener-policy': 'same-origin', 'cross-origin-embedder-policy': 'require-corp', 'cross-origin-resource-policy': 'same-origin', 'content-security-policy': "default-src 'self'; img-src 'self' data: blob:; media-src 'self' blob:; style-src 'self' 'unsafe-inline'; script-src 'self'; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'" };
// The Moonshine runtime (embind) builds its bindings with new Function() and compiles WebAssembly: that needs 'unsafe-eval' + 'wasm-unsafe-eval'. It is granted ONLY to the voice worker script and the /voice/ runtime files (a worker's policy comes
// from its own response), never to the page: the page keeps script-src 'self'.
const VOICE_SEC = { ...SEC, 'content-security-policy': "default-src 'self'; script-src 'self' 'unsafe-eval' 'wasm-unsafe-eval'; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'" };
const UNAVAILABLE_MODULES = Object.freeze({ '/videos': 'Marketing', '/creator': 'Création' }); // reached only when the module's own host is not built (its flag is off)
const unavailablePage = (name) => `<!doctype html><html lang="fr"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${name} — Nordla</title><link rel="stylesheet" href="/nordla-tokens.css"><link rel="stylesheet" href="/nordla-ds.css"></head><body><main><h1>${name}</h1><p>Module pas encore disponible.</p><p>Rien n’est perdu et rien n’a été envoyé : ce module n’est pas encore activé sur votre espace.</p><p><a href="/">Retour à l’accueil Nordla</a></p></main></body></html>`;
const json = (res, status, body, extra = {}) => { res.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', ...SEC, ...extra }); res.end(JSON.stringify(body)); };
async function readBody(req) {
  const chunks = []; let n = 0;
  for await (const c of req) { n += c.length; if (n > MAX_BODY) throw Object.assign(new Error('body too large'), { status: 413 }); chunks.push(c); }
  const raw = Buffer.concat(chunks).toString('utf8'); if (!raw) return {};
  try { return JSON.parse(raw); } catch { throw Object.assign(new Error('invalid JSON'), { status: 400 }); }
}

/** Behind the local tunnel every request comes from 127.0.0.1: the proxy's own header (trusted ONLY from a loopback peer) tells the real client apart, so one attacker cannot lock the owner out. */
const clientIp = (req) => { const peer = req.socket.remoteAddress ?? 'unknown'; const loop = ['127.0.0.1', '::1', '::ffff:127.0.0.1'].includes(peer); const fwd = loop ? String(req.headers['cf-connecting-ip'] ?? '').trim() : ''; return /^[0-9a-f.:]{3,45}$/i.test(fwd) ? fwd : peer; };
const LOOPBACK_HOSTS = ['127.0.0.1', 'localhost', '[::1]'];
const FAIL_LIMIT = 8; const FAIL_WINDOW_MS = 60_000;

/** OK: an off-server copy succeeded within `maxAgeH` and the latest attempt did not fail twice in a row; PENDING: first run not due yet. Anything else is an alert. */
export function backupHealth(st, nowMs, { maxAgeH = 26, firstRunGraceMin = 30 } = {}) {
  if (!st) return { ok: false, status: 'UNKNOWN' };
  if (!st.configured) return { ok: false, status: 'NOT_CONFIGURED' };
  const ageH = (t) => (t == null ? null : Math.round(((nowMs - t) / 3_600_000) * 10) / 10);
  const base = { last_success_age_h: ageH(st.last_success_at), last_failure_age_h: ageH(st.last_failure_at), consecutive_failures: st.consecutive_failures, error_code: st.last_error_code };
  if (st.consecutive_failures >= 2) return { ok: false, status: 'FAILING', ...base };
  if (st.last_success_at != null && nowMs - st.last_success_at <= maxAgeH * 3_600_000) return { ok: true, status: 'OK', ...base };
  if (st.last_success_at == null && st.consecutive_failures === 0 && nowMs - st.started_at <= firstRunGraceMin * 60_000) return { ok: true, status: 'PENDING_FIRST_RUN', ...base };
  return { ok: false, status: st.last_success_at == null ? 'NO_OFFSITE_COPY_YET' : 'STALE', ...base };
}

/** Who may change data in China Sourcing / Core (hosted). Matches the grid of Paramètres > Équipe et accès (tested). */
export const SOURCING_WRITERS = new Set(WRITER_ROLES); // src/identity/permissions.js is the source of these rules
/** POST routes that only compute or read (no stored change): open to every member. */
export const READ_ONLY_POSTS = new Set(READ_ONLY_POSTS_LIST);
export function createSourcingApp({ market = null, financeGateway = null, redirect = null, release = { sha: 'unknown', branch: 'unknown', source: 'none' },accessJournal = null, backupStatus = null, token, gate = null, core = null, procurement = null, creator = null, gbp = null, videos = null, ecommerce = null, connections = null, general = null, security = null, team = null, notifications = null, preferences = null, store, photos = null, audio = null, workspace = null, merchantProfile = null, safety = null, ecb = null, ai = null, uiDir, coreDir, voiceDir = null, allowedHosts = null, now = () => new Date() }) {
  if (!gate && (!token || String(token).length < 24)) throw new Error('a token of at least 24 characters is required'); // hosted: the session gate (Core identity) replaces the token
  // Host header allow-list (blocks DNS-rebinding on the loopback server). A tunnel's public host name must be added by the owner (SOURCING_ALLOWED_HOSTS).
  // `allowedHosts` may be a live array: the phone launcher adds the tunnel host name once it is known
  const hostOk = (req) => { const hosts = (allowedHosts ?? []).map((h) => String(h).toLowerCase()); const h = String(req.headers.host ?? '').toLowerCase().replace(/:\d+$/, ''); return hosts.length ? hosts.includes(h) || LOOPBACK_HOSTS.includes(h) : true; };
  // failed token attempts per client address: too many in a minute -> 429 (guessing is slow; a valid token never counts)
  const fails = new Map();
  const blocked = (ip) => { const f = (fails.get(ip) ?? []).filter((t) => now().getTime() - t < FAIL_WINDOW_MS); fails.set(ip, f); return f.length >= FAIL_LIMIT; };
  const failed = (ip) => { const f = fails.get(ip) ?? []; f.push(now().getTime()); fails.set(ip, f); };
  const voice = voiceDir ? createVoiceAssets({ dir: voiceDir, headers: VOICE_SEC }) : null; // the benchmarked Moonshine runtime + model, hash-checked, nothing else
  let shellCache = null;
  async function shellManifest() {
    if (shellCache) return shellCache;
    const walk = async (dir, prefix) => { const out = []; for (const e of await readdir(dir, { withFileTypes: true })) { if (e.isDirectory()) out.push(...await walk(join(dir, e.name), `${prefix}${e.name}/`)); else if (/\.js$/.test(e.name)) out.push(`${prefix}${e.name}`); } return out; };
    return (shellCache = { version: 1, files: [...new Set([...Object.keys(STATIC).filter((k) => k !== '/index.html'), ...(await walk(uiDir, '/')), ...(await walk(coreDir, '/core/'))])].sort() });
  }
  async function serveStatic(res, file, dir, { embedded = false } = {}) {
    const pageHeaders = embedded && file === 'index.html'
      ? { ...SEC, 'x-frame-options': 'SAMEORIGIN', 'content-security-policy': SEC['content-security-policy'].replace("frame-ancestors 'none'", "frame-ancestors 'self'") }
      : SEC;
    try { const data = await readFile(join(dir, file)); res.writeHead(200, { 'content-type': MIME[extname(file)] ?? 'application/octet-stream', 'cache-control': 'no-cache', ...(file === 'voice-engine-worker.js' ? VOICE_SEC : pageHeaders) }); res.end(data); }
    catch { json(res, 404, { error: 'NOT_FOUND' }); }
  }
  async function api(req, res, url) {
    const ip = clientIp(req);
    if (blocked(ip)) return json(res, 429, { error: 'TOO_MANY_ATTEMPTS' }, { 'retry-after': '60' });
    let actor = { role: 'OWNER', label: 'local-owner' }; // local PC server: the token holder is the owner of that PC (journaled as LOCAL_TOKEN)
    if (gate) { const a = await gate.authorize(req); if (!a.ok) return json(res, a.status, a.body); actor = { userId: a.access.userId, role: a.access.role, sessionId: a.access.sessionId }; } // hosted: a Nordla session (and CSRF for a change); who acts comes from the session only
    else if (!sameToken(req.headers['x-sourcing-token'], token)) { failed(ip); return json(res, 401, { error: 'UNAUTHORIZED' }); }
    req.auditActor = actor; // for the access journal: the role and user id of this request, when a session was checked
    const p = url.pathname; const m = req.method;
    // Phase 2: the access journal, read by the owner only (refusals explained by requestId). Read-only; never shows secrets.
    if (p === '/api/core/refusals' && m === 'GET') {
      if (actor?.role !== 'OWNER') return json(res, 403, { error: 'FORBIDDEN_ROLE', message: 'Réservé au propriétaire.' });
      const rid = url.searchParams.get('requestId'); const requestId = rid && /^[A-Za-z0-9-]{1,64}$/.test(rid) ? rid : null;
      return json(res, 200, { entries: accessJournal ? accessJournal.read({ requestId, limit: url.searchParams.get('limit') ?? 50 }) : [] });
    }
    // ROLES (hosted): a change needs OWNER or ADMIN, decided here from the SESSION's role, not by what the page shows. Reads stay open to every member; Stock / Achats keeps its own role table.
    if (gate && !['GET', 'HEAD'].includes(m) && !p.startsWith('/api/procurement/') && !SOURCING_WRITERS.has(actor.role) && !READ_ONLY_POSTS.has(p)) return json(res, 403, { error: 'FORBIDDEN_ROLE', message: 'Votre rôle permet de consulter, pas de modifier.' });
    if (core && p.startsWith('/api/core/')) return core.handle(req, res, url, actor); // Nordla Core: Subject -> Levers -> Decision -> human -> follow-up, Parle à Nordla (src/core-pilot)
    if (procurement && p.startsWith('/api/procurement/')) { const user = procurementUserFor(actor); return user ? procurement.handleApi(req, res, url, user) : json(res, 403, { error: 'FORBIDDEN', message: 'your role has no access to Stock / Achats' }); } // Stock / Achats: same sign-in, same volume (src/procurement/server/hosted.js)
    if (p === '/api/health' && m === 'GET') return json(res, 200, { ok: true, time: now().toISOString(), safetyGate: safety ? (await safety.get()).source : { mode: 'OFFLINE_VERIFICATION_REQUIRED', coverage: 'no Safety Gate adapter configured' } });
    if (p === '/api/cases' && m === 'GET') return json(res, 200, { cases: await store.list() });
    // ---- supplier audio (module OFF by default: `audio` is null unless NORDLA_SUPPLIER_AUDIO=1; then the routes live in server/supplier-audio.js)
    if (audio?.enabled && await audio.handle(req, res, url, actor, { json, secHeaders: SEC })) return;
    // ---- photos of a case (durable server copy; the phone keeps its own). No delete route: a photo is never removed through the API.
    const ph = /^\/api\/cases\/([A-Za-z0-9_-]{1,80})\/photos(?:\/([^/]{1,200}))?$/.exec(p);
    if (ph) {
      if (!photos) return json(res, 503, { error: 'NO_PHOTO_STORE' });
      const caseId = ph[1]; let key = null; if (ph[2]) { try { key = decodeURIComponent(ph[2]); } catch { return json(res, 400, { error: 'PHOTO_KEY_INVALID' }); } }
      try {
        if (!key && m === 'GET') return json(res, 200, { caseId, photos: await photos.list(caseId) });
        if (key && m === 'GET') { const got = await photos.get(caseId, key); return got ? json(res, 200, got) : json(res, 404, { error: 'NOT_FOUND' }); }
        if (key && m === 'PUT') {
          if (!(await store.get(caseId))) return json(res, 409, { error: 'CASE_NOT_ON_SERVER', note: 'send the case first: a photo is stored only under a case the server holds' });
          const body = await readBody(req); return json(res, 200, await photos.put(caseId, key, body.dataUrl));
        }
      } catch (e) {
        if (e instanceof StoreError) return json(res, e.code === 'PHOTO_CONFLICT' ? 409 : e.code === 'PHOTO_TOO_BIG' ? 413 : e.code === 'PHOTO_CORRUPT' ? 500 : 400, { error: e.code, ...(e.server ? { server: e.server, sent: e.sent } : {}) });
        throw e;
      }
      return json(res, 405, { error: 'METHOD_NOT_ALLOWED' });
    }
    const c = /^\/api\/cases\/([A-Za-z0-9_-]{1,80})$/.exec(p);
    if (c && m === 'GET') { const s = await store.get(c[1]); return s ? json(res, 200, s) : json(res, 404, { error: 'NOT_FOUND' }); }
    if (c && m === 'PUT') { const body = await readBody(req); if (body.id !== c[1]) return json(res, 400, { error: 'ID_MISMATCH' }); try { return json(res, 200, await store.save(body)); } catch (e) { if (e instanceof StoreError && e.code === 'CONFLICT') return json(res, 409, { error: 'CONFLICT', server: e.server }); throw e; } }
    if (c && m === 'DELETE') return json(res, 200, { removed: await store.remove(c[1]) });
    // ---- Field V1: the workspace (saved comparisons, recommendation history, ask progress) and the merchant profile (DATA the fit engine reads). A stale save is MERGED, never refused or overwritten.
    if (p === '/api/field/workspace' && m === 'GET') return workspace ? json(res, 200, await workspace.get()) : json(res, 503, { error: 'NO_WORKSPACE_STORE' });
    if (p === '/api/field/workspace' && m === 'PUT') { if (!workspace) return json(res, 503, { error: 'NO_WORKSPACE_STORE' }); const body = await readBody(req); if (!body || body.schema !== 1 || typeof body.comparisons !== 'object' || typeof body.snapshots !== 'object') return json(res, 400, { error: 'WORKSPACE_INVALID' }); return json(res, 200, await workspace.save(body)); }
    if (p === '/api/field/merchant-profile' && m === 'GET') return merchantProfile ? json(res, 200, merchantProfile) : json(res, 404, { error: 'NO_MERCHANT_PROFILE' });
    if (p === '/api/safety/check' && m === 'POST') {
      const { identity } = await readBody(req); if (!identity) return json(res, 400, { error: 'IDENTITY_REQUIRED' });
      const { alerts, source } = safety ? await safety.get() : { alerts: null, source: { mode: 'OFFLINE_VERIFICATION_REQUIRED', fetchedAt: null } };
      return json(res, 200, matchSafetyGate({ identity, alerts, source }));
    }
    if (p === '/api/safety/alerts' && m === 'GET') { // the cache, compacted, so the phone can keep it and match offline (shown there as CACHED)
      const { alerts, source } = safety ? await safety.get() : { alerts: null, source: { mode: 'OFFLINE_VERIFICATION_REQUIRED', fetchedAt: null } };
      return json(res, 200, { source, alerts: alerts ? alerts.map(compactAlert) : null });
    }
    // N0 consolidation: market radar routes restored from the Creator lineage (lost in a kept-consolidated conflict)
    // ---- Market radar: prices of comparable products in Belgium / Europe (text query to a search service the SERVER holds credentials for; no photo, no credential ever in a response). A search is a paid call: in hosted mode the writer-role rule above applies to it.
    if (p === '/api/market/status' && m === 'GET') return json(res, 200, market ? market.status() : { enabled: false, provider: null, note: 'market search not configured on this server' });
    if (p === '/api/market/search' && m === 'POST') {
      if (!market) return json(res, 503, { error: 'NOT_CONFIGURED', message: "La recherche de prix n'est pas configurée sur ce serveur : rien n'a été cherché ni envoyé." });
      try { return json(res, 200, await market.search(await readBody(req))); }
      catch (e) { if (e && e.code && e.status && e.name !== 'SyntaxError' && e.constructor?.name === 'RadarError') return json(res, e.status, { error: e.code, message: e.message, ...(e.retryAfterSec ? { retryAfterSec: e.retryAfterSec } : {}) }, e.retryAfterSec ? { 'retry-after': String(e.retryAfterSec) } : {}); throw e; }
    }
    if (p === '/api/market/refine' && m === 'POST') { // the owner's one-tap answer applied to listings ALREADY obtained: a pure local re-analysis, no provider call, no credential, no cost
      if (!market?.refine) return json(res, 503, { error: 'NOT_CONFIGURED', message: "L'affinage des résultats n'est pas disponible sur ce serveur." });
      try { return json(res, 200, await market.refine(await readBody(req))); }
      catch (e) { if (e && e.code && e.status && e.constructor?.name === 'RadarError') return json(res, e.status, { error: e.code, message: e.message }); throw e; }
    }
    if (p === '/api/market/identify' && m === 'POST') { // a PHOTO leaves this server only here, only for the OWNER, only with a consent bound to this image (checked in the service); the image is never stored or logged
      if (!market?.identify) return json(res, 503, { error: 'PHOTO_NOT_ENABLED', message: "La reconnaissance par photo n'est pas activée sur ce serveur : aucune photo n'a été envoyée." });
      try { return json(res, 200, await market.identify(await readBody(req), actor)); }
      catch (e) { if (e && e.code && e.status && e.constructor?.name === 'RadarError') return json(res, e.status, { error: e.code, message: e.message, ...(e.retryAfterSec ? { retryAfterSec: e.retryAfterSec } : {}), ...(e.code === 'CONSENT_REQUIRED' ? { provider: e.provider, region: e.region, sha256: e.sha256, bytes: e.bytes } : {}) }, e.retryAfterSec ? { 'retry-after': String(e.retryAfterSec) } : {}); throw e; }
    }
    if (p === '/api/ai/status' && m === 'GET') return json(res, 200, { enabled: ai?.enabled === true, provider: ai?.enabled ? ai.name : null, region: ai?.enabled ? ai.region : null });
    if (p === '/api/safety/refresh' && m === 'POST') return safety ? json(res, 200, await safety.refresh({ maxReports: 26 })) : json(res, 503, { error: 'NO_SAFETY_ADAPTER' });
    if (p === '/api/documents/extract' && m === 'POST') {
      const b = await readBody(req); const buf = Buffer.from(String(b.dataBase64 ?? ''), 'base64'); const name = String(b.fileName ?? ''); const mime = String(b.mime ?? '');
      if (!buf.length) return json(res, 400, { error: 'EMPTY_FILE' });
      if (mime === 'application/pdf' || /\.pdf$/i.test(name)) { try { const r = await pdfToText(buf); return json(res, 200, { ...r, textSource: r.textChars >= 120 ? 'NATIVE' : null, note: r.textChars < 120 ? 'almost no text layer: this looks like a scan. a scanned PDF cannot be read here: photograph the page and use the photo path, or type what the paper says.' : null }); } catch { return json(res, 422, { error: 'PDF_UNREADABLE' }); } }
      if (mime.startsWith('text/') || /\.(txt|csv)$/i.test(name)) return json(res, 200, { text: buf.toString('utf8'), pages: null, pageCount: null, note: null });
      if (mime.startsWith('image/')) {
        if (!ai?.enabled) return json(res, 200, { text: null, textSource: null, note: 'image documents need an AI reader (none configured): the photo stays as evidence; type what the paper says (Docs > Type from the paper)' });
        if (actor.role !== 'OWNER') return json(res, 403, { error: 'OWNER_ONLY', message: 'only the owner can send a document to an external AI' });
        // a supplier document is CONFIDENTIAL: it leaves this server only with the owner's explicit consent for THIS image
        if (b.consent !== true) return json(res, 428, { error: 'CONSENT_REQUIRED', provider: ai.name, region: ai.region, note: `this image would be sent to ${ai.name} (${ai.region}) to be read` });
        try {
          const r = await callProvider(ai, 'readDocument', { imageBase64: b.dataBase64, imageMime: mime, task: 'read document text' }, { dataClass: DATA_CLASS.CONFIDENTIAL }); const text = String(r.text ?? '');
          return json(res, 200, { text, textSource: 'OCR', provider: ai.name, status: r.status, note: r.status === 'OK' && text.replace(/\s/g, '').length >= 40 ? 'UNVERIFIED machine reading: check every field against the paper before confirming' : 'the image could not be read: type what the paper says' });
        } catch (e) { if (e instanceof ProviderPolicyError) return json(res, 403, { error: e.code }); throw e; }
      }
      return json(res, 200, { text: null, pages: null, note: 'unsupported file type' });
    }
    if (p === '/api/ai/describe' && m === 'POST') {
      if (!ai?.enabled) return json(res, 200, { status: 'DISABLED', suggestions: [], note: 'No AI provider configured: type a description, or choose the category yourself.' });
      if (actor.role !== 'OWNER') return json(res, 403, { error: 'OWNER_ONLY', message: 'only the owner can send a photo to an external AI' });
      const b = await readBody(req);
      if (b.consent !== true) return json(res, 428, { error: 'CONSENT_REQUIRED', provider: ai.name, region: ai.region, note: `this photo would be sent to ${ai.name} (${ai.region}) to be analysed` });
      try { return json(res, 200, await callProvider(ai, 'describe', { imageBase64: b.imageBase64, imageMime: b.imageMime, text: b.text, task: 'recognise product' }, { dataClass: DATA_CLASS.CONFIDENTIAL })); } catch (e) { if (e instanceof ProviderPolicyError) return json(res, 403, { error: e.code }); throw e; }
    }
    if (p === '/api/fx' && m === 'GET') { const cur = url.searchParams.get('currency') ?? 'USD'; if (!ecb) return json(res, 503, { error: 'NO_FX_SOURCE' }); try { const r = await ecb(); const fx = fxFor(cur, r); return fx ? json(res, 200, fx) : json(res, 404, { error: 'CURRENCY_UNKNOWN' }); } catch { return json(res, 503, { error: 'FX_UNAVAILABLE' }); } }
    return json(res, 404, { error: 'NOT_FOUND' });
  }
  const handler = async (req, res) => {
    // Phase 2: every response gets a requestId (header). On an API refusal (401/403) the body carries it too, and the refusal is journaled.
    const requestId = randomUUID(); res.setHeader('x-request-id', requestId);
    const pathOnly = String(req.url ?? '').split('?')[0];
    const endRaw = res.end.bind(res);
    res.end = (chunk, ...rest) => {
      try {
        const status = res.statusCode;
        if (pathOnly.startsWith('/api/') && status >= 400 && typeof chunk === 'string') {
          let parsed = null; try { parsed = JSON.parse(chunk); } catch { parsed = null; }
          if (parsed && typeof parsed === 'object') {
            parsed.requestId = requestId;
            chunk = JSON.stringify(parsed);
            if (accessJournal && (status === 401 || status === 403)) {
              const code = typeof parsed.error === 'string' ? parsed.error : (parsed.error?.code ?? 'UNSPECIFIED');
              accessJournal.record({ requestId, method: req.method, path: pathOnly, status, code, role: req.auditActor?.role ?? null, userId: req.auditActor?.userId ?? null });
            }
          }
        }
      } catch { /* journaling must never break a response */ }
      return endRaw(chunk, ...rest);
    };
    try {
      // liveness first, for ANY Host: the platform's health probe comes with its own host name (Railway: healthcheck.railway.app) and
      // the answer carries no data. Every other route keeps the Host allow-list.
      if (req.method === 'GET' && String(req.url).split('?')[0] === '/healthz') return json(res, 200, { ok: true });
      // Phase 4: which code runs (commit and branch only, no data). Compare with the expected release/* commit.
      if (req.method === 'GET' && String(req.url).split('?')[0] === '/version') return json(res, 200, { service: 'core', ...release }, { 'cache-control': 'no-store' });
      // an older address of the same server: redirected to the canonical origin, never served (see canonical.js)
      const moved = redirect ? redirectTarget({ host: req.headers.host, method: req.method, url: req.url, canonicalOrigin: redirect.canonicalOrigin, legacyHosts: redirect.legacyHosts }) : null;
      if (moved) { res.writeHead(302, { Location: moved, 'cache-control': 'no-store' }); return res.end(); }
      if (!hostOk(req)) return json(res, 421, { error: 'HOST_NOT_ALLOWED' });
      // backup health for an OUTSIDE monitor (no session: a monitor has none). Ages and counts only - no file name, path, key or data.
      if (req.method === 'GET' && String(req.url).split('?')[0] === '/healthz/backup') { const h = backupHealth(backupStatus?.() ?? null, now().getTime()); return json(res, h.ok ? 200 : 503, h, { 'cache-control': 'no-store' }); }
      const url = new URL(req.url, 'http://local');
      if (url.pathname === '/shell-manifest.json' && req.method === 'GET') return json(res, 200, await shellManifest(), { 'cache-control': 'no-cache' });
      if (financeGateway && await financeGateway(req, res, url)) return; // Finance under the Core origin (/finance/*): Core session + CSRF checked by the gateway, then proxied
      if (gate && url.pathname.startsWith('/api/auth/') && await gate.handle(req, res, url.pathname)) return;
      if (!gate && url.pathname === '/api/auth/session' && req.method === 'GET') return json(res, 200, { mode: 'token' }); // the page asks which sign-in: no data, no token check (would count as a failed attempt)
      if (creator && await creator.handle(req, res, url)) return; // the Creator (staging module, only when built): its own paths, its own failures
      if (gbp && await gbp.handle(req, res, url)) return; // the Google Business drafts (staging module, only when built): /gbp, /gbp-assets/*, /api/gbp/*
      if (connections && await connections.handle(req, res, url)) return; // Paramètres > Connexions (staging module, only when built): /settings/connections, /connections-assets/*, /api/connections*
      if (general && await general.handle(req, res, url)) return; // Paramètres > Général (staging module, only when built): /settings/general*, /general-assets/*, /api/general*
      if (security && await security.handle(req, res, url)) return; // Paramètres > Sécurité (staging module, only when built): /settings/security*, /security-assets/*, /api/security*
      if (team && await team.handle(req, res, url)) return; // Paramètres > Équipe et accès (staging module, only when built): /settings/team*, /team-assets/*, /api/team*, /invitation/<token>, /api/invitations/*
      if (notifications && await notifications.handle(req, res, url)) return; // Paramètres > Notifications (staging module, only when built): /settings/notifications*, /notifications-assets/*, /api/notifications*
      if (preferences && await preferences.handle(req, res, url)) return; // Paramètres > Préférences (staging module, only when built): /settings/preferences*, /preferences-assets/*, /api/preferences*
      if (ecommerce && await ecommerce.handle(req, res, url)) return; // E-commerce (only when built): /ecommerce/* static page; its agent runs in Growth behind /growth/
      if (videos && await videos.handle(req, res, url)) return; // the video drafts (staging module, only when built): /videos, /video-assets/*, /api/videos*
      if (url.pathname.startsWith('/api/')) return await api(req, res, url);
      if (req.method !== 'GET') return json(res, 405, { error: 'METHOD_NOT_ALLOWED' });
      if (url.pathname === '/nordla-core-rail.js' || url.pathname === '/nordla-core-rail.css' || CORE_SHARED_FILES.has(url.pathname) || url.pathname.startsWith('/nordla-assets/')) { const shared = await readNordlaShared(url.pathname); if (shared) { res.writeHead(200, { 'content-type': shared.type, 'cache-control': 'no-cache' }); return res.end(shared.body); } } // Core menu of the shared Nordla frame (src/shared/nordla-core-rail.js) and, standard graphique D45, the ONE design system (styles, charts, fonts): read-only static files, exact names only
      if (procurement && (url.pathname === '/procurement' || url.pathname.startsWith('/procurement/'))) return await procurement.handleStatic(req, res, url); // Stock / Achats phone screens (static files only; its data stays behind /api/procurement/*)
      if (voice && await voice.handle(req, res, url.pathname)) return;
      if (STATIC[url.pathname]) return await serveStatic(res, STATIC[url.pathname], uiDir, { embedded: url.pathname === '/sourcing' && url.searchParams.get('embedded') === '1' });
      if (UI_MODULE.test(url.pathname)) return await serveStatic(res, url.pathname.slice(1), uiDir);
      if (UI_ASSET.test(url.pathname)) return await serveStatic(res, url.pathname.slice(1), uiDir); // Core home images (assets/*.svg|webp|png) only
      const core = CORE_FILE.exec(url.pathname); if (core) return await serveStatic(res, core[1], coreDir);
      // A module of the menu that is not switched on here: a readable page instead of a raw JSON error (provisional, until the module is operational)
      if (UNAVAILABLE_MODULES[url.pathname]) { res.writeHead(404, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store', ...SEC }); return res.end(unavailablePage(UNAVAILABLE_MODULES[url.pathname])); }
      return json(res, 404, { error: 'NOT_FOUND' });
    } catch (e) { const status = e.status ?? 500; json(res, status, { error: status === 500 ? 'INTERNAL' : String(e.message) }); if (status === 500) console.error('[sourcing]', e); }
  };
  return { handler };
}
