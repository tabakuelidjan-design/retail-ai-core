# Nordla V1 : manifeste de release

Statut au 2026-11-20. **Aucun SHA Railway n'a été vérifié.** Toute mention « déployé » est une hypothèse documentaire (ADR 0004 du 28 sept.) et doit être constatée sur Railway avant publication.

Principe : chaque service se déploie séparément depuis le même dépôt, par `src/service-start.js` (variable `NORDLA_SERVICE`). Il n'y a pas de fusion unique : les quatre lignes release se contredisent deux à deux (14 à 28 fichiers en conflit). Ce manifeste fixe le SHA de chaque service.

## Services

| Service | `NORDLA_SERVICE` | Branche release | SHA | Commandes de démarrage | Branche de travail locale | Statut Railway |
|---|---|---|---|---|---|---|
| Sourcing / Achats / Stock, API Core `/api/core/*` et identité Core | `sourcing` | `origin/release/sourcing-staging` | `9a65da9e` | `node src/service-start.js` (`railway.json`, `deploy/sourcing/Dockerfile`) | `docs/v1-closure` (ce document, `9a65da9e`) ; `contracts/v1-sourcing` `9c964bea` | **non vérifié** |
| Core : synchronisation Shopify | `core` | même dépôt que Sourcing | `9a65da9e` (même code) | `node src/service-start.js` | aucune | **non vérifié** |
| Finance | `finance` | `origin/release/finance-staging` | `361c06f5` | `node src/service-start.js` | `contracts/v1-finance` `4fdf668f` | **non vérifié** |
| Analyses | `analytics` | `origin/release/analytics-staging` | `f440255c` | `node src/service-start.js` | `fix/analytics-v1-tests` `d0b92df3` ; `contracts/v1-analytics` `946c12da` | **non vérifié** |
| Growth | `growth` | `origin/release/growth-staging` | `fb9eafe4` | `node src/service-start.js` (`src/growth/server/hosted-main.js`) | `ci/growth-linux-v1` `111f2a60` ; `contracts/v1-growth` `a56014c7` | **non vérifié** |

Remarques :
- `core` et `sourcing` tournent depuis le même SHA ; Core n'a pas de SHA distinct.
- Growth ne peut pas démarrer depuis la release Sourcing : `9a65da9e` ne déclare pas `growth` dans `service-start.js`.
- `src/service-start.js` de la release Sourcing refuse de démarrer si `NORDLA_SERVICE` est absent ou inconnu.

## Tests passés au SHA de release (preuve locale)

| Service | Environnement | Résultat | Tests ignorés / non exécutés |
|---|---|---|---|
| Sourcing `9a65da9e` | Windows, 29 fichiers ciblés | 28 fichiers verts ; `provider-security` (5/6) échoue par crash libuv `UV_HANDLE_CLOSING`, 5/5 sous Linux Node 24 | non exécutés : suite complète Sourcing ; `security-session-assurance-finance` (2/3, même crash Windows) |
| Sourcing `9a65da9e` | Windows | `security-v3` 8/8, `settings-security-v2` 10/10, `settings-security` 8/8, `security-http` 20/20, `security-session-assurance` 10/10, `-analytics` 1/1, `-handoff` 2/2 | — |
| Finance `361c06f5` | Windows | `v1-contracts` 4/4 + 1 ignoré (module handoff absent) | suite Finance complète non exécutée sur ce SHA |
| Analyses `f440255c` | Linux Node 24, un conteneur par fichier, 40 fichiers | 38 verts ; `security-v3` 4/5 et `finance-sso-session-recheck` 6/8 | — |
| Analyses `d0b92df3` (correction locale) | Windows | `security-v3` 5/5, `finance-sso-session-recheck` 6/6, `analytics-sso` 7/7, `finance-sso` 10/10, `finance-sso-dedicated-key` 10/10, `sso-session-recheck` 9/9, `sso-contract` 15/15 | Linux non rejoué après correction |
| Growth `fb9eafe4` | Linux Node 24, une invocation `node --test` sur 58 fichiers (growth, sso, security, identity), code de sortie 0 | 487 tests, 486 réussis, 0 échec, 1 ignoré | `growth-browser.test.js` exclu (non terminé de façon fiable) |
| Growth `fb9eafe4` | Windows, mêmes 58 fichiers | 507 réussis, 2 échecs par crash libuv (`growth-unbuilt-entries`, `provider-security`) | — |

Non exécuté, à faire : la recette navigateur (ordinateur et mobile) de chaque module ; les jobs GitHub (non poussés) ; la suite complète Finance et Analyses sous Linux après correction.

## Migrations requises

Voir `docs/v1/migrations-reconciliation.md`. Aucune migration n'est appliquée à distance par ce manifeste.

- Migration **nécessaire à la V1** : aucune migration identifiée comme bloquante pour le périmètre pilote. La preuve de session MFA (`20261120100000_session_mfa_proof`) est reportée à V1.1 par décision du 20 novembre.
- Migrations présentes sur staging mais absentes de la release Sourcing : voir le document de réconciliation.

## Contrôles d'arrêt

Publication refusée si l'un de ces points reste vrai :
- un SHA Railway est « non vérifié » pour un service actif ;
- la recette staging (`docs/v1/staging-recipe.md`) n'a pas été exécutée ;
- un job CI de la branche release n'est pas vert.
