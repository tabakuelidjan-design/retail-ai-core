# Essai Soniox sur audio synthétique — dossier de préparation (aucun appel externe fait)

- **Date** : 2026-10-20. **Branche** : `feature/supplier-asr-proof-v0` (local, jamais poussée). **Statut** : préparé et vérifié hors ligne ; **aucun appel Soniox n'a été fait ni ne sera fait sans un nouveau GO explicite du propriétaire.**
- **Verdict** : **PRÊT côté code et garde-fous.** **NON PRÊT côté compte** : le compte Soniox et la clé n'existent pas encore (c'est au propriétaire de les créer ; je n'en crée aucun).

## 1. La clé ne peut pas être exposée (prouvé par `test/supplier-soniox-readiness.test.js`, 8 tests)
| Voie | Garde-fou | Preuve |
|---|---|---|
| **Navigateur** | La clé n'est lue que par le CLI (fichier hors dépôt) ou, en production, par le **serveur** (variable d'environnement). Aucun fichier envoyé au navigateur (`src/sourcing/ui/**`, `src/sourcing/core/**`) ne contient `SONIOX_API`, l'adresse de Soniox ni le nom du fichier de clé ; le téléphone ne parle qu'à Nordla. | test d'analyse des fichiers servis + serveur réel lancé avec une clé factice : **aucune réponse HTTP** (enveloppe hors ligne, API, routes audio) ne la contient |
| **GitHub** | La clé vit dans `%USERPROFILE%\.nordla\supplier-asr.env`, **hors du dépôt** ; `.gitignore` ajoute `supplier-asr.env`, `**/.nordla/`, et déjà `.env*` et `data/local/` ; aucun fichier suivi ne contient de valeur ressemblant à une clé | test sur `git ls-files` (src, tools, test, docs, scripts, config, deploy) |
| **Journaux** | Les messages d'erreur de l'adaptateur ne reprennent jamais l'erreur brute du réseau (qui pourrait citer l'en-tête) ; le CLI masque `Bearer …` ; les lignes de journal du serveur citent l'adresse, jamais la clé | clé factice injectée dans une erreur réseau : absente du message et de la pile ; serveur lancé avec la clé : absente de **tous** les journaux |
| **Mauvaise adresse** | La clé et l'audio ne peuvent partir que vers `api.soniox.com`, `api.eu/jp/in.soniox.com`, en HTTPS, sans port ni chemin ni identifiants : tout autre `SONIOX_API_BASE` est refusé **avant** toute requête | 8 adresses hostiles testées, aucune requête émise |
| **Sortie** | La clé n'est ni imprimée, ni écrite dans les fichiers de résultat | analyse de la sortie console et des fichiers produits |

## 2. Chemin de configuration et installation sans afficher la valeur
- **Fichier attendu** : `C:\Users\etaba\.nordla\supplier-asr.env`, une ligne `SONIOX_API_KEY=<clé>` (option `SONIOX_API_BASE=https://api.eu.soniox.com` seulement après approbation de la région UE dans la console).
- **Installation** (à faire par le propriétaire, dans son terminal, pas dans le chat) :
```bash
powershell -ExecutionPolicy Bypass -File tools/supplier-asr-proof/install-key.ps1
```
Le script demande la clé sur une **saisie masquée** (rien ne s'affiche, rien dans l'historique), refuse une valeur qui ne ressemble pas à une clé, écrit le fichier hors dépôt et **restreint ses droits à ton compte Windows** (vérifié : `DESKTOP-H357NL9\etaba:(R,W)` seulement). Il affiche « clé installée (N caractères) ».
- **Vérification sans voir la clé** : `node tools/supplier-asr-proof/run.mjs --check-key` → présente / longueur / format plausible, jamais la valeur.
- **Retrait** : supprimer le fichier, puis **révoquer la clé** dans la console Soniox (API Keys).

## 3. Un seul audio synthétique, non personnel
`data/local/supplier-asr-proof/synthetic/SYNTHETIC-en-zh-conversation.wav` — 54,6 s, WAV 16 kHz mono, 1 747 926 octets, **SHA-256 `b3a48adfe2382f478fdd5156dc050089c0fbdd7cb43baf8abde785d2795d8851`** (fichier local ignoré par git, jamais committé).
- Contenu (script écrit par nous, voix de synthèse) : anglais — modèle RB-980HB, MOQ 500, prix 3,2 $ FOB Shenzhen, 2,9 $ à 1000 pièces, délai 25 jours, acompte 30 % / solde 70 %, modèle ZF-024, carton 24, échantillon 3,5 $ ; mandarin — 起订量, 单价, 交期, 定金, 尾款, 样品. Les références sont inventées.
- **Aucune personne enregistrée.** Voix : Windows SAPI « Microsoft David » (anglais) et Piper `zh_CN-huayan-medium` (mandarin). **Réserve** : la fiche du modèle Piper indique « licence du jeu de données : inconnue » ; l'audio synthétique qui en sort n'est pas une donnée personnelle, mais la licence de ce modèle n'est pas établie : risque faible, signalé.

## 4. Ce qui sera transmis à Soniox (et rien d'autre) — `run.mjs --dry-run` l'affiche exactement
- **Destination** : `https://api.soniox.com` (région par défaut États-Unis).
- **Contenu envoyé** : les 1 747 926 octets du fichier, son nom `SYNTHETIC-en-zh-conversation.wav` ; la demande `{ model: stt-async-v5, language_hints: [zh, en], enable_language_identification: true, context.terms: [RB-980HB, ZF-024] }` ; l'en-tête `Authorization: Bearer <clé>`. Etapes : envoi du fichier → création de la transcription → attente → lecture du texte → **suppression de la transcription puis du fichier**.
- **Vu en plus par Soniox** (inhérent à toute requête) : l'adresse IP de la machine, l'heure, la taille du fichier. **Rien** du dossier Nordla, des fournisseurs, des utilisateurs ou de Railway n'est envoyé : le CLI n'ouvre aucun dossier et ne démarre aucun serveur.
- **Conservation selon leurs conditions actuelles** (pages officielles lues le 2026-10-20) : l'API asynchrone **stocke** audio et transcription jusqu'à suppression, **retrait automatique après 30 jours** ; suppression possible à tout moment par API ou console (nous la demandons tout de suite après le résultat) ; aucun entraînement ni évaluation sur le contenu ; journaux sans contenu audio ni texte, avec métadonnées d'usage ; chiffrement TLS 1.2+ en transit et au repos ; des copies de sauvegarde peuvent subsister brièvement selon leurs pratiques ; sociétés américaines, traitement possible aux États-Unis et ailleurs, sous-traitants (infrastructure, paiement, support) ; **pas d'accord de traitement (DPA) par défaut**. Sources : soniox.com/docs/stt/security-and-privacy, soniox.com/policies/privacy-policy (mise à jour 29 juin 2026). Pour un audio synthétique, aucune de ces réserves n'est un obstacle ; elles comptent avant tout audio réel.
- **Coût maximal** : tarif lot **0,10 $/h** (soniox.com/pricing) × 54,6 s = **0,0015 $**. Plafond imposé par le programme : **0,05 $** (`--max-cost-usd`), il refuse tout audio dont le coût estimé le dépasse ou ne peut pas être estimé. **Réserve** : les sources se contredisent sur un crédit gratuit à l'inscription (page tarifs : crédit sans carte ; billet d'octobre 2025 : plus de crédit). **Si une carte bancaire ou un paiement est demandé à la création du compte : arrêter et redemander une décision.**

## 5. L'essai ne touche ni A0, ni Railway, ni les autres branches
- Le CLI ne lance **aucun serveur**, n'écrit **que** dans `data/local/supplier-asr-proof/` (ignoré par git), lit seulement l'audio et le fichier de clé, et n'effectue **aucune opération git** ; le réseau est limité à `api.soniox.com`.
- Vérifié : branche `feature/supplier-asr-proof-v0` locale, **aucune branche distante** de ce nom (rien n'est poussé) ; les autres worktrees (`retail-ai-core`, `nordla-baseline-791109c`, candidats, design…) n'ont pas été ouverts ; A0 (284648e8) et Railway ne sont référencés nulle part dans l'essai.
- Les modifications de la branche (module serveur, interface, correctifs) ne sont **pas actives** tant que rien n'est fusionné ni déployé.

## 6. Commande exacte et procédure d'arrêt
Avant le GO (sans réseau) :
```bash
node tools/supplier-asr-proof/run.mjs --check-key
node tools/supplier-asr-proof/run.mjs --provider soniox --audio data/local/supplier-asr-proof/synthetic/SYNTHETIC-en-zh-conversation.wav --terms RB-980HB,ZF-024 --dry-run
```
**La commande de l'essai (uniquement après le nouveau GO explicite du propriétaire)** :
```bash
node tools/supplier-asr-proof/run.mjs --provider soniox --audio data/local/supplier-asr-proof/synthetic/SYNTHETIC-en-zh-conversation.wav --approve-send soniox --lang zh,en --terms RB-980HB,ZF-024 --max-cost-usd 0.05
```
Codes de sortie : **0** terminé · 2 arguments ou adresse refusés · 3 envoi non approuvé · 4 clé absente · 5 audio trop long · 6 audio non étiqueté SYNTHETIC · 7 plafond de coût · 8 Soniox a refusé ou échoué · 9 arrêté par l'opérateur. Dans tous les cas 2 à 7, **rien n'a été envoyé**.

**Arrêt en cas d'erreur** : (1) `Ctrl+C` — le programme demande aussitôt la suppression de la transcription et du fichier chez Soniox, puis s'arrête (code 9) ; (2) si la fenêtre est fermée brutalement : console Soniox → supprimer les fichiers et transcriptions du projet (rétention automatique de 30 jours en dernier recours) ; (3) en cas de doute sur la clé : la révoquer dans la console et supprimer `supplier-asr.env` ; (4) la sortie de l'essai (`data/local/supplier-asr-proof/proof-*.md|json`, `*.tokens.json`) ne contient que le texte transcrit de l'audio synthétique.

## 7. Ce que l'essai établira et n'établira pas
Établit : le protocole réel de l'API (noms des champs d'horodatage, statuts), la qualité mandarin/anglais de Soniox sur voix de synthèse, le mélange des deux langues, les références, la latence et le coût réel. N'établit pas : la qualité sur voix humaine accentuée, au bruit, ni l'accès depuis la Chine.

## 8. Défaut trouvé et corrigé pendant cette préparation
Un commit précédent (1be219e) avait **remplacé par erreur** `tools/supplier-asr-proof/lib.mjs` par une ancienne version cassée (reste d'une commande bloquée de ma part). Restauré depuis 17f568b dans le prochain commit ; les 53 tests du lot audio repassent.
