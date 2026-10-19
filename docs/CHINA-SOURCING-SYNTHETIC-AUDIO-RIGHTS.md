# Audio synthétique anglais-mandarin à droits établis — recherche et préparation (aucun téléchargement fait)

- **Date** : 2026-10-20. **Statut** : recherche et script prêts ; **rien n'est téléchargé, aucun appel Soniox, rien poussé ni déployé.**
- **Pourquoi** : l'audio actuel (`SYNTHETIC-en-zh-conversation.wav`) est fait avec la voix Windows « Microsoft David » (droits sur l'audio généré non établis dans ce que j'ai trouvé) et la voix chinoise Piper `huayan` (jeu de données : « licence inconnue »). Le risque est faible mais non nul. On cherche un moteur dont la licence est explicite.

## 1. Candidats vérifiés (sources officielles lues le 2026-10-20)

| Option | Licence (preuve) | Données d'entraînement | Taille du téléchargement | Réserves |
|---|---|---|---|---|
| **A. Kokoro-82M v1.0 multilingue, version int8** (sherpa-onnx) — **recommandée** | **Apache-2.0** : fiche `hexgrad/Kokoro-82M` + fichier `LICENSE` du dépôt de la version int8 (texte Apache 2.0 de 11,4 ko, lu) | Fiche : entraîné « exclusivement sur des données audio permissives / non soumises à droit d'auteur » : domaine public, licences Apache/MIT, audio synthétique de TTS fermés de grands fournisseurs ; deux sources CC BY citées (Koniwa, SIWIS). Copies de voix et audio de TTS ouverts exclus | `kokoro-int8-multi-lang-v1_0.tar.bz2` = **132 303 094 octets (126,2 Mio)**, source `github.com/k2-fsa/sherpa-onnx/releases/tag/tts-models` | Voix chinoises notées « D » par l'auteur (peu de données) : compréhensibles mais moins naturelles ; version quantifiée int8 |
| B. Kokoro-82M v1.1-zh, int8 | Apache-2.0 (fiche `hexgrad/Kokoro-82M-v1.1-zh`) | Chinois : 100 locuteurs d'un fournisseur professionnel (LongMaoData) qui a donné les données « librement et permissivement », non synthétiques ; anglais : environ 3 h d'audio synthétique crowdsourcé | `kokoro-int8-multi-lang-v1_1.tar.bz2` = **147 031 220 octets (140,2 Mio)** | meilleure voix chinoise, anglais plus pauvre ; la correspondance des voix du paquet sherpa n'est pas documentée sur la page lue |
| C. MeloTTS zh_en (sherpa) | MIT (fiche `myshell-ai/MeloTTS-Chinese`) | **non déclarées** | `vits-melo-tts-zh_en.tar.bz2` = **167 006 755 octets (159,3 Mio)** | droits sur les données non établis : moins bon que A |
| D. Garder l'audio actuel | David : non établi ; Piper `huayan` : inconnue | — | 0 | risque faible assumé |

Non retenus : `matcha-icefall-zh-en` (75,4 Mio) — page sans licence ni données ; modèles Coqui/MMS — licences non commerciales.

## 2. Ce qui a été et n'a pas été vérifié
- **Vérifié** : licence Apache-2.0 des poids et texte du `LICENSE` du dépôt int8 ; déclaration des données d'entraînement (A et B) ; tailles exactes (API GitHub des releases) ; conditions de Soniox (le client garantit avoir les droits sur le contenu envoyé et conserve tous ses droits).
- **Non vérifié** : le `LICENSE` *à l'intérieur de l'archive* (il faut la télécharger pour le lire : je le ferai avant toute utilisation et supprimerai l'archive si elle contredit Apache-2.0) ; l'exactitude de la déclaration de l'auteur sur ses données (reprise telle quelle) ; l'absence de tout droit de tiers sur l'audio de TTS « de grands fournisseurs » utilisé par l'auteur pour entraîner. **Ce n'est pas un avis juridique**, mais pour un audio de test synthétique, c'est nettement plus solide que l'audio actuel.

## 3. Ce qui est prêt
- `tools/supplier-asr-proof/synth-kokoro.mjs` : génère la même conversation (même script, anglais + mandarin, références RB-980HB et ZF-024, MOQ, prix, délais) avec Kokoro, 16 kHz mono, nom `SYNTHETIC-kokoro-en-zh-conversation.wav`, et écrit un fichier de provenance (voix utilisées, SHA-256 de chaque fichier du modèle dont `LICENSE`, SHA-256 de l'audio). **Non exécuté** (modèle absent) : il s'arrête proprement avec le code 4 et ne génère rien. Les numéros de voix (EN 3 = `af_heart`, ZH 47 = `zf_xiaoxiao`) suivent la table de sherpa-onnx et seront vérifiés dans le README de l'archive au premier lancement.
- Le script commun de la conversation est extrait dans `synth-script.mjs` ; le générateur actuel fonctionne toujours.
- Inchangés : plafond de 0,05 $, `--dry-run`, liste d'adresses autorisées, arrêt `Ctrl+C`, garde-fous de consentement et d'étiquette SYNTHETIC.

## 4. Si le propriétaire autorise l'option A (téléchargement unique de 132 303 094 octets)
```powershell
$d = "$env:USERPROFILE\.nordla\asr-models\_dl-kokoro"; New-Item -ItemType Directory -Force $d | Out-Null
curl.exe -L -o "$d\kokoro-int8-multi-lang-v1_0.tar.bz2" https://github.com/k2-fsa/sherpa-onnx/releases/download/tts-models/kokoro-int8-multi-lang-v1_0.tar.bz2
(Get-Item "$d\kokoro-int8-multi-lang-v1_0.tar.bz2").Length          # doit valoir 132303094
(Get-FileHash "$d\kokoro-int8-multi-lang-v1_0.tar.bz2" -Algorithm SHA256).Hash   # noté dans le dossier de provenance
tar -xjf "$d\kokoro-int8-multi-lang-v1_0.tar.bz2" -C "$env:USERPROFILE\.nordla\asr-models"
```
Puis : lecture du `LICENSE` de l'archive (doit être Apache-2.0), génération avec `synth-kokoro.mjs`, relecture de l'audio, `--dry-run` sur le nouveau fichier (taille, durée, SHA-256, coût estimé), et nouvelle présentation pour ton GO. Le téléchargement a lieu sur cette machine seulement, dans un dossier hors dépôt ; aucun envoi de données.

## 5. Recommandation
**Option A** : licence et données déclarées les plus claires, voix anglaise et chinoise dans le même modèle, taille raisonnable. Compromis connu : voix chinoise moins naturelle. Si tu préfères une meilleure voix chinoise au prix d'un anglais plus pauvre et d'une correspondance de voix à vérifier, option B. **Il faut ton accord explicite pour le téléchargement (126,2 Mio pour A).**

## 6. Résultats après autorisation (2026-10-20) — option A exécutée, aucun appel Soniox
- **Archive** : `kokoro-int8-multi-lang-v1_0.tar.bz2`, téléchargée une fois depuis `github.com/k2-fsa/sherpa-onnx/releases/download/tts-models/…`, **132 303 094 octets** (taille annoncée : identique), **SHA-256 `4c3052abaa60943a341f193888cf6abd68787dae6ab8ae5c925a706caa247e4e`** = l'empreinte (`digest`) que l'API GitHub publie pour cette pièce de la release officielle (déposée par `csukuangfj`, mainteneur de sherpa-onnx, le 2026-09-08). Conservée hors dépôt : `%USERPROFILE%\.nordla\asr-models\_dl-kokoro\` ; modèle extrait dans `…\kokoro-int8-multi-lang-v1_0\` (extraction en quarantaine, sans chemin dangereux ni lien symbolique).
- **Licence lue dans l'archive** : `LICENSE` = texte intégral Apache License 2.0 (11 358 octets, SHA-256 `cfc7749b…`), modèle de pied de page non rempli (aucun titulaire nommé). `README.md` de l'archive : notes techniques (génération de la table de voix), aucune condition d'usage. **Aucune contradiction** avec la fiche du modèle (Apache-2.0). Conditions complémentaires à connaître : le dossier `dict/` est le dictionnaire de segmentation chinoise CppJieba et `espeak-ng-data/` est la donnée de prononciation d'espeak-ng (projet sous GPL), sans fichier de licence propre dans l'archive : ce sont des données d'outil, non reproduites dans l'audio produit, et l'archive n'est ni redistribuée ni publiée. Métadonnée du modèle : provient de `thewh1teagle/kokoro-onnx` (conversion ONNX de Kokoro v1.0).
- **Voix vérifiées** dans la table intégrée au modèle (`id2speaker`) : **3 = `af_heart`** (anglais américain), **47 = `zf_xiaoxiao`** (mandarin).
- **Audio généré localement** (CPU, environ 5 min, sans réseau) : `data/local/supplier-asr-proof/synthetic-kokoro/SYNTHETIC-kokoro-en-zh-conversation.wav` — **49,8 s, 1 592 498 octets, SHA-256 `adfb8fcff8b438c3dfc4ee7352983eff58459417cb7c5f608d187e5b40bdb25d`**, fichier de provenance `SYNTHETIC-kokoro-script.json` (voix, empreintes du modèle, de la licence et de l'audio). Défaut trouvé et corrigé pendant la génération : les règles chinoises de nombres lisaient les chiffres anglais en chinois (« 500 » devenait « wǔ bǎi ») ; l'anglais utilise maintenant un moteur sans ces règles.
- **Contrôle du contenu** : l'audio ne contient que les 8 phrases du script (inventées : modèles RB-980HB et ZF-024, MOQ, prix, délais, paiement). Relu par une reconnaissance locale (Whisper base, hors ligne) : l'anglais ressort mot pour mot (RB980HB, ZF024, 3,2 $, 2,9 $, 25 jours, 30 % / 70 %) et le chinois est reconnu (起订量500个, 单价23元, 交期, 定金百分之三十, 样品三十块�,). Aucun nom de fournisseur, de personne, de client ni donnée Nordla. Les répétitions parasites vues en fin de transcription anglaise (« $2.5 F-O-B… ») viennent de Whisper sur la partie chinoise, pas de l'audio.
- **Dry-run Soniox sur ce fichier** (aucune requête) : destination `https://api.soniox.com`, 1 592 498 octets, 49,8 s, étiqueté SYNTHETIC, coût estimé **0,00138 $**, plafond **0,05 $**, clé présente (non affichée), suppression distante immédiate.
