# Nordla Créateur V1 — rapport de reprise (2026-11-05)

## Où reprendre
- Worktree : `C:\Users\etaba\Desktop\nordla-creator-live` — branche **`feature/creator-live-local-v1`** (créée depuis `integration/nordla-delivery-candidate-20261103`). Dernier commit : `git log -1` dans ce dossier (le message commence par « feat(creator): … photo preflight »).
- Rien n'est fusionné, rien n'est poussé, rien n'est déployé. Aucun appel payant n'a jamais été fait par ce travail.
- Branche source des corrections Creator (découpe, moteur de mise en page, règle anti-promesse) : `fix/creator-forbidden-word-repair-20261102` dans `retail-ai-core-creator-benchmark-wt` ; ses 15 commits sont repris par cherry-pick dans la branche ci-dessus.

## Terminé
- Mode **LIVE_LOCAL** (NDR-D02 levée pour ce mode uniquement) : accès 127.0.0.1 + session administrateur + CSRF, clés côté serveur, Shopify en lecture seule, registre de dépenses durable (fichier), politique permanente acceptée une fois, plafond 0,60 € pour toute la tentative, autorisation affichée avant chaque phase payante (concept puis image), annulation avant chaque phase, aucune dépense à l'ouverture / aperçu / préparation.
- Téléversement simple d'une photo produit (nom, prix, 3 caractéristiques saisis par l'administrateur).
- **Contrôle gratuit de la photo à la création** : photo vérifiée trouvée, validée, détourée en local ; sinon la création est refusée tout de suite, aucune phase payante proposée.
- Caractéristiques de l'annonce prises de la fiche Shopify (chiffres + unités uniquement).
- Moteur de mise en page publicitaire (Playfair Display / Montserrat, placement hors silhouette), règle « aucune promesse de résistance » dans les titres, découpe généralisée aux produits clairs.
- Libellés : en simulation l'écran affiche « SIMULATION » (bannière, pastille, légende) ; « Image générée avec le fournisseur réel » seulement hors simulation.

## Parcours vérifié sur un VRAI produit HABB (fournisseurs simulés, aucune dépense)
Produit : **Câble Remax CB23 – USB-A vers USB-C 66W / USB-C vers USB-C 65W**, variante « Blanc / USB - C », **8,90 €** (catalogue Shopify réel, photo 800×800 vérifiée, découpe locale réussie). Catalogue → produit → préparation (0 €) → autorisation concept (0,075 €) → concept → autorisation image (0,581 €) → résultat → acceptation → export PNG identique à la prévisualisation, non publié, dépense simulée 0,0938 € sous 0,60 €. Nom, variante et prix de l'annonce = ceux de Shopify ; aucune caractéristique n'est affichée pour ce produit (sa fiche n'en contient pas sous forme « chiffre + unité »). Le titre « Le noir, sans détour » est un texte générique du simulateur, pas du produit.

## Tests réellement passés (derniers lancements)
- `test/creator-live-local.test.js` (10), `creator-live-support.test.js` (10), `creative-cutout-generality.test.js` (2), `creative-environment-horizon.test.js` (4), `creator-live-journey.test.js` (1, parcours complet sur les vrais moteurs, fournisseurs simulés) : **27/27**.
- Suites élargies lancées plus tôt dans la journée (383 tests : 379 réussis, 3 sautés, 1 échec périmé corrigé depuis). Non relancées en entier après les derniers changements de découpe.

## Mesure sur les photos du catalogue HABB (gratuit)
Sur 10 produits dont la photo est vérifiée : **3 détourables** (Câble Remax CB23 blanc, Câble multi-connecteurs 3-en-1, Câble USB-C vers Lightning 2 m), **7 refusées** (`NEEDS_CLEAN_ASSET` : fond non uni), dont la batterie magnétique 5 000 mAh et plusieurs boîtes cadeaux. Sur 80 variantes testées pour la photo vérifiée : 70 en ont une, 10 non (dont la Batterie Mini Noire). Conséquence : pour la plupart des produits il faudra **importer une photo sur fond blanc uni ou transparent**.

## Blocages restants
1. **Premier essai réel non fait** : exige votre autorisation explicite et l'acceptation de la politique (`--accept-policy`).
2. Beaucoup de photos de catalogue ne sont pas détourables (voir ci-dessus) ; le détourage de la face métallique Lightning reste partiel ; la photo d'un produit imprimé (boîte Remax) garde des contours sombres à vérifier de près (non critique).
3. Les caractéristiques n'apparaissent que si la fiche contient « chiffre + unité ».
4. Chemins en dur du lanceur : clés Alibaba `~/nordla-private/alibaba.env`, Shopify `C:/Users/etaba/Desktop/retail-ai-core/.env` (surchargeables : `--env-alibaba`, `--env-shopify`).
5. Plafond mensuel par défaut 5 € (choisi par moi, à confirmer : `--monthly-max`).
6. Fusion de la branche dans le candidat de livraison : décision du propriétaire.

## Relancer
Depuis `C:\Users\etaba\Desktop\nordla-creator-live` :
- Voir l'écran sans aucune dépense, sur le vrai catalogue HABB : `node scripts/creator-live-sim.mjs --habb` (ouvrir le lien affiché ; variante fictive sans catalogue réel : `npm run creator:live-sim`).
- Contrôle gratuit du catalogue : `npm run creator:live-check`.
- Mode réel (jamais lancé) : une fois `npm run creator:live -- --accept-policy`, puis `npm run creator:live` et ouvrir le lien affiché.

## Prochaine action pour le premier essai réel
1. Choisir un produit dont la photo passe le contrôle (ex. Câble USB-C vers Lightning 2 m, 6,99 €) **ou** importer une photo HABB sur fond blanc uni.
2. Exécuter `npm run creator:live -- --accept-policy` (une fois), vérifier plafond mensuel.
3. Me donner l'autorisation explicite du premier essai réel (plafond 0,60 €, produit choisi). Dans l'écran : autoriser le concept (≤ 0,075 €), lire le concept, autoriser l'image, contrôler, accepter, exporter. Contrôler la dépense réelle dans la console Alibaba.
