# China Sourcing — Parcours voix fournisseur (Xiaomi → Soniox → dossier) : conception, vérifications, premier essai

- **Date** : 2026-10-19. **Branche** : `feature/supplier-asr-proof-v0`. Conception + preuves sur fournisseur simulé et moteur local. **Aucun appel à Soniox**, aucun compte, aucun déploiement, A0 inchangé, `src/sourcing/ui`, `sw.js` et la synchronisation non touchés.
- **Décision propriétaire (P1)** : transcription multilingue **côté serveur**, Soniox premier candidat ; SenseVoice et Qwen3 non téléchargés.

## 1. Parcours cible

```
Xiaomi (PWA)                         Nordla (Railway, Europe)                      Soniox (async)
1 écran de consentement ─┐
2 enregistrement (webm/opus)         
3 copie locale (IndexedDB) ──réseau──▶ 4 PUT audio (SHA-256, taille max, rôle écrivain)
                                       5 tâche : upload ─────────────────────────▶ POST /v1/files
                                                 création ───────────────────────▶ POST /v1/transcriptions
                                                 attente ◀────────────────────────  statut queued|processing|completed
                                                 tokens ◀─────────────────────────  GET …/transcript
                                                 suppression distante ────────────▶ DELETE (transcription + fichier)
                                       6 segments → SPEECH_SEGMENT → extracteur existant
                                       7 propositions « à confirmer » dans le dossier
8 synchronisation ◀──────────────────  9 le propriétaire confirme / corrige / rejette
```
- **La clé Soniox ne vit que sur le serveur** (variable d'environnement), jamais sur le téléphone. Le téléphone ne parle qu'à Nordla.
- **Consentement** : case explicite avant l'enregistrement (« la personne enregistrée est informée et d'accord »), consignée dans le dossier (qui, quand). Le CLI applique déjà la règle : un fichier non étiqueté `SYNTHETIC` exige `--consent-recorded` (code 6) ; `--approve-send soniox` est obligatoire (code 3) ; durée plafonnée à 180 s par défaut (code 5).
- **Conservation de l'audio** : opt-in, local par défaut ; l'audio distant est supprimé après transcription (déjà fait par l'adaptateur sauf `--keep-remote`). La durée de rétention chez Soniox n'est pas documentée : on ne s'appuie donc pas dessus.
- **Hors ligne** : l'enregistrement et la file d'attente fonctionnent sans réseau ; la transcription attend Nordla. En Chine, l'accès téléphone → Nordla reste **non testé** (identique à A0).

## 2. Ce qui est vérifié dans ce dépôt (tests verts)

| Brique | État |
|---|---|
| Adaptateur Soniox lot (`tools/supplier-asr-proof/providers/soniox-batch.mjs`) | Écrit d'après la référence API officielle relue le 2026-10-19 : `POST /v1/files` (champ multipart `file`, 201 `{id}`), `POST /v1/transcriptions`, statuts `queued/processing/completed/error`, tokens `{text,start_ms,end_ms,confidence}`, `DELETE` des deux. Testé avec un `fetch` simulé (forme de requête, attente, suppression). **Jamais exécuté** ; non vérifiés : champs optionnels `language`/`speaker` des jetons, comportement réel sur audio mixte. |
| Jetons → segments → case (`to-case.mjs`) | `SPEECH_SEGMENT` dans le réducteur **existant** ; segments immuables (texte, horodatage, fournisseur, version) ; langue décidée **par segment**. |
| Anglais + mandarin dans une même conversation | Lu par l'extracteur existant. **Défaut trouvé et corrigé** : un tour étiqueté « zh » (langue du dernier segment) n'appliquait pas la lecture des nombres anglais dits en lettres, donc « MOQ five hundred pieces… » suivi d'une phrase chinoise perdait MOQ et prix (selon l'ordre). Corrigé dans `core/conversation.js` (lecture par langue de segment). Test : `test/supplier-asr-mixed-language.test.js`. |
| Références, montants, devises | Conservés avec le texte d'origine (`rawText` garde le chinois) : RB-980HB, ZF-024, 3.2 USD, 23 CNY (元), 2.9 USD. Correctif `normalizeSpoken` conservé (décimaux, tirets, 6 tests). |
| Aucune validation automatique | Tous les faits sont `PROPOSED`, confiance plafonnée, drapeau `MACHINE_DERIVED`, segments sources exacts ; deux déclarations contradictoires sont gardées toutes les deux. |

**Ce qui n'existe pas encore** (hors de cette branche isolée, accord distinct) : la route serveur d'audio (modèle : le dépôt photos `PUT /api/cases/:id/photos/:key`, réservé aux rôles écrivains), la tâche serveur qui appelle Soniox, l'écran de consentement/enregistrement et la file d'attente sur le téléphone. `src/sourcing/ui` est gelé pour A0.

**Limites connues de l'extracteur** (inchangées) : chiffres chinois en lettres non lus (一千, 三块五, 二十天) ; « Each carton is 24 pieces » / « has 24 pieces », « 70 % against copy of B/L » non lus ; palier « 1000 pièces → 2,9 $ » lu comme simple prix ; deux devises/paliers dits dans la conversation déclenchent une alerte « valeurs divergentes » (à confirmer par le propriétaire, pas une erreur bloquante).

## 3. Premier essai Soniox sur audio synthétique non confidentiel

**Audio** : `data/local/supplier-asr-proof/synthetic/SYNTHETIC-en-zh-conversation.wav` (54,6 s, voix logicielles, aucune personne enregistrée, aucune donnée réelle). Pas de référence de produit réel : RB-980HB et ZF-024 viennent du banc de test.
**Coût maximal** : Soniox lot ≈ 0,10 $/h ⇒ 54,6 s ≈ **0,0015 $** ; plafond de l'essai fixé à **0,05 $** (≤ 3 passages de ≤ 180 s). Le coût du service n'est donc pas le sujet : c'est le compte.

Démarches (à faire par le propriétaire, je ne crée aucun compte) :
1. Créer un compte Soniox (console.soniox.com), puis un projet et une **clé API** (Console → projet → API Keys). **Vérifier à l'écran** si une carte bancaire est demandée et si un plafond de dépense existe : les sources se contredisent (la page tarifs annonce un crédit gratuit ; un billet d'octobre 2025 dit qu'il n'y en a plus). Régler un plafond bas si possible.
2. Écrire la clé dans `%USERPROFILE%\.nordla\supplier-asr.env`, ligne `SONIOX_API_KEY=…` (jamais dans le chat). Région : le point d'accès par défaut est US ; pour l'UE ajouter `SONIOX_API_BASE=https://api.eu.soniox.com` après approbation de la région dans la console. Pour cet audio synthétique, US suffit ; pour de vrais audios fournisseur, décider UE avant.
3. **Autorisation explicite** du propriétaire, dans le chat, pour cet envoi précis (« j'autorise l'envoi de SYNTHETIC-en-zh-conversation.wav à Soniox, coût ≤ 0,05 $ »).
4. Commande (une fois 1-3 faits) :
```bash
node tools/supplier-asr-proof/run.mjs --provider soniox --audio data/local/supplier-asr-proof/synthetic/SYNTHETIC-en-zh-conversation.wav --approve-send soniox --lang zh,en --terms RB-980HB,ZF-024
```
5. Ce que l'essai établira : si le protocole supposé est le bon, la qualité mandarin et le mélange en/zh sur voix de synthèse (comparable au CER 61 % de Whisper base), les références, les horodatages, la latence. Il **n'établira pas** la qualité sur voix réelle accentuée avec bruit.

## 4. Chemin le plus court vers une démonstration utilisable sur le Xiaomi

Aujourd'hui = 19/10 ; départ = 20/10. **Aucune démonstration sur le Xiaomi n'est prouvée ni promise pour demain.** Estimations en jours ouvrés, à partir du moment où la clé, l'autorisation d'envoi et l'accord de modifier l'application sont donnés :

| Étape | Qui | Durée |
|---|---|---|
| Premier essai Soniox réel sur le synthétique + corrections d'écart de protocole | session | 0,5 j |
| Route serveur audio + tâche Soniox + ingestion (module serveur, désactivé par défaut, tests) | session, accord requis (hors A0) | 1–2 j |
| Téléphone : consentement + enregistrement + file d'attente hors ligne + affichage des propositions avec segment/horodatage | session, accord requis pour toucher `src/sourcing/ui` | 2–3 j |
| Déploiement staging + test sur le Xiaomi, réseau chinois ou VPN | propriétaire + session, accord requis | 1 j |
| **Total réaliste** | | **≈ 4–6 jours ouvrés**, soit pas avant son retour d'un départ le 20/10 |

**Chemin de repli utilisable pendant le voyage, sans toucher à A0** : enregistrer avec le magnétophone natif du Xiaomi (aucune dépendance à Nordla), conserver les fichiers, puis les traiter avec le CLI (`run.mjs` pour Soniox, ou le moteur local Whisper pour l'anglais en hors ligne sur PC, facteur temps réel 0,3). Le CLI écrit les faits par rubrique avec segments sources et horodatage ; l'accès du portable à Soniox depuis la Chine n'est pas vérifié. Ce repli ne remplit pas automatiquement le dossier Nordla : c'est un rapport de propositions à ressaisir ou importer ensuite.
