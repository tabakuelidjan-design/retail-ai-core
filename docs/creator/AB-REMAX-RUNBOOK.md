# A/B Remax : procédure (préparée hors ligne le 2026-11-08, rien envoyé)

Question : à frame, détourage, modèle, paramètres, négatif et restauration identiques, la direction photographique **écrite à la main** (A) et celle **produite par Nordla** (B) donnent-elles un décor fort, un produit fidèle et bien intégré ?
Cette comparaison est un instrument de départage sur UN produit. Un résultat ne prouve pas la capacité générale du parcours normal.

## Ce qui est identique dans les deux bras
Trame `remax/t1/frame_t1.png` (produit à 38 % de la hauteur, base à 62 %), détourage `370aaab8…`, `qwen-image-3.0-pro` Francfort GLOBAL, n = 2, 1080*1350, seed 424242, `prompt_extend` off, négatif `B0_NEGATIVE`, plafond 0,10 €, restauration `restore_pair.py` (recherche de pose, pixels authentiques), sorties brutes et restaurées conservées.

## Ce qui diffère (à garder en tête au jugement)
- La direction (idée, lumière, profondeur, matières, palette) : écrite à la main (A) / produite par Nordla puis relue (B).
- Écarts qui accompagnent la direction et ne sont PAS la direction : (1) la liste des invariants est explicite en A (45W, REMAX, 20000mAh, anneau, ports, câbles) et générique en B (« chaque marque, port, prise et câble ») ; (2) la zone calme du titre est fixée en bas (A) ou choisie par Nordla (B) ; (3) le modèle de texte écrit en français : les décisions reprises mot pour mot (idée, lumière, matières) sont en français dans le prompt B, tout A est en anglais.

## Ordre d'exécution (chaque étape payante exige son identifiant de plan autorisé)
1. Texte B (≈ 0,015 €) : `node scripts/creative-autonomy-trial.mjs --execute --scene --prepare --product-visible --frame-meta <frame_t1.json> --out <dossier> --product remax-fc02 --photo <0-photo-source.png>` (NORDLA_TRIAL_AUTHORIZATION = id du plan texte B). Écrit `prepared.json` et `b_request.json`. **Aucune image n'est envoyée.** Le propriétaire lit les décisions et le prompt avant toute image.
2. Image A (0,0715 €) : `node scripts/creative-autonomy-t1-run.mjs --execute --frame … --meta … --cutout … --exam … --authorized-plan <id A> --authorization <json actif> --out <dossier A>`.
3. Image B (0,0715 €) : même commande avec `--arm B --prepared <prepared.json> --request <b_request.json> --authorized-plan <id B>`. L'identifiant B n'existe qu'après l'étape 1 (il dépend du prompt) : le calculer avec `--simulate` et un faux identifiant (le refus affiche l'identifiant recalculé), puis le faire autoriser.
4. Lecture à l'aveugle : `python scripts/creative-autonomy/mask_order.py <dossier A> <dossier B> <dossier lecture>` ; juger la série `brut_*` (force du décor), la série `restaure_*` (fidélité du produit, intégration) ; ouvrir `CLE-ordre-masque.json` seulement après les trois jugements écrits.
