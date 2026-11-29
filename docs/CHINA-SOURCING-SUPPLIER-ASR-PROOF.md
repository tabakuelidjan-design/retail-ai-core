# China Sourcing — Preuve ASR « conversation fournisseur → faits à confirmer »

- **Date** : 2026-10-19. **Branche** : `feature/supplier-asr-proof-v0` (cut de 791109c). Rien poussé, fusionné ni déployé ; A0 (284648e8) et Railway non touchés ; `src/` inchangé.
- **Statut en une phrase** : la chaîne *segments horodatés → extracteur Nordla existant → faits par rubrique « à confirmer » + incertitudes* est construite et testée sur un fournisseur **simulé**. **Aucun vrai moteur n'a été exécuté** : la clé manque (`%USERPROFILE%\.nordla\supplier-asr.env` n'existe pas) et il n'y a pas d'audio réel.

## 1. Moteurs réalistes pour un Xiaomi en Chine

Sources officielles relues le 2026-10-19 (WebFetch). « non vérifié » = la page ne le dit pas ; je ne l'ai pas complété. Les lignes Alibaba/Qwen3 viennent de `docs/CHINA-SOURCING-FIELD-ASR-2026.md` (non revérifiées aujourd'hui).

| | **Soniox** (stt-async-v5 / stt-rt-v5) | **Speechmatics** (Enhanced, `cmn_en`) | **AssemblyAI** (Universal-3.5 Pro / 3.6 Pro streaming) | Qwen3-ASR-1.7B local (repli) |
|---|---|---|---|---|
| Mandarin + anglais, mélange | « 60+ langues », `zh` et `en` listés ; changement de langue en cours de phrase annoncé par l'éditeur (DC). Qualité sur anglais à accent chinois : **inconnue** | Pack **bilingue `cmn_en`** documenté (« mandarin et anglais dans le même flux ») ; batch vs temps réel pour ce pack : **non précisé** par la page | Mandarin/code-switching : **non vérifié** (page tarifs muette) | 30 langues + dialectes (DC éditeur) ; code-switching non documenté |
| Mode lot / direct | Les deux (`async` : upload → création → polling → transcript → suppression ; `rt` WebSocket) | Les deux | Lot 0,21 $/h ; streaming 0,45 $/h | Lot local ; direct seulement GPU |
| Références alphanumériques | « Amélioré » pour codes/IDs/numéros de série (DC, aucune mesure) ; `context.terms` pour déclarer des références | `additional_vocab` + `sounds_like` (VC doc antérieure) | `keyterms_prompt` ≤ 100 termes | `--prompt` libre |
| Prix | **0,10 $/h lot**, 0,12 $/h direct | Enhanced **0,75 $/h lot**, 0,80 $/h direct ; **100 $ de crédit gratuit** à l'inscription | 0,21 $/h lot ; **50 $ de crédit** | 0 $ |
| Région / données | Régions **US, UE, Japon, Inde** (UE à demander dans la console, délai d'approbation) ; audio+transcripts restent dans la région ; « jamais utilisé pour entraîner » (DC) ; durée de rétention **non indiquée** (suppression explicite possible par l'API) | Endpoint UE (doc antérieure) ; rétention à confirmer au DPA | Endpoint UE streaming (doc antérieure) | Aucun envoi |
| Accès depuis la Chine continentale | **Non vérifié** | **Non vérifié** | **Non vérifié** | Sans objet |
| Accès chinois précis | — | — | — | Hugging Face bloqué en Chine : télécharger avant le départ |

**Constat d'architecture qui change la question « Chine »** : dans le modèle retenu, *le téléphone ne parle qu'à Nordla* ; c'est le serveur Nordla (Railway, Europe) qui appelle le moteur. L'accessibilité du moteur depuis la Chine est donc **sans objet**. Reste une seule inconnue réseau : **téléphone → Nordla depuis la Chine** (déjà vraie pour A0, non testée). Le mode lot s'y prête : enregistrer sur le téléphone, envoyer quand le réseau passe (file d'attente), pas de dépendance au direct.

**Recommandation pour le premier test réel** : **Soniox en lot** (le moins cher, un seul appel async, `zh`+`en` listés, suppression distante possible), **Speechmatics `cmn_en`** en second comparatif (crédit gratuit de 100 $, pack bilingue explicite). AssemblyAI : seulement si les deux échouent (mandarin non démontré). Ce n'est **pas** un verdict de qualité : aucun des trois n'a été mesuré sur de l'audio réel accent chinois / bruit de stand. Seul adaptateur écrit ici : Soniox lot.

**Consentement / audio** : l'outil n'envoie l'audio que sur `--approve-send soniox` ; il ne garde aucun audio, supprime fichier et transcription distants après usage (`--keep-remote` pour garder). La conservation locale et la réécoute (opt-in) ne sont **pas** construites ici. L'enregistrement d'un fournisseur réel suppose son accord (voix de tiers, RGPD/PIPL) : à décider par le propriétaire, non traité ici.

## 2. Ce qui est construit

`tools/supplier-asr-proof/` (CLI isolé, aucune dépendance) :

```
node tools/supplier-asr-proof/run.mjs --provider fake --fixture tools/supplier-asr-proof/fixtures/simulated-conversation.json
node tools/supplier-asr-proof/run.mjs --provider soniox --audio <fichier> --approve-send soniox [--lang zh,en] [--terms RB-980HB,...] [--keep-remote]
```
Codes de sortie : 4 = clé absente, 3 = envoi non approuvé (rien n'est envoyé dans les deux cas). La clé n'est lue que dans le fichier hors dépôt, jamais affichée.

Chaîne : jetons horodatés → segments (silence > 1 s ou fin de phrase) → tours (écart ≤ 3 s) → `extractFacts` **existant** (`src/sourcing/core/extract`) → faits regroupés par rubrique (Prix, Devise, MOQ, Quantité, Modèle/référence, Délai, Incoterm/port, Paiement, Certification, Emballage, Variantes). Chaque fait : valeur proposée, phrase dite, **segment source + horodatage**, statut `A_CONFIRMER`, confiance plafonnée à MEDIUM, drapeaux (`MACHINE_DERIVED`, `ASR_LOW_CONFIDENCE`, `IDENTIFIER_VERIFY_ON_LABEL` pour toute référence). Incertitudes explicites : nombre non rangé, valeurs divergentes (toutes gardées, aucune tranchée), faible confiance ASR, décimal parlé illisible. Aucune traduction, aucune confirmation automatique.

Exemple (SIMULÉ, transcription écrite à la main, pas une sortie de moteur) : `tools/supplier-asr-proof/examples/proof-simulated.md` / `.json`.
Tests : `node --test test/supplier-asr-proof.test.js` → **10/10 verts** (fournisseur simulé, `fetch` simulé pour l'adaptateur Soniox, garde-fous clé/approbation, secret jamais affiché).

## 3. Défauts découverts dans le pipeline existant (non corrigés : `src/` hors périmètre)

1. **`normalizeSpoken` (extract/spoken.js) corrompt les prix décimaux dits avec « dollars »** : « 3.5 dollars » devient « 3.$5 » puis le prix est lu **5** (ou un palier 1000 → 5 $), « 3.2 dollars » → deux prix 3 et 2. Il retire aussi le tiret d'une référence (« RB-980HB » → « RB 980HB », plus lue comme modèle). Or `conversation.js` l'applique à tout texte de parole anglais. **Risque réel de prix faux** (à confirmer par le propriétaire, donc non silencieux, mais faux). L'outil contourne : lecture brute prioritaire, segment corrompu écarté et signalé. À corriger dans une branche dédiée avec accord.
2. **Chiffres chinois en lettres non lus** (一千个, 三块五, 二十天, 百分之三十) ; seuls les chiffres arabes le sont. Les moteurs ASR chinois écrivent souvent en chiffres arabes, mais pas toujours. Signalé en incertitude, jamais deviné.
3. **Anglais parlé en toutes lettres** : « five hundred pieces » n'est lu que si le normaliseur ne corrompt pas le même segment ; « three point two » non lu.
4. Pas de rubrique « quantité commandée » en parole libre au-delà de MOQ/paliers (hors périmètre).

## 4. Prouvé / non prouvé

- **Prouvé (code + tests simulés)** : le contrat segments → faits → rubriques, la traçabilité vers segment+horodatage, l'absence de confirmation automatique, la gestion clé/approbation, le protocole *supposé* de Soniox en lot via requête simulée.
- **Non prouvé** : toute performance d'un vrai moteur (mandarin, anglais accentué, code-switching, bruit, références) ; le protocole réel de Soniox (noms des champs d'horodatage `start_ms/end_ms`, nom du champ multipart `file`, valeurs de statut — la doc lue ne montrait pas les horodatages) ; l'accès réseau téléphone → Nordla en Chine ; l'extraction sur un vrai texte chinois de fournisseur ; l'envoi d'un audio du Xiaomi (format) vers l'outil.

## 5. Blocages concrets et délais (estimations, aucune promesse pour demain)

| Blocage | Qui | Délai réaliste |
|---|---|---|
| Compte Soniox + clé dans `%USERPROFILE%\.nordla\supplier-asr.env` (`SONIOX_API_KEY=...`, option `SONIOX_API_BASE=https://api.eu.soniox.com` après approbation de la région UE) | propriétaire | 15 min (compte) ; UE : approbation de durée inconnue |
| Un audio réel (même 2 min : toi qui joues un fournisseur, FR/EN/mandarin si possible) | propriétaire | 20 min |
| 1er run réel + correction d'écarts de protocole éventuels | session | 0,5 jour après clé+audio |
| Mesure sur 3–5 audios (mandarin, anglais accentué, mélange, bruit) + comparatif Speechmatics | session + propriétaire | 1–2 jours |
| Lecture des chiffres chinois en lettres et correction du normaliseur décimal | session (branche dédiée, accord requis) | 1 jour avec tests |
| Intégration au serveur / app (envoi depuis le Xiaomi, file d'attente, écran de confirmation) | accord distinct, hors périmètre | non estimé ici ; plusieurs jours |

**Tests réels nécessaires avec le propriétaire sur le Xiaomi** : enregistrer un audio avec l'application/navigateur qu'il utilisera en Chine, vérifier le format reçu (webm/ogg/m4a) accepté par le moteur, tester l'envoi depuis un réseau chinois (ou VPN/itinérance) vers Nordla, puis écouter le même enregistrement face au résultat pour classer les erreurs.
