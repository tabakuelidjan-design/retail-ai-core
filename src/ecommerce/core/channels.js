// Nordla E-commerce - the channel registry. Data only, no I/O. Every figure is an OFFICIAL public fact read on CONSULTED_AT, with its page.
// A fee that was not read is `null` and stays UNKNOWN in every calculation: it is never estimated. A merchant may declare his own value
// (E-commerce > Canaux), which replaces the registry's. Studying a channel never means connecting to it.

export const CONSULTED_AT = '2026-11-30';

export const FAMILIES = Object.freeze({
  phone_case: 'Coques de téléphone',
  personalised: 'Cadeaux personnalisés et impression',
  drinkware: 'Gourdes et mugs',
  electronics: 'Électronique et accessoires électriques',
  packaging: 'Emballages et coffrets',
  other: 'Autres produits',
});
export const FAMILY_KEYS = Object.freeze(Object.keys(FAMILIES));
/** Families a merchant normally personalises: for them a personalisation cost is a cost line (unknown until declared). */
export const PERSONALISABLE = new Set(['phone_case', 'personalised', 'drinkware']);

// Suggestion only (shown as "à confirmer" until the merchant confirms it). Order matters: the first match wins.
const RULES = [
  ['phone_case', /\b(coques?|[ée]tuis?)\b/i],
  ['electronics', /([ée]couteurs?|casques?|c[âa]bles?|chargeurs?|batteries?|powerbank|enceintes?|haut-parleurs?|adaptateurs?|usb|bluetooth|montre connect)/i],
  ['drinkware', /\b(gourdes?|mugs?|tasses?|bouteilles?|thermos|gobelets?)\b/i],
  ['packaging', /(emballage|coffret|bo[iî]te|pochette|sachet|papier cadeau|ruban)/i],
  ['personalised', /(personnalis|plaque|ardoise|puzzle|cadre|porte[- ]cl[ée]|magnet|impression|grav|coussin|t-?shirt|textile|verre|bois|photo)/i],
];
export function suggestFamily(...texts) {
  const text = texts.filter((t) => typeof t === 'string').join(' ');
  const hit = RULES.find(([, re]) => re.test(text));
  return hit ? hit[0] : 'other';
}

const src = (url, note = null, consultedAt = CONSULTED_AT) => Object.freeze({ url, consultedAt, note }); // consultedAt null = the page was NOT read by Nordla (named by the owner)
/** { pct, fixed, base: 'total' (price + delivery charged) | 'item' (price only) } ; pct null = not read. */
const fee = (pct, fixed = 0, base = 'item') => Object.freeze({ pct, fixed, base });

/**
 * kind: own_store | search | marketplace | social
 * commission(family, priceEur) -> fee | null (null = not read); payment -> fee | null; monthlyFeeEur (excl. VAT) ; countries studied
 * excluded: families the channel refuses; blockedHomeMarket: no site / no access for a Belgian seller
 * electronicsRule: obligations before the first sale of electronics there (the merchant declares compliance)
 * effort: setup work (low | medium | high); competition is NOT stored here (only sourced observations count)
 */
export const CHANNELS = Object.freeze([
  Object.freeze({ id: 'own_store', label: 'Boutique en ligne (Shopify)', kind: 'own_store', mission: 'shopify', countries: ['BE'], effort: 'low', risk: 'faible',
    commission: () => fee(0), payment: null, monthlyFeeEur: 0,
    needs: ['Frais de paiement de la boutique (visibles dans l’admin Shopify)'], facts: ['Aucune commission de place de marché ; les frais de paiement et d’expédition restent à votre charge.'], source: src('https://www.shopify.com/pricing', 'abonnement Shopify déjà payé : non imputé à la vente') }),
  Object.freeze({ id: 'google_shopping', label: 'Google Shopping (fiches gratuites)', kind: 'search', mission: 'google_shopping', countries: ['BE'], effort: 'low', risk: 'faible',
    commission: () => fee(0), payment: null, monthlyFeeEur: 0, sellsOnOwnStore: true,
    needs: ['Application Google & YouTube et compte Merchant Center'], facts: ['La Belgique est prise en charge pour les fiches produits gratuites (aide officielle de Google Merchant Center).', 'Il reste à vérifier dans Merchant Center si les produits du commerçant sont admissibles et obtiennent des impressions : Google ne garantit pas l’affichage, qui dépend des données produit fournies.', 'La vente se conclut sur votre boutique (mêmes frais).'], official: 'La Belgique est prise en charge pour les fiches gratuites ; il reste à vérifier dans Merchant Center si les produits du commerçant sont admissibles et obtiennent des impressions.', source: src('https://support.google.com/merchants/answer/13692890?hl=fr', 'page relue le 02/12/2026 : la Belgique figure dans la liste des pays ; page destinée aux utilisateurs de l’application Google & YouTube sur Shopify', '2026-12-02') }),
  Object.freeze({ id: 'meta', label: 'Facebook et Instagram', kind: 'social', mission: 'instagram', countries: ['BE'], effort: 'low', risk: 'faible',
    commission: () => fee(0), payment: null, monthlyFeeEur: 0, sellsOnOwnStore: true,
    needs: ['Publications avec liens suivis'], facts: ['Paiement intégré supprimé le 04/09/2025 : la boutique Meta renvoie vers votre site (mêmes frais).'], source: src('https://developers.facebook.com/docs/commerce-platform') }),
  Object.freeze({ id: 'etsy', label: 'Etsy', kind: 'marketplace', mission: 'etsy', countries: ['BE', 'FR', 'NL', 'DE'], effort: 'medium', risk: 'moyen',
    commission: () => fee(6.5, 0, 'total'), payment: fee(4, 0.30, 'total'), monthlyFeeEur: 0, excluded: ['electronics'], personalisation: true,
    needs: ['Annonces avec photos réelles', 'Capacité de production confirmée'], facts: ['Transaction 6,5 % livraison comprise ; paiement Belgique 4 % + 0,30 €.', '0,20 $ par annonce (4 mois) et Offsite Ads 15 % si activées : non comptés ici.'], source: src('https://help.etsy.com/hc/articles/115014483627') }),
  Object.freeze({ id: 'amazon', label: 'Amazon (UE)', kind: 'marketplace', mission: 'amazon', countries: ['BE', 'FR', 'DE', 'NL'], effort: 'high', risk: 'élevé',
    commission: (family, price) => (family === 'electronics' || family === 'phone_case' ? fee(15) : family === 'drinkware' ? fee(15) : family === 'personalised' || family === 'packaging' ? fee(price <= 20 ? 8 : 15) : null), payment: fee(0), monthlyFeeEur: 39, electronicsRule: true,
    needs: ['Compte vendeur Pro (39 € HT par mois)', 'EAN / GTIN par produit', 'REP (France, Allemagne) selon la filière'], facts: ['Commission selon la catégorie (maison 8 % jusqu’à 20 € puis 15 % ; cuisine et accessoires électroniques 15 %).', 'Obligations REP en France et en Allemagne avant la première vente.'], source: src('https://sell.amazon.com.be/tarifs') }),
  Object.freeze({ id: 'bol', label: 'bol', kind: 'marketplace', mission: 'bol', countries: ['BE', 'NL'], effort: 'medium', risk: 'moyen',
    commission: () => null, payment: fee(0), monthlyFeeEur: 0, electronicsRule: true,
    needs: ['Entreprise belge ou néerlandaise (BCE, TVA, SEPA)', 'EAN par produit', 'Taux de commission de votre catégorie'], facts: ['Pas d’abonnement ; commission = montant fixe + pourcentage selon la catégorie (grille non relevée : à saisir).'], source: src('https://partnerplatform.bol.com') }),
  Object.freeze({ id: 'tiktok_shop', label: 'TikTok Shop', kind: 'social', mission: 'tiktok_shop', countries: ['BE'], effort: 'medium', risk: 'moyen',
    commission: () => null, payment: null, monthlyFeeEur: 0, electronicsRule: true,
    needs: ['Vidéos produit', 'Taux de commission de votre catégorie'], facts: ['Ouvert en Belgique depuis le 15/06/2026 ; commission par catégorie sur ventes et livraison (taux non relevés : à saisir).'], source: src('https://newsroom.tiktok.com') }),
  Object.freeze({ id: 'ebay', label: 'eBay', kind: 'marketplace', mission: 'ebay', countries: ['BE', 'FR'], effort: 'medium', risk: 'moyen',
    commission: (family) => (family === 'phone_case' || family === 'electronics' ? fee(7.5, 0.35, 'total') : null), payment: fee(0), monthlyFeeEur: 0, electronicsRule: true,
    needs: ['Compte professionnel', 'Taux de votre catégorie'], facts: ['eBay.fr professionnel : accessoires mobiles 7,5 % + 0,35 € par commande ; autres catégories à saisir.'], source: src('https://www.ebay.fr/help/selling/fees-credits-invoices/frais-vendeurs-professionnels?id=4809') }),
  Object.freeze({ id: 'cdiscount', label: 'Cdiscount', kind: 'marketplace', mission: 'cdiscount', countries: ['FR'], effort: 'high', risk: 'moyen',
    commission: () => fee(15), payment: fee(0), monthlyFeeEur: 39.99, electronicsRule: true,
    needs: ['Éligibilité d’un vendeur belge à vérifier', 'Abonnement 39,99 € HT par mois'], facts: ['15 % en général ; abonnement 39,99 € HT par mois ; éligibilité d’un vendeur belge non vérifiée.'], source: src('https://marketplace.cdiscount.com/en/prices') }),
  Object.freeze({ id: 'kaufland', label: 'Kaufland', kind: 'marketplace', mission: 'kaufland', countries: ['DE'], effort: 'high', risk: 'moyen',
    commission: () => null, payment: fee(0), monthlyFeeEur: 39.95, electronicsRule: true,
    needs: ['EAN obligatoire', 'Abonnement 39,95 € HT par mois', 'Taux de votre catégorie (4 à 16 %)'], facts: ['Pas de site belge ; abonnement 39,95 € HT par mois ; commission 4 à 16 % selon la catégorie.'], source: src('https://www.kaufland.de') }),
]);
export const CHANNEL_IDS = Object.freeze(CHANNELS.map((c) => c.id));
export const channelById = (id) => CHANNELS.find((c) => c.id === id) ?? null;
