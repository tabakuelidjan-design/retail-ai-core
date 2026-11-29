# A/B Remax : procédure (préparée hors ligne le 2026-11-08, rien envoyé)

Question : à frame, détourage, modèle, paramètres, négatif et restauration identiques, la direction photographique **écrite à la main** (A) et celle **produite par Nordla** (B) donnent-elles un décor fort, un produit fidèle et bien intégré ?
Cette comparaison est un instrument de départage sur UN produit. Un résultat ne prouve pas la capacité générale du parcours normal.

## Ce qui est identique dans les deux bras
Trame `remax/t1/frame_t1.png` (produit à 38 % de la hauteur, base à 62 %), détourage `370aaab8…`, `qwen-image-3.0-pro` Francfort GLOBAL, n = 2, 1080*1350, seed 424242, `prompt_extend` off, négatif `B0_NEGATIVE`, plafond 0,10 €, restauration `restore_pair.py` (recherche de pose, pixels authentiques), sorties brutes et restaurées conservées.

## Ce qui diffère (à garder en tête au jugement)
- **La direction photographique** (idée, lumière, profondeur, matières, palette) : écrite à la main (A) / produite par Nordla puis relue (B). C'est la seule différence voulue.
- **Invariants et interdictions : harmonisés (2026-11-08).** Le texte de B se termine par les sections « invariants » et « interdictions » de A, octet pour octet (lues dans le prompt de A, pas recopiées) : 45W, REMAX, 20000mAh, texte de l'anneau, affichage 100 %, ports, prise, câbles, « no plants » compris.
- **Langue : harmonisée (2026-11-08).** En mode produit visible, le modèle de texte rédige lui-même en anglais ce qui part au générateur (atmosphère, matières, lumière, éléments de décor, éléments secondaires, et la phrase d'idée = `rationale`). Aucune traduction ni réécriture par le code : un texte nettement non anglais est refusé et le circuit de réparation redemande au modèle. Seule la `reason` de chaque élément reste dans la langue du concept (le contrôle compare des mots du concept).
- **Espace du titre : choix de Nordla, assumé comme écart.** En A, la zone calme est fixée à la main (les 14 % du bas). En B, c'est `stage.text_placement`, décidé par Nordla avec sa composition. Ce choix fait partie de ce que la comparaison évalue : lors du jugement, ne pas pénaliser B parce que la zone calme n'est pas la même, mais noter si la composition de B laisse effectivement un espace crédible pour un titre.
- Reste non identique et inévitable : B porte le choix du support, de la caméra et de la lumière de Nordla ; A porte ceux écrits à la main (piédestal, soleil bas, faisceaux). C'est la direction elle-même.

## Ordre d'exécution (chaque étape payante exige son identifiant de plan autorisé)
1. Texte B (≈ 0,015 €) : `node scripts/creative-autonomy-trial.mjs --execute --scene --prepare --product-visible --frame-meta <frame_t1.json> --out <dossier> --product remax-fc02 --photo <0-photo-source.png>` (NORDLA_TRIAL_AUTHORIZATION = id du plan texte B). Écrit `prepared.json` et `b_request.json`. **Aucune image n'est envoyée.** Le propriétaire lit les décisions et le prompt avant toute image.
2. Image A (0,0715 €) : `node scripts/creative-autonomy-t1-run.mjs --execute --frame … --meta … --cutout … --exam … --authorized-plan <id A> --authorization <json actif> --out <dossier A>`.
3. Image B (0,0715 €) : même commande avec `--arm B --prepared <prepared.json> --request <b_request.json> --authorized-plan <id B>`. L'identifiant B n'existe qu'après l'étape 1 (il dépend du prompt) : le calculer avec `--simulate` et un faux identifiant (le refus affiche l'identifiant recalculé), puis le faire autoriser.
4. Lecture à l'aveugle : `python scripts/creative-autonomy/mask_order.py <dossier A> <dossier B> <dossier lecture>` ; juger la série `brut_*` (force du décor), la série `restaure_*` (fidélité du produit, intégration) ; ouvrir `CLE-ordre-masque.json` seulement après les trois jugements écrits.
