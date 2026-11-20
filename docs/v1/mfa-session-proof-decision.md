# Décision MFA V1 : preuve de session (session-assurance) contre preuve d'attestation (feature/session-mfa-proof)

Date : 2026-11-20. Statut : **décision documentaire, aucune fusion, aucune migration appliquée**.

## 1. Ce qui est en place dans la release Sourcing (`9a65da9e`)

`src/identity/session-assurance.js` (53 lignes) :
- ne stocke rien : elle relit le journal append-only `identity_events` et la ligne `app_sessions` ;
- exige un `SESSION_OPENED` (SUCCESS) puis un `AUTH_SUCCEEDED` de même `correlation_id`, à 120 s ou moins avant la création de la session ;
- lit `detail.mfa` (`TOTP` ou `RECOVERY_CODE`) ; pour un module autre que Sourcing, remonte la chaîne `detail.sourceSessionId` (une seule passe) ;
- renvoie `SOURCE_SESSION_INVALID`, `MFA_SESSION_UNPROVEN`, `MFA_STEP_UP_REQUIRED` ou `SESSION_ASSURANCE_UNAVAILABLE` (jamais de succès par défaut).

Points d'appel vérifiés dans le dépôt :
- `src/settings-security/mfa-rule.js` appelle `assurance.check(..., requireMfa: true)` ; `src/sourcing/server/session-gate.js` appelle `mfaRule.blocked(access)` à chaque requête. Politique illisible → `MFA_POLICY_UNAVAILABLE` → HTTP 503 (fail-closed, vérifié à la lecture).
- `src/identity/sso-contract.js` et `src/identity/handoff.js` l'utilisent pour le module `sourcing`.
- La release Finance (`361c06f5`) contient le même fichier, `sso-contract.js` et `mfa-rule.js`.
- Analytics (`f440255c`) et Growth (`fb9eafe4`) ne l'appellent pas directement (ils passent par le contrat SSO / le ticket).

## 2. Ce que propose `feature/session-mfa-proof` (`c1ec8b7b`, non appliqué)

- Migration `20261120100000_session_mfa_proof.sql` : colonnes `app_sessions.mfa_method` et `mfa_verified_at` ; `identity_open_session` à 9 arguments, écrit la preuve à l'ouverture ; fenêtre de 12 h.
- `src/identity/mfa-proof.js` : `decideMfaProof` (politique : TOTP accepté, `RECOVERY_CODE` refusé pour les actions protégées, politique illisible refusée), claims `amr` / `auth_time` dans les tickets.

## 3. Comparaison

| Critère | Release Sourcing (session-assurance) | Branche proof (`c1ec8b7b`) |
|---|---|---|
| Source de la preuve | journal `identity_events` (existant) | colonnes `app_sessions` écrites par la RPC |
| Changement de base | aucun | migration + rollback, non appliquée |
| Déjà en production-candidate | oui (release Sourcing, Finance) | non |
| Fail-closed | oui (`MFA_POLICY_UNAVAILABLE` → 503) | oui, mais sur un autre chemin |
| Recouvrement | **même question** : « cette session a-t-elle passé un second facteur ? » | idem |
| Risque de fusion | deux mécanismes concurrents pour la même garantie | — |
| Preuve réelle | tests Windows (security-session-assurance 10/10, handoff 2/2) ; pas de test staging | rejeu PostgreSQL 17 jetable, export partiel (5 tables, 13 fonctions) ; pas de test staging |
| Écart connu | aucun sur les tests ciblés | `identity_events.id` GENERATED ALWAYS sur staging, export en BY DEFAULT (non confirmé) ; migration reportée |

## 4. Décision

1. **Ne pas fusionner** la branche proof avec la release Sourcing. Deux mécanismes pour la même garantie seraient plus difficiles à auditer et à rollback.
2. **Garder session-assurance.js** et la règle fail-closed (`MFA_POLICY_UNAVAILABLE` → 503). Aucun assouplissement.
3. **Reporter la migration de preuve à V1.1** (décision du 20 novembre). Elle n'est appliquée nulle part.
4. **V1 ne revendique pas une preuve MFA par session au sens « attestation Nordla par colonne »**. Ce que V1 fournit : vérification du second facteur au moment de l'ouverture de session via le journal, et refus fail-closed si la politique ou la preuve est illisible. Cette formulation doit figurer telle quelle dans toute communication.
5. Avant V1.1 : décider lequel des deux mécanismes reste la référence. Si la preuve par colonne est retenue, migrer la chaîne de `session-assurance` vers elle dans une release dédiée, avec tests de non-régression sur `security-session-assurance*`, `security-v3` et `settings-security*`.

## 6. Ce que cette décision ne couvre pas

- Pas de recette staging de la politique MFA (parcours 11 de `staging-recipe.md`, non exécuté).
- Pas de preuve AAL2 au sens NIST.
- Le rejeu PostgreSQL 17 ne remplace pas une vérification sur la base staging réelle.
