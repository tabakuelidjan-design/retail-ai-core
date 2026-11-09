'use strict';
// Nordla Créateur — plain DOM, no framework, strict CSP (no inline styles). Every state shown comes from the server.
// The user chooses a product and a variant and asks for a visual. The source photo is retrieved by Nordla: this screen never
// shows it for selection, confirmation or approval. Only the finished result is presented, for accept / revision / reject.

function h(tag, attrs, ...children) {
  const el = document.createElement(tag);
  if (attrs) for (const [k, v] of Object.entries(attrs)) {
    if (k === 'class') { if (v != null) el.className = v; }
    else if (k === 'on' && v) for (const [ev, fn] of Object.entries(v)) el.addEventListener(ev, fn);
    else if (v === true) el.setAttribute(k, '');
    else if (v != null && v !== false) el.setAttribute(k, v);
  }
  for (const c of children.flat(Infinity)) if (c != null) el.append(c.nodeType ? c : document.createTextNode(String(c)));
  return el;
}
// HOSTED: the page carries the HttpOnly session cookie, and every change carries the CSRF token (cookie __Host-nordla_creator_csrf) in x-nordla-csrf. A local demo server has neither: nothing is sent.
// (hosted: __Host-nordla_creator_csrf; the local loopback mode of the same server: nordla_dev_creator_csrf)
const CSRF_COOKIES = ['__Host-nordla_creator_csrf', 'nordla_dev_creator_csrf'];
const csrf = () => { for (const part of String(document.cookie).split(';')) { const i = part.indexOf('='); if (i > 0 && CSRF_COOKIES.includes(part.slice(0, i).trim())) return part.slice(i + 1).trim(); } return ''; };
const api = async (path, body) => {
  const r = await fetch(path, body ? { method: 'POST', credentials: 'same-origin', headers: { 'content-type': 'application/json', ...(csrf() ? { 'x-nordla-csrf': csrf() } : {}) }, body: JSON.stringify(body) } : { credentials: 'same-origin' });
  const j = await r.json().catch(() => ({}));
  const code = typeof j?.error === 'string' ? j.error : j?.error?.code;
  if (r.status === 401 && code === 'SESSION_INVALID') state.needLogin = true;
  if (!r.ok) throw Object.assign(new Error(code || `HTTP ${r.status}`), { code, body: j });
  return j;
};

const state = { source: 'catalog', upload: null, uploadForm: { title: '', price: '', variant: '', features: '' }, uploadBusy: false, status: null, products: [], productId: null, variantId: null, objective: 'Faire découvrir ce produit aux clients de la boutique, pour une publication Instagram.', audience: '', occasion: '', offer: '', audienceUnknown: false,
  creations: [], currentId: null, revising: false, revisionNote: '', error: null, busy: false, needLogin: false, loginError: '' };
const STATUS_LABEL = { AWAITING_AUTHORIZATION: 'En attente de votre autorisation', AWAITING_IMAGE_AUTHORIZATION: 'Concept prêt — autorisation de l’image', CANCELLED: 'Annulé', RUNNING: 'Création en cours…', READY: 'Résultat prêt', REFUSED: 'Création refusée', NO_RESULT: 'Aucun résultat retenu', FAILED: 'Échec' };
const isLive = () => state.status?.live_local === true;
const DECISION_LABEL = { ACCEPTED: 'Accepté — non publié', REVISION_REQUESTED: 'Révision demandée', REJECTED: 'Rejeté' };
const REFUSAL = { NO_VERIFIED_SOURCE_IMAGE: 'Nordla n’a trouvé aucune photo vérifiée liée à cette variante. Aucun visuel n’est créé : ajoutez une photo de cette variante dans le catalogue, ou importez votre propre photo (onglet « Importer une photo »).',
  PHOTO_NOT_USABLE: 'La photo de ce produit ne peut pas être détourée fidèlement (fond non uni ou produit mal séparé du fond). Aucune dépense n’a été proposée. Importez une photo du même produit sur fond blanc uni ou transparent (onglet « Importer une photo »).',
  BUDGET_CEILING_TOO_LOW: 'Le plafond de cette phase est insuffisant pour le pire cas du prochain appel : rien n’a été envoyé pour cet appel. Les dépenses déjà faites restent comptées. Aucune relance automatique.',
  CANCELLED_BY_ADMIN: 'Création annulée par vous.', SPEND_NOT_RESERVED: 'La dépense n’a pas pu être réservée (plafond mensuel ou par tentative).',
  PROCESSING_NOT_AUTHORIZED: 'La règle de traitement des photos de cette boutique n’est pas en vigueur.', PROVIDER_CALL_REFUSED: 'Les fournisseurs réels sont bloqués (NDR-D02).' };
const refusalText = (e) => { const k = Object.keys(REFUSAL).find((x) => String(e?.reason ?? '').includes(x) || e?.code === x); return k ? REFUSAL[k] : `${e?.code ?? ''} ${e?.reason ?? ''}`.trim(); };

const product = () => state.products.find((p) => p.product_id === state.productId) || null;
const variant = () => product()?.variants.find((v) => v.variant_id === state.variantId) || null;
const current = () => state.creations.find((c) => c.creation_id === state.currentId) || null;

function upsert(c) { const i = state.creations.findIndex((x) => x.creation_id === c.creation_id); if (i >= 0) state.creations[i] = c; else state.creations.unshift(c); }
let pollTimer = null;
function poll() {
  clearTimeout(pollTimer);
  const running = state.creations.filter((c) => c.status === 'RUNNING');
  if (!running.length) return;
  pollTimer = setTimeout(async () => {
    for (const c of running) { try { upsert(await api(`/api/creator/creations/${c.creation_id}`)); } catch { /* retried next tick */ } }
    render(); poll();
  }, 1000);
}

const fileToBase64 = (file) => new Promise((resolve, reject) => { const r = new FileReader(); r.onload = () => resolve(String(r.result).split(',')[1] ?? ''); r.onerror = () => reject(new Error('lecture impossible')); r.readAsDataURL(file); });
async function importPhoto() {
  const input = document.getElementById('cr-file'); const file = input?.files?.[0];
  if (!file) { state.error = 'Choisissez une photo.'; return render(); }
  state.error = null; state.uploadBusy = true; render();
  try {
    const f = state.uploadForm;
    const r = await api('/api/creator/uploads', { data_base64: await fileToBase64(file), title: f.title, price: f.price, variant: f.variant, features: f.features.split(',').map((x) => x.trim()).filter(Boolean) });
    state.upload = r;
  } catch (e) { state.error = e.body?.error?.reason || e.code || e.message; }
  state.uploadBusy = false; render();
}
async function authorize(phase, ceiling) {
  const c = current(); if (!c) return;
  state.error = null; state.busy = true; render();
  try { upsert(await api(`/api/creator/creations/${c.creation_id}/authorize`, { phase, ceiling_eur: ceiling, ...(phase === 'IMAGE' && c.ad?.request?.prompt_sha256 ? { request_sha256: c.ad.request.prompt_sha256 } : {}) })); } catch (e) { state.error = e.code || e.message; }
  state.busy = false; render(); poll();
}
async function cancelCreation() {
  const c = current(); if (!c) return;
  state.busy = true; render();
  try { upsert(await api(`/api/creator/creations/${c.creation_id}/cancel`, {})); } catch (e) { state.error = e.code || e.message; }
  state.busy = false; render(); poll();
}
async function create() {
  state.error = null; state.busy = true; render();
  try {
    const campaign = { audience: state.audience, occasion: state.occasion, offer: state.offer, audience_unknown: state.audienceUnknown };
    const body = state.source === 'upload' && state.upload ? { upload_id: state.upload.upload_id, objective: state.objective, ...campaign } : { product_id: state.productId, variant_id: state.variantId, objective: state.objective, ...campaign };
    const c = await api('/api/creator/creations', body);
    upsert(c); state.currentId = c.creation_id; state.revising = false;
  } catch (e) { state.error = e.code || e.message; }
  state.busy = false; render(); poll();
}
async function decide(decision) {
  const c = current(); if (!c) return;
  state.error = null; state.busy = true; render();
  try {
    const r = await api(`/api/creator/creations/${c.creation_id}/decision`, { decision, note: decision === 'REVISE' ? state.revisionNote : undefined });
    upsert(r.creation);
    if (r.revision) { upsert(r.revision); state.currentId = r.revision.creation_id; state.revising = false; state.revisionNote = ''; }
    else if (!r.creation.pending_revision) { state.revising = false; state.revisionNote = ''; }
    state.planNotice = null;
  } catch (e) { if (e.body?.plan) state.planNotice = e.body.plan; else state.error = e.code || e.message; }
  state.busy = false; render(); poll();
}
async function confirmRevision(ok) {
  const c = current(); if (!c) return;
  state.busy = true; render();
  try {
    const r = await api(`/api/creator/creations/${c.creation_id}/revision/${ok ? 'confirm' : 'cancel'}`, {});
    upsert(r.creation); if (r.revision) { upsert(r.revision); state.currentId = r.revision.creation_id; }
    state.revising = false; state.revisionNote = '';
  } catch (e) { state.error = e.code || e.message; }
  state.busy = false; render(); poll();
}
const FR = { 'the text would sit on the product': 'le texte passerait sur le produit', 'the headline is a placeholder, not copy': 'le titre est un texte provisoire', 'the headline states an unverified claim': 'le titre affirme une promesse non vérifiée',
  'the headline may not contain a figure': 'le titre ne peut pas contenir de chiffre', 'the generated scene (same pixels)': 'la scène générée (mêmes pixels)', 'the product photograph (authentic pixels, re-proven)': 'la photo du produit (pixels authentiques, revérifiés)',
  'the concept and art direction': 'le concept et la direction artistique', 'the concept': 'le concept', 'the headline': 'le titre', 'the text position': 'la position du texte', 'the earlier creation (kept in the history)': 'la création précédente (gardée dans l’historique)',
  'the product photograph': 'la photo du produit', headline: 'titre', text_placement: 'position du texte', show_price: 'prix affiché' };
const fr = (s) => FR[s] ?? s;
const eur = (x) => `${String(x ?? 0).replace('.', ',')} €`;
const METHOD_LABEL = { LOCAL_RECOMPOSE: 'retouche locale sur la même scène (sans appel payant)', NEW_SCENE_GENERATION: 'nouvelle scène générée (appel payant au fournisseur d’images)', NEW_CREATIVE_RUN: 'nouvelle création complète' };
function planBox(pl, pending) {
  if (!pl) return null;
  if (pl.method === 'NEEDS_EXACT_INSTRUCTION') return h('p', { class: 'cr-refused', role: 'alert' }, pl.ask === 'EXACT_HEADLINE_WORDING' ? 'Indiquez le titre exact souhaité entre guillemets, par exemple : Remplace le titre par « … ». Aucun coût tant que la modification n’est pas précise.' : 'Indiquez où placer le texte (à gauche, à droite, en haut, en bas).');
  if (pl.refusals?.length) return h('p', { class: 'cr-refused', role: 'alert' }, `Révision impossible sans enfreindre une règle : ${pl.refusals.map((r) => fr(r.reason)).join(' ; ')}. Rien n’a été modifié.`);
  return h('div', { class: 'cr-plan', role: 'note' },
    h('strong', null, 'Plan de révision : '), METHOD_LABEL[pl.method] ?? pl.method, '.',
    h('div', { class: 'cr-small' }, `Coût estimé ${eur(pl.estimated_cost_eur)} (maximum ${eur(pl.worst_case_eur)}) · conservé : ${(pl.preserves ?? []).map(fr).join(', ')}.`),
    pending ? h('div', { class: 'cr-actions' },
      h('button', { id: 'cr-confirm-revision', type: 'button', class: 'btn-ghost', disabled: state.busy, on: { click: () => confirmRevision(true) } }, `Confirmer (≈ ${eur(pl.estimated_cost_eur)}, simulé)`),
      h('button', { type: 'button', class: 'btn-text', on: { click: () => confirmRevision(false) } }, 'Annuler')) : null);
}
const VERIF = (v) => {
  if (!v) return null;
  const pct = (x) => `${String(Math.round(x * 1000) / 10).replace('.', ',')} %`;
  const unreq = (v.unrequested_changes ?? []).map((u) => `${fr(u.field)} (« ${u.before} » → « ${u.after} »)`).join(', ');
  const text = v.outcome === 'APPLIED' ? `Révision vérifiée : ${pct(v.changed_share ?? v.final_changed_share)} de l’image modifiée${v.scene_identical ? ', scène identique' : ''}, produit vérifié pixel à pixel.`
    : v.outcome === 'UNCHANGED' ? `Aucun changement réalisé : ${v.scene_changed === false ? 'la scène est identique' : 'l’image est identique'}. La révision n’a pas abouti${v.scene_changed === false ? ' (le fournisseur simulé renvoie toujours la même scène)' : ''}.`
    : v.outcome === 'APPLIED_WITH_UNREQUESTED_CHANGES' ? 'Révision appliquée, avec des changements non demandés.' : `Révision refusée par les contrôles : ${(v.technical_defects ?? []).join(', ')}`;
  return h('p', { class: `cr-verif cr-verif-${String(v.outcome).toLowerCase()}`, role: 'status' }, text, unreq ? h('span', { class: 'cr-small' }, ` Modifié sans être demandé : ${unreq}.`) : null);
};

const eur2 = (x) => `${(Math.round(Number(x ?? 0) * 1000) / 1000).toFixed(3).replace(/0$/, '').replace('.', ',')} €`;
function spendLine(c) { return c.spend ? h('p', { class: 'cr-small cr-spend', role: 'status' }, `Dépensé jusqu’ici : ${eur2(c.spend.spent_eur)} sur un plafond de ${eur2(c.spend.attempt_cap_eur)} pour toute la tentative.`) : null; }
function adBox(ad) {
  const chosen = ad.selection?.selection?.concept_id;
  const req = ad.request ?? {};
  return h('div', { class: 'cr-ad' },
    h('strong', null, 'Les quatre propositions de Nordla'),
    h('ul', { class: 'cr-ad-list' }, (ad.proposals ?? []).map((p) => h('li', { class: p.concept_id === chosen ? 'cr-ad-chosen' : '' },
      h('strong', null, `${p.name}${p.concept_id === chosen ? ' — retenue par Nordla' : ''}`), h('span', { class: 'cr-small' }, ` ${p.central_idea}`)))),
    ad.selection?.selection?.reasons ? h('p', { class: 'cr-small' }, `Pourquoi celle-ci : ${ad.selection.selection.reasons}`) : null,
    h('strong', null, 'Ce qui sera envoyé au générateur d’images'),
    h('p', { class: 'cr-small' }, `${(req.sent_fields ?? []).length} éléments de la composition sont transmis tels quels (preuve ${req.proof?.ok ? 'établie' : 'NON établie'}, ${req.proof?.checked ?? 0} éléments vérifiés). Non transmis : ${(req.not_sent ?? []).map((x) => x.field.replace('composition.', '')).join(', ') || 'rien'} (raisonnement et titre : le titre est ajouté après le rendu).`),
    (req.warnings ?? []).length ? h('p', { class: 'cr-refused', role: 'alert' }, `À corriger avant de payer : ${(req.warnings ?? []).map((w) => `${w.field} (${w.wording})`).join(', ')}`) : null,
    h('details', null, h('summary', null, 'Voir le texte exact envoyé'), h('pre', { class: 'cr-prompt' }, req.prompt ?? '')));
}
function adReview(r, c) {
  if (!r) return null;
  return h('div', { class: 'cr-review' },
    r.headline ? h('p', null, h('strong', null, 'Accroche : '), `« ${r.headline} »`, r.concept_name ? ` — proposition « ${r.concept_name} »` : '') : null,
    r.to_check?.length ? h('div', { class: 'cr-tocheck', role: 'note' }, h('strong', null, 'À vérifier par vous avant d’accepter'), ...r.to_check.map((f) => h('div', null, h('p', null, h('strong', null, `${f.what} : `), f.status), ...(f.actions ?? []).map((a) => h('p', { class: 'cr-small' }, `Action utile : ${a}`))))) : h('p', { class: 'cr-small' }, 'Aucun point à vérifier signalé par les contrôles automatiques (ils ne remplacent pas votre regard).'),
    r.crops && Object.keys(r.crops).length ? h('div', { class: 'cr-crops' }, ...Object.entries(r.crops).filter(([k]) => k !== 'sans-titre').map(([k, src]) => h('figure', { class: 'cr-figure' }, h('img', { src, class: 'cr-img', alt: `Recadrage ${k}` }), h('figcaption', { class: 'cr-caption' }, k === 'appui-300' ? 'Recadrage de l’appui à 300 %' : 'Recadrage de l’appui à 100 %')))) : null);
}
function estimateBox(c) {
  const e = c.estimate; if (!e) return null;
  const isImage = e.phase === 'IMAGE';
  return h('div', { class: 'cr-plan cr-estimate', role: 'note' },
    isImage && c.concept ? h('div', { class: 'cr-concept' },
      h('strong', null, 'Concept proposé'),
      c.concept.central_idea ? h('p', null, c.concept.central_idea) : null,
      c.concept.story ? h('p', { class: 'cr-small' }, c.concept.story) : null,
      c.concept.atmosphere ? h('p', { class: 'cr-small' }, `Ambiance : ${c.concept.atmosphere}`) : null,
      c.concept.headline ? h('p', null, h('strong', null, 'Titre : '), `« ${c.concept.headline} »`) : null) : null,
    isImage && c.ad ? adBox(c.ad) : null,
    h('p', null, h('strong', null, `Phase payante : ${e.label}`)),
    h('p', { class: 'cr-small' }, `Coût attendu ≈ ${eur2(e.expected_eur)} · plafond de cette phase ${eur2(e.max_eur)} · plafond de toute la tentative ${eur2(e.attempt_cap_eur)}${e.spent_eur ? ` · déjà dépensé ${eur2(e.spent_eur)}` : ''}. Le fournisseur facture ; la dépense réelle est vérifiée dans la console du fournisseur.`),
    h('div', { class: 'cr-actions' },
      h('button', { id: `cr-authorize-${e.phase.toLowerCase()}`, type: 'button', class: 'btn-primary-sm', disabled: state.busy || Boolean(c.ad?.request?.warnings?.length), on: { click: () => authorize(e.phase, e.max_eur) } }, `Autoriser jusqu’à ${eur2(e.max_eur)}`),
      h('button', { id: 'cr-cancel', type: 'button', class: 'btn-text', disabled: state.busy, on: { click: cancelCreation } }, 'Annuler sans dépense supplémentaire')));
}

// ---------- view ----------
function sidebar() {
  return h('nav', { class: 'sidebar', 'aria-label': 'Navigation' },
    h('div', { class: 'brand' }, h('div', { class: 'brand-mark' }), h('div', { class: 'brand-name' }, 'Nordla AI')),
    h('div', { class: 'nav' }, h('a', { class: 'nav-item active', href: '#/', 'aria-current': 'page' }, h('span', { class: 'ico' }, NordlaIcon.semantic('produits', 'md')), 'Créateur')));
}
function banner() {
  const s = state.status;
  if (s?.live_local) return h('div', { class: 'cr-banner cr-banner-live', role: 'note' },
    s.simulated_providers ? h('strong', { class: 'cr-demo-label' }, 'SIMULATION — fournisseurs simulés, aucune dépense réelle. Les textes du concept et les images de décor sont des exemples génériques du simulateur ; seuls le produit, son nom, sa variante, son prix et ses caractéristiques viennent du catalogue. ') : null,
    h('strong', null, s.simulated_providers ? 'Mode réel local (parcours identique).' : 'MODE RÉEL LOCAL — dépenses réelles.'),
    ` Cet écran n’est accessible que depuis cet ordinateur. Chaque phase payante est affichée et doit être autorisée par vous avant de démarrer ; le plafond de ${String(s.caps.attempt_eur).replace('.', ',')} € couvre toute la tentative (concept, image et contrôles). Rien n’est publié automatiquement.`,
    s?.tenant ? h('span', { class: 'cr-tenant' }, ` Boutique : ${s.tenant}.`) : null);
  return h('div', { class: 'cr-banner', role: 'note' },
    s?.demo ? h('strong', { class: 'cr-demo-label' }, 'DÉMO — aucune image réelle.') : null,
    h('strong', null, s?.demo ? ' Démonstration simulée.' : 'Démonstration simulée.'),
    ' Les images sont produites par la vraie chaîne Nordla avec des fournisseurs simulés : ce ne sont pas des images générées par un fournisseur réel. Aucun appel payant, rien n’est publié.',
    s?.tenant ? h('span', { class: 'cr-tenant' }, ` Boutique : ${s.tenant}.`) : null);
}
function uploadCard() {
  const f = state.uploadForm; const set = (k) => (e) => { state.uploadForm[k] = e.target.value; };
  return h('div', { class: 'cr-upload' },
    h('label', { class: 'cr-label', for: 'cr-file' }, 'Photo du produit (PNG, JPEG ou WebP, fond uni de préférence)'),
    h('input', { id: 'cr-file', type: 'file', accept: 'image/png,image/jpeg,image/webp', class: 'cr-text' }),
    h('label', { class: 'cr-label', for: 'cr-up-title' }, 'Nom du produit (affiché sur l’annonce)'), h('input', { id: 'cr-up-title', class: 'cr-text', type: 'text', maxlength: '120', value: f.title, on: { input: set('title') } }),
    h('label', { class: 'cr-label', for: 'cr-up-price' }, 'Prix en euros'), h('input', { id: 'cr-up-price', class: 'cr-text', type: 'text', inputmode: 'decimal', maxlength: '12', value: f.price, on: { input: set('price') } }),
    h('label', { class: 'cr-label', for: 'cr-up-variant' }, 'Variante (facultatif, ex. Noir)'), h('input', { id: 'cr-up-variant', class: 'cr-text', type: 'text', maxlength: '60', value: f.variant, on: { input: set('variant') } }),
    h('label', { class: 'cr-label', for: 'cr-up-features' }, 'Caractéristiques à afficher (facultatif, séparées par des virgules, 3 maximum, vérifiées par vous)'), h('input', { id: 'cr-up-features', class: 'cr-text', type: 'text', maxlength: '160', value: f.features, on: { input: set('features') } }),
    h('div', { class: 'cr-actions' }, h('button', { id: 'cr-import', type: 'button', class: 'btn-ghost', disabled: state.uploadBusy, on: { click: importPhoto } }, state.uploadBusy ? 'Import…' : 'Importer la photo')),
    state.upload ? h('p', { class: 'cr-hint', role: 'status' }, `Photo importée : ${state.upload.title} (${state.upload.width_px}×${state.upload.height_px}, empreinte ${state.upload.sha256_prefix}…). Elle n’est envoyée à aucun fournisseur avant votre autorisation.`) : null);
}
function sourceTabs() {
  if (!isLive()) return null;
  const tab = (id, label) => h('button', { type: 'button', id: `cr-src-${id}`, role: 'tab', 'aria-selected': state.source === id ? 'true' : 'false', class: `cr-variant${state.source === id ? ' on' : ''}`, on: { click: () => { state.source = id; render(); } } }, label);
  return h('div', { class: 'cr-variants', role: 'tablist', 'aria-label': 'Source de la photo' }, tab('catalog', 'Catalogue Shopify'), tab('upload', 'Importer une photo'));
}
function productCard() {
  const p = product();
  if (isLive() && state.source === 'upload') return h('section', { class: 'ex-card cr-card' }, h('h3', { class: 'cr-step' }, h('span', { class: 'cr-num' }, '1'), 'Produit'), sourceTabs(), uploadCard());
  return h('section', { class: 'ex-card cr-card' },
    h('h3', { class: 'cr-step' }, h('span', { class: 'cr-num' }, '1'), 'Produit'), sourceTabs(),
    h('label', { class: 'cr-label', for: 'cr-product' }, 'Produit du catalogue'),
    h('select', { id: 'cr-product', class: 'cr-select', on: { change: (e) => { state.productId = e.target.value || null; state.variantId = null; render(); } } },
      h('option', { value: '' }, 'Choisir un produit…'),
      state.products.map((x) => h('option', { value: x.product_id, selected: x.product_id === state.productId }, x.title))),
    p ? h('div', null,
      h('div', { class: 'cr-label' }, 'Variante'),
      h('div', { class: 'cr-variants', role: 'radiogroup', 'aria-label': 'Variante' },
        p.variants.map((v) => h('button', { type: 'button', role: 'radio', 'aria-checked': v.variant_id === state.variantId ? 'true' : 'false',
          class: `cr-variant${v.variant_id === state.variantId ? ' on' : ''}`, 'data-variant': v.title, on: { click: () => { state.variantId = v.variant_id; render(); } } },
          h('span', { class: 'cr-variant-name' }, v.title === 'Default Title' ? 'Modèle unique' : v.title), h('span', { class: 'cr-variant-price' }, v.price)))),
      variant() ? h('p', { class: 'cr-hint' }, 'Nordla récupère automatiquement la photo de cette variante dans le catalogue.') : null) : null);
}
function requestCard() {
  const hasSource = isLive() && state.source === 'upload' ? !!state.upload : !!variant();
  const adRoute = isLive() && Boolean(state.status?.route);
  const ready = hasSource && state.objective.trim() && !state.busy && (!adRoute || state.audience.trim() || state.audienceUnknown);
  const refresh = () => { const b = document.getElementById('cr-create'); if (b) b.disabled = !(hasSource && state.objective.trim() && !state.busy && (!adRoute || state.audience.trim() || state.audienceUnknown)); };
  return h('section', { class: 'ex-card cr-card' },
    h('h3', { class: 'cr-step' }, h('span', { class: 'cr-num' }, '2'), 'Demande'),
    h('label', { class: 'cr-label', for: 'cr-objective' }, 'Objectif du visuel'),
    h('textarea', { id: 'cr-objective', class: 'cr-text', rows: '3', maxlength: '500', on: { input: (e) => { state.objective = e.target.value; const b = document.getElementById('cr-create'); if (b) b.disabled = !((isLive() && state.source === 'upload' ? state.upload : variant()) && state.objective.trim()); } } }, state.objective),
    adRoute ? h('div', { class: 'cr-campaign' },
      h('label', { class: 'cr-label', for: 'cr-audience' }, 'Public de la campagne (obligatoire)'),
      h('textarea', { id: 'cr-audience', class: 'cr-text', rows: '2', maxlength: '400', on: { input: (e) => { state.audience = e.target.value; refresh(); } } }, state.audience),
      h('label', { class: 'cr-check' }, h('input', { id: 'cr-audience-unknown', type: 'checkbox', checked: state.audienceUnknown, on: { change: (e) => { state.audienceUnknown = e.target.checked; refresh(); } } }), ' Le public n’est pas défini (Nordla s’adressera aux clients de la boutique en général)'),
      h('label', { class: 'cr-label', for: 'cr-occasion' }, 'Occasion (facultatif)'),
      h('input', { id: 'cr-occasion', class: 'cr-text', maxlength: '400', value: state.occasion, on: { input: (e) => { state.occasion = e.target.value; } } }),
      h('label', { class: 'cr-label', for: 'cr-offer' }, 'Offre (facultatif)'),
      h('input', { id: 'cr-offer', class: 'cr-text', maxlength: '400', value: state.offer, on: { input: (e) => { state.offer = e.target.value; } } }),
      h('p', { class: 'cr-hint' }, 'Nordla propose les idées, choisit, compose l’annonce (décor, lumière, placement, accroche). Vous ne fournissez ni idée ni consigne d’image.')) : null,
    h('div', { class: 'cr-actions' }, h('button', { id: 'cr-create', type: 'button', class: 'btn-ghost', disabled: !ready, on: { click: create } }, isLive() ? 'Préparer la création (aucune dépense)' : 'Créer le visuel')));
}
function resultCard() {
  const c = current();
  if (!c) return h('section', { class: 'ex-card cr-card cr-result cr-empty' }, h('h3', { class: 'cr-step' }, h('span', { class: 'cr-num' }, '3'), 'Résultat'), h('p', { class: 'cr-hint' }, 'Choisissez un produit, une variante, puis créez le visuel.'));
  const head = h('div', { class: 'cr-result-head' },
    h('h3', { class: 'cr-step' }, h('span', { class: 'cr-num' }, '3'), 'Résultat'),
    h('span', { class: `ex-chip cr-status cr-st-${c.status.toLowerCase()}` }, c.decision ? DECISION_LABEL[c.decision.decision] : STATUS_LABEL[c.status]));
  const meta = h('p', { class: 'cr-meta' }, `${c.product.title} — ${c.variant.title}`, c.revision_of ? ` · révision de ${c.revision_of}` : '', c.revision_note ? ` · « ${c.revision_note} »` : '');
  let body;
  if (c.status === 'AWAITING_AUTHORIZATION' || c.status === 'AWAITING_IMAGE_AUTHORIZATION') body = h('div', null, estimateBox(c), spendLine(c));
  else if (c.status === 'RUNNING') body = h('div', null, h('div', { class: 'cr-running', role: 'status' }, h('span', { class: 'cr-spinner', 'aria-hidden': 'true' }), 'Nordla crée le visuel : photo, concept, scène, contrôles techniques…'), spendLine(c));
  else if (c.status === 'READY') body = h('div', null,
    h('div', { class: 'cr-images' }, c.result.images.map((src, i) => h('figure', { class: c.demo ? 'cr-figure cr-demo' : 'cr-figure' },
      h('img', { src, alt: `Visuel ${i + 1} — ${c.product.title} ${c.variant.title}`, class: 'cr-img' }),
      h('figcaption', { class: 'cr-caption' }, c.live_local && !c.simulated ? [h('span', { class: 'ex-chip cr-sim' }, 'RÉEL'), ' Image générée avec le fournisseur réel ; le produit est la photo authentique, vérifiée pixel à pixel. À contrôler avant de l’accepter.'] : [h('span', { class: 'ex-chip cr-sim' }, c.demo ? 'DÉMO' : 'SIMULATION'), ' SIMULATION : image de démonstration produite par un fournisseur simulé, pas par un fournisseur réel. Le produit, son nom, sa variante et son prix viennent du catalogue.'])))),
    c.result.mobile_images?.some(Boolean) ? h('div', { class: 'cr-mobile' }, h('strong', null, 'Aperçu sur téléphone'), ...c.result.mobile_images.filter(Boolean).map((src) => h('img', { src, class: 'cr-img cr-mobile-img', alt: 'Aperçu de l’annonce sur un téléphone (390 px de large)' }))) : null,
    ...(c.result.ad_results ?? []).map((r) => adReview(r, c)),
    spendLine(c),
    h('p', { class: 'cr-meta cr-small' }, `Photo source vérifiée ${c.result.media_id} · empreinte ${c.result.source_sha256.slice(0, 12)}… · règle v${c.result.policy_version} · dépense ${c.live_local && !c.simulated ? 'réelle (application)' : 'simulée'} ${c.result.reservation?.status === 'SETTLED' ? `réglée ${String(c.result.reservation.settled_eur).replace('.', ',')} € (plafond ${String(c.result.reservation.ceiling_eur).replace('.', ',')} €)` : (c.result.reservation?.status === 'NO_SPEND' ? 'aucune (retouche locale, sans appel fournisseur)' : (c.result.reservation?.status ?? '—'))} · non publié`),
    VERIF(c.verification),
    c.pending_revision ? planBox(c.pending_revision.plan, true) : null,
    !c.decision && state.planNotice ? planBox(state.planNotice, false) : null,
    c.exports?.length ? h('div', { class: 'cr-actions' }, c.exports.map((href, i) => h('a', { class: 'btn-primary-sm', href, download: '', id: `cr-export-${i}` }, c.exports.length > 1 ? `Exporter l’image ${i + 1} (PNG)` : 'Exporter l’image (PNG)'))) : null,
    c.decision ? h('p', { class: 'cr-decided' }, c.decision.decision === 'ACCEPTED' ? 'Résultat accepté. Il n’est pas publié : aucune publication automatique.' : c.decision.decision === 'REJECTED' ? 'Résultat rejeté.' : 'Révision demandée : une nouvelle création est lancée.')
      : c.pending_revision ? null : decisionBar());
  else body = h('p', { class: 'cr-refused', role: 'alert' }, refusalText(c.error));
  return h('section', { class: 'ex-card cr-card cr-result' }, head, meta, body);
}
function decisionBar() {
  return h('div', { class: 'cr-decision' },
    state.revising ? h('div', { class: 'cr-revise' },
      h('label', { class: 'cr-label', for: 'cr-note' }, 'Ce qu’il faut changer'),
      h('textarea', { id: 'cr-note', class: 'cr-text', rows: '2', maxlength: '500', on: { input: (e) => { state.revisionNote = e.target.value; const b = document.getElementById('cr-send-revision'); if (b) b.disabled = !state.revisionNote.trim(); } } }, state.revisionNote),
      h('p', { class: 'cr-hint' }, 'En démonstration, le fournisseur simulé renvoie la même scène : la demande est enregistrée et relancée, mais seul un fournisseur réel en tiendrait compte.'),
      h('div', { class: 'cr-actions' },
        h('button', { id: 'cr-send-revision', type: 'button', class: 'btn-ghost', disabled: !state.revisionNote.trim() || state.busy, on: { click: () => decide('REVISE') } }, 'Envoyer la révision'),
        h('button', { type: 'button', class: 'btn-text', on: { click: () => { state.revising = false; render(); } } }, 'Annuler')))
      : h('div', { class: 'cr-actions' },
        h('button', { id: 'cr-accept', type: 'button', class: 'btn-ghost', disabled: state.busy, on: { click: () => decide('ACCEPT') } }, 'Accepter'),
        h('button', { id: 'cr-revise', type: 'button', class: 'btn-primary-sm', disabled: state.busy, on: { click: () => { state.revising = true; render(); } } }, 'Demander une révision'),
        h('button', { id: 'cr-reject', type: 'button', class: 'btn-outline', disabled: state.busy, on: { click: () => decide('REJECT') } }, 'Rejeter')));
}
function history() {
  if (state.creations.length < 2) return null;
  return h('section', { class: 'ex-card cr-card' }, h('h3', { class: 'cr-step' }, 'Créations de la session'),
    h('ul', { class: 'cr-history' }, state.creations.map((c) => h('li', null,
      h('button', { type: 'button', class: `cr-history-item${c.creation_id === state.currentId ? ' on' : ''}`, on: { click: () => { state.currentId = c.creation_id; state.revising = false; render(); } } },
        `${c.variant.title} · ${c.decision ? DECISION_LABEL[c.decision.decision] : STATUS_LABEL[c.status]}${c.revision_of ? ' · révision' : ''}`)))));
}
async function signIn() {
  const email = document.getElementById('cr-login-email')?.value.trim() ?? ''; const password = document.getElementById('cr-login-password')?.value ?? '';
  if (!email || !password) { state.loginError = 'Indiquez votre adresse e-mail et votre mot de passe.'; return render(); }
  state.busy = true; state.loginError = ''; render();
  try {
    const r = await fetch('/api/auth/login', { method: 'POST', credentials: 'same-origin', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ email, password }) });
    const b = await r.json().catch(() => ({}));
    if (r.ok && b.ok) { state.needLogin = false; state.busy = false; return load(); }
    state.loginError = b.message ?? 'Connexion impossible.';
  } catch { state.loginError = 'Le serveur ne répond pas.'; }
  state.busy = false; render();
}
function loginCard() {
  return h('section', { class: 'card cr-card cr-login' }, h('h2', null, 'Connexion'), h('p', { class: 'cr-hint' }, 'Connectez-vous avec votre compte Nordla pour utiliser le Créateur.'),
    state.loginError ? h('p', { class: 'cr-refused', role: 'alert' }, state.loginError) : null,
    h('label', { class: 'cr-label', for: 'cr-login-email' }, 'Adresse e-mail'), h('input', { id: 'cr-login-email', class: 'cr-text', type: 'email', autocomplete: 'username' }),
    h('label', { class: 'cr-label', for: 'cr-login-password' }, 'Mot de passe'), h('input', { id: 'cr-login-password', class: 'cr-text', type: 'password', autocomplete: 'current-password' }),
    h('button', { id: 'cr-login-go', type: 'button', class: 'btn-primary-sm', disabled: state.busy, on: { click: signIn } }, state.busy ? 'Connexion…' : 'Se connecter'));
}
function render() {
  const app = document.getElementById('app');
  const focusId = document.activeElement?.id;
  if (state.needLogin) { app.replaceChildren(h('div', { class: 'shell' }, h('main', { class: 'main cr-main' }, h('div', { class: 'topbar' }, h('div', { class: 'topbar-title' }, 'Créateur')), loginCard()))); return; }
  app.replaceChildren(h('div', { class: 'shell' }, sidebar(),
    h('main', { class: 'main cr-main' },
      h('div', { class: 'topbar' }, h('div', { class: 'topbar-title' }, 'Créateur'), h('div', { class: 'topbar-right' }, h('span', { class: 'ex-chip cr-sim' }, isLive() ? (state.status?.simulated_providers ? 'SIMULATION · local' : 'RÉEL · local') : state.status?.demo ? 'DÉMO · fournisseurs simulés' : 'Fournisseurs simulés'))),
      banner(),
      state.error ? h('p', { class: 'cr-refused', role: 'alert' }, `Erreur : ${state.error}`) : null,
      h('div', { class: 'cr-grid' }, h('div', { class: 'cr-col' }, productCard(), requestCard(), history()), h('div', { class: 'cr-col' }, resultCard())))));
  if (focusId) { const el = document.getElementById(focusId); if (el?.focus) el.focus(); }
}

async function load() {
  try {
    const [s, p, h] = await Promise.all([api('/api/creator/status'), api('/api/creator/products'), api('/api/creator/creations').catch(() => ({ creations: [] }))]);
    state.status = s; state.products = p.products; state.creations = h.creations ?? []; if (state.creations.length) state.currentId = state.creations.at(-1).creation_id;
  }
  catch (e) { state.error = state.needLogin ? null : (e.code || e.message); }
  render();
}
(async () => {
  render();
  // a HOSTED server answers /api/auth/session ({ mode: 'session' }); a local demo server has no such route and goes straight to the screen
  try { const r = await fetch('/api/auth/session', { credentials: 'same-origin', headers: { accept: 'application/json' } }); const b = r.ok ? await r.json() : null; if (b?.mode === 'session' && !b.authenticated) { state.needLogin = true; return render(); } } catch { /* no auth route: local demo */ }
  await load();
})();
