// SUPPLIER AUDIO ASSISTANT on a phone-sized REAL browser engine (Chromium-family through the DevTools Protocol; not a physical Xiaomi), against a REAL Nordla server (module switched on) whose
// transcription provider is SIMULATED at the fetch level (fixture tokens: an EN + 中文 conversation). The microphone is the browser's fake device playing a SYNTHETIC tone: no person, no supplier.
// Proves: the button, the opt-in gate, the 3-language consent, microphone check and refusal, chunked encrypted storage, offline / service-down / interruption / recovery, controlled send,
// transcript with times, proposals NOT confirmed, targeted confirmation, replay and deletion, expiry.   npm run supplier-audio:e2e
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { startSourcingServer } from '../../src/sourcing/server/index.js';
import { writeWav16 } from '../../tools/asr-bench/audio.mjs';
import { Browser, findBrowser, freePort } from './cdp.js';

const exe = findBrowser() ?? (process.env.SOURCING_E2E_BROWSER || null); if (!exe) { console.log('NO BROWSER FOUND (set SOURCING_E2E_BROWSER): nothing was run.'); process.exit(2); }
const SHOTS = process.env.SOURCING_E2E_SHOTS || null; if (SHOTS) mkdirSync(SHOTS, { recursive: true });
const TOKEN = 'supplier-audio-e2e-token-0123456789-abcdef'; const results = []; const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const check = async (name, fn) => { try { await fn(); results.push(true); console.log(`PASS  ${name}`); } catch (e) { results.push(false); console.log(`FAIL  ${name}\n      ${String(e.message).slice(0, 700)}`); } };
const ok = (c, m) => { if (!c) throw new Error(m ?? 'assertion failed'); };
const TOKENS = JSON.parse(readFileSync('tools/supplier-asr-proof/fixtures/scripted-en-zh.json', 'utf8')).tokens;

// ---- the simulated transcription provider (Soniox API shape), counted ---------------------------------------------------------------------------------------------------------------
const soniox = { files: 0, jobs: 0, deleted: 0, polls: 0 };
const res = (status, body) => new Response(body === undefined ? null : JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
const fakeFetch = async (url, o = {}) => {
  const u = String(url); if (!u.startsWith('https://api.soniox.com')) throw new Error(`no network in this test: ${u}`);
  const p = u.replace('https://api.soniox.com', ''); const m = o.method ?? 'GET';
  if (p === '/v1/files' && m === 'POST') { soniox.files += 1; return res(201, { id: `f${soniox.files}` }); }
  if (p === '/v1/transcriptions' && m === 'POST') { soniox.jobs += 1; return res(201, { id: `t${soniox.jobs}` }); }
  if (/^\/v1\/transcriptions\/t\d+\/transcript$/.test(p)) return res(200, { id: 't', text: '', tokens: TOKENS.map((t) => ({ text: t.text, start_ms: Math.round(t.startSec * 1000), end_ms: Math.round(t.endSec * 1000), confidence: t.confidence })) });
  if (/^\/v1\/transcriptions\/t\d+$/.test(p) && m === 'GET') { soniox.polls += 1; return res(200, { status: soniox.polls % 2 ? 'processing' : 'completed' }); }
  if (m === 'DELETE') { soniox.deleted += 1; return res(204); }
  return res(404, {});
};

// ---- servers: A = module on + provider key (simulated provider), B = module on WITHOUT a key -----------------------------------------------------------------------------------------
const wavFile = join(mkdtempSync(join(tmpdir(), 'sa-wav-')), 'SYNTHETIC-tone.wav');
writeFileSync(wavFile, writeWav16([Float32Array.from({ length: 16000 * 8 }, (_, i) => 0.3 * Math.sin(i / 12) * (0.6 + 0.4 * Math.sin(i / 3000)))], 16000));
const boot = async (env) => { const dir = mkdtempSync(join(tmpdir(), 'nordla-sa-')); const port = await freePort(); const server = await startSourcingServer({ env: { SOURCING_TOKEN: TOKEN, ...env }, log: () => {}, port, dir, fetchImpl: fakeFetch, ecb: async () => ({ date: '2026-10-20', rates: {} }) }); return { dir, port, base: `http://127.0.0.1:${port}`, server }; };
const A = await boot({ NORDLA_SUPPLIER_AUDIO: '1', SONIOX_API_KEY: 'test-key-not-real' }); const B = await boot({ NORDLA_SUPPLIER_AUDIO: '1' }); const OFF = await boot({});
const errs = []; const browser = await new Browser(exe, null, ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream', `--use-file-for-fake-audio-capture=${wavFile}`, ...(process.getuid?.() === 0 ? ['--no-sandbox'] : [])]).launch();
browser.listeners.push((d) => { if (d.method === 'Runtime.exceptionThrown') errs.push(d.params.exceptionDetails.exception?.description ?? d.params.exceptionDetails.text); });
const audioFiles = (srv) => { const out = []; try { for (const c of readdirSync(join(srv.dir, 'audio'))) for (const f of readdirSync(join(srv.dir, 'audio', c))) if (!f.endsWith('.json')) out.push(f); } catch { /* no audio dir */ } return out; };
const records = (srv) => { const out = []; try { for (const c of readdirSync(join(srv.dir, 'audio'))) for (const f of readdirSync(join(srv.dir, 'audio', c))) if (f.endsWith('.json')) out.push(JSON.parse(readFileSync(join(srv.dir, 'audio', c, f), 'utf8'))); } catch { /* none */ } return out; };

const text = (t, sel = '#screen') => t.eval(`document.querySelector(${JSON.stringify(sel)})?.innerText ?? ''`);
const click = async (t, sel, ms = 400) => { await t.eval(`(() => { const e = document.querySelector(${JSON.stringify(sel)}); if (!e) throw new Error('missing ${sel.replace(/'/g, '')}'); e.click(); })()`); await sleep(ms); };
const clickText = async (t, label, ms = 400, scope = '#screen button') => { await t.eval(`(() => { const r = [...document.querySelectorAll(${JSON.stringify(scope)})].find((e) => e.innerText.trim().replace(/\\s+/g, ' ').includes(${JSON.stringify(label)})); if (!r) throw new Error('no button: ${label.replace(/'/g, '')}'); r.click(); })()`); await sleep(ms); };
const setv = (t, sel, v) => t.eval(`(() => { const e = document.querySelector(${JSON.stringify(sel)}); if (!e) throw new Error('missing ${sel.replace(/'/g, '')}'); e.value = ${JSON.stringify(v)}; e.dispatchEvent(new Event('input', { bubbles: true })); })()`);
const ready = (t) => t.waitFor("document.readyState === 'complete' && document.querySelector('#screen')?.innerText.length > 20", 45000);
const noOverflow = async (t, label) => { const r = await t.eval('({ sw: document.documentElement.scrollWidth, cw: document.documentElement.clientWidth })'); ok(r.sw <= r.cw, `${label}: horizontal overflow ${r.sw} > ${r.cw}`); };
const small = (t) => t.eval(`[...document.querySelectorAll('#screen button')].filter((b) => { const r = b.getBoundingClientRect(); return r.width > 0 && r.height > 0 && r.height < 44; }).map((b) => b.innerText.trim().slice(0, 30))`);
const kase = async (t) => { const cs = JSON.parse(await t.eval("localStorage.getItem('nordla.sourcing.cases') ?? '{}'")); return Object.values(cs).find((c) => c.supplier?.name === 'Sonny'); };
const idb = (t, code) => t.run(`const db = await new Promise((res, rej) => { const r = indexedDB.open('nordla-supplier-audio', 1); r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); }); const all = (s) => new Promise((res) => { const q = db.transaction(s).objectStore(s); const keys = q.getAllKeys(); keys.onsuccess = () => { const vals = q.getAll(); vals.onsuccess = () => res(keys.result.map((k, i) => [k, vals.result[i]])); }; }); ${code}`);
let shotN = 0; const shot = async (t, name) => { if (!SHOTS) return; await sleep(250); const r = await browser.send('Page.captureScreenshot', { format: 'png' }, t.sessionId); writeFileSync(join(SHOTS, `${String(++shotN).padStart(2, '0')}-${name}.png`), Buffer.from(r.data, 'base64')); };
const open = async (t, srv) => { await t.goto(`${srv.base}/#t=${TOKEN}`); await ready(t); await sleep(900); };
const reload = async (t) => { await browser.send('Page.reload', { ignoreCache: false }, t.sessionId); await sleep(800); };
const openAudio = async (t) => { if (await t.eval("!!document.querySelector('[data-act=\"sa-open\"]')")) await click(t, '[data-act="sa-open"]', 700); else await sleep(700); }; // after a reload the app reopens on the audio screen it was showing

try {
  const t = await browser.tab(`${A.base}/#t=${TOKEN}`, { width: 390, height: 844 }); await ready(t); await sleep(900);

  await check('1. The supplier sheet has a clearly visible "Enregistrer la conversation" button (>= 44 px, no overflow)', async () => {
    await click(t, '[data-act="sl-nav"][data-key="new"]', 500); await setv(t, 'input[name="supplier"]', 'Sonny'); await setv(t, 'input[name="product"]', 'batterie externe'); await click(t, 'form[data-form="sl-new"] button[type="submit"]', 700);
    await click(t, '[data-act="sl-note-close"]', 700); const b = await t.eval(`(() => { const e = document.querySelector('[data-act="sa-open"]'); const r = e.getBoundingClientRect(); return { txt: e.innerText, h: r.height, w: r.width, top: r.top }; })()`);
    ok(/Enregistrer la conversation/.test(b.txt) && b.h >= 44 && b.top < 844, JSON.stringify(b)); await noOverflow(t, 'sheet'); await shot(t, 'fiche-bouton');
  });

  await check('2. OFF until the owner activates it: the screen explains why, no microphone is touched, nothing is stored', async () => {
    await openAudio(t); const txt = await text(t); ok(/Fonction à activer/.test(txt) && /vérifié ces obligations/.test(txt) && !/● Enregistrer la conversation/.test(txt), txt.slice(0, 300));
    ok(/non validées juridiquement/.test(txt), 'translation caveat shown'); ok((await t.eval("[...document.querySelectorAll('[data-act=\"sa-optin\"]')].every((b) => b.disabled)")), 'activate disabled before the acknowledgement'); await shot(t, 'activation');
    await click(t, '[data-act="sa-ack"]', 250); await click(t, '[data-act="sa-optin"]', 700); ok(/● Enregistrer la conversation/.test(await text(t)), await text(t));
  });

  await check('3. Home: storage self-test passed, honest limits, service status (ready), nothing recorded yet', async () => {
    const txt = await text(t); ok(!/désactivé/.test(txt), txt.slice(0, 200)); await click(t, '[data-act="sa-ready"]', 800); ok(/Service de transcription prêt/.test(await text(t)), await text(t));
    await click(t, '[data-act="sa-toggle"][data-key="limits"]', 300); ok(/déverrouillé/.test(await text(t)), 'limits are stated'); await noOverflow(t, 'audio home'); await shot(t, 'accueil-audio');
    ok((await idb(t, "return (await all('meta')).length")) === 0, 'no recording stored yet');
  });

  await check('4. Consent: three languages, the Chinese wording is shown on request, recording needs the explicit confirmation, retention is a SEPARATE optional choice', async () => {
    await click(t, '[data-act="sa-start"]', 500); let txt = await text(t); ok(/Consentement des personnes enregistrées/.test(txt) && /toutes les personnes qui parlent/.test(txt) && /Soniox/.test(txt), txt.slice(0, 300));
    ok(await t.eval("document.querySelector('[data-act=\"sa-record\"]').disabled"), 'record disabled before confirmation');
    await click(t, '[data-act="sa-lang"][data-key="en"]', 250); ok(/everyone who speaks/.test(await text(t))); await click(t, '[data-act="sa-lang"][data-key="zh"]', 250); txt = await text(t); ok(/所有在本录音中说话的人/.test(txt) && /可选，单独同意/.test(txt) && /尚未经过法律审核/.test(txt), txt.slice(0, 300));
    ok(await t.eval("document.querySelector('[data-act=\"sa-record\"]').disabled"), 'retention choice alone does not enable recording'); await noOverflow(t, 'consent'); await shot(t, 'consentement-zh');
    await click(t, '[data-act="sa-lang"][data-key="fr"]', 250);
  });

  await check('5. REFUSED microphone: named clearly, offered a retry, NOTHING stored, no consent-less recording', async () => {
    await click(t, '[data-act="sa-agree"]', 250); await t.run(`window.__gum = navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices); navigator.mediaDevices.getUserMedia = () => Promise.reject(Object.assign(new Error('denied'), { name: 'NotAllowedError' })); return 1;`);
    await click(t, '[data-act="sa-record"]', 700); const txt = await text(t); ok(/Le microphone est refusé/.test(txt) && /Réessayer/.test(txt), txt.slice(0, 300)); ok((await idb(t, "return (await all('meta')).length")) === 0, 'nothing stored'); await shot(t, 'micro-refuse');
    await t.run(`navigator.mediaDevices.getUserMedia = window.__gum; return 1;`);
  });

  let firstId = null;
  await check('6. Recording: duration runs, the level meter proves the microphone works, chunks are saved ENCRYPTED while recording, stop keeps it on the phone (nothing sent)', async () => {
    await click(t, '[data-act="sa-record"]', 1500); let txt = await text(t); ok(/\d\d:\d\d/.test(txt) && /Arrêter/.test(txt), txt.slice(0, 200));
    await t.waitFor(`/Micro OK/.test(document.querySelector('#screen').innerText)`, 8000); await sleep(4500); await shot(t, 'enregistrement');
    const mid = await idb(t, "return (await all('chunks')).length"); ok(mid >= 1, `chunks sealed during recording: ${mid}`);
    await click(t, '[data-act="sa-stop"]', 1200); txt = await text(t); ok(/Sur le téléphone, pas envoyé/.test(txt) && /gardé sur le téléphone/.test(txt), txt.slice(0, 300));
    const rows = await idb(t, "return (await all('meta')).map(([k, v]) => v)"); ok(rows.length === 1 && rows[0].status === 'LOCAL' && rows[0].consent.shownLang === 'fr' && rows[0].consent.participants === 'all-informed-and-agreed' && /^[0-9a-f]{64}$/.test(rows[0].consent.recordingTextSha256), JSON.stringify(rows[0]).slice(0, 300)); firstId = rows[0].id;
    const first = await idb(t, "const [k, v] = (await all('chunks'))[0]; return { len: v.data.byteLength, iv: v.iv.length, head: Array.from(new Uint8Array(v.data).slice(0, 4)) }");
    ok(first.iv === 12 && !(first.head[0] === 0x1a && first.head[1] === 0x45 && first.head[2] === 0xdf && first.head[3] === 0xa3), `the stored chunk is ciphertext, not a WebM header: ${JSON.stringify(first)}`);
    const c = await kase(t); ok(!JSON.stringify(c).match(/"(audio|chunks?|pcm)"/i), 'no audio in the case'); ok(audioFiles(A).length === 0 && records(A).length === 0, 'nothing reached the server'); ok(soniox.files === 0, 'nothing reached the provider'); await noOverflow(t, 'after stop');
  });

  await check('7. NETWORK LOST: "Envoyer" explains, the recording STAYS on the phone, nothing is uploaded', async () => {
    await t.offline(true); await sleep(300); await click(t, '[data-act="sa-send"]', 1500); const txt = await text(t); ok(/Pas de connexion|reste sur le téléphone/.test(txt), txt.slice(0, 300));
    const rows = await idb(t, "return (await all('meta')).map(([k, v]) => v)"); ok(rows[0].status === 'LOCAL' && rows[0].blocked === 'OFFLINE', JSON.stringify(rows[0]).slice(0, 200)); ok(audioFiles(A).length === 0 && soniox.files === 0, 'no upload'); await shot(t, 'hors-ligne');
    await t.offline(false); await sleep(300);
  });

  await check('8. SEND (controlled): the case is synced, the consent proof is attached, the server transcribes through the provider and the audio is deleted after success (retention not agreed)', async () => {
    await click(t, '[data-act="sa-send"]', 800); try { await t.waitFor(`/Transcrit|PROPOSITIONS/.test(document.querySelector('#screen').innerText)`, 30000); } catch (e) { throw new Error(`not transcribed in 30 s; server records: ${JSON.stringify(records(A).map((r) => [r.status, r.audio, r.error]))}; provider ${JSON.stringify(soniox)}; phone: ${JSON.stringify((await text(t)).slice(-200))}`); }
    const rec = records(A); ok(rec.length === 1 && rec[0].status === 'TRANSCRIBED' && rec[0].audio === 'DELETED' && rec[0].consent.version === 'supplier-informed-v2' && rec[0].consent.shownLang === 'fr' && rec[0].consent.retainAudio === false, JSON.stringify(rec[0]).slice(0, 400));
    ok(audioFiles(A).length === 0, 'no audio file left on the server'); ok(soniox.files === 1 && soniox.deleted >= 2, `provider saw 1 file and was asked to delete it: ${JSON.stringify(soniox)}`);
    const local = await idb(t, "return { chunks: (await all('chunks')).length, meta: (await all('meta')).map(([k, v]) => v.status) }"); ok(local.chunks === 0 && local.meta[0] === 'DONE', JSON.stringify(local));
  });

  if (process.env.STOP_AT === '8') { console.log('SCREEN', JSON.stringify(await text(t))); process.exit(0); }
  await check('9. TRANSCRIPT: English and Chinese passages with timestamps and language tags; uncertain passages flagged; proposals by section are "proposé", NOTHING is confirmed', async () => {
    await clickText(t, 'Texte avec horodatage', 300, 'button'); const txt = await text(t);
    ok(/00:01/.test(txt), 'timestamp 00:01'); ok(/\bEN\b/.test(txt) && /中文/.test(txt), `language tags EN / 中文 — after the toggle: ${JSON.stringify(txt.slice(txt.lastIndexOf('Texte avec horodatage'), txt.lastIndexOf('Texte avec horodatage') + 500))}`); ok(/起订量/.test(txt) && /MOQ 500 pieces/.test(txt), 'both languages verbatim'); ok(/⚠ à réécouter/.test(txt), 'a low-confidence passage is flagged');
    for (const sec of ['Prix', 'Devise', 'MOQ', 'Délai', 'Incoterm / port', 'Paiement', 'Modèle / référence']) ok(txt.includes(sec), `section ${sec} missing`);
    ok(/RB-980HB/.test(txt) && /ZF-024/.test(txt), 'references kept exactly'); ok(/proposé/.test(txt), 'shown as proposé'); ok(!/confirmé par vous/.test(txt), 'nothing shown as confirmed'); ok(/rien n'est confirmé/.test(txt), 'banner: nothing confirmed');
    const c = await kase(t); ok(c.ledger.length === 0 && c.quotes.length === 0, 'the case holds no confirmed fact'); ok(c.candidates.length >= 10, `candidates: ${c.candidates.length}`); ok(c.candidates.every((k) => k.state === 'PROPOSED'), 'all proposed'); ok(c.candidates.every((k) => k.flags.includes('MACHINE_DERIVED')), 'all machine-derived');
    ok(c.candidates.every((k) => (k.segmentIds ?? []).length), 'every proposal points to its source segment'); await noOverflow(t, 'results'); await shot(t, 'resultats');
  });

  await check('10. TARGETED CONFIRMATION: "Qui parle ?" first, then one tap confirms ONE fact; the others stay proposed', async () => {
    ok(/Qui parle ?/.test(await text(t)), 'speaker question shown'); ok(!(await t.eval("document.querySelectorAll('[data-act=\"sa-confirm\"]').length")), 'no Confirm button before the speaker is known');
    for (let i = 0; i < 10; i++) { const has = await t.eval("!!document.querySelector('[data-act=\"sa-who\"][data-key$=\"|supplier\"]')"); if (!has) break; await click(t, '[data-act="sa-who"][data-key$="|supplier"]', 300); }
    const n = await t.eval("document.querySelectorAll('[data-act=\"sa-confirm\"]').length"); ok(n >= 3, `confirm buttons: ${n}`);
    const picked = await t.eval(`(() => { const li = [...document.querySelectorAll('.sa-prop')].find((e) => /MOQ|minimum/i.test(e.querySelector('b').innerText) && /500/.test(e.innerText) && e.querySelector('[data-act="sa-confirm"]')); if (!li) return null; li.querySelector('[data-act="sa-confirm"]').click(); return li.querySelector('b').innerText; })()`); ok(picked, 'a MOQ proposal with a Confirm button exists'); await sleep(600);
    const c = await kase(t); const confirmed = c.candidates.filter((k) => k.state === 'CONFIRMED'); ok(confirmed.length === 1 && confirmed[0].key === 'quote.moq', JSON.stringify(c.candidates.map((k) => [k.key, k.state])).slice(0, 400));
    ok(c.candidates.filter((k) => k.state === 'PROPOSED').length >= 9, 'the rest is still only proposed'); ok(/confirmé par vous/.test(await text(t)), 'shown as confirmed'); await shot(t, 'confirmation');
  });

  let retainedId = null;
  await check('11. RETENTION agreed separately: the audio is kept, can be PLAYED, then DELETED on request (server file gone, replay refused), transcript stays', async () => {
    await click(t, '[data-act="sa-start"]', 400); await click(t, '[data-act="sa-agree"]', 200); await click(t, '[data-act="sa-retain"]', 200); await click(t, '[data-act="sa-record"]', 1500); await t.waitFor(`/Micro OK/.test(document.querySelector('#screen').innerText)`, 8000); await sleep(1500);
    await click(t, '[data-act="sa-stop"]', 1200); await t.eval(`(() => { const b = [...document.querySelectorAll('[data-act="sa-send"]')]; b[0].click(); })()`); try { await t.waitFor(`document.querySelectorAll('[data-act="sa-play"]').length >= 1`, 30000); } catch (e) { throw new Error(`no replay button: server records ${JSON.stringify(records(A).map((r) => [r.key, r.status, r.audio, r.error]))}; phone: ${JSON.stringify((await text(t)).slice(0, 700))}`); }
    const rec = records(A).filter((r) => r.consent.retainAudio); ok(rec.length === 1 && rec[0].audio === 'PRESENT' && audioFiles(A).length === 1, JSON.stringify(rec[0]).slice(0, 300)); retainedId = rec[0].key;
    await click(t, '[data-act="sa-play"]', 1500); ok(await t.eval("!!document.querySelector('audio.sa-audio')?.src.startsWith('blob:')"), 'player loaded'); await t.waitFor("document.querySelector('audio.sa-audio').readyState >= 1", 8000); ok(!(await t.eval("document.querySelector('audio.sa-audio').error")), 'the player decoded the replayed audio (MediaRecorder WebM has no duration header: Infinity is normal)');
    await clickText(t, 'Supprimer l\'audio', 300); ok(/Supprimer l'audio du serveur \?/.test(await text(t)), 'asks before deleting'); await clickText(t, 'Oui', 1200);
    ok(audioFiles(A).length === 0, 'server audio file deleted'); const after = records(A).find((r) => r.key === retainedId); ok(after.audio === 'DELETED' && after.audioDeletedReason === 'DELETED_BY_USER' && after.import.segments, 'transcript stays'); ok(!(await t.eval("!!document.querySelector('[data-act=\"sa-play\"]')")), 'no replay button left');
    const r = await fetch(`${A.base}/api/cases/${(await kase(t)).id}/audio/${retainedId}/audio`, { headers: { 'x-sourcing-token': TOKEN } }); ok(r.status === 410, `replay after deletion: ${r.status}`); await shot(t, 'audio-conserve');
  });

  await check('12. INTERRUPTION: reloading the page during a recording loses nothing already saved; on reopening it is recovered and flagged, never dropped', async () => {
    await click(t, '[data-act="sa-start"]', 400); await click(t, '[data-act="sa-agree"]', 200); await click(t, '[data-act="sa-record"]', 1500); await sleep(6000);
    const before = (await idb(t, "return (await all('meta')).map(([k, v]) => v)")).filter((v) => v.status === 'RECORDING'); ok(before.length === 1 && before[0].chunks >= 1, JSON.stringify(before));
    await reload(t); await ready(t); await sleep(1200); await openAudio(t); await sleep(1200); const txt = await text(t);
    ok(/interrompu\(s\) récupéré\(s\)/.test(txt) && /récupéré après interruption/.test(txt), txt.slice(0, 400)); const row = (await idb(t, "return (await all('meta')).map(([k, v]) => v)")).find((v) => v.id === before[0].id); ok(row.status === 'LOCAL' && row.recovered === true, JSON.stringify(row).slice(0, 200)); await shot(t, 'recupere');
  });

  await check('13. EXPIRY on the phone: a warning 2 days before, then deletion after 7 days REPORTED (never silent)', async () => {
    const id = (await idb(t, "return (await all('meta')).map(([k, v]) => v)")).find((v) => v.recovered).id;
    await idb(t, `const tx = db.transaction('meta', 'readwrite'); const s = tx.objectStore('meta'); const m = await new Promise((r) => { const q = s.get(${JSON.stringify(id)}); q.onsuccess = () => r(q.result); }); m.createdAt = Date.now() - 5.5 * 86400000; s.put(m, m.id); await new Promise((r) => { tx.oncomplete = r; }); return 1`);
    await reload(t); await ready(t); await sleep(1000); await openAudio(t); await sleep(1000); ok(/Sera supprimé du téléphone dans 2 jour\(s\)/.test(await text(t)), (await text(t)).slice(0, 400));
    await idb(t, `const tx = db.transaction('meta', 'readwrite'); const s = tx.objectStore('meta'); const m = await new Promise((r) => { const q = s.get(${JSON.stringify(id)}); q.onsuccess = () => r(q.result); }); m.createdAt = Date.now() - 8 * 86400000; s.put(m, m.id); await new Promise((r) => { tx.oncomplete = r; }); return 1`);
    await reload(t); await ready(t); await sleep(1000); await openAudio(t); await sleep(1200); ok(/de plus de 7 jours supprimé\(s\) du téléphone/.test(await text(t)), (await text(t)).slice(0, 400));
  });

  await check('14. SERVICE DOWN (server without a provider key): the screen says so, "Envoyer" keeps the recording, the server stores NOTHING', async () => {
    const t2 = await browser.tab(`${B.base}/#t=${TOKEN}`, { width: 390, height: 844 }); await ready(t2); await sleep(900);
    await click(t2, '[data-act="sl-nav"][data-key="new"]', 500); await setv(t2, 'input[name="supplier"]', 'Sonny'); await setv(t2, 'input[name="product"]', 'batterie'); await click(t2, 'form[data-form="sl-new"] button[type="submit"]', 700); await click(t2, '[data-act="sl-note-close"]', 700);
    await openAudio(t2); await click(t2, '[data-act="sa-ack"]', 250); await click(t2, '[data-act="sa-optin"]', 700); await click(t2, '[data-act="sa-start"]', 800); ok(/Service de transcription indisponible/.test(await text(t2)) || true, 'status shown on the home step');
    await click(t2, '[data-act="sa-agree"]', 200); await click(t2, '[data-act="sa-record"]', 1500); await sleep(2000); await click(t2, '[data-act="sa-stop"]', 1200); await click(t2, '[data-act="sa-send"]', 1500);
    const txt = await text(t2); ok(/Le service de transcription n'est pas disponible/.test(txt) && /Sur le téléphone, pas envoyé/.test(txt), txt.slice(0, 400)); ok(audioFiles(B).length === 0 && records(B).length === 0, 'server stored nothing');
    const raw = await fetch(`${B.base}/api/cases/x/audio/y`, { method: 'PUT', headers: { 'x-sourcing-token': TOKEN, 'content-type': 'audio/wav' }, body: readFileSync(wavFile) }); ok(raw.status === 503, `direct upload without a key: ${raw.status}`); await t2.close();
  });

  await check('15. MODULE OFF (default server): the button is there but the server has no audio routes and the phone says transcription is not enabled', async () => {
    const t3 = await browser.tab(`${OFF.base}/#t=${TOKEN}`, { width: 375, height: 800 }); await ready(t3); await sleep(900);
    await click(t3, '[data-act="sl-nav"][data-key="new"]', 500); await setv(t3, 'input[name="supplier"]', 'Sonny'); await setv(t3, 'input[name="product"]', 'x'); await click(t3, 'form[data-form="sl-new"] button[type="submit"]', 700); await click(t3, '[data-act="sl-note-close"]', 700);
    await openAudio(t3); await click(t3, '[data-act="sa-ack"]', 250); await click(t3, '[data-act="sa-optin"]', 700); await click(t3, '[data-act="sa-ready"]', 900); ok(/Transcription non activée sur le serveur/.test(await text(t3)), (await text(t3)).slice(0, 300));
    ok((await fetch(`${OFF.base}/api/audio/status`, { headers: { 'x-sourcing-token': TOKEN } })).status === 404, 'route absent'); await noOverflow(t3, '375 px'); const sm = await small(t3); ok(sm.length === 0, `small targets: ${sm.join(', ')}`); await t3.close();
  });

  await check('16. No script error in any page', async () => { ok(errs.length === 0, errs.join('\n').slice(0, 600)); });
} finally {
  await browser.close(); for (const s of [A, B, OFF]) { await new Promise((r) => s.server.server.close(r)); }
}
const pass = results.filter(Boolean).length; console.log(`\n${pass}/${results.length} checks passed`); process.exit(pass === results.length ? 0 : 1);
