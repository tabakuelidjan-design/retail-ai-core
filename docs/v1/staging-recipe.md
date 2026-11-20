# Recette staging V1 (prête, NON exécutée)

Statut : **non exécutée**. Ce document est un plan. Aucune connexion staging, aucun compte créé, aucune donnée écrite n'ont été faits.
Préalable : chaque action distante (création de comptes, déploiement, migration, connexion) exige votre accord explicite.

## 1. Versions attendues

Chaque service doit répondre `GET /version` avec le SHA ci-dessous (quand la route existe). Sinon, constater le SHA sur Railway.

| Service | `NORDLA_SERVICE` | SHA attendu | `/version` présent dans cette release ? |
|---|---|---|---|
| Sourcing (et API Core) | `sourcing` | `9a65da9e` | non vérifié |
| Core sync | `core` | `9a65da9e` | non vérifié |
| Finance | `finance` | `361c06f5` | non (absent de la release, à ajouter) |
| Analyses | `analytics` | `f440255c` (+ `d0b92df3` si intégré) | oui (`src/analytics-premium/server/app.js`) |
| Growth | `growth` | `fb9eafe4` | non vérifié |

## 2. Comptes et rôles de test (à créer seulement avec accord)

Un seul marchand de test, identifiant synthétique, sans donnée réelle HABB.

| Compte | Rôle dans le marchand | Modules actifs | Usage |
|---|---|---|---|
| `owner-test` | OWNER | Core, Finance, Analyses, Sourcing, Growth | parcours nominal |
| `admin-test` | ADMIN | Core, Finance, Analyses, Sourcing, Growth | droits d'administration |
| `accountant-test` | ACCOUNTANT | Finance, Analyses | rôle restreint Finance |
| `viewer-test` | VIEWER | Sourcing, Growth | refus d'écriture |
| `suspended-test` | ADMIN, puis SUSPENDED | aucun | refus après suspension |

Le marchand de test est un marchand synthétique, sans identifiant Shopify réel. Les identifiants des comptes ne sont pas écrits dans le dépôt : ils sont fournis hors dépôt, par le propriétaire.

## 3. Parcours (ordre d'exécution)

Chaque étape indique le résultat **attendu** et le critère d'arrêt.

1. **Connexion Core, owner-test.** Attendu : session ouverte, rôle OWNER affiché. Arrêt si la connexion échoue.
2. **Ouverture Sourcing depuis Core.** Attendu : Sourcing répond avec la même identité (merchant id identique). Arrêt si l'identité diffère.
3. **Ouverture Finance depuis Core (ticket SSO).** Attendu : session Finance ouverte, rôle OWNER. Arrêt si le ticket est refusé sans raison.
4. **Ouverture Analyses depuis Core (ticket SSO).** Attendu : session Analyses ouverte. Arrêt si le module n'apparaît pas.
5. **Ouverture Growth depuis Core (handoff).** Attendu : session Growth ouverte, données de la boutique du marchand de test seulement. Arrêt si une donnée d'un autre marchand apparaît.
6. **Retour vers Core depuis chaque module.** Attendu : lien « Accueil Nordla » ramène à Core sans nouvelle connexion. Arrêt si une nouvelle connexion est demandée.
7. **Rôle accountant-test.** Attendu : Finance et Analyses ouverts ; Sourcing en écriture refusé. Arrêt si un accès interdit est accordé.
8. **Rôle viewer-test.** Attendu : lecture Sourcing et Growth ; toute écriture refusée (403). Arrêt si une écriture aboutit.
9. **Changement de rôle en direct** : passer owner-test en ADMIN depuis Core. Attendu : les sessions Finance, Analyses et Growth ouvertes restent valables jusqu'à leur prochaine requête, puis le rôle courant est appliqué. Arrêt si le rôle ancien persiste après la requête suivante.
10. **Suspension de suspended-test** depuis Core. Attendu : sa session existante est refusée à la requête suivante (Sourcing, Finance, Analyses, Growth). Arrêt si une session suspendue reste active.
11. **Politique MFA.** Attendu : si la règle « exiger la double authentification » est activée pour le marchand, un OWNER sans facteur est refusé (`MFA_REQUIRED_FOR_ROLE`). Si la politique est illisible, les actions protégées répondent `503 MFA_POLICY_UNAVAILABLE`, sans être exécutées. Arrêt si une action protégée aboutit pendant une panne simulée de la politique.
12. **Ordinateur et mobile.** Pour chaque module : pages principales affichées, pas de défilement horizontal, pas d'erreur console. Arrêt si une page reste vide.

## 4. Critères de réussite

- Tous les parcours 1 à 12 réussis, avec la preuve (capture ou journal) pour chaque étape.
- Aucun accès croisé entre marchands.
- Aucune session suspendue ou au rôle révoqué active après la requête suivante.
- Les versions relevées correspondent exactement au tableau de la section 1.

## 5. Critères d'arrêt (interrompre la recette)

- une donnée d'un autre marchand apparaît ;
- une action protégée aboutit pendant une panne simulée de la politique ;
- une session révoquée reste active ;
- un SHA relevé diffère du SHA attendu ;
- une erreur 500 apparaît sur le parcours nominal.

## 6. Éléments à relever

- SHA et `NORDLA_SERVICE` de chaque service (Railway, lecture seule) ;
- journal de connexion et de refus (identity_events, sans donnée personnelle) ;
- captures des parcours ordinateur et mobile ;
- liste des migrations appliquées (`schema_migrations`) au moment de la recette.

## 7. Ce que cette recette ne couvre pas

- la preuve MFA par session (reportée à V1.1) ;
- la production ;
- les modules Brand, Marketing et Creator (hors V1).
