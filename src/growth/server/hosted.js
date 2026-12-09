// HOSTED Nordla Growth ("Développement des ventes"): the Growth screen behind the Core identity (module 'growth'), for ONE merchant per server.
//
//   - Sign-in is the Core identity of THIS merchant (the server's merchant id, never a request value): Supabase Auth account, ACTIVE member, 'growth' module ACTIVE,
//     Nordla session cookie + CSRF on every change (createSessionGate, the gate China Sourcing and the Creator use, with its own module code).
//   - Every /api/* route needs the session (the page, its scripts and the shared design system carry no data and are served without one so the sign-in form can show).
//     A session of another merchant is refused (TENANT_MISMATCH) even when the gate let it through.
//   - Data routes (/api/growth/*) are the Growth app's, READ ONLY, built for the server's merchant. The only writes are the merchant's own follow-up entries
//     (/api/growth/follow-up): plans, applied actions, review results, requests and commercial follow-up - never a message, a publication or a Shopify change.
//   - Roles: OWNER, ADMIN and COLLABORATOR may save follow-up; every other role reads (a change is refused with FORBIDDEN_ROLE).
import { followUpKeyOk, followUpValueError, agentDraftKey, draftId, isDraftId, normalizeDraftState, REVIEW_STATUSES } from './follow-up-store.js';
import { COLLECT_PATH } from './collect-personalizer.js';
import { VERSION_RE, effectiveDraft, refusalOf, reviewDraft, revokeDraft, sanitizeAgentDrafts, versionOrNull } from './draft-review.js';
import { ProposalError } from '../../shared/proposals.js';
import { handleNordlaContext, contextForSharedUse } from './nordla-context.js';
import { handleInputsRelay } from '../../ecommerce/server/inputs-relay.js';
import { financeAvailable, FINANCE_CONFIDENTIALITY } from '../finance-scope.js';
import { handleMissions } from './missions-routes.js';
import { createMissionService } from '../missions/service.js';
import { createEcommerceRoutes } from '../../ecommerce/server/routes.js';

const json = (res, status, body) => { res.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' }); res.end(JSON.stringify(body)); };
export const GROWTH_WRITERS = new Set(['OWNER', 'ADMIN', 'COLLABORATOR']);
const MAX_BODY = 300 * 1024;

async function readJson(req) {
  const chunks = []; let n = 0;
  for await (const c of req) { n += c.length; if (n > MAX_BODY) throw Object.assign(new Error('too large'), { code: 'BODY_TOO_LARGE' }); chunks.push(c); }
  try { return JSON.parse(Buffer.concat(chunks).toString('utf8')); } catch { throw Object.assign(new Error('bad json'), { code: 'BODY_INVALID' }); }
}

/**
 * @param {object} p
 *  gate        createSessionGate({ identity, security, moduleCode: 'growth' })
 *  merchantId  this server's merchant (the Nordla UUID)
 *  historyScope sha256 of that id (the scope the page's follow-up keys carry)
 *  app         the Growth app handler (createGrowthApp built for this merchant, with hosted: true)
 *  store       the follow-up store (createSupabaseFollowUpStore / createMemoryFollowUpStore)
 */
export function createHostedGrowth({ gate, merchantId, historyScope, app, store, collect = null, homeUrl = null, sso = null, ssoOnly = false, nordlaContext = null, inputsRelay = null, brandKey = null, ecommerce = null, now = () => new Date() }) {
  if (!gate || typeof gate.authorize !== 'function' || typeof gate.handle !== 'function') throw new TypeError('a session gate is required');
  if (typeof merchantId !== 'string' || !merchantId) throw new TypeError('the merchant id of this server is required');
  if (typeof historyScope !== 'string' || !historyScope) throw new TypeError('the history scope of this merchant is required');
  if (typeof app !== 'function' || !store || typeof store.list !== 'function' || typeof store.put !== 'function') throw new TypeError('the Growth app and a follow-up store are required');

  // N3: the merchant's commercial missions in the same follow-up store; validation by OWNER / ADMIN through the shared proposals
  const missions = createMissionService({ store, merchantId, historyScope, brandKey, canDecide: (actor) => actor?.role === 'OWNER' || actor?.role === 'ADMIN', now });
  // Finance drafts (finance-scope.js): shown only to a person whose OWN verified context has Finance AVAILABLE (fail closed).
  const canReadFinance = (access) => Boolean(nordlaContext) && financeAvailable(nordlaContext.contextOf(access.userId));
  const isFinanceDraft = (d) => d?.confidentiality === FINANCE_CONFIDENTIALITY;
  // E-commerce (D42): comparison of sales outlets for the existing products. Same session, store and missions; its source reads this server's merchant.
  const ecommerceRoutes = createEcommerceRoutes({ source: ecommerce, store, missions, merchantId, historyScope, writers: GROWTH_WRITERS, now });
  async function followUp(req, res, access) {
    const method = String(req.method ?? '').toUpperCase();
    if (method === 'GET') {
      const rows = await store.list(access.merchantId); // the SESSION's merchant (equal to this server's: checked before)
      const agentKey = agentDraftKey(historyScope); let draftVersions = {};
      const entries = rows.filter((r) => followUpKeyOk(r.key, historyScope)).map((r) => {
        if (r.key !== agentKey || !Array.isArray(r.value?.drafts)) return { key: r.key, value: r.value, version: r.version, updated_at: r.updated_at };
        const drafts = r.value.drafts.map(effectiveDraft).filter((d) => !isFinanceDraft(d) || canReadFinance(access)); // an approval without a verifiable version is shown as pending
        draftVersions = Object.fromEntries(drafts.map((d) => [draftId(d), versionOrNull(d)])); // the version of each draft as shown: sent back with a decision
        return { key: r.key, value: { ...r.value, drafts }, version: r.version, updated_at: r.updated_at };
      });
      return json(res, 200, { merchant_scope: historyScope, entries, draft_versions: draftVersions });
    }
    if (method !== 'PUT') return json(res, 405, { error: { code: 'METHOD_NOT_ALLOWED' } });
    if (!GROWTH_WRITERS.has(access.role)) return json(res, 403, { error: { code: 'FORBIDDEN_ROLE' } });
    let body;
    try { body = await readJson(req); } catch (e) { return json(res, e.code === 'BODY_TOO_LARGE' ? 413 : 400, { error: { code: e.code ?? 'BODY_INVALID' } }); }
    const { key, value, expected_version: expected } = body ?? {};
    if (!followUpKeyOk(key, historyScope)) return json(res, 400, { error: { code: 'KEY_NOT_ALLOWED' } }); // another merchant's scope, or a key this module never writes
    const bad = followUpValueError(key, value);
    if (bad) return json(res, bad === 'VALUE_TOO_LARGE' ? 413 : 400, { error: { code: bad } });
    if (!Number.isInteger(expected) || expected < 0) return json(res, 400, { error: { code: 'VERSION_REQUIRED' } });
    let toStore = value;
    if (key === agentDraftKey(historyScope)) { // the review of a draft is the server's: a client cannot approve, nor keep an approval of changed content
      const row = (await store.list(access.merchantId)).find((x) => x.key === key) ?? null;
      const storedDrafts = Array.isArray(row?.value?.drafts) ? row.value.drafts : [];
      const hidden = canReadFinance(access) ? [] : storedDrafts.filter(isFinanceDraft); // drafts this person never saw: kept as they are
      const hiddenIds = new Set(hidden.map(draftId));
      const wasFinance = new Set(storedDrafts.filter(isFinanceDraft).map(draftId));
      value.drafts = value.drafts.filter((d) => !hiddenIds.has(draftId(d))) // a person without the right cannot overwrite a hidden draft
        .map((d) => (wasFinance.has(draftId(d)) ? { ...d, confidentiality: FINANCE_CONFIDENTIALITY } : d)); // the mark of a stored draft cannot be removed
      // A Finance draft absent from the write is KEPT: the page may have loaded before this person's context reached the server, so it never
      // saw it (it was erased at the next run). The page only drops drafts beyond its newest 10: the same limit applies to the merged list.
      const kept = sanitizeAgentDrafts(value.drafts, storedDrafts); const keptIds = new Set(kept.map(draftId));
      const unseen = storedDrafts.filter((d) => isFinanceDraft(d) && !keptIds.has(draftId(d)));
      toStore = { v: 1, drafts: unseen.length ? [...kept, ...unseen].sort((a, b) => String(b.at ?? '').localeCompare(String(a.at ?? ''))).slice(0, 10) : kept };
    }
    const r = await store.put(access.merchantId, key, toStore, expected, access.userId, now());
    if (!r.ok) return json(res, 409, { error: { code: r.code }, current: r.current ?? null });
    return json(res, 200, { ok: true, version: r.version });
  }

  // A4: the human decision on one Stratège draft: validated or rejected. It records the status, the date and the reviewer's identity (the session's
  // user). It starts nothing: no action, no publication, no message, no Shopify change. Writers only; the draft must be in THIS merchant's scope.
  async function reviewAgentDraft(req, res, access) {
    if (req.method !== 'POST') return json(res, 405, { error: { code: 'METHOD_NOT_ALLOWED' } });
    if (!GROWTH_WRITERS.has(access.role)) return json(res, 403, { error: { code: 'FORBIDDEN_ROLE' } });
    let body;
    try { body = await readJson(req); } catch (e) { return json(res, e.code === 'BODY_TOO_LARGE' ? 413 : 400, { error: { code: e.code ?? 'BODY_INVALID' } }); }
    const id = body?.id; const status = body?.status;
    if (!isDraftId(id)) return json(res, 400, { error: { code: 'DRAFT_ID_INVALID' } });
    if (!REVIEW_STATUSES.includes(status)) return json(res, 400, { error: { code: 'STATUS_INVALID' } });
    const key = agentDraftKey(historyScope);
    const row = (await store.list(access.merchantId)).find((r) => r.key === key) ?? null;
    const drafts = Array.isArray(row?.value?.drafts) ? row.value.drafts : [];
    const idx = drafts.findIndex((d) => draftId(d) === id);
    if (!row || idx < 0 || (isFinanceDraft(drafts[idx]) && !canReadFinance(access))) return json(res, 404, { error: { code: 'DRAFT_NOT_FOUND' } }); // a Finance draft does not exist for a person without the right
    const cur = effectiveDraft(drafts[idx]);
    const current = normalizeDraftState(cur.state);
    if (current !== 'pending') {
      if (current === status) return json(res, 200, { ok: true, unchanged: true, draft: { id, state: current } }); // the same decision twice: nothing changes
      return json(res, 409, { error: { code: 'ALREADY_REVIEWED' } }); // a reviewed draft keeps its decision
    }
    const expected = body?.version; // the version of the draft AS SHOWN to the person: refused when the current content differs
    if (typeof expected !== 'string' || !VERSION_RE.test(expected)) return json(res, 400, { error: { code: 'VERSION_REQUIRED', message: 'La version du brouillon affiché est requise.' } });
    const at = now().toISOString();
    let reviewed;
    try { reviewed = reviewDraft(cur, { status, userId: access.userId, at, canDecide: () => GROWTH_WRITERS.has(access.role), expectedVersion: expected }); }
    catch (e) { if (!(e instanceof ProposalError)) throw e; const x = refusalOf(e, cur); return json(res, x.status, x.body); } // refused: nothing is written
    const value = { v: 1, drafts: drafts.map((d, i) => (i === idx ? reviewed : d)) };
    const r = await store.put(access.merchantId, key, value, row.version, access.userId, now());
    if (!r.ok) return json(res, 409, { error: { code: r.code }, current: r.current ?? null });
    return json(res, 200, { ok: true, version: r.version, value, draft: { id, state: status, reviewedAt: at } });
  }

  // A4: takes back a validated decision (validated -> pending). Writers only. The draft must be validated and its content unchanged since then.
  async function revokeAgentDraft(req, res, access) {
    if (req.method !== 'POST') return json(res, 405, { error: { code: 'METHOD_NOT_ALLOWED' } });
    if (!GROWTH_WRITERS.has(access.role)) return json(res, 403, { error: { code: 'FORBIDDEN_ROLE' } });
    let body;
    try { body = await readJson(req); } catch (e) { return json(res, e.code === 'BODY_TOO_LARGE' ? 413 : 400, { error: { code: e.code ?? 'BODY_INVALID' } }); }
    const id = body?.id;
    if (!isDraftId(id)) return json(res, 400, { error: { code: 'DRAFT_ID_INVALID' } });
    const key = agentDraftKey(historyScope);
    const row = (await store.list(access.merchantId)).find((r) => r.key === key) ?? null;
    const drafts = Array.isArray(row?.value?.drafts) ? row.value.drafts : [];
    const idx = drafts.findIndex((d) => draftId(d) === id);
    if (!row || idx < 0 || (isFinanceDraft(drafts[idx]) && !canReadFinance(access))) return json(res, 404, { error: { code: 'DRAFT_NOT_FOUND' } }); // a Finance draft does not exist for a person without the right
    const expected = body?.version;
    if (typeof expected !== 'string' || !VERSION_RE.test(expected)) return json(res, 400, { error: { code: 'VERSION_REQUIRED', message: 'La version du brouillon affiché est requise.' } });
    let next;
    try { next = revokeDraft(effectiveDraft(drafts[idx]), { userId: access.userId, at: now().toISOString(), canDecide: () => GROWTH_WRITERS.has(access.role), expectedVersion: expected }); }
    catch (e) { if (!(e instanceof ProposalError)) throw e; const x = refusalOf(e, drafts[idx]); return json(res, x.status, x.body); }
    const value = { v: 1, drafts: drafts.map((d, i) => (i === idx ? next : d)) };
    const r = await store.put(access.merchantId, key, value, row.version, access.userId, now());
    if (!r.ok) return json(res, 409, { error: { code: r.code }, current: r.current ?? null });
    return json(res, 200, { ok: true, version: r.version, value, draft: { id, state: 'pending' } });
  }

  return async function handle(req, res) {
    try {
      const pathname = new URL(req.url, 'http://localhost').pathname;
      if (ssoOnly && pathname === '/api/auth/login') return json(res, 403, { error: { code: 'NORDLA_SESSION_REQUIRED' } });
      if (pathname === '/healthz') return json(res, 200, { ok: true }); // the platform's health check: no data, no session
      if (collect && pathname === COLLECT_PATH) return await collect(req, res); // PUBLIC (a visitor has no session): the receiver's own origin / schema / rate checks apply
      if (sso && pathname === '/sso') return await sso(req, res, new URL(req.url, 'http://localhost')); // PUBLIC single sign-on from the Nordla server: a signed one-time ticket, answers itself
      if (pathname.startsWith('/api/auth/')) { if (await gate.handle(req, res, pathname)) return; return json(res, 404, { error: 'NOT_FOUND' }); }
      if (!pathname.startsWith('/api/')) return app(req, res); // the page, its scripts, the design system, Growth icons: no data
      const a = await gate.authorize(req);
      if (!a.ok) return json(res, a.status, a.body);
      const access = a.access;
      if (access.merchantId !== merchantId) return json(res, 403, { error: { code: 'TENANT_MISMATCH' } });
      if (pathname === '/api/growth/home') return json(res, 200, { url: homeUrl }); // the Nordla home address (https only, or null): the "Accueil Nordla" link of the session bar
      if (pathname === '/api/growth/follow-up') return await followUp(req, res, access);
      if (pathname === '/api/growth/nordla-context') return await handleNordlaContext(req, res, { access, store: nordlaContext, json });
      if (pathname === '/api/growth/ecommerce-inputs') return await handleInputsRelay(req, res, { access, store: inputsRelay, json }); // the Core's declared E-commerce inputs (no cost), relayed for Market Opportunity
      if (pathname === '/api/growth/missions' || pathname.startsWith('/api/growth/missions/')) return await handleMissions(req, res, { pathname, access, service: missions, writers: GROWTH_WRITERS, json, context: nordlaContext ? contextForSharedUse(nordlaContext.contextOf(access.userId)) : null }); // N3 // N1: the Core's signed commercial context, verified for THIS person
      if (pathname === '/api/growth/ecommerce' || pathname.startsWith('/api/growth/ecommerce/')) return await ecommerceRoutes(req, res, { pathname, access, canSeeCosts: canReadFinance(access), json });
      if (pathname === '/api/growth/agents/review') return await reviewAgentDraft(req, res, access);
      if (pathname === '/api/growth/agents/revoke') return await revokeAgentDraft(req, res, access);
      // The agents run consumes the merchant's quota and reads its data: writers only (a viewer reads the registry and the admin page).
      if (pathname === '/api/growth/agents/run' && req.method === 'POST' && !GROWTH_WRITERS.has(access.role)) return json(res, 403, { error: { code: 'FORBIDDEN_ROLE' } });
      req.nordlaContext = nordlaContext ? nordlaContext.contextOf(access.userId) : null; // N1: the verified context of this person only (or null); the agents gateway withholds Finance from every agent the registry does not authorise
      req.agentSources = ecommerce ? { market: { products: () => ecommerceRoutes.forAgent(inputsRelay ? inputsRelay.inputsOf(access.userId) : null) } } : null; // Market Opportunity reads the E-commerce view of THIS merchant (Shopify prices, no cost)
      req.missionSource = (id) => missions.get(id); // Chantier 2: a run FOR one mission of THIS merchant (the server finds it; unknown -> MISSION_NOT_FOUND)
      return app(req, res); // the Growth app's read-only data routes (it refuses any other method itself)
    } catch {
      if (!res.headersSent) json(res, 500, { error: { code: 'INTERNAL' } }); // no stack, no detail
    }
  };
}
