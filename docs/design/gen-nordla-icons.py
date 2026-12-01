# Generates the CSS block for the shared Nordla icons (.nd-ph, Phosphor duotone files in src/shared/assets/nordla/icons/) and
# platform logos (.nd-plat, src/shared/assets/nordla/brands/), between markers in src/shared/nordla-ds.css.
import io, os, re
REPO = os.path.abspath(os.path.join(os.path.dirname(__file__), '..', '..'))  # run: python -I docs/design/gen-nordla-icons.py
ICONS = os.path.join(REPO, 'src', 'shared', 'assets', 'nordla', 'icons')
DS = os.path.join(REPO, 'src', 'shared', 'nordla-ds.css')

# Nordla icon name -> Phosphor Icons 2.1.1 duotone file (MIT, assets/duotone/<name>-duotone.svg), stored unchanged as icons/<nordla name>.svg.
# Owner choice 30/11/2026: Phosphor duotone for every Nordla picto. The duotone layer (opacity .2) shows as a light tint of the module colour.
P = {
  'accueil': 'house',
  'graphique': 'chart-bar',
  'tendance-hausse': 'trend-up',
  'tendance-baisse': 'trend-down',
  'facture': 'receipt',
  'facture-envoi': 'invoice',
  'paiement': 'credit-card',
  'banque': 'bank',
  'euro': 'currency-eur',
  'retard': 'clock-countdown',
  'validation': 'check-circle',
  'risque': 'warning',
  'information': 'info',
  'opportunite': 'sparkle',
  'insight': 'lightbulb',
  'recommandation': 'star',
  'priorite': 'flag',
  'assistant': 'robot',
  'decision': 'scales',
  'explication': 'question',
  'action': 'arrow-circle-right',
  'donnees-a-jour': 'seal-check',
  'donnees-partielles': 'chart-pie-slice',
  'vide': 'tray',
  'produit': 'package',
  'stock': 'warehouse',
  'livraison': 'truck',
  'fournisseur': 'factory',
  'boutique': 'storefront',
  'place-de-marche': 'shopping-bag',
  'cadeau': 'gift',
  'etiquette': 'tag',
  'clients': 'users',
  'client': 'user',
  'message': 'chat-circle',
  'email': 'envelope-simple',
  'telephone': 'device-mobile',
  'video': 'video-camera',
  'photo': 'camera',
  'publication': 'image',
  'calendrier': 'calendar-blank',
  'notification': 'bell',
  'parametres': 'gear-six',
  'securite': 'shield-check',
  'cadenas': 'lock-simple',
  'connexion': 'link-simple',
  'web': 'globe-simple',
  'synchronisation': 'arrows-clockwise',
  'recherche': 'magnifying-glass',
  'filtre': 'funnel-simple',
  'telecharger': 'download-simple',
  'importer': 'upload-simple',
  'modifier': 'pencil-simple',
  'ajouter': 'plus',
  'historique': 'clock-counter-clockwise',
  'objectif': 'target',
  'localisation': 'map-pin',
  'langue': 'translate',
  'audience': 'users-three',
  'contenu': 'pencil-line',
  'automatisation': 'lightning',
  'lecture': 'eye',
  'grille': 'squares-four',
  'megaphone': 'megaphone',
  'pinceau': 'paint-brush',
  'point-du-matin': 'sun-horizon',
  'changements': 'arrows-left-right',
  'exploration': 'compass',
  'potentiel': 'rocket-launch',
  'entonnoir': 'funnel',
  'pipeline': 'kanban',
  'reception': 'tray-arrow-down',
  'reseaux': 'share-network',
  'publicite': 'megaphone-simple',
  'branchements': 'plugs-connected',
  'reglages': 'sliders-horizontal',
  'note': 'note-pencil',
  'plus-options': 'dots-three',
  'micro': 'microphone',
  'document': 'file-text',
  'retour': 'caret-left',
  'suivant': 'caret-right',
  'fermer': 'x',
  'a-faire': 'list-checks',
  'pieces': 'coins',
  'panier': 'shopping-cart',
  'batiment': 'buildings',
  'livre': 'book-open',
  'visites': 'calendar-check',
  'sauvegarde': 'cloud-check',
}
missing = [n for n in P if not os.path.exists(os.path.join(ICONS, n + '.svg'))]
assert not missing, f'icons missing in {ICONS}: {missing}'

# One SVG sprite with every icon as a <symbol> (id = Nordla name): menus that draw inline <svg> reuse it with
# <svg viewBox="0 0 256 256"><use href="/nordla-assets/icons/sprite.svg#name"/></svg>; colour = currentColor, no stroke.
syms = []
for n in P:
    src = io.open(os.path.join(ICONS, n + '.svg'), encoding='utf-8').read()
    inner = re.sub(r'^.*?<svg[^>]*>|</svg>\s*$', '', src.strip(), flags=re.S)
    syms.append(f'<symbol id="{n}" viewBox="0 0 256 256"><g fill="currentColor" stroke="none">{inner}</g></symbol>')
io.open(os.path.join(ICONS, 'sprite.svg'), 'w', encoding='utf-8', newline='\n').write('<svg xmlns="http://www.w3.org/2000/svg">' + ''.join(syms) + '</svg>\n')

# Platform logos: Simple Icons 16.36.0 (CC0) one-colour glyphs in each brand's colour. Platforms without a logo in that set get a
# NEUTRAL Nordla picto (never an imitation of their logo).
BRANDS = {  # key -> (file in brands/, colour token value)
  'shopify': ('brands/shopify', '#7AB55C'), 'instagram': ('brands/instagram', '#FF0069'), 'tiktok': ('brands/tiktok', '#000000'),
  'facebook': ('brands/facebook', '#0866FF'), 'meta': ('brands/meta', '#0467DF'), 'messenger': ('brands/messenger', '#0866FF'),
  'google': ('brands/google', '#4285F4'), 'google-ads': ('brands/googleads', '#4285F4'), 'google-maps': ('brands/googlemaps', '#4285F4'), 'google-analytics': ('brands/googleanalytics', '#E37400'),
  'whatsapp': ('brands/whatsapp', '#25D366'), 'wechat': ('brands/wechat', '#07C160'), 'woocommerce': ('brands/woocommerce', '#96588A'),
  'prestashop': ('brands/prestashop', '#DF0067'), 'odoo': ('brands/odoo', '#714B67'), 'pinterest': ('brands/pinterest', '#BD081C'),
  'youtube': ('brands/youtube', '#FF0000'), 'etsy': ('brands/etsy', '#F16521'), 'ebay': ('brands/ebay', '#E53238'), 'zalando': ('brands/zalando', '#FF6900'),
}
ALIASES = {  # Nordla platform keys -> brand key
  'google_business_profile': 'google', 'google-business-profile': 'google', 'gbp': 'google', 'google_shopping': 'google', 'google-shopping': 'google',
  'google_ads': 'google-ads', 'meta_ads': 'meta', 'meta-ads': 'meta', 'ga4': 'google-analytics', 'google_analytics': 'google-analytics',
}
NEUTRAL = {  # no official one-colour logo available -> neutral picto
  'amazon': 'place-de-marche', 'bol': 'place-de-marche', 'bolcom': 'place-de-marche', 'marketplace': 'place-de-marche',
  'capcut': 'video', 'bancontact': 'paiement', 'peppol': 'facture-envoi', 'bank': 'banque', 'email': 'email', 'site': 'web', 'own_site': 'web', 'winbooks': 'facture', 'codabox': 'banque', 'vies': 'securite', 'bce': 'securite',
}

def sel(keys, suffix=''):
    return ', '.join(f'.nd-plat[data-brand="{k}"]{suffix}' for k in keys)

out = []
out.append('/* === Pictos et logos partagés (D45, lot icônes) : généré par docs/design/gen-nordla-icons.py ===')
out.append('   .nd-ph[data-ico=nom] = icône Phosphor duotone (assets/nordla/icons, MIT), couleur = currentColor (couleur du module par défaut).')
out.append('   .nd-plat[data-brand=cle] = logo de plateforme (assets/nordla/brands : Simple Icons 16.36.0, CC0, glyphe officiel d\'une couleur) ;')
out.append('   .nd-plat.is-tile = logo sur pastille. Plateforme sans logo officiel disponible = picto neutre, jamais une imitation. */')
out.append('.nd-ph { display: inline-block; flex: 0 0 var(--nd-ico-s, 20px); width: var(--nd-ico-s, 20px); height: var(--nd-ico-s, 20px); background-color: currentColor; -webkit-mask: center / contain no-repeat; mask: center / contain no-repeat; vertical-align: middle; }')
out.append('.nd-ph.is-sm { --nd-ico-s: 16px; } .nd-ph.is-lg { --nd-ico-s: 28px; }')
out.append('.nd-ph-bubble { display: inline-grid; place-items: center; flex: 0 0 36px; width: 36px; height: 36px; border-radius: 10px; color: var(--nd-module, var(--nd-bronze)); background: color-mix(in srgb, currentColor 10%, var(--nd-card)); }')
for name in P:
    out.append(f'.nd-ph[data-ico="{name}"] {{ -webkit-mask-image: url(\'/nordla-assets/icons/{name}.svg\'); mask-image: url(\'/nordla-assets/icons/{name}.svg\'); }}')
out.append('.nd-plat { --nd-plat-c: var(--nd-text-2); --nd-plat-s: 20px; position: relative; display: inline-block; flex: 0 0 var(--nd-plat-s); width: var(--nd-plat-s); height: var(--nd-plat-s); vertical-align: middle; }')
out.append('.nd-plat::before { content: ""; position: absolute; inset: 0; background-color: var(--nd-plat-c); -webkit-mask: center / contain no-repeat; mask: center / contain no-repeat; }')
out.append('.nd-plat.is-sm { --nd-plat-s: 16px; }')
out.append('.nd-plat.is-tile { --nd-plat-s: 40px; border-radius: 12px; background: color-mix(in srgb, var(--nd-plat-c) 9%, var(--nd-card)); box-shadow: inset 0 0 0 1px color-mix(in srgb, var(--nd-plat-c) 18%, transparent); }')
out.append('.nd-plat.is-tile::before { inset: 19%; }')
out.append('.nd-plat.is-tile.is-sm { --nd-plat-s: 32px; border-radius: 9px; }')
out.append('.nd-plat.is-tile:is([data-brand="woocommerce"], [data-brand="odoo"], [data-brand="ebay"])::before { inset: 12%; }')
out.append('.nd-plat-chip { display: inline-flex; align-items: center; gap: 6px; font-weight: 600; }')
groups = {}
for k, (f, c) in BRANDS.items():
    keys = [k] + [a for a, t in ALIASES.items() if t == k]
    out.append(f'{sel(keys)} {{ --nd-plat-c: {c}; }}')
    out.append(f'{sel(keys, "::before")} {{ -webkit-mask-image: url(\'/nordla-assets/{f}.svg\'); mask-image: url(\'/nordla-assets/{f}.svg\'); }}')
for k, ico in NEUTRAL.items():
    groups.setdefault(ico, []).append(k)
for ico, keys in groups.items():
    out.append(f'{sel(keys, "::before")} {{ -webkit-mask-image: url(\'/nordla-assets/icons/{ico}.svg\'); mask-image: url(\'/nordla-assets/icons/{ico}.svg\'); }}')
out.append('/* === fin pictos et logos partagés === */')
block = '\n'.join(out) + '\n'

s = io.open(DS, encoding='utf-8').read()
start = s.find('/* === Pictos et logos partagés')
if start >= 0:
    end = s.index('/* === fin pictos et logos partagés === */') + len('/* === fin pictos et logos partagés === */\n')
    s = s[:start] + block + s[end:]
else:
    s = s.rstrip('\n') + '\n\n' + block
io.open(DS, 'w', encoding='utf-8', newline='\n').write(s)
print(len(P), 'pictos,', len(BRANDS), 'logos,', len(NEUTRAL), 'neutres; css', len(block), 'octets')
