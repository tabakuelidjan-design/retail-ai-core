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

## 5. Module serveur audio — état au 2026-10-19 (soir) — **politique remplacée par le §6 (v2)**

**Construit** (branche isolée, désactivé par défaut ; aucun déploiement, A0 inchangé) :
- `src/sourcing/server/supplier-audio.js` : routes `GET /api/audio/status`, `GET /api/cases/:id/audio`, `GET|PUT /api/cases/:id/audio/:key`, `POST …/transcribe`. Actif seulement avec `NORDLA_SUPPLIER_AUDIO=1` ; un moteur n'est appelé que si `SONIOX_API_KEY` existe sur le serveur (option `SONIOX_API_BASE` pour l'UE). Sans clé : tout nouvel envoi est refusé (503) avant lecture du corps ; **corrigé en v2, voir §6**.
- `src/sourcing/store/audio-store.js` : stockage atomique par dossier (un répertoire de données par marchand, comme les photos), sans écrasement (`AUDIO_CONFLICT`), sans route de lecture de l'audio brut ni de suppression.
- `src/sourcing/adapters/soniox.js` : adaptateur lot côté serveur (clé jamais journalisée ni dans une erreur ; suppression distante demandée après chaque passage, même en échec).
- `src/sourcing/core/supplier-audio.js` : logique pure partagée (jetons → segments → extracteur existant → faits par rubrique ; `compareWithCase` ; `segmentsToEvents` pour que le téléphone applique les segments à son propre dossier). Ajouter ce fichier à `core/` agrandit d'environ 8 Ko la liste de l'enveloppe hors ligne (manifeste calculé automatiquement) : à savoir avant tout déploiement.
- Câblage minimal : `app.js` (option `audio`, nulle par défaut) et `index.js` (création depuis l'environnement).

**Contrôles** : session obligatoire ; rôles OWNER/ADMIN/COLLABORATOR pour envoyer ou transcrire (VIEWER/ACCOUNTANT : lecture de la liste seulement) ; le dossier doit exister sur le serveur (409 sinon) ; consentement obligatoire (en-tête `X-Nordla-Consent: supplier-informed-v1`, sinon 428 sans rien stocker) et consigné (qui, rôle, quand, conservation consentie ou non) ; format reconnu par les premiers octets (webm, ogg, wav, m4a/mp4, mp3, flac ; le type déclaré ne suffit pas) ; 20 Mo maximum ; durée maximale 30 min vérifiée sur WAV (autres formats : taille).

**Propositions, jamais d'écrasement** : le serveur n'écrit **pas** dans le dossier. Il garde, par audio, les segments horodatés et les faits proposés (`A_CONFIRMER`, segment source, confiance plafonnée) et marque chaque fait `NEW`, `SAME` ou `DIFFERS_FROM_CONFIRMED` (avec la valeur déjà confirmée) par rapport au dossier. C'est le téléphone qui les applique à son dossier, puis le propriétaire décide.

**Politique de conservation à valider (constantes dans `POLICY`)** :
| Cas | Audio | Enregistrement + transcription |
|---|---|---|
| Transcrit, conservation non consentie (défaut) | supprimé aussitôt | gardés avec le dossier |
| Transcrit, conservation consentie | 30 jours puis supprimé | gardés |
| Non transcrit (pas de clé, échec) | 7 jours puis supprimé, statut `EXPIRED` | gardé (sans transcription) |
| Fournisseur Soniox | fichier et transcription distants supprimés après chaque passage | durée de rétention chez Soniox non documentée |
Pas de réécoute dans cette version. Texte de consentement proposé : « La personne enregistrée a été informée que la conversation est enregistrée et transcrite par un service tiers (Soniox) et a donné son accord. »

**Testé** (`test/supplier-audio-server.test.js`, 12 tests ; + 32 tests de régression serveur/voix) : désactivé par défaut (route inexistante comme A0) ; branchement dans l'application derrière le jeton ; accès par rôle ; consentement ; dossier inconnu ; formats, taille, durée ; chemin complet avec fournisseur simulé (proposition par rubrique, deux langues, segments sources, dossier inchangé, audio supprimé) ; comparaison avec un fait confirmé ; absence de clé ; échec fournisseur puis reprise ; conservation consentie et balayage ; conflit d'octets ; adaptateur Soniox avec `fetch` simulé (codes d'erreur, aucune fuite de clé, suppression distante même après échec). **Non testé** : Soniox réel, tout audio de voix réelle, charge, redémarrage du serveur pendant un traitement (une tâche restée `TRANSCRIBING` se relance par `POST …/transcribe`).

**Reste à connecter pour le bouton d'enregistrement sur le Xiaomi** (accord distinct pour toucher `src/sourcing/ui`) :
1. Écran de consentement (texte ci-dessus) + enregistreur (`MediaRecorder`, webm/opus) + copie locale IndexedDB + file d'envoi hors ligne.
2. Envoi `PUT /api/cases/:id/audio/:key` avec l'en-tête de consentement, après que le dossier est sur le serveur.
3. Interrogation de `GET …/audio/:key` jusqu'à `TRANSCRIBED`, puis application des segments au dossier local (`segmentsToEvents` + réducteur) et affichage des propositions avec phrase source, horodatage et état par rapport au dossier.
4. Côté serveur : définir `NORDLA_SUPPLIER_AUDIO=1`, `SONIOX_API_KEY` (et région) sur l'environnement visé, après l'essai réel sur audio synthétique, la validation de la politique ci-dessus et un déploiement approuvé séparément.
5. Test sur le Xiaomi depuis un réseau chinois (accès au serveur Nordla non vérifié).

## 6. Conception corrigée (v2) — après la validation conditionnelle du propriétaire

### 6.1 Conservation (constantes `POLICY.retention`, testées)
| Élément | Durée maximale | Fin |
|---|---|---|
| Audio transcrit avec succès | supprimé aussitôt, sauf conservation demandée | suppression automatique |
| Audio non transcrit (échec) | 7 jours ; **avertissement 2 jours avant** (`expiry.warning`, champ lu par le téléphone) | suppression + statut `EXPIRED` |
| Audio conservé volontairement | 30 jours | suppression ; **réécoute** `GET …/audio` pendant ce temps (rôles écrivains, `no-store`) |
| Transcription complète (segments, propositions) | 30 jours après traitement (proposée, supprimable) | contenu purgé, le résumé reste |
| Enregistrement de preuve (consentement, empreintes, journal) | 365 jours | enregistrement supprimé |
| Faits validés et extraits justificatifs | selon la politique du dossier fournisseur (ils sont copiés dans le dossier par le téléphone, pas gardés ici) | — |
Aucune durée illimitée : chaque période se termine par une suppression (`sweep`, au démarrage puis toutes les 6 h). **Suppression à la demande** : `DELETE …?scope=audio|transcript|everything` (rôles écrivains) ; `everything` = demande d'effacement (audio, contenu, termes de recherche) en gardant seulement la preuve minimale (consentement, empreinte, qui a supprimé) jusqu'à 365 jours. Chez Soniox : fichier et transcription supprimés après chaque passage.

### 6.2 Consentement (`supplier-informed-v2`)
- **Deux consentements séparés** : (1) enregistrement + envoi à Soniox pour transcription (obligatoire, **tous les participants informés et d'accord**), (2) conservation de l'audio ≤ 30 jours (facultative, texte et empreinte distincts). Les textes exacts sont dans `/api/audio/status` (`policy.consent`).
- **Preuve** : le téléphone envoie l'empreinte SHA-256 du texte **affiché** ; elle doit correspondre au texte en vigueur (sinon 428, rien n'est stocké). Sont conservés : version, empreintes, participants confirmés, transmission à Soniox, conservation oui/non, qui (compte, rôle), quand (serveur et horloge du téléphone).
- **Demande de suppression** : traitée par `DELETE …?scope=everything` (voir 6.1). Procédure à écrire par le propriétaire : qui reçoit la demande, délai de réponse, comment retrouver l'enregistrement (dossier, date, empreinte).

### 6.3 Sans clé Soniox
Le serveur **refuse** tout nouvel enregistrement (503 `AUDIO_PROVIDER_NOT_CONFIGURED`) avant d'en lire le contenu : rien n'est stocké, rien ne sort. Le téléphone garde l'enregistrement et n'envoie que sur `GET /api/audio/status` → `accepting: true`.
**Attente locale sécurisée sur le téléphone (spécification, à construire après autorisation de toucher l'interface)** : stockage privé de l'application (IndexedDB de l'origine, jamais la galerie ni un dossier partagé) ; chiffrement AES-GCM par WebCrypto avec une clé non exportable gardée dans IndexedDB ; consentement capturé à l'enregistrement et conservé avec la pièce (texte affiché + empreinte + heure) ; durée maximale sur le téléphone 7 jours avec avertissement avant suppression, suppression manuelle possible ; **envoi contrôlé** : bouton « Envoyer (N) » explicite quand le service est disponible, jamais d'envoi automatique ; suppression locale après accusé de réception de la transcription. Limite à dire au propriétaire : un chiffrement dans le navigateur protège contre la lecture directe des fichiers, pas contre un téléphone déverrouillé ou compromis.

### 6.4 Confidentialité et protection des données : à vérifier avant tout usage réel (pas un avis juridique)
Sources consultées le 2026-10-19 ; **rien ici n'a été validé par un juriste**.
- **Belgique, enregistrement** : le droit belge n'interdit pas, selon des commentaires, à un participant d'enregistrer sa propre conversation ; l'art. 314bis du Code pénal vise l'enregistrement par un tiers ; un nouveau Code pénal serait applicable le 1er septembre 2026 (à confirmer à la source officielle). Au titre du RGPD, l'information préalable des personnes enregistrées est requise ; la décision n° 57/2023 de l'Autorité de protection des données (enregistrements téléphoniques) rappelle l'obligation de justifier finalité, durée et nécessité (arts. 5 et 6). Pistes : autoriteprotectiondonnees.be, dataprotectionauthority.be.
- **Chine (PIPL)** : si des personnes se trouvant en Chine sont enregistrées et que leur voix (donnée personnelle) est transmise à l'étranger, les art. 38 et 39 imposent notamment une information sur le destinataire étranger et un **consentement séparé** ; une décision de justice de 2024 résumée par Paul Weiss juge qu'une simple case cochée groupée ne suffit pas ; une évaluation d'impact (art. 55) est évoquée. À faire confirmer par un conseil local : dans quelle mesure une conversation commerciale enregistrée à une foire est concernée, et si Nordla est « responsable du traitement ».
- **Soniox** : documents publics annoncent SOC 2 Type 2, conformité RGPD, aucun entraînement sur le contenu client, stockage seulement pour l'API asynchrone et suppression possible par API ; **accord de traitement (DPA), liste des sous-traitants et mécanisme de transfert hors UE non vus** : à demander à support@soniox.com avant usage réel. Région : UE à demander dans la console (le défaut est US).
- **À décider** : base légale (consentement vs intérêt légitime), mention dans le registre des traitements, analyse d'impact si nécessaire, durées ci-dessus, texte de consentement relu par un juriste, langue du texte montré au fournisseur (français seulement aujourd'hui : **un texte en anglais et en chinois est probablement nécessaire**).

### 6.5 Blocages
1. **Texte de consentement** non relu par un juriste et en français seulement ; version anglais/mandarin à produire.
2. **DPA et région UE de Soniox** non obtenus ; compte et clé non créés (le propriétaire doit les créer).
3. **Interface Xiaomi** : consentement, enregistreur, file locale chiffrée, envoi contrôlé, réécoute, suppression, avertissement d'expiration : hors périmètre tant qu'aucune autorisation distincte n'est donnée.
4. Accès téléphone → Nordla depuis la Chine non testé.
5. Mandarin de Soniox non mesuré (essai synthétique en attente de clé).

## 7. Interface Xiaomi (v0 isolée) — « Enregistrer la conversation »

**Où** : bouton rouge dans la fiche du fournisseur actif (sous « Prendre une note » / « Poser une question »), écran `audio` du contrôleur existant (`ui/screens/supplier-audio.js`). `sw.js` et la synchronisation ne sont pas modifiés ; les nouveaux fichiers entrent seuls dans l'enveloppe hors ligne (manifeste automatique).

**Parcours** : activation une fois (case « j'ai vérifié les obligations », désactivée par défaut) → bouton « Enregistrer » → consentement en français / English / 中文 (texte montré, empreinte conservée ; confirmation obligatoire que toutes les personnes sont informées et d'accord ; conservation de l'audio = choix séparé et facultatif) → enregistrement (durée, niveau sonore, test du micro « Micro OK » ou « Aucun son détecté ») → stockage chiffré sur le téléphone, par morceaux toutes les 4 s → « Envoyer » (jamais automatique) → transcription anglais/中文 avec horodatage et marques « ⚠ à réécouter » → propositions rangées par rubrique, marquées « proposé » → « Qui parle ? » puis « Confirmer » fait par fait → réécoute et suppression (serveur et téléphone) → avertissements d'expiration.

**Protection locale (réelle, avec ses limites)** : chaque morceau est chiffré en AES-GCM avec une clé WebCrypto non exportable, liée à l'enregistrement et à la position ; un test au démarrage vérifie la page sécurisée, le chiffrement, le stockage et l'impossibilité d'exporter la clé ; **s'il échoue, l'enregistrement est désactivé** et l'écran l'explique. Ce chiffrement ne protège pas contre une personne qui utilise le téléphone déverrouillé ni contre un logiciel malveillant (pas de mot de passe) : c'est dit à l'écran. Un enregistrement local est supprimé après 7 jours, avec avertissement 2 jours avant et message à la suppression.

**Jamais de perte silencieuse** : micro perdu, application fermée, batterie, manque de place → ce qui est déjà enregistré est gardé et marqué « récupéré après interruption » à la réouverture ; hors ligne, service indisponible, clé absente, consentement périmé, dossier absent du serveur → l'enregistrement reste sur le téléphone avec la raison en français ; interrogation du serveur répétée tant que la transcription n'est pas revenue.

**Ce qui fonctionne sans Soniox** (prouvé par `npm run supplier-audio:e2e`, navigateur Chrome réel à 390 et 375 px, micro simulé par un fichier audio SYNTHETIC, serveur Nordla réel, fournisseur simulé) : tout le parcours ci-dessus. **Ce qui attend Soniox** : la vraie transcription (qualité mandarin et anglais accentué, références, horodatages réels, latence) ; l'essai réel exige clé, région, accord et autorisation d'envoi.

**Preuves exécutées (2026-10-20, Chrome 155 à 390 px, micro simulé par un fichier SYNTHETIC, serveur Nordla réel, fournisseur simulé)** : `npm run supplier-audio:e2e` → **16/16** (bouton visible ≥ 44 px ; activation désactivée par défaut ; test de stockage ; consentement FR/EN/中文 avec confirmation obligatoire et conservation séparée ; **micro refusé** nommé, rien stocké ; enregistrement avec durée, niveau et « Micro OK », morceaux chiffrés (pas d'en-tête WebM en clair) pendant l'enregistrement ; **coupure réseau** : l'enregistrement reste, aucune transmission ; envoi contrôlé et transcription ; transcription EN/中文 horodatée avec passages « à réécouter » ; propositions par rubrique toutes « proposé », dossier sans fait confirmé ; « Qui parle ? » puis confirmation d'**un seul** fait ; conservation facultative, **réécoute**, **suppression** (fichier serveur disparu, relecture refusée 410, transcription gardée) ; **interruption** (rechargement pendant l'enregistrement) → récupéré et signalé ; **expiration** locale : avertissement à J-2 puis suppression à 7 jours annoncée ; **service indisponible** (serveur sans clé) : rien n'est stocké côté serveur, l'enregistrement reste sur le téléphone ; module absent : l'écran le dit ; aucune erreur de script). Tests Node : `test/supplier-audio-client.test.js` (17), `test/supplier-audio-server.test.js` (15), plus la régression existante : `npm run sourcing:e2e:terrain` **20/20** (fiche inchangée hors le nouveau bouton).

**Corrections de fond trouvées par ces tests** : (1) lecture de clé IndexedDB absente renvoyait l'objet de requête (chiffrement impossible en vrai navigateur) ; (2) CSP : `media-src blob:` ajouté pour la réécoute (en-tête du serveur de cette branche) ; (3) l'appel au serveur manquait de reprise (une interrogation échouée arrêtait le suivi) ; (4) les sections repliables se refermaient à chaque rafraîchissement (remplacées par des boutons d'état).

**Reste hors périmètre / non fait** : essai Soniox réel ; test sur un vrai Xiaomi et sur un réseau chinois ; stockage protégé par mot de passe (aujourd'hui clé d'appareil non exportable) ; relecture juridique des trois textes et de la durée de 365 jours ; déploiement (aucun).
