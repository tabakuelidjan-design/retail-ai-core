// NORDLA NOW N3 - HTTP routes of the missions, behind the Growth session gate (hosted.js): the merchant and the person come from the session.
//   GET  /api/growth/missions                       the merchant's missions
//   POST /api/growth/missions                       { input } or { prepare: { productKey, objective?, problem?, audience?, channels?, budgetEur?, period? } }
//   GET  /api/growth/missions/<id>                  one mission
//   GET  /api/growth/missions/<id>/briefs[.md]      the external-tool briefs (JSON, or the Markdown export to download)
//   POST /api/growth/missions/<id>/<action>         edit | submit | decide | revoke | start-external | creation | done | result | close | research
// Writes need a writer role; decide / revoke additionally need OWNER or ADMIN (checked by the shared proposals). Errors answer the code only.
import { MissionError } from '../missions/mission.js';
import { ProposalError } from '../../shared/proposals.js';
import { ResultError } from '../missions/results.js';
import { prepareMissionInput } from '../missions/service.js';
import { loadProductFacts } from '../missions/product-facts.js';

const MAX_BODY = 64 * 1024;
const ID = /^m[A-Za-z0-9_-]{6,40}$/;
const ACTIONS = new Set(['edit', 'submit', 'decide', 'revoke', 'start-external', 'creation', 'done', 'result', 'close', 'research']);

async function body(req) {
  if (!String(req.headers['content-type'] ?? '').startsWith('application/json')) throw new MissionError('BAD_CONTENT_TYPE', 'json only', 415);
  const chunks = []; let n = 0; for await (const c of req) { n += c.length; if (n > MAX_BODY) throw new MissionError('BODY_TOO_LARGE', 'too large', 413); chunks.push(c); }
  try { return JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}'); } catch { throw new MissionError('BAD_REQUEST', 'invalid json', 400); }
}

export async function handleMissions(req, res, { pathname, access, service, writers, json, context = null }) {
  if (!service) return json(res, 200, { state: 'NOT_CONNECTED', reason: 'MISSIONS_NOT_CONFIGURED' });
  const actor = { id: access.userId, role: access.role, kind: 'human' };
  const parts = pathname.slice('/api/growth/missions'.length).split('/').filter(Boolean);
  try {
    if (!parts.length) {
      if (req.method === 'GET') return json(res, 200, { missions: await service.list() });
      if (req.method !== 'POST') return json(res, 405, { error: { code: 'METHOD_NOT_ALLOWED' } });
      if (!writers.has(access.role)) return json(res, 403, { error: { code: 'FORBIDDEN_ROLE' } });
      const b = await body(req);
      if (b.prepare) {
        const product = typeof b.prepare.productKey === 'string' ? loadProductFacts(b.prepare.productKey) : null;
        if (b.prepare.productKey && !product) return json(res, 404, { error: { code: 'PRODUCT_SHEET_NOT_FOUND' } }); // a product without a confirmed sheet cannot be used
        const prep = prepareMissionInput({ context, product, ...b.prepare });
        return json(res, 201, { mission: await service.create({ input: prep.input, facts: prep.facts, origin: { kind: 'prepared', ref: b.prepare.productKey ?? null }, actor }), missing: prep.missing });
      }
      return json(res, 201, { mission: await service.create({ input: b.input ?? {}, origin: b.origin ?? null, actor }) });
    }
    const [id, action] = parts; const md = id.endsWith('.md');
    if (!ID.test(id)) return json(res, 404, { error: { code: 'MISSION_NOT_FOUND' } });
    if (!action) { if (req.method !== 'GET') return json(res, 405, { error: { code: 'METHOD_NOT_ALLOWED' } }); return json(res, 200, { mission: await service.get(id) }); }
    if (action === 'briefs' || action === 'briefs.md') {
      if (req.method !== 'GET') return json(res, 405, { error: { code: 'METHOD_NOT_ALLOWED' } });
      const b = await service.briefs(id, { productUrl: new URL(req.url, 'http://x').searchParams.get('productUrl') });
      if (action === 'briefs.md') { res.writeHead(200, { 'content-type': 'text/markdown; charset=utf-8', 'content-disposition': `attachment; filename="nordla-brief-${id}.md"`, 'cache-control': 'no-store' }); return res.end(b.markdown); }
      return json(res, 200, { briefs: b });
    }
    void md;
    if (!ACTIONS.has(action) || req.method !== 'POST') return json(res, 404, { error: { code: 'NOT_FOUND' } });
    if (!writers.has(access.role)) return json(res, 403, { error: { code: 'FORBIDDEN_ROLE' } });
    const b = await body(req);
    const run = {
      edit: () => service.edit(id, { input: b.input ?? {}, actor }),
      submit: () => service.submit(id, { actor }),
      decide: () => service.decide(id, { decision: b.decision, expectedVersion: b.version, actor }),
      revoke: () => service.revoke(id, { expectedVersion: b.version, actor }),
      'start-external': () => service.startExternal(id, { actor, productUrl: typeof b.productUrl === 'string' ? b.productUrl : null }),
      creation: () => service.importCreation(id, { creation: b.creation, actor }),
      done: () => service.markDone(id, { actor, publishedOn: b.publishedOn }),
      result: () => service.recordResult(id, { result: b.result, actor }),
      close: () => service.close(id, { actor, nextDecisions: b.nextDecisions, improve: b.improve === true }),
      research: () => service.importResearch(id, { results: b.results, actor }),
    }[action];
    return json(res, 200, { mission: await run() });
  } catch (e) {
    if (e instanceof ProposalError) return json(res, e.code === 'DECISION_FORBIDDEN' ? 403 : 409, { error: { code: e.code } });
    if (e instanceof MissionError || e instanceof ResultError) return json(res, e.status ?? 400, { error: { code: e.code, ...(e.missing ? { missing: e.missing } : {}) } });
    throw e;
  }
}
