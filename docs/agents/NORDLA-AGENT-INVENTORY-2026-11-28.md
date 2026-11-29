# Nordla - inventaire des modules, des agents IA et priorités (28 novembre 2026)

Statut : document de travail, non publié. Aucune fusion, aucun push, aucun déploiement, aucun appel de fournisseur IA, aucun secret `GROWTH_AI_*` configuré.

## 1. Méthode et limites

- Lecture du code, pas des documents. Référence : la ligne **déployée sur le Core** (`feature/finance-core-screen` à `ef98f028`). La ligne Growth (`release/growth-staging` à `47595f1e`) ne contient pas quatre modules déployés (`asset-library`, `connections`, `gbp-drafts`, `video-drafts`) et trois réglages (`settings-notifications`, `settings-preferences`, `settings-team`).
- Référence de statut : le catalogue d'entitlements `src/identity/module-catalog.js` (AVAILABLE / DEMO / PLANNED), qui se déclare lui-même « honnête ».
- Non vérifié : l'état réel des services en production pour chaque module, le contenu des fichiers `finance/` qui portent un nom d'agent (5 fichiers, non lus), et si `aiProvider` est configuré sur Analyses en production.

## 2. Modules

| Module | Statut catalogue | Ce qui existe (code) | Agents IA | Preuve de test |
|---|---|---|---|---|
| Core (tenant, sécurité, sync) | - | passerelle, session, tenant, sync | aucun | oui |
| Parle à Nordla | - (module map : `implemented: false`) | routeur par module : assistant Analyses (déterministe + orchestrateur optionnel si un fournisseur est passé) | assistant Analyses, non configuré ici | partiel |
| Finance | AVAILABLE | 87 fichiers, factures, trésorerie, Peppol, OCR | 5 fichiers nommés agent, rôle non lu | 75 fichiers de test |
| Analyses | AVAILABLE | rapports, outils, assistant | assistant (voir Parle) | partiel |
| Stock / Achats (sourcing, buying, procurement) | AVAILABLE (Sourcing / Achats / Stock) | achats, stock, sourcing terrain | vision produit (Claude Haiku) **seulement si une clé est fournie**, sinon désactivée | oui |
| Sourcing (Chine) | incluse ci-dessus | champ, dossiers, décisions | vision (voir ci-dessus) | oui |
| Développement des ventes (Growth) | AVAILABLE | 14 pages, objectif hebdomadaire, SSO, sources (produits, audience, contenu, magasin, abandons, publicité, réseaux, boîte de réception, suivi commercial) | **8 agents** : strategist, products, audience, content, store, conversion, ads, experiments ; passerelle Anthropic | 27/27 hébergé-SSO ; évaluation offline 24+5+3+7 cas ; **0 réponse réelle notée** |
| Création (Creator) | DEMO | création créative, campagnes, production, critique, rafraîchissement | agents creative-runtime (8 fichiers) et creative-intelligence (4) : rôles définis par fabrique, ports fournisseur ; bout en bout sans fournisseur | nombreux tests, rejeu sans modèle |
| Marketing | PLANNED | briefs, passerelle de création | aucun | oui (partiel) |
| Branding | PLANNED | profil de marque, preuves d'allégations | aucun | oui (partiel) |
| Vidéo | DEMO | brouillons MP4 + une légende par réseau, aucun envoi, **aucun flux d'approbation** (état unique « brouillon ») | aucun | 1 fichier de test |
| Google Business | DEMO | brouillons de publication, approbation liée à la version, publication **attestée à la main** (pas d'API Google) ; **validation branchée sur `proposals.js` (lot 1)** | aucun | 1 fichier de test + 4 tests de branchement (`test/gbp-shared-proposals.test.js`) |
| Connexions | DEMO | connecteurs, fournisseurs | aucun | 1 fichier de test |
| Réseaux sociaux | (sous Marketing) | calendrier, règle « publication manuelle seulement » (`autoPublishBlockers`) | 3 fichiers mentionnent agent/assistant : non lus | oui |
| Market Radar | PLANNED | **aucun code** (mention dans le catalogue uniquement) | aucun | aucun |
| Paramètres | AVAILABLE/partiel | sécurité, préférences, notifications, équipe, général | aucun | oui |

## 2 bis. État d'intégration (vérifié dans le code de cette branche)

| Flux | Présent sur cette branche | Branché sur `proposals.js` | Note |
|---|---|---|---|
| Google Business (approbation par version, attestation) | oui (`src/gbp-drafts/`, `src/sourcing/server/gbp-host.js`) | **oui** | Versions et événements existants conservés : une approbation enregistrée avant ce lot reste valide. |
| Growth (brouillons d'agents, états A4) | **non** : absent de cette ligne (présent sur `release/growth-staging`, `47595f1e`) | non | À brancher sur sa propre ligne, après revue de Growth. |
| Vidéo (brouillons MP4) | oui, mais **sans approbation** (un seul état « brouillon ») | sans objet | Rien à brancher : ajouter une validation serait une nouvelle fonction, à décider. |

Modules réellement intégrés à la validation partagée : **Google Business uniquement**. Les autres sont planifiés ou sans flux d'approbation.

## 3. Constat principal : la validation humaine existe trois fois

- Growth : brouillons d'agents avec états `to_validate / pending / validated / rejected` (A4), décision humaine (ligne Growth, non présente ici).
- Google Business : approbation liée à la version (texte, bouton, lien, image), publication attestée. **Branché.**
- Vidéo : brouillons seulement, aucune publication, aucune approbation.

Le module `src/shared/proposals.js` factorise ce principe sans exécuter : une proposition a une version (SHA-256, ou celle du module si elle en a déjà une), seul un humain autorisé peut approuver ou révoquer cette version, toute modification retire l'approbation, et `canExecute()` est le seul point de contrôle pour un futur exécutant. Aucun appel externe n'est fait par ce module ni par le branchement GBP (test G-4).

## 4. Matrice de priorités

| # | Lot | Gain attendu | Dépendances | Preuve de réussite | Coût / accord |
|---|---|---|---|---|---|
| 1 | Validation partagée des propositions (fait, branche dédiée) | une seule règle pour toute action qui modifie une donnée ou contacte un tiers | aucune | 14 tests unitaires : humain seul, version liée, révocation, pas d'exécution | aucun |
| 1 bis | Google Business branché sur la validation partagée (fait, même branche) | une seule règle de décision pour le seul flux existant | lot 1 | 18 tests GBP + branchement verts (anciennes approbations conservées) | aucun |
| 2 | Brancher Growth (A4) sur la validation partagée, sur la ligne Growth | moins de code dupliqué | lot 1 + revue de Growth | tests Growth existants verts, comportement identique | aucun, mais refactor à valider |
| 3 | Évaluation réelle de Growth | savoir si les agents sont utiles | fournisseur choisi, budget | cas notés, taux d'échec, aucune fuite de donnée personnelle | **coût API, à approuver** |
| 4 | Parle à Nordla (routeur lecture seule) | réponses sur les chiffres Analyses | fournisseur, droits par module | réponses fondées sur le rapport, refus si pas de donnée | **coût API, à approuver** |
| 5 | Google Business : publication par API | publication automatique | accès API Google, validation | - | **bloqué : pas d'accès API** |
| 6 | Vidéo : TikTok / Instagram | publication | comptes, API | - | **bloqué : accès à décider** |
| 7 | Market Radar | - | **aucune source de données fiable** | - | **ne pas implémenter** |

### Growth A4 (branche locale `feature/growth-a4-proposals`, non fusionnée)

- Fait : la décision sur un brouillon Stratège (validé / rejeté) passe par `proposals.js`. La version est le sha-256 canonique du contenu affiché ; le serveur l'envoie (`draft_versions`) et la page la renvoie avec la décision ; toute différence est refusée (`VERSION_CHANGED`) sans écriture. Révocation possible (`/api/growth/agents/revoke`, version exigée).
- Fait : une approbation historique sans version vérifiable est affichée en attente. Un brouillon de plus de 16 Ko ne peut pas être approuvé (413 `DRAFT_TOO_LARGE`), sans approbation partielle.
- Tests : `growth-a4-version` 7/7, `growth-a4-shared` 6/6, `growth-a4` et `growth-a5` verts ; suite Growth de la branche : 545 réussis, 0 échec, 1 ignoré.
- Limites : aucun bouton de révocation dans l'interface (route seulement) ; une approbation d'avant ce lot reste en attente jusqu'à nouvelle décision ; pas de vérification visuelle de la page.

### Lot suivant recommandé

- **Growth A4 sur la validation partagée**, dans une branche dédiée créée depuis `release/growth-staging`. Valeur : une seule règle de décision pour les brouillons d'agents. Preuve : les tests Growth existants restent verts, un brouillon proposé par un agent ne peut être approuvé que par un humain, et une modification du texte retire l'approbation. Dépendance : revue de Growth par le propriétaire. Aucun coût, aucun fournisseur.
- Ensuite seulement, les lots qui demandent un accord : évaluation réelle de Growth et Parle à Nordla (fournisseur et budget), publication GBP par API (accès Google), TikTok/Instagram (accès à décider).

## 5. Architecture cible (minimale)

- **Agents partagés** : une seule passerelle (`createAgentGateway` de Growth : registre, sortie stricte, délai, quota, filtre de données personnelles, provider séparé). Elle sera extraite vers `src/shared/agents/` seulement quand un second module l'utilisera.
- **Agents spécialisés** : uniquement là où le métier l'exige (Growth, Création, Analyses).
- **Accès** : depuis le Core, avec l'entitlement du module ; un agent ne voit que les données du module qui l'appelle.
- **Finance et Analyses** : lecture seule pour les agents.
- **Actions** : toujours une proposition (lot 1), approuvée par un humain autorisé, puis exécutée par un exécutant distinct qui passe par `canExecute()`.

## 6. Critères d'évaluation par ajout

- Un agent n'est retenu que s'il a un cas d'usage, des données fiables et un critère mesurable (taux de réponses fondées sur les données, refus corrects quand la donnée manque, zéro donnée personnelle dans les entrées).
- Pas d'agent générique : chaque agent porte un rôle métier nommé.

## 7. Points à décider par le propriétaire

1. Fournisseur IA et budget (aucun n'est configuré).
2. Accès API Google Business et TikTok/Instagram, ou publication manuelle maintenue.
3. Faut-il masquer le formulaire de connexion en mode SSO-only (voir le chantier du 28 novembre).
