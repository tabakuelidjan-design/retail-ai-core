# Nordla V1 : manifeste de release

Statut au 2026-11-20. **Aucun SHA Railway n'a été vérifié.** Toute mention « déployé » est une hypothèse documentaire (ADR 0004 du 28 sept.) et doit être constatée sur Railway avant publication.

Principe : chaque service se déploie séparément depuis le même dépôt, par `src/service-start.js` (variable `NORDLA_SERVICE`). Il n'y a pas de fusion unique : les lignes release se contredisent deux à deux (14 à 28 fichiers en conflit). Ce manifeste fixe le SHA de chaque service, sans fusion artificielle. Le manifeste reproductible est dans `docs/v1/candidate-manifest.json`.

## 1. Services déployables

| Service | `NORDLA_SERVICE` | Branche release | SHA | Démarrage | Branche de travail locale | Statut Railway |
|---|---|---|---|---|---|---|
| Sourcing / Achats / API Core `/api/core/*` et identité Core | `sourcing` | `origin/release/sourcing-staging` | `9a65da9e` | `node src/service-start.js` (`railway.json`, `deploy/sourcing/Dockerfile`) | `docs/v1-closure` (`35b810ea`) ; `contracts/v1-sourcing` `9c964bea` | **non vérifié** |
| Core : synchronisation Shopify | `core` | même dépôt que Sourcing | `9a65da9e` (même code) | `node src/service-start.js` | aucune | **non vérifié** |
| Finance | `finance` | `origin/release/finance-staging` | `361c06f5` | `node src/service-start.js` | `contracts/v1-finance` `4fdf668f` | **non vérifié** |
| Analyses | `analytics` | `origin/release/analytics-staging` | `f440255c` (+ correction locale `d0b92df3`) | `node src/service-start.js` | `fix/analytics-v1-tests` `d0b92df3` ; `contracts/v1-analytics` `946c12da` | **non vérifié** |
| Growth | `growth` | `origin/release/growth-staging` | `fb9eafe4` | `node src/service-start.js` (`src/growth/server/hosted-main.js`) | `ci/growth-linux-v1` `111f2a60` ; `contracts/v1-growth` `a56014c7` | **non vérifié** |

Remarques :
- `core` et `sourcing` tournent depuis le même SHA ; Core n'a pas de SHA distinct.
- Growth ne peut pas démarrer depuis la release Sourcing : `9a65da9e` ne déclare pas `growth` dans `service-start.js`.
- `src/service-start.js` de la release Sourcing refuse de démarrer si `NORDLA_SERVICE` est absent ou inconnu.
- Finance : pas de route `/version` dans la release `361c06f5`. Analyses a une route `/version` (`src/analytics-premium/server/app.js`).

## 1 bis. Vérification Railway (lecture seule, 2026-11-20)

Projet `app.nordla.app`, environnement `staging` uniquement. Lecture par `railway variable list` (clés et `NORDLA_SERVICE` seulement, aucune valeur secrète affichée), `railway deployment list` (dernier SUCCESS) et `GET /version` public.

| Service Railway | `NORDLA_SERVICE` | SHA servi (dernier SUCCESS) | Manifeste `fb53586d` | Constat |
|---|---|---|---|---|
| `sourcing-staging` | `sourcing` | `9a65da9e` (`release/sourcing-staging`), confirmé par `/version` | `9a65da9e` | **conforme** ; `/version` répond `"service":"core"` pour ce service |
| `core-staging` | `core-once` | non renseigné par Railway (aucun métadonnée commit) | `core` = `9a65da9e` | **non vérifié** ; le service n'est pas en mode `core` |
| `Core` (sans `NORDLA_SERVICE`) | absent | aucun déploiement listé | — | service hérité, non utilisé dans le manifeste |
| `finance-staging` | `finance` | `64e61735` (`release/finance-staging`), confirmé par `/version` | `361c06f5` | **écart** : `64e61735` est la tête de `origin/release/finance-staging`, descendante de `361c06f5` |
| `Finance` (sans `NORDLA_SERVICE`) | absent | aucun déploiement listé | — | service hérité |
| `analytics-staging` | `analytics` | `d3b30381` (`release/analytics-staging`), confirmé par `/version` | `f440255c` | **écart** : `d3b30381` est descendante de `f440255c` mais n'est atteignable depuis aucune branche locale ni distante de ce clone ; `origin/release/analytics-staging` = `f440255c` |
| `Analytics` (sans `NORDLA_SERVICE`) | absent | aucun déploiement listé | — | service hérité |
| `growth-staging` | `growth` | `1588e1c7` (dernier déploiement, `/version` absent : 404) | `fb9eafe4` | **écart** : `1588e1c7` descendante de `fb9eafe4`, non atteignable depuis une branche de ce clone ; `/healthz` répond `{"ok":true}` |
| `growth-staging Copy`, `shopify-stub-staging` | — | non examinés | — | hors manifeste |

Conclusion : seul Sourcing est conforme au manifeste. Finance, Analyses et Growth servent des commits plus récents que ceux du manifeste, et Analyses et Growth servent des commits non publiés sur les branches release. **Le manifeste `fb53586d` ne décrit pas l'état servi pour ces trois services.** Il doit être corrigé par le propriétaire ou par une nouvelle release, pas par cette clôture.

## 1 ter. Recette staging (2026-11-20)

- Aucun compte de test n'a été trouvé en configuration locale sécurisée (pas de fichier d'identifiants pour `owner-test`, `admin-test`, `accountant-test`, `viewer-test`, `suspended-test` dans `~/.nordla` ni dans les dépôts). `staging-recipe.md` précise qu'aucun compte n'a été créé.
- Vérification sans identifiant, ordinateur et mobile (375×812) : la page de connexion Sourcing charge, sans erreur console, sans défilement horizontal. Connexion impossible.
- Les endpoints protégés répondent `401` sans session (`/api/core/status`, `/api/core/modules`), ce qui est le comportement attendu.
- **Non réalisé** : connexion Core, états des modules avec compte, accès et retour Finance / Analyses / Sourcing / Growth, rôles, suspension, politique MFA, Brand / Marketing / Creator en session.
- Aucune écriture, aucune migration, aucune modification de variable.

### Contrôle visuel connecté (2026-11-20, compte propriétaire de recette, lecture seule)

Méthode : connexion par `POST /api/auth/login` depuis un script local (mot de passe lu dans `~/.nordla-recette/staging-accounts.env`, jamais affiché), cookies injectés dans Microsoft Edge (Playwright), ouvertures par les routes `/api/core/{finance,analytics,growth}/open`. Aucune écriture métier : seules les sessions et tickets d'ouverture ont été créés, comme le parcours normal. Captures dans `scratchpad/visual/` (desktop 1366 px, mobile 375 px).

| Parcours | Ordinateur | 375 px | Constat |
|---|---|---|---|
| Core (Sourcing, page d'accueil) | rendu, pas de défilement horizontal | rendu, pas de défilement horizontal | **Le tableau des modules n'est pas visible sur cette page** : l'accueil affiche l'application Sourcing ; les états des modules existent par API (`GET /api/core/modules` → 200) et n'ont pas été vérifiés à l'écran |
| Finance | ouverture 200, page rendue (1171 caractères), aucune erreur de page | ouverture 200, page rendue, pas de défilement horizontal | OK |
| Analyses | ouverture 200, page rendue (1642 caractères), aucune erreur de page | ouverture 200, page rendue, pas de défilement horizontal | OK |
| Growth | ouverture 200, rôle OWNER affiché, page rendue (343 caractères) | ouverture 200, page rendue (299 caractères) | OK ; le rendu est lent, un délai de 4 s était trop court lors d'un premier essai |
| Sourcing / Achats / Stock | — | — | **Non ouvert à l'écran** ; état par API : Achats DISPONIBLE, Sourcing DISPONIBLE |
| Brand | — | — | non vérifié à l'écran ; état par API : DISPONIBLE (règles approuvées) |
| Marketing | — | — | non vérifié à l'écran ; état par API : LIMITÉ |
| Creator (Création) | — | — | non vérifié à l'écran ; état par API : LIMITÉ |

États par API (`GET /api/core/modules`, 2026-11-20) : core DISPONIBLE, finance LECTURE SEULE, analytics LECTURE SEULE, procurement DISPONIBLE, sourcing DISPONIBLE, branding DISPONIBLE, marketing LIMITÉ, creative LIMITÉ, growth DISPONIBLE.

Non vérifié : retour vers Core depuis chaque module (le lien « Accueil Nordla » est présent sur Finance, Analyses et Growth, mais le clic n'a pas été joué) ; actions fermées (écritures) ; tableau Core à l'écran ; Sourcing/Achats/Stock et Brand/Marketing/Creator à l'écran.

### Vérifications avant recette ciblée (2026-11-20, `feature/nordla-home-v1` : `7f73c939` puis `c6fe9219`, base `9a65da9e`)

- **Chargement des modules en session** : le garde `!S.token` ne bloque pas une session Nordla authentifiée (`S.token = 'session'`, `session.js` lignes 20 et 52). Aucun correctif nécessaire à ce niveau. En revanche, un échec de `/api/core/modules` laissait l'accueil sur « Chargement » sans fin : corrigé (`c6fe9219`, `homeFailed` dans `modules-panel.js`, message dans `salon.js` et `nordla-home.js`). Tests de régression : `test/sourcing-nordla-home-session.test.js` 4/4.
- **Accueil → Sourcing → retour** : vérifié sur l'aperçu local (fixtures), ordinateur et 375 px : huit cartes, Sourcing ouvert, bouton « ← Accueil Nordla » présent, retour à l'accueil, pas de défilement horizontal.
- **Tests liés à l'accueil et à l'UI** : `sourcing-nordla-home` 9/9, `sourcing-nordla-home-session` 4/4, ensemble des tests UI liés 58/58 (voir ci-dessus).
- **Suite large hors ligne, saisie terrain et UI Sourcing** (79 fichiers) : 721 tests, 712 réussis, 9 échecs. Trois échecs étaient dus à une dépendance absente de la worktree (`pdfkit`) : corrigés par un lien vers les dépendances de la lignée contrats (même `package.json`) ; 6 de ces 8 fichiers passent alors. Les 2 échecs restants sont **antérieurs à la branche** : reproduits à l'identique sur un worktree propre à `9a65da9e` (`sourcing-case-recovery` test 8 : attend le cache `nordla-sourcing-terrain-v2-1`, le fichier porte `v3-security` ; `sourcing-field-v1-merchant-profile` : assertion sur la configuration `sourcing-fit`).
- **`sourcing-ui-syntax.test.js` sous Linux** (`node:24-slim`, `node v24.22.0`, worktree monté en lecture seule) : **1/1 passe**. L'échec sous Windows est donc uniquement le chemin Windows du test (`/app.js`), pas un défaut de l'UI.
- **Non vérifié** : le mode hors ligne sur un vrai serveur ; la saisie terrain sur un téléphone réel ; les retours depuis Finance / Analyses / Growth vers la nouvelle racine.
- **Cible de recette ciblée** : service Railway `sourcing-staging` (`NORDLA_SERVICE=sourcing`), SHA `c6fe9219` (branche locale `feature/nordla-home-v1`, non poussée). Le staging sert aujourd'hui `9a65da9e`. Pour déployer, il faut pousser la branche ou créer une branche de release : **action à autoriser**, non faite. Les services Finance, Analyses et Growth ne changent pas.

### Accueil Nordla (branche locale `feature/nordla-home-v1`, commit `7f73c939`, base `9a65da9e`)

- Fichiers : `src/sourcing/ui/screens/nordla-home.js` (nouveau : cartes depuis `/api/core/modules`, droits confirmés par le serveur seulement, couleur par module), `src/sourcing/ui/screens/salon.js` (vue `nordla` d'entrée après connexion session, bouton « ← Accueil Nordla » sur chaque vue module), `test/sourcing-nordla-home.test.js` (nouveau).
- Tests réellement passés : `sourcing-nordla-home` 9/9 ; ensemble des tests UI liés (`sourcing-field-v1-phone-ui`, `integrated-navigation-panel`, `security-offline-shell`, `core-journal-ui-errors`, `sourcing-parle-panel`, `nordla-ask-ui`, `sourcing-terrain-v2`, `sourcing-nordla-home`) 58/58 ; `node --check` de tous les fichiers `src/sourcing/ui/*.js` et `screens/*.js` : OK.
- Échec connu, **antérieur à la branche** : `test/sourcing-ui-syntax.test.js` échoue sur Windows aussi sur la base `9a65da9e` (le test compare des chemins avec `/app.js`). Non corrigé ici ; à rejouer sous Linux.
- Vérification visuelle : aperçu local avec fixtures de test (états staging observés le 2026-11-20), pas le staging. Ordinateur 1366 px et 375 px : huit cartes, pas de défilement horizontal, Sourcing → « ← Accueil Nordla » → retour à l'accueil OK. Les erreurs 404 restantes viennent d'API non fournies par l'aperçu (cas, espace terrain), pas de l'accueil.
- Non vérifié : mode hors ligne sur un vrai serveur ; retours depuis Finance / Analyses / Growth vers la nouvelle racine (les liens « Accueil Nordla » de ces pages pointent vers la racine Sourcing, désormais l'accueil Nordla : à constater sur le staging après déploiement, non fait) ; sécurité Finance non touchée (aucune route, aucune politique MFA, aucune branche Finance modifiée).

### Liens Core → Growth → retour (2026-11-20, lecture seule, compte propriétaire)

- Lien « Où les visiteurs abandonnent » sur l'accueil Sourcing : ouvre un nouvel onglet, enchaîne `302 /sso` → `200 /api/auth/session` → `200 /api/growth/home`. Growth s'ouvre connecté (rôle OWNER). Échantillon : 4/4 à 10 s d'attente. Des essais à 6 s ont montré soit une page vide, soit le formulaire de connexion : c'est un délai de chargement, non un échec d'autorisation.
- Retour « ← Accueil Nordla » depuis Growth : ramène à la racine du service Sourcing (`sourcing-staging-staging.up.railway.app/`), c'est-à-dire l'écran Sourcing, **pas un accueil Nordla commun** (voir la demande d'accueil Core). Vérifié sur ordinateur et à 375 px.
- Aucune action d'écriture jouée.

### Recette API staging, 19 contrôles (2026-11-20, `scripts/recette-staging.mjs` sans `NORDLA_RECETTE_SERVICE_KEY`)

- **19/19 conformes.** Propriétaire : Core, Finance et Analyses ouverts, données lues (200/200). Comptable : Finance et Analyses ouverts, données lues. Lecture seule : ouverture Finance et Analyses refusée (403), écriture Core refusée (403), refus retrouvé par `requestId`. Suspendu : connexion et statut refusés (401). Autre commerce : refusé (401). Sans session : 401.
- **Non exécutés, volontairement** : étapes 20 à 25 (révocation après suspension). Elles suspendent puis réactivent un membre par la clé de service ; cette écriture n'est pas autorisée.
- Comptes : les cinq comptes de recette existent déjà (configuration locale `~/.nordla-recette/staging-accounts.env`, datée du 2026-11-19). Aucun compte n'a été créé. Aucun compte n'a été supprimé ni désactivé.
- Écritures produites : seules les sessions de connexion, comportement normal de l'application.
- **Non réalisé** : contrôle visuel ordinateur et mobile connecté (tableau Core, états des modules, retour depuis chaque module, Brand, Marketing, Creator). Il demande une session navigateur.

### Contrôles sans session (2026-11-20, après `b490fccd`)

| Service | Public | Ordinateur | Mobile | Constat |
|---|---|---|---|---|
| Sourcing | `sourcing-staging-staging.up.railway.app` | page de connexion chargée, sans erreur console | 375×812 : connexion lisible, sans défilement horizontal | OK ; `/healthz` 200, `/version` 200 (`core`, `9a65da9e`) |
| Finance | `finance-staging-staging.up.railway.app` | **page blanche** ; `#app` vide, 200 sur tous les scripts (13 actifs), aucune erreur console capturée | non testé | à confirmer avec session : le shell ne rend rien sans session, comportement à distinguer d'un défaut |
| Analyses | `analytics-staging-staging.up.railway.app` | réponse 401 `NORDLA_SESSION_REQUIRED` | non testé | attendu sans session |
| Growth | `growth-staging-staging.up.railway.app` | écran « Connexion » avec e-mail / mot de passe | non testé | attendu sans session ; `/healthz` 200 |

## 2. Modules construits : état réel

États : **opérationnel** (testé de bout en bout sur son SHA, recette navigateur faite) · **partiel** (code et tests ciblés verts, recette incomplète) · **démo** (fonctionne sur données ou fournisseurs simulés seulement) · **en préparation** (code présent, non intégré ou non vérifié sur le SHA release) · **fermé** (hors V1, volontairement arrêté).

Aucune recette navigateur n'a été exécutée. **Aucun module n'est donc « opérationnel » au sens strict.**

| Module | Accès Core | Emplacement principal | SHA / branche qui le contient | Tests réellement passés | État | Dépendances | Risque bloquant |
|---|---|---|---|---|---|---|---|
| Core (accueil, identité, sessions, ticket SSO) | fournit l'accès | `src/core-pilot/http.js`, `src/identity/` | `9a65da9e` | `security-v3` 8/8, `settings-security*` 8/8 et 10/10, `security-http` 20/20 (Windows) | **partiel** | Supabase Auth, `identity_*` | Railway non vérifié ; recette navigateur non faite |
| Finance | `modules()` : ligne `finance` | `src/finance/`, `src/finance/sso-ticket.js` | `361c06f5` | `v1-contracts` 4/4 + 1 ignoré (handoff absent) | **partiel** | Core (ticket), migrations `finance_*` | suite Finance complète non exécutée sur ce SHA ; `/version` absent |
| Analyses | ligne `analytics` | `src/analytics-premium/`, `src/analytics-premium/server/app.js` | `f440255c` + `d0b92df3` (local) | Linux 38/40 verts avant correction ; après correction (Windows) `security-v3` 5/5, `finance-sso-session-recheck` 6/6, `analytics-sso` 7/7, `sso-contract` 15/15 | **partiel** | Core (ticket), `analytics` service_role | Linux non rejoué après correction ; `d0b92df3` non poussé |
| Sourcing / Achats / Stock | ligne `procurement` et `sourcing` | `src/sourcing/`, `src/procurement/` | `9a65da9e` pour Sourcing ; Achats/Stock : `feature/stock-achat-v1` (non confirmé dans la release) | Sourcing : 28/29 fichiers ciblés verts ; `provider-security` 5/6 (crash libuv Windows, 5/5 Linux Node 24) | **partiel** | Core, session gate `503` | Achats : présence dans `9a65da9e` à confirmer avant recette |
| Growth | ligne `growth` (si `GROWTH_PUBLIC_URL`) | `src/growth/`, `src/growth/server/hosted-main.js` | `fb9eafe4` ; CI `111f2a60` | Linux Node 24 : 487 tests, 486 réussis, 0 échec, 1 ignoré (58 fichiers, code 0) ; Windows : 2 échecs par crash libuv | **partiel** | Shopify (lecture), `growth_*` migrations, service `growth` | `growth-browser.test.js` exclu ; migrations `growth_*` absentes de la release Sourcing |
| Branding (Brand Identity, Core, Memory, Guardian) | ligne `branding` | `src/branding/` | non attribué à un SHA release dans ce manifeste (tests locaux sur `feature/analytics-pg-reader` `0616546f`) | tests `branding-*` verts sur cette autre lignée ; non rejoués sur un SHA release | **en préparation** | Core, creative-fidelity | aucune preuve sur la release |
| Marketing (GBP, vidéo) | ligne `marketing`, écrans derrière drapeaux | `src/marketing/` (drapeaux d'environnement) | non attribué à un SHA release | non vérifié | **en préparation** | Core, Branding | drapeaux à décider ; non testé |
| Creator (création d'annonces) | ligne `creative` si `NORDLA_CREATOR_MODULE` | `src/creative/`, app Creator | non attribué à un SHA release | Creator : tests de registre verts en local ; une grande partie des `creative-*` échoue ici pour cause d'environnement (module natif `@resvg/resvg-js-linux-x64-gnu` absent du montage Windows) | **démo** (sans fournisseur de génération) | Branding, fournisseur d'images (non branché) | aucun fournisseur réel ; pas de publication |

Notes :
- « Accès Core » = la ligne figure dans `GET /api/core/modules` de la release Sourcing (`src/core-pilot/http.js`, `modules(actor)`). Une ligne absente signifie que le module n'est pas accessible depuis Core sur ce SHA.
- Les modules non listés ici (catalogue, enregistrement sans code, idées) ne sont pas dans ce manifeste.

## 3. Tests passés au SHA (preuve locale)

| Service | Environnement | Résultat | Non exécuté / ignoré |
|---|---|---|---|
| Sourcing `9a65da9e` | Windows, 29 fichiers ciblés | 28 verts ; `provider-security` 5/6 (crash libuv `UV_HANDLE_CLOSING`) | suite complète Sourcing ; `security-session-assurance-finance` 2/3 |
| Sourcing `9a65da9e` | Windows | `security-v3` 8/8, `settings-security-v2` 10/10, `settings-security` 8/8, `security-http` 20/20, `security-session-assurance` 10/10, `-analytics` 1/1, `-handoff` 2/2 | — |
| Finance `361c06f5` | Windows | `v1-contracts` 4/4 + 1 ignoré | suite Finance complète |
| Sourcing `9a65da9e` (rejeu 2026-11-20) | Linux Node 24.22.0 (`node:24-slim`), worktree détaché `src-9a65da9e` monté en lecture seule, `npm ci` dans le conteneur, un processus `node --test` par fichier, 29 fichiers identité / sécurité / settings / SSO | 29 fichiers verts, code 0 (`identity-*`, `security-*`, `settings-*`, `sso-*`) ; `provider-security` non inclus dans ce rejeu |
| Analyses `f440255c` | Linux Node 24, un conteneur par fichier, 40 fichiers | 38 verts ; `security-v3` 4/5, `finance-sso-session-recheck` 6/8 | — |
| Analyses `d0b92df3` (correction locale, rejeu 2026-11-20) | Linux Node 24.22.0 (`node:24-slim`), worktree `nordla-v1-analytics-fix` (HEAD `d0b92df3`, branche `fix/analytics-v1-tests`) monté en lecture seule, `npm ci` dans le conteneur, un processus `node --test` par fichier, 20 fichiers identité / sécurité / SSO / finance-sso | 20 fichiers verts, code 0 : `security-v3` 5/5, `finance-sso-session-recheck` 6/6, `analytics-sso`, `finance-sso`, `sso-contract`, `identity-*`, `security-http` | `growth-browser` exclu ; suites Analytics complètes non rejouées ; correction non poussée |
| Growth `fb9eafe4` | Linux Node 24, une invocation `node --test` sur 58 fichiers | 487 tests, 486 réussis, 0 échec, 1 ignoré, code 0 | `growth-browser.test.js` |
| Growth `fb9eafe4` | Windows, mêmes 58 fichiers | 507 réussis, 2 échecs (crash libuv) | — |

**Run Linux de 210 fichiers modules (`scratchpad/sourcing-modules-linux.txt`) : non probant, à ne pas citer comme preuve de la release Sourcing.** Le conteneur montait `nordla-analytics-pg-reader-wt` (branche `feature/analytics-pg-reader`, `0616546f`), pas `9a65da9e`. Sur 80 fichiers en échec, la cause observée est `Cannot find module '@resvg/resvg-js-linux-x64-gnu'` (binaire natif Windows copié dans le conteneur), donc un problème d'environnement, pas de logique. Le run doit être refait sur un worktree de la release, avec `node_modules` installé dans le conteneur.

Non exécuté : la recette navigateur (ordinateur et mobile) de chaque module ; les jobs GitHub (non poussés) ; la suite complète Finance et Analyses sous Linux après correction.

## 4. Décision MFA

Voir `docs/v1/mfa-session-proof-decision.md`. En résumé : `session-assurance.js` (release Sourcing, Finance) est conservé avec le fail-closed ; la branche `feature/session-mfa-proof` n'est pas fusionnée ; sa migration est reportée à V1.1. **V1 ne revendique pas de preuve MFA par session au sens de la branche proof.**

## 5. Migrations requises

Voir `docs/v1/migrations-reconciliation.md`. Aucune migration n'est appliquée à distance par ce manifeste.

- Migration **nécessaire à la V1** : aucune identifiée comme bloquante pour le périmètre pilote. La preuve de session MFA (`20261120100000_session_mfa_proof`) est reportée à V1.1.
- Sept migrations présentes sur staging et absentes de la release Sourcing (dont `growth_*` et `member_suspension_revokes_sessions`) : décision requise avant tout déploiement Growth ou révocation de session.

## 6. Blocages

### Bloquent la recette staging (`docs/v1/staging-recipe.md`)

1. SHA Railway non vérifiés pour les cinq services (lecture seule Railway à faire).
2. Migrations staging absentes de la release Sourcing : 7 noms, décision à prendre (section 5).
3. `merchants_deprecate_legacy_identity` : à décider avant tout marchand sans identifiant Shopify.
4. Création des comptes de test : nécessite votre accord explicite.

### Bloquent la publication (contrôles d'arrêt)

1. Un SHA Railway reste « non vérifié » pour un service actif.
2. La recette staging n'a pas été exécutée.
3. Aucun job CI de branche release n'a été vérifié (`ci/growth-linux-v1` non poussé).
4. Analyses : run Linux après correction `d0b92df3` manquant.
5. Brand, Marketing, Creator : pas de SHA release attribué ; à inclure ou exclure explicitement avant publication.

### Hors blocage V1 (post-V1)

- Preuve MFA par session (V1.1) et migration associée.
- Recette navigateur Growth et `growth-browser.test.js`.
- Fournisseur réel de génération Creator.
- Dette technique Finance / identité documentée séparément (règle 14 du projet).

## 7. Contrôles d'arrêt

Publication refusée si l'un de ces points reste vrai :
- un SHA Railway est « non vérifié » pour un service actif ;
- la recette staging (`docs/v1/staging-recipe.md`) n'a pas été exécutée ;
- un job CI de la branche release n'est pas vert.

### Retour visuel et libellés (2026-11-20)

- Seule la capture **Paramètres › Connexions (ordinateur)** est validée. Toutes les autres captures de la galerie locale (`Desktop/nordla-galerie-v1`) sont **à revoir** et ne servent pas de référence approuvée.
- Libellé visible « China Sourcing » remplacé par « Sourcing » : titre de page, manifeste web, barre de marque, carte et bouton de l'accueil Nordla, réponse Core « Relié à ce serveur », message de Stock / Achats. Identifiants techniques inchangés.
- Branche `feature/nordla-home-v1` : commits `11e97688` (libellés UI) et `9da48a41` (réponse Core). Tests liés : 51/51.
- Aucun push, aucun déploiement.

### Vérification des maquettes reçues (2026-11-20, statut : à revoir, non approuvées)

Les dix images envoyées sont identiques (même contenu binaire) aux fichiers déjà présents dans `docs/v1/reference/`. Aucune n'est marquée approuvée. Écarts constatés avec les écrans construits :

| Maquette | Ce qui est construit | Écart principal |
|---|---|---|
| Accueil Core (ordinateur) | accueil Nordla : une carte par module lue depuis l'API | modules non construits affichés (Ventes & CRM, Publications, Produits, Conformité, Agents) ; chiffres d'exemple ; libellé « China Sourcing » à remplacer par « Sourcing » |
| Core mobile + module Finance | accueil mobile en cartes ; Finance en menu vert/bleu de staging | barre basse « Parle à Nordla / Modules / Recherche » absente ; menu Finance non conforme à la maquette ; une couleur par module non appliquée au menu |
| Growth : Vue d'ensemble, Opportunités, Produits, Audience, Contenu, Croissance magasin | pages Growth construites : vue d'ensemble, opportunités, produits potentiels, audience, contenu, abandons, croissance magasin | maquettes à chiffres d'exemple ; menu de la maquette avec « Campagnes », non construit dans Growth |
| Prompt Audience | cadrage de contenu, pas un écran | sans objet visuel |
| Sourcing mobile | accueil, fournisseurs, noter, visites, plus | libellés et icônes différents (« Exposants », « Messages ») ; parcours fiche / prise de note à comparer écran par écran |

Non fait ici : comparaison pixel par pixel ; décision de la couleur de menu par module. Les écarts ci-dessus sont des points à trancher avant implémentation.

### Accueil Core et menu commun (2026-11-20, `feature/nordla-home-v1` : `5b66a47b`)

- Accueil Core refait selon la maquette de référence : menu commun à gauche (ordinateur) ou en bandeau (375 px), une couleur par module, grille des modules lue depuis `/api/core/modules`, états confirmés par le serveur. Aucun module non construit, aucun chiffre fictif, libellé « Sourcing ».
- Fichiers : `src/sourcing/ui/screens/nordla-home.js`, `src/sourcing/ui/nordla-home.css` (nouveau), `src/sourcing/ui/index.html`, `test/sourcing-nordla-home.test.js` (10/10).
- Captures : `Desktop/nordla-galerie-v2/index.html` ; seule Connexions (ordinateur) est validée, le reste est à revoir.
- Non fait : menu commun dans les pages Finance, Analyses et Growth (services séparés) ; pages des modules refaites selon leurs maquettes ; barre basse et icônes de la maquette ; Achats et Brand sans écran dédié.
- Aucun push, aucun déploiement.
