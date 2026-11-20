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

## 2 bis. Recommandations structurées (version instructions `@2`)

Chaque recommandation suit l'ordre fixe : **objectif → public et occasion → besoin ou insight avec preuve → choix stratégique → idée de marque → canaux → faisabilité → mesure** (`validateRecommendationFull`).

- **Faisabilité :** `feasibility.status` vaut `PROVIDED` ou `MISSING`. Si `MISSING`, la liste des éléments manquants (budget, marge, stock, capacité de production, canaux) est obligatoire et la recommandation doit rester `HYPOTHESIS`. Aucun chiffre n'est inventé.
- **Réalisme :** un canal absent du profil du marchand (`profileChannels`) est refusé comme irréaliste.
- **Options :** une à trois options au maximum, chacune avec avantages, coûts et efforts, risques et conditions de réussite.
- **Attribution :** `attribution_confidence` ∈ `NONE`, `CORRELATION`, `REPORTED`, `MODELLED`, `CONTROLLED_TEST`. `causal_claim: true` n'est accepté que si le niveau est `CONTROLLED_TEST` (témoin, holdout). Une corrélation, un résultat rapporté ou une modélisation ne prouvent pas une cause.
- **Biais de sélection :** `selection_source` ∈ `AWARD_WINNER`, `ADVERTISER_CHOSEN`, `OPEN_SAMPLE`, `UNKNOWN`. Si tous les cas cités sont primés ou choisis par l'annonceur, au moins un contre-exemple (source complète et résultat) est obligatoire (`selectionBiasRisk`).
- **Boucle avant/après (`measurement_loop`) :** référence (période, valeur, source) et indicateur fixés avant la campagne (`indicator_defined_before: true`). Après observation : valeur observée, facteurs extérieurs, et une leçon obligatoire.
- **Mécanisme seul :** un cas doit décrire son mécanisme. Un cas marqué `copied_text`, `copied_visual` ou `copied_execution` est refusé.

## 2 ter. Trois capacités (`src/brand-strategist/capabilities.js`)

Toutes restent fermées tant que Marketing est `PLANNED` (`capabilityAccess`, pour tous les rôles). Ce sont des contrats purs : **pas une protection serveur**, et aucune route ne les appelle.

**1. Radar d'opportunités (`OPPORTUNITY_RADAR`)**
- Chaque signal porte : ce qui a été observé, pays, date, secteur, source complète, `origin` (`CASE_LIBRARY`, `FIXTURE`, `MERCHANT_PROVIDED`, `WEB_SEARCH`), `selection_source`, `metric_class`, `evidence_level`, `transfer_class`, pertinence pour le marchand.
- `metric_class` : `VISIBILITY`, `ENGAGEMENT`, `REPORTED_RESULT`, `MEASURED_COMMERCIAL`. Seul `MEASURED_COMMERCIAL`, vérifié et mesuré par `MERCHANT_DATA` ou `INDEPENDENT_AUDIT`, peut soutenir une affirmation commerciale. Une mesure sans mesureur identifiable est invérifiable et refusée.
- Une source de plus de 24 mois ou `STALE` ne peut être qu'une hypothèse. Une tendance sociale reste une hypothèse.
- Un cas non européen ne peut pas être `TRANSFERABLE` tel quel.
- Contre-exemples obligatoires si tous les signaux sont primés ou choisis par l'annonceur.
- **Web :** `web_search_status` doit déclarer l'état réel du connecteur. Sans connecteur connecté, aucun signal `WEB_SEARCH` n'est accepté. Aucune recherche en direct n'est simulée.

**2. Écoute des clients (`CUSTOMER_LISTENING`)**
- Entrée : `MERCHANT_PROVIDED` ou `AUTHORIZED_SOURCE` (avec autorisation écrite). Aucune source privée n'est scannée.
- Refus des identifiants clients et des données personnelles (e-mail, téléphone, IBAN) dans les avis et les citations. Les noms ne sont pas détectables par motif : le marchand doit anonymiser.
- Sortie : `anonymised: true`, taille et période de l'échantillon, `representativeness_limit`, thèmes, citations observées, interprétations ou hypothèses.
- Échantillon inférieur à 30 (seuil de contrat, pas une preuve statistique) : pas de généralisation, limite explicite.
- Interdiction de comparaison entre marchands et de transfert de données d'un marchand à un autre.

**3. Planificateur d'expériences (`EXPERIMENT_PLANNER`)**
- Champs obligatoires : objectif, hypothèse, public, canal, stratégie, message testé, indicateur principal et indicateurs de marque, référence de départ, ce que le test peut conclure, critère de poursuite, critère d'arrêt, règle de décision, décision après test.
- Référence absente : statut `BLOCKED_NEEDS_BASELINE` obligatoire, aucune conclusion.
- Budget : `UNKNOWN` ou `PROVIDED` avec source du marchand. Aucun montant inventé. Un budget inconnu est listé dans `missing_inputs`.
- Durée : seulement avec justification.
- Causalité : `causal_claim` n'est accepté qu'avec un groupe témoin (`design.control_group`). Sinon le test ne montre que ce qui a été observé.
- Actions : seules `PREPARE_DRAFT` et `REQUEST_HUMAN_VALIDATION` sont acceptées. `PUBLISH`, `SPEND`, `CONTACT_CUSTOMERS`, `LAUNCH` et `SEND_MESSAGE` sont refusées. Validation humaine obligatoire, par OWNER ou ADMIN.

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

Résultat final : **29 tests, 29 réussis, 0 échec** pour `test/brand-strategist.test.js`, et **33 tests, 33 réussis, 0 échec** pour `test/brand-strategist-capabilities.test.js` (capacités radar, écoute et planificateur). Soit **62 tests** au total. Le fichier des capacités a été lancé plusieurs fois pendant la mise au point (un défaut de détection de téléphone sur un IBAN, corrigé) ; le dernier passage est vert. Les 12 premiers tests sont décrits ci-dessous ; les 10 suivants couvrent les contradictions, les likes présentés comme ventes, les demandes de copie, le marché non précisé, les règles HABB non approuvées, les preuves d'entrée sans source, et le port Web. Les 7 derniers couvrent les contre-exemples et le biais de sélection, la faisabilité manquante, les recommandations irréalistes, l'attribution causale non démontrée, la boucle avant/après, et l'extraction de mécanisme sans copie. Liste des 12 premiers :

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

### 6 bis. Passerelle Web et cas comparables (conception seulement)

- Le modèle n'a aucun accès réseau. La passerelle (serveur, non construite) construit la requête à partir de catégories uniquement (secteur, produit, pays, type de vente), applique une liste blanche de domaines, refuse les adresses internes (vérification DNS à la connexion et à chaque redirection), limite délai, taille et types de contenu, et journalise sans contenu de page.
- Cache par catégories et domaine, jamais par `merchant_ref` ; quotas et plafond de coût par marchand ; absence de source = `NOT_CONNECTED`, sans résultat fabriqué.
- Chaque affirmation Web porte source, auteur, date, date de récupération et une classe (MESURÉ, RAPPORTÉ, VISIBILITÉ, ENGAGEMENT). Sans cela, refus.
- Comparables : score de 0 à 100 (secteur 30, produit 25, modèle de vente 15, pays 15, maturité 10, saisonnalité 5), seuil 60, une différence déclarée minimum. Poids non validés.
- Comparaisons entre marchands : exclues sans autorisation, anonymisation et échantillon suffisant.
- Tests de sécurité listés dans le rapport (section 3 bis.5). Les gardes purs sont codés et testés hors ligne ; la passerelle réelle ne l'est pas.
- Modules ajoutés : `src/brand-strategist/comparables.js` (classement par niveaux : NOT_COMPARABLE, INSUFFICIENT_DATA, WEAK, USABLE, STRONG ; poids et seuils provisoires, données manquantes non comptées comme correspondances, bloqueurs secteur/produit indépendants des poids) et `src/brand-strategist/web-gateway-guards.js` (URL, adresses internes, résolution DNS, redirections, requête par codes seulement, nettoyage de page, provenance). Tests : `test/brand-strategist-comparables.test.js` (11) et `test/brand-strategist-web-guards.test.js` (12), synthétiques et hors ligne.
- Confiance éditoriale (libellé `HUMAN_ASSIGNED_A/B/C`, `NOT_ASSESSED`) et sécurité réseau sont deux verdicts séparés : un libellé de confiance ne débloque jamais une URL refusée.
- Détail et décisions : `rapport-integration-brand-marketing-ia-nordla.md`, sections 3 bis et 9 (décisions 12 à 16).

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
