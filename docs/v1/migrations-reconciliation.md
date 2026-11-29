# Réconciliation des migrations : dépôt, release Sourcing et staging

Constat au 2026-11-20. Aucune commande `supabase db push` lancée. Aucune migration appliquée à distance.

Sources :
- dépôt : `origin/release/sourcing-staging` (`9a65da9e`), dossier `supabase/migrations`, 47 fichiers ;
- staging : projet `nordla-finance-staging` (`fvhiammdskpcnfodsnrc`), table `supabase_migrations.schema_migrations`, 52 lignes, lecture seule ;
- candidat intégré `integration/nordla-one-app-candidate` (`7f4584af`) : comparaison secondaire, à ne pas utiliser comme référence de déploiement.

## 1. Noms présents sur staging et absents de la release Sourcing (7)

| Nom | Version staging | Nécessaire à la V1 ? | Remarque |
|---|---|---|---|
| `growth_follow_up` | 20261116191310 | oui (Growth) | présente dans `release/growth-staging` |
| `growth_funnel_snapshot` | 20261118092445 | oui (Growth) | présente dans `release/growth-staging` |
| `growth_personalizer_events` | 20261118111929 | oui (Growth) | présente dans `release/growth-staging` |
| `growth_personalizer_provenance` | 20261118124943 | oui (Growth) | présente dans `release/growth-staging` |
| `identity_module_sourcing` | 20261015220147 | oui (module Sourcing dans l'identité) | staging accepte `sourcing` dans `identity_open_session` (lecture du corps de la fonction) ; la migration qui l'introduit n'est pas dans la release Sourcing. |
| `member_suspension_revokes_sessions` | 20261118083946 | oui (révocation après suspension) | même comportement que `20261118140500` du dépôt candidat |
| `member_removal_revokes_sessions` | 20261118143319 | oui (révocation après retrait) | même comportement que `20261118220000` du dépôt candidat |

Ces sept migrations viennent de `release/growth-staging` et de `release/finance-staging`. Elles ne sont pas dans la release Sourcing : la chaîne du dépôt Sourcing ne les rejoue donc pas. **Action : décider si la release Sourcing doit intégrer ces migrations (ou les remplacer) avant tout déploiement de Growth ou de la révocation de session.**

## 2. Noms présents dans la release Sourcing et absents de staging (2)

| Nom | Version dépôt | Statut |
|---|---|---|
| `channel_execution_jobs` | 20261009100000 | non vérifié sur le contenu ; hors périmètre V1 si l'activation de canaux ne fait pas partie de la V1 |
| `merchants_deprecate_legacy_identity` | 20260929170000 | **à décider** : rend `merchants.source_system` et `source_id` optionnels (ADR 0003). Staging les garde NOT NULL (constaté par lecture de catalogue). Aucun INSERT dans `merchants` trouvé dans la release Sourcing : pas de blocage immédiat, mais tout futur marchand sans identifiant Shopify échouera sur staging tant que la migration n'est pas appliquée. |

**Action : vérifier le contenu de `merchants_deprecate_legacy_identity` avant toute application staging.** Si elle est nécessaire, elle devra être appliquée. Si elle ne l'est pas, elle doit être marquée différable.

## 3. Même nom, version différente

| Nom | Version dépôt (`9a65da9e`) | Version staging | Risque |
|---|---|---|---|
| `identity_modules_sessions` | 20260928150000 | 20261015220143 | ordre d'application différent ; le contenu peut diverger |
| `team_access` | 20261118090000 | 20261117211355 | idem |
| `finance_belgium_peppol` | 20261006090000 | 20261118145343 | idem |

Les trois autres noms communs ont la même version (`security_client_tenant_guards` : 20261119150000).

**Action : comparer le contenu SQL de chacune des trois paires avant décision.** Ne pas réappliquer une migration déjà présente sous un autre numéro sans cette comparaison.

## 4. Migration de preuve de session MFA (candidat, non appliquée)

- `supabase/migrations/20261120100000_session_mfa_proof.sql` (branche `feature/session-mfa-proof`, `c1ec8b7b`).
- Statut : **reportée à V1.1**, par décision du 20 novembre. Ne pas appliquer sur staging avant réconciliation.
- Prérequis : `identity_open_session` doit correspondre au corps de staging, y compris le module `sourcing` (corrigé en `c1ec8b7b`).
- Rejeu : PostgreSQL 17 jetable, à partir d'un export partiel (5 tables, 13 fonctions). Preuve partielle uniquement.
- Point non confirmé : `identity_events.id` est `GENERATED ALWAYS` sur staging, et l'export utilisait `BY DEFAULT`.

## 5. Ordre proposé avant toute application sur staging (à décider)

1. Résoudre les points 2 et 3 (contenu des migrations concernées).
2. Décider si les migrations du point 1 sont intégrées à la release Sourcing (ou à une release dédiée).
3. Rejouer la chaîne complète sur PostgreSQL 17 jetable, à partir d'un export complet du schéma staging.
4. Appliquer sur staging, après autorisation explicite, puis constater l'état dans `schema_migrations`.

Les points 1 à 3 sont **décidables sans action distante** ; le point 4 demande une autorisation.
