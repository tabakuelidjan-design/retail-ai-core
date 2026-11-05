// THE COMPLETE LIVE_LOCAL JOURNEY over SIMULATED providers (no network, no key, no cost): the real screen server of scripts/creator-live-sim.mjs — real live world, real access guard, real
// durable ledger, real hub, real Shopify photo resolution (over a catalog double), real Python engines, the real two-step authorisation — walked through HTTP exactly as the browser does:
// open with the start key -> choose a product -> prepare (no spend) -> authorise the concept -> see the concept -> authorise the image -> result -> accept -> export.
// A second creation does the same from an IMPORTED photo. At the end the ledger shows both attempts settled under the 0,60 EUR ceiling.
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn, execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const PY = process.env.NORDLA_PYTHON || (process.platform === 'win32' ? 'python' : 'python3');
const ready = (() => { try { execFileSync(PY, ['-c', 'import numpy, PIL, scipy'], { stdio: 'ignore' }); return true; } catch { return false; } })();

test('LIVE_LOCAL journey: catalog product and imported photo, each concept -> authorise -> image -> authorise -> result -> accept -> export; spend under the ceiling', { skip: !ready && 'needs numpy, Pillow, scipy', timeout: 600_000 }, async () => {
  const port = 4600 + Math.floor(Math.random() * 300);
  const child = spawn(process.execPath, [join(ROOT, 'scripts/creator-live-sim.mjs')], { env: { ...process.env, CREATOR_LIVE_SIM_PORT: String(port), NORDLA_PYTHON: PY }, cwd: ROOT });
  let out = ''; child.stdout.on('data', (d) => { out += d; }); child.stderr.on('data', (d) => { out += d; });
  const stop = () => new Promise((r) => { child.once('exit', r); child.kill(); });
  try {
    const t0 = Date.now(); while (!/\?k=[0-9a-f]{64}/.test(out)) { if (Date.now() - t0 > 60_000) throw new Error(`server did not start: ${out.slice(0, 400)}`); await new Promise((r) => setTimeout(r, 200)); }
    const base = `http://127.0.0.1:${port}`; const key = /\?k=([0-9a-f]{64})/.exec(out)[1]; const ledgerFile = /LEDGER_FILE=(.+)/.exec(out)[1].trim();
    // nothing is served before the administrator opens the link
    assert.equal((await fetch(`${base}/api/creator/status`)).status, 401);
    const open = await fetch(`${base}/?k=${key}`, { redirect: 'manual' }); assert.equal(open.status, 302);
    const set = open.headers.getSetCookie().map((c) => c.split(';')[0]); const cookie = set.join('; '); const csrf = set.find((c) => c.startsWith('nordla_dev_creator_csrf=')).split('=')[1];
    const api = async (path, body) => { const r = await fetch(base + path, { ...(body ? { method: 'POST', body: JSON.stringify(body) } : {}), headers: { cookie, ...(body ? { 'content-type': 'application/json', 'x-nordla-csrf': csrf } : {}) } }); const t = Buffer.from(await r.arrayBuffer()); let j = null; try { j = JSON.parse(t.toString('utf8')); } catch { /* binary */ } return { status: r.status, json: j, bytes: t, type: r.headers.get('content-type') }; };
    const until = async (id, wanted, ms = 280_000) => { const t = Date.now(); for (;;) { const v = (await api(`/api/creator/creations/${id}`)).json; if (wanted.includes(v.status)) return v; if (Date.now() - t > ms) throw new Error(`stuck in ${v.status} ${JSON.stringify(v.error)}`); await new Promise((r) => setTimeout(r, 500)); } };
    const page = (await fetch(`${base}/`, { headers: { cookie } })); assert.equal(page.status, 200);
    const status = (await api('/api/creator/status')).json; assert.equal(status.live_local, true); assert.equal(status.caps.attempt_eur, 0.6);
    const products = (await api('/api/creator/products')).json.products; const gourde = products[0]; const noir = gourde.variants.find((v) => v.title === 'Noir');

    async function journey(createBody, label) {
      const c = (await api('/api/creator/creations', { ...createBody, objective: 'Faire découvrir ce produit' })).json; assert.equal(c.status, 'AWAITING_AUTHORIZATION', label);
      assert.equal(c.estimate.phase, 'CONCEPT'); assert.ok(c.estimate.max_eur <= 0.075); assert.equal(c.spend.spent_eur, 0);
      assert.equal((await api(`/api/creator/creations/${c.creation_id}/authorize`, { phase: 'CONCEPT', ceiling_eur: c.estimate.max_eur })).status, 200);
      const gate = await until(c.creation_id, ['AWAITING_IMAGE_AUTHORIZATION', 'READY', 'REFUSED', 'FAILED', 'NO_RESULT']);
      assert.equal(gate.status, 'AWAITING_IMAGE_AUTHORIZATION', `${label}: ${JSON.stringify(gate.error)}`);
      assert.ok(gate.concept.headline, 'the concept and its headline are shown before the image is authorised'); assert.ok(gate.spend.spent_eur <= 0.075, `concept phase stayed under its cap (${gate.spend.spent_eur})`);
      assert.ok(gate.estimate.max_eur > 0.4 && gate.estimate.max_eur <= 0.6, 'the image phase can use what is left of the 0,60 EUR attempt');
      assert.equal((await api(`/api/creator/creations/${c.creation_id}/authorize`, { phase: 'IMAGE', ceiling_eur: gate.estimate.max_eur })).status, 200);
      const done = await until(c.creation_id, ['READY', 'REFUSED', 'FAILED', 'NO_RESULT', 'CANCELLED']);
      assert.equal(done.status, 'READY', `${label}: ${JSON.stringify(done.error)}`); assert.equal(done.published, false);
      assert.ok(done.spend.spent_eur <= 0.6, `whole attempt under the ceiling (${done.spend.spent_eur})`);
      const image = await api(done.result.images[0]); assert.equal(image.status, 200); assert.match(image.type, /image\/png/); assert.ok(image.bytes.length > 5000);
      assert.equal((await api(`/api/creator/creations/${c.creation_id}/export/0.png`)).status, 409, 'no export before the decision');
      const accepted = (await api(`/api/creator/creations/${c.creation_id}/decision`, { decision: 'ACCEPT' })).json.creation; assert.equal(accepted.exports.length, 1);
      const exp = await api(accepted.exports[0]); assert.equal(exp.status, 200); assert.ok(exp.bytes.equals(image.bytes), 'the exported file is the checked image');
      return done;
    }
    await journey({ product_id: gourde.product_id, variant_id: noir.variant_id }, 'catalog');
    // the white variant has no verified photo: refused, and the administrator is pointed at the import instead
    const white = (await api('/api/creator/creations', { product_id: gourde.product_id, variant_id: gourde.variants.find((v) => v.title === 'Blanc').variant_id, objective: 'x' })).json;
    await api(`/api/creator/creations/${white.creation_id}/authorize`, { phase: 'CONCEPT', ceiling_eur: white.estimate.max_eur });
    const refused = await until(white.creation_id, ['REFUSED', 'FAILED', 'READY', 'AWAITING_IMAGE_AUTHORIZATION'], 60_000); assert.equal(refused.status, 'REFUSED'); assert.match(refused.error.reason, /NO_VERIFIED_SOURCE_IMAGE/);
    // an imported photo
    const photoPath = join(mkdtempSync(join(tmpdir(), 'up-')), 'p.jpg'); execFileSync(PY, [join(ROOT, 'test/helpers/scene_fixtures.py'), 'photo', photoPath]);
    const up = await api('/api/creator/uploads', { data_base64: readFileSync(photoPath).toString('base64'), title: 'Gourde importée 500 ml', price: '21,50', features: ['500 ml'] }); assert.equal(up.status, 201, JSON.stringify(up.json));
    await journey({ upload_id: up.json.upload_id }, 'upload');
    // the durable ledger: two settled attempts (and the refused one released), none above the ceiling
    const ledger = JSON.parse(readFileSync(ledgerFile, 'utf8')); const settled = ledger.reservations.filter((r) => r.status === 'SETTLED');
    assert.equal(settled.length, 2, JSON.stringify(ledger.reservations.map((r) => [r.run_id, r.status]))); for (const r of settled) assert.ok(r.settled_eur <= 0.6 && r.ceiling_eur === 0.6, JSON.stringify(r));
    assert.ok(ledger.events.some((e) => e.event === 'AUTHORIZED' && e.operation === 'IMAGE_EDIT'));
  } finally { await stop(); }
});
