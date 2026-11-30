// NORDLA NOW N3 - the work Nordla hands to EXTERNAL tools while Creator, Vidéo, Marketing and GBP are not finished:
// ChatGPT (or another image tool), a video tool, the ad platforms (Meta, Google, TikTok) and Google Business Profile, plus an external
// research request. Deterministic: built from the validated mission, the REAL product sheets and the merchant's brand file only.
// Nothing here calls a tool or a model, nothing is published; the founder copies a prompt or exports a brief (Markdown).
// Every missing input is listed and written into the prompt as a blank to fill: nothing is completed by guess.
import { readFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { AD_PRODUCTS_DIR } from './product-facts.js';
import { WEB_RESULT_REQUIRED } from '../../brand-strategist/web-research-port.js';

const CREATOR_DIR = join(AD_PRODUCTS_DIR, '..');
export const FORMATS = Object.freeze({
  instagram_feed: { ratio: '4:5', px: '1080 x 1350' }, instagram_story: { ratio: '9:16', px: '1080 x 1920' }, facebook_feed: { ratio: '1:1', px: '1080 x 1080' },
  tiktok: { ratio: '9:16', px: '1080 x 1920' }, google_business: { ratio: '4:3', px: '1200 x 900' },
});
const CHANNEL_FORMATS = { instagram: ['instagram_feed', 'instagram_story'], facebook: ['facebook_feed'], meta_ads: ['instagram_feed', 'instagram_story', 'facebook_feed'], tiktok: ['tiktok'], google_business: ['google_business'] };

/** The merchant's brand file for briefs (config/creator/brand-rules-<merchant>.json + its palette), or null. */
export function loadBrandRules(merchantKey, dir = CREATOR_DIR) {
  const p = join(dir, `brand-rules-${merchantKey}.json`); if (!existsSync(p)) return null;
  const b = JSON.parse(readFileSync(p, 'utf8'));
  let palette = []; if (b.palette_file && existsSync(join(dir, b.palette_file))) palette = Object.entries(JSON.parse(readFileSync(join(dir, b.palette_file), 'utf8')).colours ?? {}).map(([k, v]) => ({ name: k, hex: v.hex }));
  return { name: b.name, positioning: b.positioning ?? null, direction: b.direction ?? null, palette, never: b.never ?? [], always: b.always ?? [], contact: b.contact ?? null };
}

const BLANK = (what) => `[À COMPLÉTER : ${what}]`;
const bullet = (arr) => arr.map((x) => `- ${x}`).join('\n');

/** The tracked destination link: the product page (to be given) with the mission's UTM parameters (the trace used later for attribution). */
export function trackedLink(baseUrl, { missionId, source, medium }) {
  if (!baseUrl || !/^https:\/\//.test(baseUrl)) return null;
  const u = new URL(baseUrl); u.searchParams.set('utm_source', source); u.searchParams.set('utm_medium', medium); u.searchParams.set('utm_campaign', `nordla-${missionId}`);
  return u.toString();
}

function productBlock(p) {
  if (!p) return { lines: [BLANK('produit sans fiche confirmée : aucune caractéristique ne peut être citée')], missing: ['product_sheet'] };
  const v = p.variants.map((x) => `${x.title ?? '?'} — ${x.priceEur != null ? `${x.priceEur.toFixed(2).replace('.', ',')} €` : 'prix inconnu'} — stock ${x.stock ?? 'inconnu'}`);
  return {
    lines: [`Produit réel : ${p.title}`, ...p.facts.map((f) => `Caractéristique vérifiée : ${f.claim} (source : fiche Shopify, extrait « ${f.excerpt} »)`),
      ...(v.length ? [`Variantes, prix et stock lus le ${p.snapshotReadAt ?? '?'} (à revérifier dans Shopify avant publication) :`, ...v.map((x) => `  ${x}`)] : [BLANK('prix et stock : non lus')]),
      `Photo originale : ${p.photo.status === 'OK' ? 'disponible' : BLANK(`photo originale haute résolution (${p.photo.status})`)}`],
    invariants: p.invariants.map((i) => `${i.item}${i.status && i.status !== 'CONFIRMED' ? ' (à confirmer par le propriétaire)' : ''}`),
    pending: p.pending.map((x) => `${x.claim}${x.why ? ` — ${x.why}` : ''}`),
    missing: p.missing,
  };
}

/**
 * @param o.mission   the mission (content validated or not: the status is written in the brief)
 * @param o.products  loadProductFacts() results, in the order of mission.content.products
 * @param o.brand     loadBrandRules() or null
 * @param o.productUrl the product page URL if known (https), else a blank
 */
export function buildBriefs({ mission, products = [], brand = null, productUrl = null }) {
  const c = mission.content; const missing = new Set();
  const pb = products.map(productBlock); pb.forEach((b) => (b.missing ?? []).forEach((m) => missing.add(m)));
  if (!brand) missing.add('brand_rules');
  if (!productUrl) missing.add('product_url');
  const status = `Mission ${mission.id} — statut : ${mission.status}${mission.proposal?.state === 'APPROVED' ? ` (validée, version ${mission.proposal.version.slice(0, 12)})` : ' (NON validée : ne rien publier)'}`;
  const brandLines = brand ? [`Marque : ${brand.name} — ${brand.positioning ?? ''}`, `Direction : ${brand.direction ?? BLANK('direction artistique')}`, `Palette : ${brand.palette.map((x) => `${x.name} ${x.hex}`).join(', ') || BLANK('palette')}`, 'Interdits :', bullet(brand.never), 'Toujours :', bullet(brand.always)] : [BLANK('règles de marque du commerce')];
  const formats = [...new Set((c.channels ?? []).flatMap((ch) => CHANNEL_FORMATS[ch] ?? []))];
  const formatLines = formats.length ? formats.map((f) => `${f} : ${FORMATS[f].ratio}, ${FORMATS[f].px} px (à vérifier dans l'outil)`) : [BLANK('formats : aucun canal visuel choisi')];
  const productLines = pb.flatMap((b) => b.lines); const invariants = pb.flatMap((b) => b.invariants ?? []); const pending = pb.flatMap((b) => b.pending ?? []);
  const args = c.arguments?.length ? c.arguments : [BLANK('argument principal')];
  const text = (src) => trackedLink(productUrl, { missionId: mission.id, source: src, medium: src === 'google_business' ? 'organic' : 'social' }) ?? BLANK('lien de la fiche produit (https)');

  const creatorPrompt = [
    'Tu es un directeur artistique. Crée un visuel publicitaire à partir de la PHOTO RÉELLE du produit que je joins.',
    'Règle absolue : le produit doit rester exactement identique à la photo (forme, proportions, couleurs, marques, détails). Ne l’invente pas, ne le redessine pas, ne le modifie pas.',
    `Objectif : ${c.objective ?? BLANK('objectif')}`, `Public : ${c.audience ?? BLANK('public')}`, `Message principal : ${args[0]}`,
    ...(args.length > 1 ? [`Messages secondaires : ${args.slice(1).join(' ; ')}`] : []),
    ...productLines, ...(invariants.length ? ['Ne jamais modifier :', bullet(invariants)] : []),
    ...brandLines, 'Formats à produire :', bullet(formatLines),
    'Texte sur l’image : court (6 mots maximum pour le titre), lisible sur un téléphone ; aucun prix ni caractéristique qui ne figure pas ci-dessus.',
  ].join('\n');

  const videoPrompt = [
    `Vidéo courte verticale (9:16, 1080 x 1920, 15 à 25 secondes) pour ${(c.channels ?? []).filter((x) => ['instagram', 'tiktok', 'meta_ads'].includes(x)).join(', ') || BLANK('canal')}.`,
    'Utiliser uniquement les images réelles du produit fournies (aucune image générée du produit).',
    'Storyboard :', `1. (0-3 s) Accroche côté client : ${BLANK('accroche : le besoin ou l’occasion du client (jamais le problème interne du commerce)')}`,
    `2. (3-10 s) Le produit réel en main, gros plan sur : ${(pb[0]?.lines ?? []).filter((l) => l.startsWith('Caractéristique')).map((l) => l.split(' : ')[1]?.split(' (')[0]).slice(0, 3).join(', ') || BLANK('caractéristiques vérifiées')}`,
    `3. (10-18 s) Le bénéfice : ${args[0]}`, `4. (18-25 s) Appel à l’action : ${BLANK('appel à l’action validé (ex. « Personnalisez-la sur habb.be »)')}`,
    'Mouvements : lents, caméra stable, aucun effet qui déforme le produit.', 'Voix off (facultative) : texte = messages ci-dessus, ton chaleureux et sobre.', ...brandLines.slice(0, 3),
  ].join('\n');

  const marketing = {
    channels: c.channels, audience: c.audience, budgetEur: c.budgetEur, period: c.period,
    texts: { headline: args[0], primary: args.slice(0, 3).join(' — '), cta: BLANK('appel à l’action') }, // the mission's problem is internal: it never goes into an ad
    destinations: (c.channels ?? []).map((ch) => ({ channel: ch, url: text(ch) })),
    stopRules: [`Arrêter dès que la dépense atteint ${c.budgetEur != null ? `${c.budgetEur} €` : BLANK('budget autorisé')}.`, 'Revue après 7 jours : sans vente attribuée (UTM ou code), modifier le visuel ou l’audience avant de dépenser plus.', 'Ne jamais augmenter le budget sans nouvelle validation de la mission.'],
    publishSteps: ['Créer la campagne dans l’outil de la plateforme (Meta, Google, TikTok) avec le compte du commerce.', 'Utiliser exactement les liens suivis ci-dessus (paramètres UTM).', 'Importer dans Nordla la référence de la campagne et, après la période, ses résultats exportés.'],
  };
  const gbp = {
    post: `${args[0]}${c.objective ? ` — ${c.objective}` : ''}. ${brand?.contact?.address ? `En boutique : ${brand.contact.address}.` : ''}`.trim(),
    offer: c.constraints?.find((x) => /offre|remise|code/i.test(x)) ?? BLANK('offre locale validée (dates, conditions)'),
    productHighlight: pb[0]?.lines?.[0] ?? BLANK('produit'),
    link: text('google_business'),
    reviewReplies: ['Merci beaucoup pour votre avis ! [À PERSONNALISER avec un détail réel de la commande]', 'Merci pour votre retour. Pouvez-vous nous écrire à [À COMPLÉTER : contact] pour que nous trouvions une solution ?'],
    updateSteps: ['Publier le post depuis Google Business Profile (compte du commerce).', 'Joindre le visuel validé au format 4:3.', 'Ne jamais publier de faux avis ; répondre seulement aux avis réels.'],
  };
  const research = {
    prompt: [`Recherche commerciale pour ${brand?.name ?? BLANK('commerce')} (${brand?.positioning ?? ''}).`, `Produit : ${products[0]?.title ?? BLANK('produit')}. Public : ${c.audience ?? BLANK('public')}.`,
      'Questions : 1) prix publics de produits comparables en Belgique (enseignes et boutiques en ligne) ; 2) moments d’achat et occasions dans les 8 prochaines semaines ; 3) arguments mis en avant par les concurrents.',
      `Pour CHAQUE résultat, donne obligatoirement : ${WEB_RESULT_REQUIRED.join(', ')}. Sans source vérifiable, écris « non trouvé » ; n’invente rien.`].join('\n'),
    requiredFields: WEB_RESULT_REQUIRED,
  };
  const out = { status, missing: [...missing].sort(), creator: { prompt: creatorPrompt, formats: formatLines, pending }, video: { prompt: videoPrompt }, marketing, gbp, research };
  out.markdown = toMarkdown(mission, out);
  return out;
}

export function toMarkdown(mission, b) {
  const c = mission.content;
  return [`# Brief Nordla — mission ${mission.id}`, '', b.status, '', `**Objectif** : ${c.objective ?? '—'}  `, `**Problème** : ${c.problem ?? '—'}  `, `**Public** : ${c.audience ?? '—'}  `, `**Budget autorisé** : ${c.budgetEur ?? '—'} €  `, `**Période** : ${c.period?.from ?? '?'} → ${c.period?.to ?? '?'}`, '',
    b.missing.length ? `> Éléments manquants : ${b.missing.join(', ')}` : '> Aucun élément manquant.', '',
    '## 1. Création visuelle (ChatGPT ou autre outil)', '```text', b.creator.prompt, '```', ...(b.creator.pending.length ? ['Décisions en attente :', bullet(b.creator.pending)] : []), '',
    '## 2. Vidéo (outil externe)', '```text', b.video.prompt, '```', '',
    '## 3. Diffusion (Meta, Google, TikTok)', `Canaux : ${b.marketing.channels.join(', ') || '—'}`, `Titre : ${b.marketing.texts.headline}`, `Texte : ${b.marketing.texts.primary}`, `Appel à l’action : ${b.marketing.texts.cta}`, 'Liens suivis :', bullet(b.marketing.destinations.map((d) => `${d.channel} : ${d.url}`)), 'Conditions d’arrêt :', bullet(b.marketing.stopRules), 'Publication :', bullet(b.marketing.publishSteps), '',
    '## 4. Google Business Profile', `Post : ${b.gbp.post}`, `Offre : ${b.gbp.offer}`, `Lien : ${b.gbp.link}`, 'Réponses aux avis (modèles) :', bullet(b.gbp.reviewReplies), 'Mise à jour :', bullet(b.gbp.updateSteps), '',
    '## 5. Recherche commerciale externe (à coller dans un outil de recherche)', '```text', b.research.prompt, '```', '',
    '_Rien n’a été publié ni dépensé par Nordla. Les créations réalisées et les résultats sont à importer dans la mission._'].join('\n');
}
