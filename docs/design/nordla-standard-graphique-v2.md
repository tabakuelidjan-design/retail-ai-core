# Nordla — Standard graphique officiel (v2)

**Décision :** D45 du registre stratégique (propriétaire, 30/11/2026). Ce document est la référence permanente de conception visuelle de tout Nordla. Il complète le système de design existant (`docs/design/nordla-design-system-v1.md`, jetons `--nd-*`, `nordla-ds.css`, `nordla-charts.js`) sans le remplacer : **il n'y a pas de deuxième système de design**.

**Référence visuelle :** la maquette E-commerce validée, dans `NORDLA-ECOMMERCE-MAQUETTE-GRAPHIQUE-2026-11-30/`. Elle est aussi sur la branche locale `feature/ecommerce-v1`, dans `docs/maquettes/ecommerce/`. Le principe est **le même niveau de qualité partout, pas les mêmes contenus**.

---

## 1. Ce qui ne change pas

- le logo officiel Nordla ;
- le rail principal du Core et la navigation intégrée ;
- la palette (bronze `#95652F`, navy `#0F2A52`, succès `#137A54`, erreur `#B83A2F`, fonds `#F5F6F8` et `#FFFFFF`) ;
- la typographie Montserrat ;
- les icônes officielles ;
- les dimensions et espacements ;
- **la couleur propre à chaque module** : Finance `#46778D`, Analyses `#7842B8`, Stock & Achats `#E87924`, Sourcing `#B92335`, Croissance `#D1A44F`, E-commerce `#0E7C86`, Marketing `#F17821`, Création `#C84FA4`, Branding `#9E2F86`, Paramètres `#6B7280`.

## 2. Composants

Chaque composant n'existe qu'une fois et sert tous les modules.

### 2.1 Déjà partagés : à réutiliser tels quels

| Composant | Où |
|---|---|
| Mini-courbe, courbe d'évolution (une ou plusieurs séries), anneau, comparaison en barres, cascade, barres de contribution, qualité des données, état « insuffisant » | `src/shared/nordla-charts.js` (`NordlaCharts.*`) |
| Jetons de couleur, rayons, ombres, tailles de texte | `src/shared/nordla-ds.css`, `nordla-tokens.css` |
| Barre horizontale des rubriques, menu « Plus » sur téléphone, moteur de pages | Croissance (`src/growth/ui/app.js`) |

### 2.2 Nouveaux, issus de la maquette E-commerce : à promouvoir en composants partagés

Ils sont aujourd'hui dans `docs/maquettes/ecommerce/ec.css`, avec le préfixe `ec-`. Chacun prendra le préfixe `nd-` dans `nordla-ds.css`, ou une fonction dans `NordlaCharts`. **Le premier module qui les construit les rend partagés.**

| Composant | Rôle | Cible |
|---|---|---|
| Carte KPI avec icône et mini-courbe | indicateur principal, période indiquée | `nd-kpi` + `NordlaCharts.sparkline` |
| Pastille d'état (réussite, attention, information, neutre, risque) | statut, risque, verdict | `nd-pill` + `is-ok` / `is-warn` / `is-bad` / `is-info` / `has-dot` (préfixes obligatoires : le Core a déjà `.ok`, `.warn`…) |
| Puces de filtre avec compteur | filtres interactifs | `nd-filters` / `nd-filter` (`aria-pressed`) |
| Contrôle segmenté | choisir un produit, une vue | `nd-seg` |
| Comparatif horizontal (libellé, logo, barre, valeur) | comparer canaux, sources, gammes | `NordlaCharts.hbars` |
| Entonnoir de conversion | parcours d'achat, abandons | `NordlaCharts.funnel` |
| Barre de couverture empilée | couverture, répartition en parts | `NordlaCharts.stack` |
| Jauge de progression | budget, objectif | `nd-gauge` |
| Carte d'opportunité (photo, canal, rentabilité, risque, action) | opportunités, missions | `nd-opp` |
| Carte produit avec vraie photo (variante mobile) | catalogue, sourcing, stock | `nd-product` |
| Tuile de plateforme avec logo officiel | canaux, connexions | `nd-logo` + bibliothèque de logos |
| Carte d'agent IA (rôle, statut, couverture) | agents de tous les modules | `nd-agent` |
| Mini-statistique | chiffres secondaires | `nd-mini` |
| Tableau compact (défile seul sur téléphone) | moteur de rentabilité, listes chiffrées | `nd-table` |
| État vide avec action | donnée manquante et comment la compléter | `nd-state` + `nd-action-ghost` |
| Panneau de détail au clic | détails sans texte permanent | `nd-drawer` |

**Statut (30/11/2026)** : livrés dans `nordla-ds.css`, `nordla-charts.js` (`columns`, `hbars`, `funnel`, `stack`, `hydrate`) et `nordla-charts.css`, branche `design/d45-harmonisation`. Un écran rendu en texte écrit `<div data-nc="columns" data-nc-data="…">` et la page appelle `NordlaCharts.hydrate()` après le rendu.

**Règle de modification :** changer un composant partagé, c'est vérifier tous les modules qui l'utilisent, en captures avant et après. Aucune régression n'est acceptée.

### 2.3 Logos officiels des plateformes

Pages officielles consultées le 30/11/2026 :

| Plateforme | Ce que dit la marque |
|---|---|
| Shopify, Google, TikTok, eBay, WooCommerce, Amazon | autorisation écrite, licence ou partenariat exigés pour afficher le logo |
| Meta (Facebook, Instagram) | fichiers officiels utilisables tels quels, sans suggérer de partenariat |
| Pinterest | badge « P » utilisable tel quel, sans suggérer de partenariat |
| Etsy, bol, Cdiscount, Kaufland | aucun kit trouvé |

**Règle :**
- sans autorisation, le **nom de la plateforme en texte** (ou un monogramme neutre) ;
- jamais un logo redessiné, modifié ou tiré d'un site tiers ;
- les icônes du pack Nordla (Facebook, Instagram, TikTok, Google) sont des rendus de référence, pas les fichiers officiels.

## 3. Données

1. Uniquement des données réelles. Aucun graphique, résultat, marge ou indicateur inventé.
2. Chaque chiffre dit **sa période**. Toute comparaison se fait sur des périodes **cohérentes et nommées**, par exemple « 12 derniers mois » ou « novembre en cours ». Un mois incomplet est marqué.
3. Une donnée manquante affiche un **état clair et l'action pour la compléter** : connecter, importer, saisir. Jamais un zéro.
4. Chaque chiffre a sa nature : réel, calculé ou provisoire.
5. Récupérer, représenter ou calculer des données ne déclenche **aucun appel IA payant** (règle C10).
6. Les photos sont **les vraies photos des catalogues connectés**.

## 4. Lisibilité et responsive

À vérifier sur **ordinateur (1440 px), tablette (768 px) et téléphone (390 px)**. L'absence de débordement ne suffit pas :

- [ ] textes lisibles, sans mots coupés un par un ni colonnes trop étroites ;
- [ ] photos à une taille utile, cartes produits pensées pour le téléphone ;
- [ ] cartes bien disposées : une colonne sur téléphone, deux sur tablette si la place le permet ;
- [ ] graphiques lisibles (axes, légendes, valeurs) ;
- [ ] boutons d'au moins 40 px de haut sur téléphone, action principale visible sans chercher ;
- [ ] navigation : rubriques accessibles, menu « Plus », retour au Core ;
- [ ] détails au clic utilisables au doigt (panneau en bas d'écran sur téléphone).

## 5. Méthode, module par module

1. Lister et préserver toutes les fonctionnalités existantes.
2. Préparer une maquette graphique avec les composants partagés et les données réelles.
3. Présenter les captures ordinateur, tablette et téléphone, et une comparaison avec la référence si une référence est fournie.
4. **Validation visuelle du propriétaire.** La validation technique ne la remplace jamais.
5. Implémenter, sans toucher à la logique métier, à la sécurité ni aux données pour des raisons graphiques.
6. Vérifier les fonctionnalités et l'absence de régression, captures avant et après.

**Contraintes :**
- pas de refonte simultanée de tous les modules ;
- ne jamais retarder la mise en production de NORDLA NOW pour le commerce pilote ;
- deux sessions ne modifient jamais les mêmes fichiers en même temps.

## 6. Modules concernés et ordre proposé

**Liste (D45) :** Tableau de bord Core, Parle à Nordla, Finance, Analyses, Stock et Achats, Sourcing, Développement des ventes, E-commerce, Branding, Marketing, Création, Vidéo, GBP, Connexions, Paramètres. Chaque module garde sa mission et ses fonctions.

**Ordre proposé (PROPOSÉ, à valider) :**
1. **E-commerce** : construit directement avec les composants partagés ; il les crée.
2. **Développement des ventes** : même moteur de pages, gain le plus rapide.
3. **Tableau de bord Core**.
4. **Analyses**.
5. **Finance** : module le plus abouti, à traiter avec prudence.
6. Les autres modules, selon leur usage réel.

Tout commence après la mise en service du commerce pilote.
