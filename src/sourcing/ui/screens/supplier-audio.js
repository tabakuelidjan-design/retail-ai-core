// "Enregistrer la conversation": the field assistant for a recorded supplier conversation, inside the active supplier's sheet.
//   consent (FR / EN / 中文, separate optional retention) -> record (live level, duration) -> sealed on the phone (encrypted, chunked) -> controlled send to Nordla -> transcript (EN/中文 with times,
//   uncertain passages flagged) -> proposals by section, NEVER confirmed by themselves -> targeted confirmation -> replay / deletion when the audio is kept -> expiry warnings.
// Nothing here calls the transcription provider (the server does, when it is configured) and nothing leaves the phone without the owner's tap. The module is OFF until the owner switches it on
// (after checking the legal obligations for the intended use): no real conversation is recorded before that.
import { RECORDING_TEXTS, RETAIN_TEXTS, NOT_LEGAL_NOTE, CONSENT_VERSION, CONSENT_PARTICIPANTS, CONSENT_TRANSMISSION, LANGS } from '../../core/supplier-audio-consent.js';
import { segmentsToEvents, sectionOf, SECTION_ORDER } from '../../core/supplier-audio.js';
import { describeFact } from '../../core/candidate-view.js';
import { createVault, idbBackend, memoryBackend, selfTest } from '../audio-vault.js';
import { createRecorder, ERRORS } from '../audio-recorder.js';
import { createAudioSync, REASONS, STATUS_FR } from '../audio-sync.js';
import { pageBar, flashHtml } from './nx.js';

const esc = (x) => String(x ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const OPT_KEY = 'nordla.supplierAudio.optIn';
const LANG_NAME = { fr: 'Français', en: 'English', zh: '中文' };
const mmss = (t) => `${String(Math.floor(t / 60)).padStart(2, '0')}:${String(Math.floor(t % 60)).padStart(2, '0')}`;
const isZh = (t) => /[㐀-鿿]/.test(t);
const sha256Hex = async (text) => Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text))), (b) => b.toString(16).padStart(2, '0')).join('');
const btn = (label, act, key = '', cls = '', extra = '') => `<button type="button" class="nx-btn ${cls}" data-act="${act}"${key !== '' ? ` data-key="${esc(key)}"` : ''}${extra}>${label}</button>`;
const check = (on, label, act, key) => `<button type="button" class="sa-check" role="checkbox" aria-checked="${on}" data-act="${act}" data-key="${esc(key)}"><span class="sa-box">${on ? '✓' : ''}</span><span>${label}</span></button>`;
const when = (ms) => new Date(ms).toLocaleString('fr-BE', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });

export function createSupplierAudioUi(ctx, deps = {}) {
  const { ls } = ctx;
  const ui = { step: 'home', lang: 'fr', agree: false, retain: false, secure: null, ready: null, items: [], rec: null, flash: '', confirmDel: null, confirmSrv: null, play: {}, busy: new Set(), open: {}, loaded: false, caseId: null, error: null };
  let vault = null; let recorder = null; let sync = null; const pollTimers = new Map(); const pollCount = new Map();

  function boot() {
    if (vault || ui.secure) return;
    globalThis.addEventListener?.('online', () => { void checkPending(); });
    const idb = deps.indexedDB ?? globalThis.indexedDB; const backend = deps.backend ?? (idb ? idbBackend(idb) : null);
    ui.secure = { ok: false, reasons: ['en cours de vérification'], limits: [] };
    selfTest({ backend }).then((r) => {
      ui.secure = r;
      if (r.ok) {
        vault = createVault({ backend });
        recorder = createRecorder({ vault, onUpdate: (s) => { ui.rec = s; if (s.state === 'stopped') { ui.step = 'home'; ui.flash = s.stopReason === 'USER' ? ui.flash : `Enregistrement interrompu (${({ MIC_LOST: 'microphone perdu', MAX_DURATION: 'durée maximale atteinte (30 min)', STORAGE_FAILED: 'stockage' })[s.stopReason] ?? s.stopReason}) : ce qui a été enregistré est gardé sur le téléphone.`; void refresh(); } else if (s.state === 'error') void refresh(); else ctx.render(); } });
        sync = createAudioSync({ vault, authHeaders: () => ctx.authHeaders(), syncCase: (id) => ctx.syncCase(id) });
        return afterBoot();
      }
      ctx.render(); return undefined;
    });
  }
  async function afterBoot() {
    const rec = await vault.recoverInterrupted(); if (rec.length) ui.flash = `${rec.length} enregistrement(s) interrompu(s) récupéré(s) : rien n'a été perdu (au plus les dernières secondes).`;
    const gone = await vault.purgeExpired(); if (gone.length) ui.flash = `${ui.flash ? `${ui.flash} ` : ''}${gone.length} enregistrement(s) de plus de 7 jours supprimé(s) du téléphone.`;
    await refresh(); void checkPending();
  }
  async function refresh() { if (!vault) return; ui.items = await vault.list(); ui.loaded = true; ctx.render(); }
  async function readiness() { if (!sync) return; ui.ready = await sync.readiness(); ctx.render(); }
  const optedIn = () => Boolean(ls.get(OPT_KEY, null));

  // ---- results: collect, apply to the case, never confirm -------------------------------------------------------------------------------------------------------------------------
  async function checkPending() {
    if (!sync || !ctx.S.online) return;
    for (const it of ui.items.filter((x) => x.status === 'SENT')) await collect(it.id);
  }
  async function collect(itemId) {
    const r = await sync.check(itemId); const it = await vault.get(itemId); if (!it) return;
    if (r.state === 'TRANSCRIBED') return applyRecord(it, r.record);
    if (r.state === 'FAILED') { await vault.patch(itemId, { status: 'FAILED', serverStatus: r.record?.status, error: r.record?.error ?? null }); return refresh(); }
    if (r.state === 'PENDING' || r.state === 'UNREACHABLE') { // never give up silently: the recording was sent, so keep asking (calmer when the server cannot be reached)
      const n = (pollCount.get(itemId) ?? 0) + 1; pollCount.set(itemId, n); clearTimeout(pollTimers.get(itemId));
      if (n < 200) pollTimers.set(itemId, setTimeout(() => collect(itemId), r.state === 'PENDING' ? 2500 : 8000));
      else await vault.patch(itemId, { blocked: 'UNREACHABLE' });
      if (r.state === 'UNREACHABLE' && n === 3) { ui.flash = "Le serveur ne répond pas pour le moment : l'enregistrement est bien envoyé, la transcription sera récupérée dès que possible."; ctx.render(); }
    }
    return undefined;
  }
  async function applyRecord(it, record) {
    if (it.convId && ctx.caseOf(it.caseId)?.conversations?.some((x) => x.id === it.convId)) return; // already applied (idempotent)
    const c = ctx.caseOf(it.caseId); if (!c) return;
    ctx.commit(it.caseId, [{ type: 'CONVERSATION_START', supplierRef: c.supplier?.name ?? null, lang: 'auto' }]);
    const conv = ctx.caseOf(it.caseId).conversations.at(-1);
    const segs = record.import.segments;
    ctx.commit(it.caseId, [...segmentsToEvents(segs, { convId: conv.id, provider: record.import.provider, version: record.import.model, sessionId: it.id, receivedAtMs: it.createdAt }), { type: 'TURN_CLOSE', convId: conv.id, by: 'BATCH_END' }, { type: 'CONVERSATION_FINISH', convId: conv.id }]);
    await vault.patch(it.id, { status: 'DONE', convId: conv.id, appliedAt: Date.now(), segInfo: segs.map((s) => ({ startSec: s.startSec, minConfidence: s.minConfidence })), uncertainties: (record.import.analysis?.uncertainties ?? []).map((u) => ({ type: u.type, startSec: u.startSec ?? null, note: u.note })), serverRetained: Boolean(record.consent?.retainAudio), expiry: record.expiry ?? null });
    await vault.dropAudio(it.id); // the transcript is in the case: the local audio has done its job (the server may hold its own copy only if keeping was agreed)
    ui.flash = 'Transcription reçue : les informations ci-dessous sont des PROPOSITIONS à vérifier.'; await refresh();
  }

  // ---- screen --------------------------------------------------------------------------------------------------------------------------------------------------------------
  function html(caseId) {
    if (ui.caseId !== caseId) { ui.caseId = caseId; ui.step = 'home'; ui.agree = false; ui.retain = false; }
    boot(); const c = ctx.caseOf(caseId); const supplier = c?.supplier?.name ?? c?.identity?.workingName ?? 'ce fournisseur';
    const flash = ui.flash; // kept until the next tap, so a re-render never swallows the message
    const mine = ui.items.filter((x) => x.caseId === caseId);
    let body;
    if (!ui.secure?.ok) body = ui.secure && ui.secure.reasons[0] !== 'en cours de vérification' ? blocked(ui.secure) : '<p class="nx-hint">Vérification de la protection du stockage…</p>';
    else if (!optedIn()) body = optInCard();
    else if (ui.step === 'consent') body = consentStep(supplier);
    else if (ui.step === 'record') body = recordStep();
    else body = homeStep(supplier, mine);
    return `<div class="nx sa">${pageBar({ title: 'Enregistrer la conversation', sub: supplier, back: { act: 'sa-close', key: caseId, label: 'Retour au fournisseur' } })}${flashHtml(flash)}${ui.error ? `<p class="nx-flash" role="alert">${esc(ui.error)}</p>` : ''}${body}${ui.step === 'home' && ui.secure?.ok && optedIn() ? resultsHtml(caseId, mine) : ''}</div>`;
  }
  const blocked = (s) => `<section class="sa-card sa-bad"><h3>Enregistrement désactivé</h3><p>La protection du stockage sur ce téléphone n'est pas garantie :</p><ul>${s.reasons.map((r) => `<li>${esc(r)}</li>`).join('')}</ul><p class="nx-hint">Aucune vraie conversation n'est enregistrée tant que ce test échoue. Rien n'a été enregistré ni envoyé.</p></section>`;
  const optInCard = () => `<section class="sa-card"><h3>Fonction à activer</h3><p>L'enregistrement de conversations avec des fournisseurs concerne la vie privée des personnes enregistrées (y compris l'envoi de leur voix à un service à l'étranger). Avant tout usage réel, vérifiez les obligations qui s'appliquent à votre cas (Belgique, Chine, accord avec le service de transcription).</p>${check(ui.ack === true, "Je confirme avoir vérifié ces obligations pour l'usage prévu.", 'sa-ack', '1')}<div class="nx-acts">${btn('Activer sur ce téléphone', 'sa-optin', '', 'pri', ui.ack === true ? '' : ' disabled')}</div><p class="nx-hint">Les textes de consentement en anglais et en chinois sont des traductions de travail, non validées juridiquement.</p></section>`;

  function homeStep(supplier, mine) {
    const limits = ui.secure.limits.map((l) => `<li>${esc(l)}</li>`).join('');
    const r = ui.ready; const net = r == null ? '' : r.offline || r.unreachable ? '<p class="sa-state off">Hors ligne : un enregistrement restera sur le téléphone jusqu\'à l\'envoi.</p>' : !r.enabled ? '<p class="sa-state off">Transcription non activée sur le serveur : les enregistrements restent sur le téléphone.</p>' : !r.accepting ? '<p class="sa-state off">Service de transcription indisponible : les enregistrements restent sur le téléphone.</p>' : '<p class="sa-state on">Service de transcription prêt.</p>';
    return `<section class="sa-card"><button type="button" class="sa-big" data-act="sa-start">● Enregistrer la conversation</button>${net}<p class="nx-hint">Avec ${esc(supplier)}. Rien ne part sans votre accord : l'audio est d'abord gardé, chiffré, sur ce téléphone.</p><div class="nx-acts">${btn('Vérifier le service', 'sa-ready', '', 'ghost')}</div><button type="button" class="nx-link" data-act="sa-toggle" data-key="limits" aria-expanded="${Boolean(ui.open.limits)}">${ui.open.limits ? '▾' : '▸'} Limites de la protection</button>${ui.open.limits ? `<ul>${limits}</ul>` : ''}</section>${mine.length ? `<h3 class="nx-h3">Enregistrements</h3><ul class="sa-list">${mine.map(itemRow).join('')}</ul>` : ''}`;
  }
  function consentStep() {
    const L = ui.lang; const tabs = LANGS.map((l) => `<button type="button" role="tab" class="sa-tab" aria-selected="${L === l}" data-act="sa-lang" data-key="${l}">${LANG_NAME[l]}</button>`).join('');
    return `<section class="sa-card"><h3>Consentement des personnes enregistrées</h3><p class="nx-hint">Montrez ce texte aux personnes concernées, dans leur langue.</p><div class="sa-tabs" role="tablist">${tabs}</div><p class="sa-text" lang="${L}">${esc(RECORDING_TEXTS[L])}</p>${check(ui.agree, 'Toutes les personnes qui parlent ont été informées et sont d\'accord (enregistrement et envoi à Soniox).', 'sa-agree', '1')}<hr><p class="sa-text sa-opt" lang="${L}">${esc(RETAIN_TEXTS[L])}</p>${check(ui.retain, 'Conserver aussi l\'audio 30 jours (réécoute).', 'sa-retain', '1')}<p class="nx-hint">${esc(NOT_LEGAL_NOTE[L])}</p><div class="nx-acts">${btn('Annuler', 'sa-cancel', '', 'ghost')}${btn('Commencer l\'enregistrement', 'sa-record', '', 'pri', ui.agree ? '' : ' disabled')}</div></section>`;
  }
  function recordStep() {
    const s = ui.rec ?? { state: 'asking', elapsedSec: 0, level: 0 };
    if (s.state === 'error') return `<section class="sa-card sa-bad"><h3>${s.error === 'STORAGE_FAILED' ? 'Stockage' : 'Microphone'}</h3><p>${esc(ERRORS[s.error] ?? 'Erreur.')}</p><div class="nx-acts">${btn('Réessayer', 'sa-record', '', 'pri')}${btn('Retour', 'sa-cancel', '', 'ghost')}</div></section>`;
    const micMsg = s.micOk ? '<span class="sa-state on">Micro OK : le son est bien reçu</span>' : s.noSignal ? '<span class="sa-state off">Aucun son détecté : parlez, ou vérifiez le micro</span>' : '<span class="sa-state">Test du micro…</span>';
    return `<section class="sa-card sa-rec"><div class="sa-time" role="timer" aria-live="off">${mmss(s.elapsedSec ?? 0)}</div><div class="sa-meter" aria-label="Niveau sonore"><i style="width:${Math.round((s.level ?? 0) * 100)}%"></i></div>${micMsg}<p class="nx-hint">Enregistrement sur le téléphone, chiffré, sans envoi. Il est sauvegardé toutes les quelques secondes.</p><div class="nx-acts">${btn('■ Arrêter', 'sa-stop', '', 'pri')}</div></section>`;
  }
  function itemRow(it) {
    const ex = vault ? vault.expiry(it) : null; const st = STATUS_FR[it.status] ?? it.status; const warn = it.status !== 'DONE' && ex?.warning ? `<p class="sa-warn">⚠ Sera supprimé du téléphone dans ${ex.daysLeft} jour(s) s'il n'est pas envoyé.</p>` : '';
    const why = it.blocked ? `<p class="sa-state off">${esc(REASONS[it.blocked] ?? it.blocked)}</p>` : '';
    const acts = [];
    if (it.status === 'LOCAL' || it.status === 'FAILED' && !it.serverKey) acts.push(btn('Envoyer', 'sa-send', it.id, 'pri'));
    if (it.status === 'FAILED' && it.serverKey) acts.push(btn('Relancer la transcription', 'sa-retry', it.id, 'pri'));
    if (it.status === 'SENT') acts.push(btn('Voir si c\'est prêt', 'sa-collect', it.id, ''));
    if (it.status !== 'SENDING') acts.push(btn(it.status === 'DONE' ? 'Retirer de la liste' : 'Supprimer', 'sa-del', it.id, 'ghost'));
    const confirm = ui.confirmDel === it.id ? `<div class="sa-confirm"><p>Supprimer cet enregistrement du téléphone ? ${it.status === 'LOCAL' || it.status === 'FAILED' ? 'Il n\'a pas été transcrit : il sera perdu.' : ''}</p><div class="nx-acts">${btn('Oui, supprimer', 'sa-del-yes', it.id, 'pri')}${btn('Non', 'sa-del-no', '', 'ghost')}</div></div>` : '';
    return `<li class="sa-item"><b>${esc(when(it.createdAt))}</b> · ${mmss(it.durationSec || 0)} · ${esc(st)}${it.recovered ? ' · <i>récupéré après interruption</i>' : ''}${warn}${why}<div class="nx-acts">${acts.join('')}</div>${confirm}</li>`;
  }

  function resultsHtml(caseId, mine) {
    const c = ctx.caseOf(caseId); if (!c) return '';
    const done = mine.filter((x) => x.status === 'DONE' && x.convId); if (!done.length) return '';
    return done.map((it) => {
      const conv = c.conversations.find((x) => x.id === it.convId); if (!conv) return `<p class="nx-hint">La conversation de cet enregistrement n'est plus dans le dossier.</p>`;
      const turns = conv.items.map((turn) => {
        const segs = (turn.segments ?? []).map((sg) => { const info = it.segInfo?.find((i) => Math.abs(i.startSec - sg.startTime) < 0.01); const low = info && info.minConfidence < 0.7; return `<p class="sa-seg"><span class="sa-ts">${mmss(sg.startTime ?? 0)}</span> <span class="sa-lg">${isZh(sg.text) ? '中文' : 'EN'}</span> <span lang="${isZh(sg.text) ? 'zh' : 'en'}">${esc(sg.text)}</span>${low ? ' <span class="sa-warn" title="Reconnaissance peu sûre">⚠ à réécouter</span>' : ''}</p>`; }).join('');
        const who = turn.speaker === 'unknown' ? `<div class="sa-who"><span>Qui parle ?</span>${btn('Fournisseur', 'sa-who', `${conv.id}|${turn.id}|supplier`, '')}${btn('Moi', 'sa-who', `${conv.id}|${turn.id}|me`, '')}</div>` : `<p class="nx-hint">${turn.speaker === 'supplier' ? 'Dit par le fournisseur' : 'Dit par vous'}</p>`;
        return `<div class="sa-turn">${segs}${who}</div>`;
      }).join('');
      const cands = (c.candidates ?? []).filter((k) => k.convId === conv.id && ['PROPOSED', 'CONFIRMED', 'CORRECTED'].includes(k.state));
      const bySection = SECTION_ORDER.map((sec) => [sec, cands.filter((k) => sectionOf(k.key) === sec)]).filter(([, l]) => l.length);
      const props = bySection.map(([sec, list]) => `<h4>${esc(sec)}</h4><ul class="sa-props">${list.map((k) => propRow(c, conv, k)).join('')}</ul>`).join('') || '<p class="nx-hint">Aucune information commerciale n\'a été reconnue dans cette conversation.</p>';
      const unc = (it.uncertainties ?? []).filter((u) => u.type !== 'DIVERGING_VALUES' || true).map((u) => `<li>${u.startSec !== null ? `<b>${mmss(u.startSec)}</b> ` : ''}${esc(u.note)}</li>`).join('');
      return `<section class="sa-card"><h3>Conversation du ${esc(when(it.createdAt))}</h3><p class="sa-banner">Propositions de la machine : <b>rien n'est confirmé</b> tant que vous ne l'avez pas décidé.</p>${props}${unc ? `<h4>À réécouter ou à vérifier</h4><ul class="sa-unc">${unc}</ul>` : ''}<button type="button" class="nx-link" data-act="sa-toggle" data-key="text:${esc(it.id)}" aria-expanded="${Boolean(ui.open[`text:${it.id}`])}">${ui.open[`text:${it.id}`] ? '▾' : '▸'} Texte avec horodatage</button>${ui.open[`text:${it.id}`] ? turns : ''}${serverBox(it)}<div class="nx-acts">${btn('Toutes les informations du dossier', 'sa-facts', caseId, 'ghost')}</div></section>`;
    }).join('');
  }
  function propRow(c, conv, k) {
    const d = describeFact(k, 'fr'); const turn = conv.items.find((t) => t.id === k.itemId); const unknown = turn?.speaker === 'unknown';
    const sg = (k.segmentIds ?? []).map((id) => turn?.segments?.find((s) => s.id === id)).filter(Boolean)[0];
    const flags = (k.flags ?? []).filter((f) => !['MACHINE_DERIVED'].includes(f)).join(', ');
    const state = k.state === 'PROPOSED' ? '<span class="sa-chip prop">proposé</span>' : '<span class="sa-chip ok">confirmé par vous</span>';
    const act = k.state !== 'PROPOSED' ? '' : k.needsCorrection ? '<p class="sa-warn">Chiffre ambigu : corrigez-le dans les informations du dossier.</p>' : unknown ? '<p class="nx-hint">Dites d\'abord qui parle (dans « Texte avec horodatage »).</p>' : btn('Confirmer', 'sa-confirm', k.id, 'pri');
    return `<li class="sa-prop"><div><b>${esc(d.label)}</b> : ${esc(d.valueText)} ${state}</div>${sg ? `<p class="sa-src">${mmss(sg.startTime ?? 0)} « ${esc(sg.text)} »</p>` : ''}${flags ? `<p class="nx-hint">${esc(flags)}</p>` : ''}${act}</li>`;
  }
  function serverBox(it) {
    const ex = it.expiry; const parts = [];
    if (ex?.warning) parts.push(`<p class="sa-warn">⚠ L'audio sera supprimé du serveur le ${esc(new Date(ex.warning.at).toLocaleDateString('fr-BE'))}.</p>`);
    if (it.serverRetained && it.serverAudio !== 'DELETED') {
      parts.push(`<div class="nx-acts">${btn('▶ Réécouter', 'sa-play', it.id, '')}${btn('Supprimer l\'audio', 'sa-srv', `${it.id}|audio`, 'ghost')}</div>`);
      if (ui.play[it.id]) parts.push(`<audio controls src="${esc(ui.play[it.id])}" class="sa-audio"></audio>`);
    }
    if (it.serverKey && it.serverTranscript !== 'PURGED') parts.push(`<div class="nx-acts">${btn('Supprimer la transcription du serveur', 'sa-srv', `${it.id}|transcript`, 'ghost')}${btn('Tout effacer (demande d\'effacement)', 'sa-srv', `${it.id}|everything`, 'ghost')}</div>`);
    if (ui.confirmSrv?.startsWith(`${it.id}|`)) { const scope = ui.confirmSrv.split('|')[1]; parts.push(`<div class="sa-confirm"><p>${scope === 'everything' ? 'Effacer audio ET transcription du serveur ? Les informations déjà dans votre dossier restent.' : scope === 'audio' ? 'Supprimer l\'audio du serveur ?' : 'Supprimer la transcription du serveur ?'}</p><div class="nx-acts">${btn('Oui', 'sa-srv-yes', ui.confirmSrv, 'pri')}${btn('Non', 'sa-srv-no', '', 'ghost')}</div></div>`); }
    return parts.join('');
  }

  // ---- events --------------------------------------------------------------------------------------------------------------------------------------------------------------
  async function handle(act, key, t, val) {
    if (!act.startsWith('sa-')) return false;
    ui.error = null; if (!['sa-close', 'sa-ack', 'sa-lang', 'sa-agree', 'sa-retain', 'sa-toggle'].includes(act)) ui.flash = '';
    try {
      switch (act) {
        case 'sa-close': await recorder?.stop(); ctx.go({ name: 'case', caseId: key, tab: 'sum', sub: null }); return true;
        case 'sa-ack': ui.ack = !ui.ack; break;
        case 'sa-optin': if (ui.ack) { ls.set(OPT_KEY, { at: Date.now() }); } break;
        case 'sa-ready': await readiness(); return true;
        case 'sa-start': ui.step = 'consent'; ui.agree = false; ui.retain = false; void readiness(); break;
        case 'sa-cancel': ui.step = 'home'; recorder?.reset(); break;
        case 'sa-lang': ui.lang = key; break;
        case 'sa-toggle': ui.open[key] = !ui.open[key]; break;
        case 'sa-agree': ui.agree = !ui.agree; break;
        case 'sa-retain': ui.retain = !ui.retain; break;
        case 'sa-record': await startRecording(); return true;
        case 'sa-stop': await recorder.stop('USER'); ui.step = 'home'; ui.flash = 'Enregistrement gardé sur le téléphone, chiffré. Envoyez-le quand vous voulez.'; await refresh(); return true;
        case 'sa-send': await doSend(key); return true;
        case 'sa-retry': { const r = await sync.retry(key); ui.flash = r.ok ? 'Transcription relancée.' : "Impossible de relancer (l'audio n'est peut-être plus sur le serveur : envoyez-le à nouveau)."; await vault.patch(key, { status: r.ok ? 'SENT' : 'FAILED' }); await refresh(); if (r.ok) void collect(key); return true; }
        case 'sa-collect': await collect(key); return true;
        case 'sa-del': ui.confirmDel = key; break;
        case 'sa-del-no': ui.confirmDel = null; break;
        case 'sa-del-yes': await vault.remove(ui.confirmDel); ui.confirmDel = null; ui.flash = 'Supprimé du téléphone.'; await refresh(); return true;
        case 'sa-who': { const [convId, itemId, speaker] = key.split('|'); ctx.commit(ui.caseId, [{ type: 'CONVERSATION_ATTRIBUTE', convId, itemId, speaker }]); break; }
        case 'sa-confirm': try { ctx.commit(ui.caseId, [{ type: 'CANDIDATE_CONFIRM', id: key }]); } catch (e) { ui.error = /who spoke|speaker/i.test(e.message) ? "Dites d'abord qui parle." : /needs a correction/.test(e.message) ? 'Ce chiffre est ambigu : corrigez-le avant de le confirmer.' : /conflict/.test(e.message) ? 'Cette information contredit une information du dossier : décidez-le dans les informations du dossier.' : `Impossible (${e.message}).`; } break;
        case 'sa-facts': ctx.go({ name: 'case', caseId: key, tab: 'facts', sub: null }); return true;
        case 'sa-play': { const r = await sync.replayUrl(key); if (r.ok) ui.play[key] = URL.createObjectURL(r.blob); else ui.error = r.status === 410 ? "L'audio n'est plus conservé sur le serveur." : 'Réécoute impossible pour le moment.'; break; }
        case 'sa-srv': ui.confirmSrv = key; break;
        case 'sa-srv-no': ui.confirmSrv = null; break;
        case 'sa-srv-yes': { const [id, scope] = key.split('|'); const r = await sync.erase(id, scope); ui.confirmSrv = null; ui.error = r.ok ? null : 'Suppression impossible pour le moment (hors ligne ?).'; if (r.ok) { await vault.patch(id, { serverAudio: scope !== 'transcript' ? 'DELETED' : undefined, serverTranscript: scope !== 'audio' ? 'PURGED' : undefined, serverRetained: scope !== 'transcript' ? false : undefined }); delete ui.play[id]; ui.flash = scope === 'everything' ? 'Demande d\'effacement exécutée sur le serveur.' : 'Supprimé du serveur.'; await refresh(); return true; } break; }
        default: return false;
      }
    } catch (e) { console.error(e); ui.error = `Impossible : ${e.message}`; }
    ctx.render(); return true;
  }
  async function startRecording() {
    const wording = RECORDING_TEXTS[ui.lang]; const retainWording = RETAIN_TEXTS[ui.lang];
    const consent = { version: CONSENT_VERSION, participants: CONSENT_PARTICIPANTS, transmission: CONSENT_TRANSMISSION, shownLang: ui.lang, recordingTextSha256: await sha256Hex(wording), retainAudio: ui.retain, retainTextSha256: ui.retain ? await sha256Hex(retainWording) : null, retainShownLang: ui.retain ? ui.lang : null, confirmedAt: Date.now() };
    ui.step = 'record'; ui.rec = { state: 'asking', elapsedSec: 0, level: 0 }; ctx.render();
    const c = ctx.caseOf(ui.caseId); const r = await recorder.start({ caseId: ui.caseId, consent, langs: ['zh', 'en'], terms: [c?.identity?.identifiers?.model].filter(Boolean) });
    if (!r.ok) { ui.rec = { state: 'error', error: r.error }; }
    ctx.render();
  }
  async function doSend(id) {
    ui.busy.add(id); await vault.patch(id, { status: 'SENDING' }); await refresh();
    const r = await sync.send(id, { online: Boolean(ctx.S.online), authed: Boolean(ctx.S.token), role: ctx.S.role ?? null });
    ui.busy.delete(id);
    ui.flash = r.ok ? 'Envoyé. La transcription arrive dans un instant.' : (REASONS[r.reasons?.[0]] ?? "Envoi impossible : l'enregistrement reste sur le téléphone.");
    await refresh(); if (r.ok) void collect(id);
  }
  return { html, handle, refresh, checkPending, get state() { return ui; }, _vault: () => vault };
}
