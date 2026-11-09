// THE ADVERTISEMENT ROUTE IN THE DELIVERED CREATOR (explicit mode --route ad), over SIMULATED providers (no network, no key, no cost): the real screen server walked through HTTP exactly as the browser does.
//   campaign (public required) -> prepare (no spend) -> authorise the text phase -> the four proposals, the choice and the EXACT request with its proof are shown BEFORE the image is authorised -> authorise the image -> result with headline,
//   phone preview, review pieces -> accept -> export; then a REVISION of the scene (scenario 3): product, campaign and brief kept, the composition made again for the note, nothing lost.
// The text model and the image provider are doubles: this proves the delivered PATH and its controls, never the art.
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn, execFileSync } from 'node:child_process';
import { readFileSync, readdirSync, existsSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const PY = process.env.NORDLA_PYTHON || (process.platform === 'win32' ? 'python' : 'python3');
const ready = (() => { try { execFileSync(PY, ['-c', 'import numpy, PIL, scipy'], { stdio: 'ignore' }); return true; } catch { return false; } })();

test('AD route in the delivered Creator: campaign, proposals and exact request shown before payment, result with headline / phone preview / review, accept, export, and a scene revision that keeps product, campaign and brief', { skip: !ready && 'needs numpy, Pillow, scipy', timeout: 900_000 }, async () => {
  const port = 4900 + Math.floor(Math.random() * 90); const callLog = join(mkdtempSync(join(tmpdir(), 'ad-live-log-')), 'provider-calls.jsonl');
  const child = spawn(process.execPath, [join(ROOT, 'scripts/creator-live-sim.mjs'), '--route', 'ad'], { env: { ...process.env, CREATOR_LIVE_SIM_PORT: String(port), NORDLA_PYTHON: PY, NORDLA_FETCH_DOUBLE_LOG: callLog }, cwd: ROOT });
  let out = ''; child.stdout.on('data', (d) => { out += d; }); child.stderr.on('data', (d) => { out += d; });
  const stop = () => new Promise((r) => { child.once('exit', r); child.kill(); });
  try {
    const t0 = Date.now(); while (!/\?k=[0-9a-f]{64}/.test(out)) { if (Date.now() - t0 > 60_000) throw new Error(`server did not start: ${out.slice(0, 400)}`); await new Promise((r) => setTimeout(r, 200)); }
    const base = `http://127.0.0.1:${port}`; const key = /\?k=([0-9a-f]{64})/.exec(out)[1]; const ledgerFile = /LEDGER_FILE=(.+)/.exec(out)[1].trim();
    const open = await fetch(`${base}/?k=${key}`, { redirect: 'manual' }); const set = open.headers.getSetCookie().map((c) => c.split(';')[0]); const cookie = set.join('; '); const csrf = set.find((c) => c.startsWith('nordla_dev_creator_csrf=')).split('=')[1];
    const api = async (path, body) => { const r = await fetch(base + path, { ...(body ? { method: 'POST', body: JSON.stringify(body) } : {}), headers: { cookie, ...(body ? { 'content-type': 'application/json', 'x-nordla-csrf': csrf } : {}) } }); const bytes = Buffer.from(await r.arrayBuffer()); const type = r.headers.get('content-type') ?? ''; let json = null; if (/json/.test(type)) { try { json = JSON.parse(bytes.toString('utf8')); } catch { json = null; } } return { status: r.status, json, bytes, type }; };
    const until = async (id, wanted, ms = 600_000) => { const t = Date.now(); for (;;) { const v = (await api(`/api/creator/creations/${id}`)).json; if (wanted.includes(v.status)) return v; if (Date.now() - t > ms) throw new Error(`stuck in ${v.status}`); await new Promise((r) => setTimeout(r, 700)); } };
    const status = (await api('/api/creator/status')).json; assert.equal(status.route, 'AD_V1', 'the route is explicit: it is on only because --route ad was given');
    const gourde = (await api('/api/creator/products')).json.products[0]; const noir = gourde.variants.find((v) => v.title === 'Noir');
    const campaign = { objective: 'Donner envie aux habitants de Namur de découvrir la gourde TYESO noire chez HABB.', audience: 'Personnes actives qui emportent une boisson partout.', occasion: 'Rentrée', offer: 'Livraison offerte dès 30 €' };
    // the public is part of the campaign: without it (and without saying that it is not defined) nothing is created
    const noAudience = await api('/api/creator/creations', { product_id: gourde.product_id, variant_id: noir.variant_id, objective: campaign.objective }); assert.equal(noAudience.status, 400); assert.equal(noAudience.json.error.code, 'AUDIENCE_REQUIRED');
    const c = (await api('/api/creator/creations', { product_id: gourde.product_id, variant_id: noir.variant_id, ...campaign })).json; assert.equal(c.status, 'AWAITING_AUTHORIZATION'); assert.equal(c.spend.spent_eur, 0); assert.equal(c.campaign.audience, campaign.audience);
    assert.match(c.estimate.label, /Propositions, choix et composition/); assert.ok(c.estimate.max_eur <= 0.2);
    assert.equal((await api(`/api/creator/creations/${c.creation_id}/authorize`, { phase: 'CONCEPT', ceiling_eur: c.estimate.max_eur })).status, 200);
    const gate = await until(c.creation_id, ['AWAITING_IMAGE_AUTHORIZATION', 'READY', 'REFUSED', 'FAILED', 'NO_RESULT']); assert.equal(gate.status, 'AWAITING_IMAGE_AUTHORIZATION', JSON.stringify(gate.error));
    // BEFORE the image is authorised: the four proposals, the choice and why, and the exact request with its proof
    assert.equal(gate.ad.proposals.length, 4); assert.ok(gate.ad.selection.selection.concept_id && gate.ad.selection.selection.reasons);
    assert.equal(gate.ad.request.proof.ok, true); assert.ok(gate.ad.request.proof.checked >= 8); assert.ok(gate.ad.request.sent_fields.includes('composition.idea')); assert.ok(gate.ad.request.not_sent.some((x) => x.field === 'composition.headline'));
    assert.ok(gate.ad.request.prompt.includes(gate.ad.composition.idea.replace(/[.\s]+$/, '')), 'the exact text shown contains the composition verbatim'); assert.doesNotMatch(gate.ad.request.prompt, new RegExp(gate.ad.composition.headline));
    assert.equal(gate.concept.headline, gate.ad.composition.headline); assert.ok(gate.spend.spent_eur <= 0.2);
    assert.equal((await api(`/api/creator/creations/${c.creation_id}/authorize`, { phase: 'IMAGE', ceiling_eur: gate.estimate.max_eur })).json.error.code, 'REQUEST_NOT_THE_ONE_SHOWN', 'the authorisation must name the request that was shown');
    assert.equal((await api(`/api/creator/creations/${c.creation_id}/authorize`, { phase: 'IMAGE', ceiling_eur: gate.estimate.max_eur, request_sha256: gate.ad.request.prompt_sha256 })).status, 200);
    const done = await until(c.creation_id, ['READY', 'REFUSED', 'FAILED', 'NO_RESULT', 'CANCELLED']); assert.equal(done.status, 'READY', JSON.stringify(done.error)); assert.equal(done.published, false); assert.ok(done.spend.spent_eur <= 0.6);
    // the finished advertisement: the image, its phone-size preview, the headline, the review pieces
    assert.equal((await api(done.result.images[0])).status, 200); const mobile = await api(done.result.mobile_images[0]); assert.equal(mobile.status, 200); assert.match(mobile.type, /image\/png/); assert.equal(mobile.bytes.readUInt32BE(16), 390, 'phone preview is 390 px wide');
    const rv = done.result.ad_results[0]; assert.equal(rv.headline, gate.ad.composition.headline); assert.equal(rv.review_available, true); assert.ok(Array.isArray(rv.to_check));
    for (const f of rv.to_check) { assert.ok(f.what && f.status); assert.ok(Array.isArray(f.actions), 'an uncertain point comes with a useful action'); }
    for (const src of Object.values(rv.crops)) { const crop = await api(src); assert.equal(crop.status, 200); assert.match(crop.type, /image\/png/); }
    assert.equal((await api(`/api/creator/creations/${c.creation_id}/export/0.png`)).status, 409, 'no export before the decision');
    // SCENARIO 3 (work to redo): a revision of the SCENE keeps the product, the variant, the campaign and the brief, and redoes the composition for the note, in a NEW creation with its own authorisation
    const rev = (await api(`/api/creator/creations/${c.creation_id}/decision`, { decision: 'REVISE', note: 'Le fond est trop sombre, je veux un décor plus clair.' })); assert.equal(rev.status, 200, JSON.stringify(rev.json));
    const nc = rev.json.revision; assert.ok(nc, JSON.stringify(rev.json)); assert.equal(nc.revision_of, c.creation_id); assert.equal(nc.product.product_id, gourde.product_id); assert.equal(nc.variant.variant_id, noir.variant_id);
    assert.deepEqual({ ...nc.campaign, audience_unknown: false }, { ...c.campaign, audience_unknown: false }, 'the campaign is kept'); assert.equal(nc.objective, c.objective, 'the brief is kept'); assert.equal(nc.status, 'AWAITING_AUTHORIZATION'); assert.match(nc.estimate.label, /Reprise de la proposition retenue/);
    assert.equal((await api(`/api/creator/creations/${nc.creation_id}/authorize`, { phase: 'CONCEPT', ceiling_eur: nc.estimate.max_eur })).status, 200);
    const gate2 = await until(nc.creation_id, ['AWAITING_IMAGE_AUTHORIZATION', 'READY', 'REFUSED', 'FAILED', 'NO_RESULT']); assert.equal(gate2.status, 'AWAITING_IMAGE_AUTHORIZATION', JSON.stringify(gate2.error));
    assert.equal(gate2.ad.proposals.length, 4); assert.equal(gate2.ad.selection.selection.concept_id, gate.ad.selection.selection.concept_id, 'the retained proposal is the same one');
    assert.notEqual(gate2.ad.composition.idea, gate.ad.composition.idea, 'the composition was made again for the note'); assert.match(gate2.ad.composition.concept_changes, /Revision/); assert.equal(gate2.ad.request.proof.ok, true);
    assert.equal((await api(`/api/creator/creations/${nc.creation_id}/authorize`, { phase: 'IMAGE', ceiling_eur: gate2.estimate.max_eur, request_sha256: gate2.ad.request.prompt_sha256 })).status, 200);
    const done2 = await until(nc.creation_id, ['READY', 'REFUSED', 'FAILED', 'NO_RESULT', 'CANCELLED']); assert.equal(done2.status, 'READY', JSON.stringify(done2.error));
    // the earlier work is not lost: the first creation is still there with its decision, its result and its images
    const first = (await api(`/api/creator/creations/${c.creation_id}`)).json; assert.equal(first.decision.decision, 'REVISION_REQUESTED'); assert.equal((await api(first.result.images[0])).status, 200);
    // the second result is accepted and exported
    const accepted = (await api(`/api/creator/creations/${nc.creation_id}/decision`, { decision: 'ACCEPT' })).json.creation; assert.equal(accepted.exports.length, 1);
    const exp = await api(accepted.exports[0]); assert.equal(exp.status, 200); assert.ok(exp.bytes.length > 5000);
    // the brief reached the text calls of BOTH creations: the public, the occasion, the offer (in the objective) and, for the revision, the note
    const ledger = JSON.parse(readFileSync(ledgerFile, 'utf8')); assert.equal(ledger.reservations.filter((r) => r.status === 'SETTLED').length, 2, JSON.stringify(ledger.reservations.map((r) => [r.run_id, r.status])));
    const runs = join(dirname(ledgerFile), 'runs'); const calls = (id) => { const d = join(runs, id, 'brain-calls'); return readdirSync(d).filter((f) => f.endsWith('.request.json')).map((f) => JSON.parse(readFileSync(join(d, f), 'utf8'))); };
    const first1 = calls(c.creation_id); assert.equal(first1.length, 4, 'four text calls for the first creation'); assert.ok(first1.every((r) => r.user.includes(campaign.audience)) || first1.some((r) => r.user.includes(campaign.audience)), 'the public reaches the text calls');
    assert.ok(first1.some((r) => r.user.includes('Livraison offerte dès 30 €')), 'the offer reaches the text calls through the objective'); assert.ok(first1.some((r) => r.user.includes('Rentrée')), 'the occasion reaches the text calls');
    const second = calls(nc.creation_id); assert.equal(second.length, 1, 'the revision made the composition again: one text call, the rest reused'); assert.ok(second[0].user.includes('Le fond est trop sombre'), 'the note reaches the composition call'); assert.ok(second[0].user.includes(campaign.audience));
    assert.ok(existsSync(join(runs, nc.creation_id, 'ad_decisions.json')));
    // ROUTING of the model and of the workspace, from the provider calls actually made (the double records host, path, model): text and vision on the TEXT workspace (qwen3-vl-plus), the image on the IMAGE workspace (qwen-image-3.0-pro, 2 variants, ONE call per creation)
    const log = readFileSync(callLog, 'utf8').trim().split(String.fromCharCode(10)).map((l) => JSON.parse(l)).filter((x) => x.method === 'POST');
    const chat = log.filter((x) => x.path.endsWith('/chat/completions')); const imgs = log.filter((x) => x.path.endsWith('/multimodal-generation/generation'));
    assert.ok(chat.length >= 6 && chat.every((x) => x.model === 'qwen3-vl-plus'), JSON.stringify(chat.map((x) => x.model))); assert.equal(new Set(chat.map((x) => x.host)).size, 1, 'text and critic calls all go to ONE workspace');
    assert.equal(imgs.length, 2, 'one image call per creation, no automatic retry'); assert.ok(imgs.every((x) => x.model === 'qwen-image-3.0-pro' && x.n === 2)); assert.notEqual(imgs[0].host, chat[0].host, 'the image goes to the dedicated image workspace, not to the text workspace');
  } finally { await stop(); }
});
