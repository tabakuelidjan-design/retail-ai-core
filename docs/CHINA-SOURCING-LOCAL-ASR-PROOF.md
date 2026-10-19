# China Sourcing — Preuve de fonctionnement RÉEL d'un moteur local (2026-10-19)

Entrée = audio **SYNTHÉTIQUE** (voix logicielles, personne n'a été enregistré). Sortie = mots **réels** du moteur local, passés tels quels dans l'extracteur Nordla existant. Le script de référence ne sert qu'à noter. Aucun audio n'a quitté la machine, aucun compte, aucune clé.

## Fichiers téléchargés (tous hors dépôt : `%USERPROFILE%\.nordla\asr-models\`)
| Fichier | Taille | Source | SHA-256 |
|---|---|---|---|
| `whisper-bin-x64.zip` (whisper.cpp b5454, CPU) | 8 928 640 o | github.com/ggml-org/whisper.cpp/releases/tag/b5454 | `6ba69e34…16ccb` (6ba69e3482d7826214f90a6a9c84ca07782aec1e1d0c6a7c30c994fd5d816ccb) |
| `ggml-base-q5_1.bin` (Whisper base, MIT) | 59 707 625 o | huggingface.co/ggerganov/whisper.cpp | `422f1ae4…8a01c` (422f1ae452ade6f30a004d7e5c6a43195e4433bc370bf23fac9cc591f01a8898) |
| Piper `zh_CN-huayan-medium` (361 fichiers, dont `.onnx` 63,2 Mo) | 81 214 422 o au total | huggingface.co/csukuangfj/vits-piper-zh_CN-huayan-medium | `.onnx` : 04234ec24907e9efa7e153669e07d4e0cf6d260adc005323aa929386dae53f86 |
| `sherpa-onnx-node` 1.13.8 + `sherpa-onnx-win-x64` (npm, Apache-2.0) | ≈ 23 Mo | npmjs.com | — (installé avec `--ignore-scripts`) |

Licence de la voix Piper : la fiche du modèle dit « License: Unknown » (jeu de données HuaYan_TTS) — usage de test local uniquement. SenseVoice (239 Mo) et Qwen3 : **non téléchargés** (interdits à ce stade).

## Reproduire
```
node tools/supplier-asr-proof/synth.mjs                                   # audio SYNTHETIC-*.wav dans data/local/supplier-asr-proof/synthetic/
node tools/supplier-asr-proof/transcribe-local.mjs --audio <wav> --lang en|zh|auto
node tools/supplier-asr-proof/evaluate.mjs --transcript <x.whisper.json> --script <SYNTHETIC-script.json> --set SYNTHETIC-en
```
Sorties committées : `tools/supplier-asr-proof/examples/real-local-engine/`.

## Résultats (Whisper base q5_1, CPU 8 cœurs, 4 threads)
| Jeu | Durée audio | Qualité | Temps | RTF | RAM max | CPU |
|---|---|---|---|---|---|---|
| Anglais (`-l en`) | 38,9 s | **WER 0 %** (59 mots), RB980HB et ZF024 **exacts** (sans tiret) | 11,5 s | 0,30 | 251 Mo | 3,5 cœurs |
| Mandarin (`-l zh`) | 15,7 s | **CER 61 %** strict (caractères traditionnels comptés faux) ; même avec une amorce « simplifié » : 64 % | 8,3 s | 0,53 | 218 Mo | 2,9 cœurs |
| Mixte (`-l auto`) | 54,6 s | partie anglaise exacte ; partie chinoise **halluciné en anglais** (« 7.25 per egg ») | 16,0 s | 0,29 | 253 Mo | 3,7 cœurs |

Limites : voix de synthèse propres (pas d'accent chinois, pas de bruit) ; un seul modèle ; Whisper base n'a pas de score de confiance par mot ici ; l'horodatage est par segment, pas par mot.

## Extraction (extracteur Nordla existant, sur les mots du moteur)
- **Anglais** : prix 3,2 / 2,9 / échantillon 3,5 (USD), MOQ 500, délai 25 jours, FOB Shenzhen, acompte 30 % / solde 70 % avant expédition, modèle RB980HB — tous « à confirmer », avec segment et horodatage. **Manqués** : ZF024 (non reconnu comme modèle sans tiret après « other model »), « 24 pieces per carton » (formulation « has 24 pieces »), le palier 1000 pièces → 2,9 $ (lu comme prix simple). Le prix 3,2 et le 2,9 sont signalés « valeurs divergentes » alors que ce sont deux paliers.
- **Mandarin** : seul « 23元 » (prix 23, CNY) est extrait ; tout le reste est illisible pour l'extracteur parce que le moteur a mal transcrit (起订量→旗定量, 交期→較, 定金→定近), et que les nombres chinois en lettres ne sont pas lus.

## Correctif `normalizeSpoken` (src/sourcing/core/extract/spoken.js)
Défauts corrigés et testés (`test/sourcing-spoken-decimals.test.js`, 6 tests) : « 3.2 dollars » → « $3.2 » (avant : « 3.$2 », prix 2) ; « RB-980HB » / « ZF-024 » / « 20-25 days » gardent leur tiret (avant : tiret supprimé, référence non lue) ; « model is 8755C » n'est plus collé en « is8755C ». Les autres devises (EUR, yuan, 元, 块) passent inchangées. 77 tests voix/sourcing/sécurité ciblés verts.
