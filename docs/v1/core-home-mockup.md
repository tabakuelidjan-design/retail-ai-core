# Maquette de l'accueil Nordla Core : référence visuelle (non validée)

Statut au 2026-11-20. **Référence visuelle seulement.** Cette maquette n'est pas un écran livré, ni une preuve d'état. Image : `docs/v1/reference/core-home-mockup.webp`.

## Ce qu'elle montre et ce qui en est retenu

| Élément de la maquette | Retenu pour la V1 | Condition |
|---|---|---|
| Titre « Nordla Core », bandeau « Système opérationnel » | oui | l'état affiché doit venir du serveur, pas être figé |
| Grille « Mes modules » (cartes avec état et chevron) | oui | même structure que `GET /api/core/modules`, un module = une carte |
| Modules Finance, Stock & Achats, China Sourcing, Analyses, Développement des ventes, Branding & Création, Fournisseurs | oui | chacun avec son état réel : DISPONIBLE, LECTURE SEULE, LIMITÉ, NON RACCORDÉ… |
| Modules Ventes & CRM, Publications & Campagnes, Produits, Conformité, Agents & Automatisations | **non** | non construits ou non vérifiés : ne pas les afficher comme disponibles (catalogue seulement) |
| Chiffres (tâches 12, actions 28, temps 2 min, dépenses IA € 24,50, 128K tokens, répartition des modèles) | **non** | valeurs d'exemple : aucune donnée réelle, ne doivent pas apparaître en production |
| Anneau central « Agents IA / Données / Outils / Règles » | non pour la V1 | décoratif ; ne pas introduire de fonction non vérifiée |
| Activité des agents (dernières actions) | non pour la V1 | pas de journal d'activité unifié vérifié |
| Sécurité & Guardian (pied de menu) | à décider | seulement si l'écran existe |
| Menu latéral (Parle à Nordla, Finance, China Sourcing, Stock & Achats, Analyses, Fournisseurs, Conformité, Paramètres) | partiel | n'afficher que les entrées dont le module est construit et autorisé pour la personne |

## Règles à respecter pour l'implémentation

- Les états et les droits viennent de `GET /api/core/modules` et du rôle courant. Aucune carte n'affiche « disponible » sans confirmation du serveur.
- Sourcing est une carte de module comme les autres ; il n'est plus l'écran par défaut.
- Le retour « Accueil Nordla » depuis chaque module ramène à cette page commune.
- Pas de chiffre d'exemple, pas de faux état, pas de route inventée.
- Le style (dégradés or, couleurs chaudes) est un choix visuel à valider par le propriétaire avant implémentation ; il n'est pas une spécification.

## Deuxième référence : Core mobile et module Finance

Image : `docs/v1/reference/core-mobile-and-finance-module-mockup.webp`. Elle montre deux écrans mobiles de Core (accueil et liste « Modules ») et un écran de module desktop (Finance). Même réserves : chiffres d'exemple, modules non construits (Ventes & CRM, Produits, Conformité, Agents & Automatisations, Publications & Campagnes), insights IA non vérifiés.

Règle retenue pour tous les modules :
- Une même identité (logo Nordla, en-tête, cartes, typographie) ; chaque module a sa propre couleur dans le menu latéral (ou la barre de navigation mobile), pour que la personne voie qu'elle a changé de module.
- Le menu latéral et la liste des modules n'affichent que les modules construits et autorisés pour la personne ; un module non construit n'est pas affiché comme une entrée active.
- Les onglets d'un module (Vue d'ensemble, Transactions, Factures, Paiements…) ne sont montrés que si leur écran existe.
- Les actions rapides (nouvelle facture, nouveau paiement, rapprochement, export) ne sont montrées que si l'action est vérifiée et autorisée pour le rôle. Aucune n'écrit depuis la maquette.

## Troisième série : pages des modules (références)

Dossier `docs/v1/reference/`. Règle : le menu latéral reprend la maquette Finance (même structure, icônes et largeur) ; sa couleur change d'un module à l'autre. Le contenu des pages suit les maquettes ci-dessous.

| Fichier | Module / page | Usage |
|---|---|---|
| `sourcing-mobile-flow-mockup.webp` | China Sourcing (mobile) : accueil, liste des exposants, fiche, prise de note, suivi des visites | parcours terrain Sourcing |
| `growth-vue-ensemble-mockup.webp` | Growth : Vue d'ensemble | page d'accueil Growth |
| `growth-opportunites-mockup.webp` | Growth : Opportunités (liste, filtres, détail) | page Opportunités |
| `growth-produits-mockup.webp` | Growth : Produits (ventes, marges, stock, potentiel) | page Produits Potentiels |
| `growth-audience-mockup.webp` | Growth : Audience (segments, signaux, actions) | page Audience |
| `growth-audience-prompt-mockup.webp` | prompt de conception de la page Audience | cadrage de contenu (pas une maquette d'écran) |
| `growth-croissance-magasin-mockup.webp` | Growth : Croissance magasin (boutiques, insights) | page Croissance magasin |
| `growth-contenu-mockup.webp` | Growth : Contenu (fiches à améliorer, recommandations) | page Contenu |

Réserves communes à ces maquettes :
- Les chiffres, noms de produits, boutiques et sources (Google Ads, Meta, TikTok, Shopify…) sont des exemples. Une source non connectée affiche son état réel (« non connectée » ou « non configurée »), jamais un chiffre.
- Les pages doivent exister dans le code avant d'être affichées. Growth expose aujourd'hui : vue d'ensemble, opportunités, produits potentiels, audience, contenu, abandons des visiteurs et croissance magasin. Les pages absentes du code ne sont pas ajoutées par cette clôture.
- Le prompt Audience (`growth-audience-prompt-mockup.webp`) sert de cadrage : en-tête, KPI, répartition des segments, segments prioritaires, signaux, tableau, actions recommandées.

## Écart constaté avec l'état actuel

Aujourd'hui, la racine du service Sourcing affiche l'application Sourcing ; le panneau à sept modules existe (`src/sourcing/ui/modules-panel.js`) mais n'est pas l'entrée. Le lien « Accueil Nordla » de Growth ramène à cette racine Sourcing. Ces deux points sont à corriger pour atteindre la maquette.

## Décision requise

1. Valider la maquette comme cible visuelle, ou demander une version corrigée (modules non construits retirés, chiffres d'exemple retirés).
2. Autoriser ensuite le plan d'implémentation sur branche locale, sans push ni déploiement.
