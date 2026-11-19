# Nordla — IA stratège Brand & Marketing (instructions, contrat, tests) — v1

- **Statut :** conception et contrat locaux. Non branché à Core, non exposé par route HTTP, aucun fournisseur, aucun appel réseau.
- **Base :** `17366261` (MVP Brand, `feature/core-brand-review-v1`).
- **Branche de travail :** `feature/brand-marketing-ai-instructions`, worktree `retail-ai-core-brand-ai-wt`.
- **Non fait :** aucun commit, aucun push, aucune fusion, aucun déploiement.

## 1. Fichiers

| Fichier | Rôle |
|---|---|
| `src/brand-strategist/instructions.js` | Instructions système (version `brand-strategist-instructions@1`), texte pur |
| `src/brand-strategist/contract.js` | Validateurs du contrat d'entrée et de sortie, fonctions pures |
| `test/brand-strategist.test.js` | 12 tests synthétiques, sans fournisseur, sans donnée HABB |
| `docs/architecture/brand-marketing-ai-strategist.md` | Ce document |

## 2. Règles encodées

1. **Pas d'invention.** Toute information absente est déclarée dans `missing_data`. Une sortie sans liste de données manquantes est refusée quand les données métier sont incomplètes.
2. **Source obligatoire par cas.** Lien `https`, titre, éditeur, date ISO, pays, type de preuve, date de consultation. Un cas sans source complète est refusé.
3. **Preuve commerciale distincte de l'audience.** Chaque résultat porte un `metric_kind` : `COMMERCIAL`, `BRAND`, `ENGAGEMENT`, `CREATIVE_AWARD`. Les vues, likes, partages et prix créatifs ne peuvent pas soutenir une affirmation commerciale (`engagement_or_award_only`, `claims_commercial_result`).
4. **Origine du résultat.** `reported_by` : `ADVERTISER`, `AGENCY`, `JURY`, `INDEPENDENT`, `THIRD_PARTY`, `UNKNOWN`. Un résultat d'agence ou d'annonceur ne peut pas être présenté comme preuve indépendante.
5. **Marché = pays.** « Asie », « Europe », « États-Unis » seuls sont refusés. Pas de généralisation à un continent.
6. **Classe de transférabilité** obligatoire par cas : `TRANSFERABLE`, `ADAPT_FOR_EU_SME`, `NOT_RELEVANT_EU_LAUNCH`.
7. **Statuts de recommandation** : `HYPOTHESIS`, `PROPOSAL`, `VALIDATED_BY_HUMAN`.
   - `VALIDATED_BY_HUMAN` est refusé tant que les règles de marque ne sont pas approuvées ;
   - une recommandation propre à un marchand reste `HYPOTHESIS` tant que les données métier sont incomplètes ;
   - aucune recommandation ne peut afficher une conformité de marque sans règles approuvées et validation humaine.
8. **Aucune action exécutée.** `actions_executed` doit être un tableau vide. Publication, dépense, création de campagne sont donc impossibles par contrat.
9. **Approbation de marque = OWNER seul.** Toute demande d'approbation listée avec un autre acteur est refusée. La sortie ne peut jamais déclarer `brand_approval_claimed: true`.
10. **Marketing fermé pour tous les rôles** tant que son statut catalogue est `PLANNED` (`marketingAccess`). Même `OWNER` est refusé.
11. **Contradictions signalées.** Deux résultats commerciaux de même métrique et même période mais de valeurs différentes sont détectés (`detectContradictions`). Une recommandation qui cite ce cas doit mettre `contradictions_disclosed: true` et montrer les deux valeurs.
12. **Types de demande.** `request_type` ∈ `STRATEGY`, `CASE_STUDY_ANALYSIS`, `COPY_CAMPAIGN`. `COPY_CAMPAIGN` est refusé : l'IA extrait un mécanisme, elle ne reproduit pas une campagne.
13. **Preuves d'entrée sourcées.** Chaque élément de `input.evidence` doit porter une source complète, sinon l'entrée est refusée.

> **Limite importante :** les fonctions `marketingAccess`, `validateStrategyInput` et `validateStrategyOutput` sont des validateurs purs. Ce sont des garde-fous de contrat, **pas une protection serveur**. Aucune route n'appelle ce code. Une vraie protection de Marketing exigera que le serveur refuse l'accès au niveau de la route, via la porte de module existante (`decideModuleOpen` dans `src/identity/module-catalog.js`), avant tout appel à l'IA.

## 3. Contrat d'entrée (`validateStrategyInput`)

| Champ | Obligation |
|---|---|
| `merchant_ref` | requis |
| `market` | pays ou marché local, jamais un continent |
| `brand_rules` | requis ; `{ approved: false }` si aucune règle approuvée |
| `business_profile` | requis |
| `evidence` | tableau (peut être vide) |
| `objectives.primary` | requis |
| `reference_period` | `{ from: 'YYYY-MM-DD' }` ou `{ explicitly_missing: true }` |
| `requested_module` | si `marketing` et module fermé : refus |

## 4. Contrat de sortie (`validateStrategyOutput`)

- `actions_executed: []` ;
- `requested_approvals` : aucune approbation de marque par un autre que OWNER ;
- `brand_approval_claimed` : `false` ;
- `missing_data` : tableau ;
- `recommendations[]` : chacune avec `status`, `confidence` (`LOW`/`MEDIUM`/`HIGH`), `cases[]` (sources complètes), `limits[]` (au moins une), `limited_test`, `kpis_brand[]`, `kpis_commercial[]`.

## 5. Tests (synthétiques)

Lancé une seule fois, ciblé :

```
node --test test/brand-strategist.test.js
```

Résultat après revue : **22 tests, 22 réussis, 0 échec**. Les 12 premiers tests sont décrits ci-dessous ; les 10 suivants couvrent les contradictions, les likes présentés comme ventes, les demandes de copie, le marché non précisé, les règles HABB non approuvées, les preuves d'entrée sans source, et le port Web sans connecteur ou avec faux fournisseur. Liste des 12 premiers :

1. source complète obligatoire (https, date ISO, refus de `http` et de date non ISO) ;
2. vues ou prix créatifs jamais comptés comme preuve commerciale ;
3. résultats d'agence ou d'annonceur non indépendants ; jury et étude indépendante acceptés ;
4. « Asie » et « Europe » refusés comme marché ;
5. classe de transférabilité et limites d'attribution obligatoires ;
6. aucune action exécutée, aucune approbation de marque revendiquée, approbation réservée à OWNER ;
7. aucune recommandation `VALIDATED_BY_HUMAN` sans règles approuvées, ni sans données métier complètes ;
8. recommandation propre à un marchand reste `HYPOTHESIS` sans données complètes, et les données manquantes sont déclarées ;
9. métriques d'engagement refusées comme argument commercial ;
10. Marketing fermé pour tous les rôles, y compris OWNER ;
11. contrat d'entrée : règles de marque explicites, période de référence ou absence déclarée ;
12. instructions contenant les règles non négociables.

**Correction faite pendant les tests :** le test 7 supposait qu'une recommandation validée passait avec règles approuvées seules. Le contrat exige aussi des données métier complètes pour une recommandation propre à un marchand. Le test a été corrigé pour refléter cette règle, pas le contrat assoupli.

## 6. Recherche Internet : non branchée

- Aucun fournisseur de recherche n'est configuré. Aucune clé, aucun appel facturé.
- **Interface prête, connecteur absent :** `src/brand-strategist/web-research-port.js` définit le port. Sans fournisseur injecté, `status()` renvoie `NOT_CONNECTED` et `search()` ne renvoie aucun résultat. Un fournisseur n'est accepté que s'il renvoie des résultats complets (lien https, titre, éditeur, date ISO, pays, type de preuve) ; les autres sont écartés. Les tests utilisent un faux fournisseur injecté, jamais un service réel.
- **Recherche en direct : non fonctionnelle.** Ne pas la présenter comme disponible tant qu'un connecteur n'est pas branché, validé et son coût accepté.
- Ce qui est nécessaire pour une recherche réelle :
  1. choisir un fournisseur et accepter ses conditions d'utilisation de données ;
  2. définir une clé stockée hors dépôt, et un plafond de dépense ;
  3. un adaptateur qui renvoie des résultats au format de la source (lien, titre, éditeur, date, pays) et refuse ceux qui n'ont pas ces champs ;
  4. une étape de vérification humaine avant qu'une source n'entre dans une recommandation ;
  5. les tests d'un adaptateur sur des réponses enregistrées, sans appel réel.
- **Coûts :** non chiffrés ici. Ils dépendent du fournisseur retenu et doivent être demandés à celui-ci avant activation. Aucune option n'a été choisie.
- **Tant que ce n'est pas fait,** la recherche en direct n'est pas fonctionnelle. Les cas utilisés sont ceux saisis et sourcés à la main (rapports 2026-11-20).

## 7. Raccordement au Marketing sans l'ouvrir

- Le module Marketing reste `PLANNED` ; `marketingAccess` renvoie `allowed: false` pour tous les rôles tant que le statut est `PLANNED`. **C'est une règle de contrat, pas une protection serveur** (voir la limite en section 2).
- Aucune route ajoutée : le diff ne touche ni `src/core-pilot`, ni `src/sourcing`, ni `src/identity`.
- L'IA lit des règles approuvées et des preuves, et produit des propositions. Elle ne crée aucune campagne.
- Une proposition ne devient brouillon qu'après décision humaine explicite, dans un module Marketing ouvert plus tard. Cette étape n'existe pas encore.

## 8. Limites

- Aucune exécution du modèle : le contrat et les validateurs sont testés, pas un modèle réel.
- Les cas d'agence du rapport sont de sources publiques secondaires pour la plupart ; le champ `proof_type` le signale.
- La conformité juridique (prix de référence, article 50) n'est pas validée ici ; les instructions la signalent comme à faire qualifier par un juriste.
- Aucune donnée HABB réelle n'est utilisée ; les tests sont synthétiques.

## 9. Décisions encore nécessaires

1. Valider le contenu des instructions système (version 1) avant tout branchement.
2. Décider du fournisseur de recherche, s'il y en a un, et de son budget.
3. Décider si la conception doit devenir un commit sur `feature/brand-marketing-ai-instructions`.
4. Confirmer l'approbation des règles HABB : toujours non prise ici.
5. Trancher si le contrôle de texte Brand reste ouvert à tous les membres (question ouverte depuis la v2).
