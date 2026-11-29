# Social Publishing V1 — dossier de transmission (mission de nuit 2026-10-20)

Rédigé pour la session Convergence et pour le propriétaire. Rien n'a été poussé, fusionné, déployé ni publié.

## 1. Périmètre et traçabilité

| | |
|---|---|
| Worktree | `C:\Users\etaba\Desktop\nordla-social-night-wt` (créé cette nuit, seul écrivain) |
| Branche | `feature/social-publishing-night-20261020` |
| SHA de départ | `faa01a13fd4b0fcf6c25f1a1dde234016d2338e6` = `integration/nordla-final-candidate-20261019` (contient déjà Social E : 4c91b17 + registre f51a5d4) |
| Commits | `2e9ddb7` publisher : alerte « copie plateforme jamais publiée » + une alerte par copie ; `1fb2772` + `a77e44b` UI : formats Story / Carrousel, onglets 360 px ; commit du dossier (voir `git log`) |
| Worktrees non touchés | Convergence, Design, Radar M1, Supplier Voice, ainsi que les anciens worktrees Social (`retail-ai-core-social-e-wt`, `-rebase-wt`) |
| `node_modules` | jonction vers `nordla-final-candidate/node_modules` (même base) |

## 2. Matrice des fonctions V1 (état réel, preuve = test ou essai navigateur)

| Fonction | État | Preuve |
|---|---|---|
| Création de publications | **Import depuis D / Creative (proposition → brouillon)** opérationnel et testé ; **pas de formulaire de création dans l'UI** (décision de conception : D crée, E approuve) | `social-server-import`, `integration-social IS-4/IS-5`, import réel des 33 posts D |
| Brouillons / modifications | Opérationnel. Toute modif de contenu annule l'approbation | `social-core`, `social-integrity` |
| Prévisualisation | Visuel + texte + date Belgique par carte ; pas d'aperçu « rendu Instagram/Facebook » fidèle par plateforme | essai navigateur 360/390/768/1440 |
| Validation | Propriétaire seul, liée au hash exact ; signature HMAC, clé hors dossier de données | `social-core`, `social-integrity IN-1..10` |
| Programmation | Opérationnel (Europe/Brussels, passage à l'heure d'hiver le 25/10) ; Facebook : programmation native simulée uniquement | `social-travel`, `social-core` |
| Publication simulée | Opérationnel, étiquetée SIMULATION, jamais VÉRIFIÉE | `social-core`, UI « MODE SIMULATION » |
| Historique / audit | Opérationnel (historique par post + `audit.jsonl` append-only) | `social-core` |
| Permissions | Jeton propriétaire constant-time + limitation d'essais ; agents/publisher sans droit de décision | `social-core`, `social-launch-paths` |
| Anti-doublon / idempotence | Claim CAS, verrou inter-processus, garde contenu identique, double clic | `social-concurrency`, `social-duplicates`, essai navigateur (double clic « Programmer » = 1 entrée) |
| Reprise après panne | UNKNOWN jamais rejoué, conteneur repris | `social-core`, `social-concurrency CC-3/4`, `social-platform-alerts NP-1/2` |
| Interface mobile | OK à 360 / 390 / 768 / 1440 (aucun débordement horizontal) | essai navigateur ; captures dans `social-night-screens/` |
| Séparation des entreprises | **Absente par conception** : un post n'a pas de `merchant_id`, une instance = une entreprise (HABB). `merchantId` n'existe que dans le pont de credentials | lecture du code (`grep merchant src/social`) |
| Connexions réelles Meta | **Jamais appelées.** Non vérifié : programmation de photo FB via `/photos`, accès IG Standard/Advanced, Page Publishing Authorization, hébergement média public https | docs + en-têtes de `providers/meta.js` |

## 3. Défauts trouvés cette nuit et corrigés (tous locaux à Social Publishing)

1. **Copie programmée Facebook jamais publiée = silence** (publisher). Si Meta garde la copie non publiée bien après l'heure, aucune alerte spécifique n'existait (seulement l'avertissement générique « heure passée »). Ajout de l'alerte `PLATFORM_SCHEDULE_OVERDUE` (30 min après l'heure + 2 min de grâce), exposée par l'API et affichée en rouge dans l'UI. Tests `NP-3`, `NP-4`.
2. **Alerte `PLATFORM_SCHEDULE_MISSING` réécrite à chaque passage (toutes les minutes)** : l'historique du post grossissait sans fin. Maintenant une seule entrée par copie. Test `NP-5`.
3. **Pastille de format vide pour Story / Carrousel** dans l'UI (24 posts de la réserve éditoriale concernés) et risque de « undefined » dans le calendrier. Libellés ajoutés. Test `UL-1`.
4. **Onglets du bas à 360 px** : « À examiner » passait sur plusieurs lignes. Test `UL-2` + vérification navigateur.

Sondages ayant confirmé un comportement correct (tests conservés) : coupure réseau pendant la vérification de compte → simple reprise, aucun conteneur créé (`NP-1`) ; lecture de statut du conteneur en timeout → reprise du même conteneur, un seul `media_publish` (`NP-2`).

## 4. Tests

- Suites Social (`social-*.test.js` + `integration-social.test.js`), Node 24.19 : départ 100 réussis / 1 ignoré (TK-5, POSIX seulement) ; après corrections voir §4 bis (108 tests, 0 échec).
- Aucune publication réelle, aucun appel externe, données synthétiques (jeton local de test, dossier temporaire hors dépôt).
- Essais navigateur (serveur `SOCIAL_MODE=simulate`, port 8993) : chargement, saisie du jeton, approbation, programmation, double clic, onglets Calendrier / Programmés / Publiés / Connexions à 360, 390, 768, 1440 px.
- Non fait : Node 20 (pas d'environnement ici ; la CI du dépôt le couvre), tests Chrome réels sur téléphone, `SOCIAL_STRESS_ROUNDS=10`.

### 4 bis. Suite complète du dépôt

- Voisinage (`integration-*`, `night-security`, `security-http`, `activation*`, `social-*`), Node 24.19 : **189 tests, 188 réussis, 0 échec, 1 ignoré** (TK-5).
- Suite complète `test/*.test.js` : lancée, **interrompue avant la fin** (aucun résumé produit, processus détaché arrêté). Sur la partie exécutée (1363 réussis) : 2 échecs, `W4` (`analyses-truth-window-index`, perf Finance/Analyses) et `Création without a provider` (`core-modules`, Creative). Aucun des deux n'importe `src/social` ; cause non établie, non comparés à la candidate nue → à considérer comme préexistants **non prouvés**. Comparaison complète à refaire par Convergence.
- Suites Social seules après corrections : 100 → 108 tests (+5 alertes plateforme, +2 libellés UI, +1 existant ignoré).

## 5. Contrats d'intégration et dépendances

- Aucun changement de contrat partagé : fichiers modifiés = `src/social/publisher.js`, `src/social/server/app.js` (une ligne d'alerte), `src/social/ui/app.js`, `src/social/ui/app.css`, tests Social, ce dossier.
- Nouveau champ `publication.platform_alert` (interne au post Social, optionnel, rétro-compatible) ; nouvelle valeur d'alerte API `PLATFORM_SCHEDULE_OVERDUE` (ajout, pas de rupture).
- Dépend de : `src/activation` (adaptateur Instagram, `providerCall`, `redact`), `src/integration` (registre, pont credentials), Design System partagé (lecture seule, non modifié).
- Conflit attendu avec la candidate : aucun (base identique à la candidate faa01a1). Fusion à faire par la session Convergence, d'un seul tenant : 3–4 commits.

## 6. Risques résiduels

- **Réconciliation « non publié » sur Facebook** : si le résultat est inconnu après une création programmée, le propriétaire peut répondre « non publié » alors que Meta détient une copie programmée invisible dans le fil → deuxième copie à la reprise. À traiter avec un avertissement explicite dans l'UI de réconciliation (propriétaire à décider).
- **Pas de séparation multi-entreprises** : ne jamais partager une instance entre deux entreprises ; si le socle l'exige, c'est un changement de schéma commun (non fait, autorisation nécessaire).
- Visuels D en PNG : Instagram exige du JPEG → publication manuelle tant que la conversion n'est pas faite.
- Carrousels et Stories : manuels uniquement en V1 (déjà affiché dans l'UI).
- L'interface desktop est une colonne « téléphone » volontairement étroite.

## 7. Procédure de vérification après intégration

1. `node --test test/social-*.test.js test/integration-social.test.js` → 0 échec.
2. `SOCIAL_MODE=simulate SOCIAL_DATA_DIR=<tmp> SOCIAL_KEY_DIR=<hors tmp> SOCIAL_TOKEN=<test> node src/social/server/index.js`, ouvrir l'UI : bandeau « MODE SIMULATION », approbation → programmation → rien de publié réellement.
3. Vérifier que la suite complète n'a pas plus d'échecs que la candidate.

## 8. Activation réelle (non autorisée à ce stade)

Création d'une app Meta + Page de test, jetons via gestionnaire de secrets (`SOCIAL_TOKEN`, credentials), `SOCIAL_MODE=live`, `SOCIAL_GRAPH_VERSION`, hébergement média public, conversion JPEG, premier test sur une Page de test uniquement. Voir `docs/runbooks/social-go-live.md`.

## 9. Verdicts

- **A. GO technique V1 (simulé)** : GO. Chaîne import → brouillon → validation → programmation → publication simulée → historique prouvée par tests et essai navigateur.
- **B. GO convergence** : GO sous conditions : suite complète sans régression (voir §4 bis), fusion faite par Convergence, risque FB « non publié » connu.
- **C. GO activation réelle** : NO-GO. Aucun appel Meta réel, hypothèses Meta non vérifiées, pas d'hébergement média, pas d'accord propriétaire sur les décisions ouvertes.
