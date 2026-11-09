# Creator V1 — la route « annonce » (AD_V1) : parcours choisi, ce qui est réutilisé, limites

Statut au 2026-11-09 : **préparée hors ligne et vérifiée sur doubles de test ; aucun appel payant ; qualité créative NON démontrée.** Mode explicite et réversible : elle n'est utilisée que si Creator est lancé avec `--route ad`. Le parcours par défaut est inchangé.

## Le parcours (un seul)
Produit + campagne (public, occasion, objectif, offre) → **comprendre** (interprétations, rapprochements) → **quatre propositions** → **comparaison à l'aveugle et choix par Nordla** → **composition qui développe la proposition retenue mot pour mot** (placement mesuré, décor, lumière, palette, zone calme, accroche) → **cadre + requête construite depuis la composition, avec preuve de transmission** (affichée AVANT l'autorisation de l'image) → génération (un appel, 2 variantes) → restauration des pixels authentiques du produit + contrôles existants → **titre ajouté par le compositeur** dans la zone décidée → aperçu téléphone 390 px → pièces de revue (appui, recadrages) → accepter / rejeter / retravailler → export.

Les idées, le choix, la composition et l'accroche viennent du modèle de texte de Nordla. Le code n'écrit ni scène, ni thème, ni profondeur, ni ambiance par défaut.

## Ce qui est réutilisé (inchangé)
`run.js` (trace, réparations, finish, revue C4, propositions), `scene-engine.js` (plaque, appel d'édition, restauration, contrôles de variantes), `compose_stage.py` (titre), `review-pack.js`, le garde-dépense, le registre durable, la politique permanente, les deux autorisations (texte ≤ 0,20 €, image ≤ plafond de tentative 0,60 €), l'application Creator (revue, acceptation, export, historique, révision locale).

## Ce qui est nouveau (commits 9ddcf760, 2bbfeb17, 512a5e63)
`ad-route.js` (décisions et adaptateurs), `concept-route.js`, `ad-composition.js` (option `concept` et `revision`), `composition-request.js` (la requête), `ad-products.js` + `config/creator/ad-products/` (les trois produits à fiche validée), `scene-engine.js` (`prepare`, `composition`, `seed`), `run.js` (branche explicite `input.route === 'AD_V1'`), `live-world.js` / `app.js` / `creator.js` (champs de campagne, aperçu de la requête avant paiement, aperçu téléphone, revue, révision de scène), scripts `--route ad`.

## Différences avec les essais, à savoir
- Les appels texte de Creator ne reçoivent **pas la photo** (le régime de consentement du Creator livré ne couvre pas l'envoi de la photo pour la création d'idées) : le produit leur est décrit par ses faits vérifiés, ses mesures et ce que montre la photo (non confirmé). Les instructions le disent (« You are NOT shown a photograph »). Les essais précédents envoyaient la photo : l'effet de cette différence est inconnu.
- Aucune image de référence n'est envoyée au générateur ; aucune bibliothèque. C'est une hypothèse laissée de côté, pas un oubli.
- La comparaison est faite par le même modèle, en texte : elle est une indication, jamais une preuve de qualité.

## Limites connues
- Produits à fiche validée seulement : Remax FC-02, gourde TYESO, Mini noire. Un autre produit, ou une photo importée, est refusé avec un message explicite.
- Le modèle de texte par défaut est `qwen3-vl-plus` (portée EU annoncée). La portée réelle des deux espaces de travail reste à confirmer dans la console du fournisseur.
- La fidélité mesurée porte sur les pixels opaques du produit source après la transformation prévue ; elle ne garantit pas à elle seule les contours, l'intégration ni l'ensemble de l'image.
- Les tests passent sur des doubles : ils prouvent le chemin (le choix atteint la composition, la composition atteint la requête, la requête est prouvée, le titre est composé), pas l'art.

## Retour arrière
Lancer sans `--route ad` (rien à défaire). Pour retirer le code : `git revert 512a5e63 2bbfeb17 9ddcf760`.
