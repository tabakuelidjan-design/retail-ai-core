# Nordla Créateur — mode réel local (LIVE_LOCAL) V1

Décision du propriétaire du 2026-11-05 : NDR-D02 est levée **uniquement** pour ce mode (HABB, administrateur, cet ordinateur). Cette décision autorise le développement et les tests simulés ; **aucun appel payant réel n'a été fait** pour le construire. Le premier essai réel exige votre autorisation explicite.

## Utiliser
1. Une seule fois : `npm run creator:live -- --accept-policy` — vous lisez et acceptez la politique permanente (droits des photos HABB, aucune personne, conservation 30 jours chez le fournisseur, plafond 0,60 € par tentative, 5 € par mois). Elle est enregistrée dans `~/nordla-private/creator-live/policy-accepted.json`. Ensuite aucune question de droits n'est reposée.
2. À chaque fois : `npm run creator:live`, puis ouvrez le lien affiché dans le terminal (clé à usage de session ; ne le partagez pas).
3. Pour voir tout l'écran **sans aucune dépense et sans aucun fournisseur réel** : `npm run creator:live-sim`.
4. Contrôle gratuit du catalogue Shopify : `npm run creator:live-check`.

## Parcours
Choisir un produit du catalogue **ou** importer une photo (nom, prix, caractéristiques que vous saisissez) → *Préparer la création* (aucune dépense) → **autoriser la phase concept** (texte seul, plafond affiché 0,075 €) → lire le concept et le titre proposés → **autoriser la phase image** (plafond affiché = ce qu'il reste des 0,60 € de la tentative) → contrôler le visuel → accepter → exporter (PNG). Annuler est possible avant chaque phase. Rien n'est publié.

## Garanties
- Accès : 127.0.0.1 uniquement, en-tête Host vérifié, session administrateur (cookie HttpOnly SameSite=Strict), jeton CSRF sur toute modification.
- Les clés Alibaba et Shopify sont lues côté serveur dans des fichiers privés ; elles ne sont ni affichées, ni journalisées, ni envoyées au navigateur. Shopify : requêtes en lecture seule (toute mutation est refusée).
- Aucun fournisseur n'est contacté à l'ouverture, à l'aperçu, ni à la préparation.
- Le plafond de 0,60 € couvre toute la tentative : un seul garde-dépense sert le concept, le contrôle visuel et l'image ; son plafond est celui du concept jusqu'à votre seconde autorisation.
- Registre des dépenses durable (`ledger.json`) : réservation atomique avant tout appel, limite par tentative et par mois, reprise après redémarrage (une réservation restée ouverte est marquée « à réconcilier » et continue de compter).
- Fidélité produit : inchangée (pixels opaques identiques à la photo, preuve vérifiée).
- Interface hébergée : inchangée, toujours en DEMO ; le mode réel n'y est pas atteignable.

## Ce qui reste hors V1 (voir V1-DELIVERY-AND-V2-BACKLOG.md)
Intégration OpenAI, bibliothèque média, révisions avec nouvelle scène payante (une nouvelle scène = une nouvelle création autorisée), mode hébergé réel.

## À vérifier au premier essai réel (avec votre autorisation)
La dépense réelle se contrôle dans la console du fournisseur ; le registre local est un plafond d'application, pas une facture.
