# Nordla Créateur — direction artistique : diagnostic et plan révisé (2026-11-06)

Statut : **PLAN RÉVISÉ (phase B)**. Aucune implémentation, aucun rejeu, aucun appel payant. La phase A (diagnostic) est inchangée, résumée en section 1.
Cas de référence : batterie Remax FC-02 Bleu (deux annonces refusées, run `cr-91a98dda0c0e`).

## 1. Causes prouvées (rappel court, détail dans l'historique git du document)
Preuves : requête image envoyée (`scene_variants.json`), appels du directeur (`brain-calls/`), code.
1. La requête image ne porte aucune idée : les deux éléments narratifs sont écartés par le filtre « sans produit » (`narrative_elements_requested: []`) et la phrase « milieu simple, intérêt dans 32 % du haut » impose la pièce vide.
2. `stage.props` (socle, cylindre, bloc) n'atteint jamais le modèle d'image : STAGE et ses réparations payantes travaillent pour rien.
3. Le petit socle vient de mon bloc dessiné après la scène (désactivé par défaut).
4. FRAME prescrit déjà le décor et ses « leviers » ; la distinction des concepts se mesure en recouvrement de mots ; la sélection préfère la variante la moins structurée.
5. La fiche vérifiée était vide ; la règle HABB « aucun appareil, rien ne touche le produit » interdit de montrer la fonction.
6. Le contrôle de zone mesure un rectangle entier ; aucun contrôle de crédibilité du contact en mode « sans produit ».

## 2. Périmètre du premier lot (ce qui est dans le plan)
**Deux résultats concrets visés :**
- **R1. La requête finale transmet** (a) le détail visuel qui porte l'idée, (b) l'appui prévu, (c) la caméra et la lumière issues de STAGE.
- **R2. Le contrôle de zone protège le produit** : consigne limitée à l'emprise utile (produit + appui), sans avantage au décor le plus vide ; si le produit est déplacé, on vérifie que l'appui et la composition tiennent.

**Réglages décidés avec vous :**
1. **Directions libres.** Aucune catégorie imposée. Pour la Remax : **deux mises en scène distinctes**. Leur différence se juge sur ce qu'on verrait dans l'image : composition (plans, place du produit), lumière (source, direction, contraste), détail porteur de l'idée sans titre. FRAME se limite à : public, bénéfice vérifié, contraintes de la photo. **Le décor se décide après** (ART_DIRECT).
2. **Bénéfice vérifié, saisie facultative.** Source d'abord : faits vérifiés de la fiche Shopify. Si la promesse envisagée n'est pas étayée, Creator pose **une question ciblée** au propriétaire. Un champ manuel sert à compléter la fiche, jamais à la remplacer.
3. **Règle HABB maintenue** (aucun appareil, rien ne touche le produit). Si la meilleure idée exige un appareil secondaire, Creator **décrit précisément son rôle dans l'image** et soumet l'exception à une **décision séparée** (pas dans ce lot). Si la promesse exige une démonstration que la scène ne peut pas montrer : une autre mise en scène, ou un autre bénéfice vérifié.
4. **Autre photo au cas par cas.** Un câble pendant déclenche une vérification de l'appui du boîtier ; si la scène retenue et le packshot ne donnent pas de point d'appui crédible **même après ajustement du placement ou du cadrage**, Creator demande une autre photo et dit **quelle vue ou quel détail de prise de vue** résoudrait le problème.
5. **Validation hors ligne : la Remax d'abord**, la gourde et le coffret ensuite pour vérifier la généralisation.

## 3. Le bénéfice de la Remax : ce que la fiche permet (et ne permet pas) d'affirmer — à confirmer avant tout
- **Fiche Shopify (lue en direct) :** « 20 000 mAh, une sortie jusqu'à 45W et **deux câbles intégrés** … son affichage numérique … **ses trois sorties** facilitent la recharge de plusieurs appareils compatibles ».
- **Votre documentation :** 20 000 mAh, jusqu'à 45 W, 2 câbles intégrés (USB-C, Lightning) + 2 ports (USB-A, USB-C) = **quatre sorties**, 45 W **non** garantis sur quatre appareils simultanément.
- **Écart :** la fiche dit **trois** sorties, votre documentation **quatre**. Je ne peux donc pas étayer « 4 appareils » par la fiche seule.
- **Question ciblée pour vous (une seule réponse suffit) :** (a) trois ou quatre sorties au total ? (b) peut-on charger plusieurs appareils **en même temps**, et lesquels ? (c) voulez-vous la formule « jusqu'à quatre appareils » (le « jusqu'à » évite d'impliquer 45 W sur chacun) ?
- Selon la réponse, la fiche Shopify devrait être corrigée (je ne la modifie pas sans votre autorisation). Tant que ce n'est pas confirmé, la promesse « 4 appareils » **n'est pas** le sujet de l'annonce ; le titre saisi par vous « 4 appareils. Une seule batterie. » reste en attente.
- La scène ne peut pas montrer quatre appareils (règle maintenue). Elle ne montrera donc pas « quatre appareils chargés » ; une idée exigeant cette démonstration sera remplacée par une idée de **capacité / autonomie** ou de **polyvalence suggérée** (par exemple plusieurs lignes de lumière ou plusieurs ouvertures dans l'architecture, sans objet), si et seulement si le bénéfice est confirmé.

## 4. Modifications proposées (minimales) et difficultés que vos choix créent dans le code
| # | Changement | Difficulté réelle dans le code | Ajustement minimal |
|---|---|---|---|
| M1 | FRAME centré public / bénéfice / contraintes de la photo | Le contrat FRAME contient `what_we_show` et `distinctive_levers` qui décrivent aujourd'hui le décor (le directeur reprend ces leviers) | Redéfinir ces deux champs dans la consigne (ce que le client doit **comprendre**, leviers de **communication**) ; aucune modification de schéma |
| M2 | Concept = idée de photographie jugée sur l'image | Le contrat de concept (9 champs texte) n'a rien de visuel ; la distinction se mesure par mots ; les fixtures de tests (`creative-brain-world.js`) supposent 9 champs | Ajouter 4 champs **optionnels** au contrat (`shot`, `environment`, `support`, `light`) + une porte de distinction **visuelle** (composition, lumière, détail porteur) active seulement pour le directeur v2 ; les tests existants ne changent pas |
| M3 | Deux mises en scène distinctes pour la Remax | Aujourd'hui un seul concept est produit (`produce: 'SELECTED'`) et un seul appel image (n=2 sur **la même** requête). Deux idées = deux ART_DIRECT + deux STAGE + deux appels image (n=1 chacun) | Mode `produce: 'TOP_2'`. **Budget :** le pire cas prouvé de 0,5906 € (plan hors ligne) est trop proche de 0,60 €. Je le recalcule avec : STAGE sans accessoires (économie des réparations) et 1 seule réparation pour la seconde idée. **Rien ne passe si le pire cas dépasse 0,60 €** ; sinon la seconde idée reste en texte (ART_DIRECT seul) |
| M4 | La requête transmet le détail porteur de l'idée | Le filtre « sans produit » écarte aujourd'hui les phrases qui nomment produit, câble ou appareil — c'est lui qui a supprimé l'histoire | Nouveau champ d'ART_DIRECT, `scene_brief` (≤ 400 car.), **sans produit par construction** : validé par le même filtre **au moment d'ART_DIRECT** (réparation texte peu coûteuse), au lieu d'être amputé en silence au rendu. Le détail porteur doit y figurer |
| M5 | Appui prévu | Le vocabulaire fermé de STAGE (`SHAPE`: BLOCK, CYLINDER, SPHERE, ARCH, PLINTH, PANEL) n'exprime ni marche, ni plan de travail, ni banc ; la géométrie du produit (zone réservée) est calculée avant la scène, à ~84 % de la hauteur | Ajouter à STAGE un champ **fermé** `support_surface` (FLOOR, STEP, LEDGE, BENCH, TABLE, PLINTH) et `support_height` (LOW, MID) ; `scene_plate.py` en déduit la ligne d'appui. L'appui est **décrit au modèle d'image** et fait partie du décor |
| M6 | Caméra et lumière issues de STAGE dans la requête | Aujourd'hui seule la direction de la clé lumineuse et « vu à mi-hauteur » sont envoyées ; `camera.height/framing` et les lumières d'appoint ne le sont pas | Transmettre `camera.height`, `camera.framing`, `key_light`, `accent_lights`, `backdrop`, `floor_finish` (déjà validés) ; retirer la phrase « intérêt dans les 32 % du haut » |
| M7 | Zone limitée à l'emprise utile, sans avantage au décor vide | La consigne de requête impose un milieu vide sur toute la largeur ; le choix des variantes score `-structure_share` | La consigne ne réserve que **produit + appui** ; le contrôle mesure la même emprise ; **plus de score préférant le moins de structure** : toutes les variantes admissibles passent en **revue manuelle** (pas de classement automatique). Un objet isolé dans l'emprise, un doublon du produit restent refusés |
| M8 | Produit déplacé : l'appui et la composition tiennent-ils ? | Le déplacement actuel (`repositionZone`) ne revérifie rien d'autre que la zone | Après déplacement : (1) l'appui (ligne horizontale mesurée) couvre toute la largeur de la base à la nouvelle position, sinon le déplacement est **refusé** ; (2) la zone texte n'empiète pas sur la silhouette (mise en page déjà silhouette-aware) ; (3) le produit ne chevauche pas une arête verticale forte du décor ; (4) déplacement ≤ 25 % (déjà borné). Chaque contrôle est consigné dans le rapport |
| M9 | Autre photo au cas par cas | Aucun moyen aujourd'hui d'exprimer « photo inadaptée à cette scène » avec une cause | Résultat `NEEDS_BETTER_PHOTO` + raison + vue demandée (ex. « vue de face, câble relevé », « boîtier posé sur sa base, câble enroulé »), déclenché quand le câble pend sous la base et qu'aucun appui n'est mesurable après M8 |

## 5. Ce que chaque méthode peut prouver
**Inspection de la requête (gratuite, immédiate, sur les traces enregistrées) — prouve :**
- le texte réellement envoyé contient : détail porteur de l'idée, appui, caméra, lumière ; il ne contient plus « 32 % du haut » ; l'emprise réservée ne couvre que produit + appui ;
- les deux requêtes de la Remax sont différentes sur composition, lumière, détail porteur (comparaison structurée champ à champ) ;
- aucune consigne contradictoire (appui demandé vs zone « vide »).
**Rejeu sur les anciens décors (gratuit, réseau bloqué, sur `cr-91a98dda0c0e` et les pièces des essais antérieurs) — prouve :**
- le contrôle de zone accepte une structure architecturale qui borde l'emprise et refuse un objet isolé ou un doublon (cas réels : pilier de la salle 2, plante de l'ancienne salle 1) ;
- le choix des variantes n'avantage plus le décor vide ;
- M8 refuse un déplacement qui laisse la base sans appui ; M9 se déclenche sur la photo Remax (câble pendant, aucun appui mesurable dans ces pièces vides) ;
- le détourage et la fidélité sont identiques (écart 0).
**Exigera un nouveau rendu (payant, sur autorisation) — non prouvable avant :**
- que le modèle dessine l'appui à l'emplacement demandé ;
- le réalisme du contact, de l'ombre et de la perspective avec la photo 3/4 ;
- la qualité artistique, le « waouh », la différence perçue entre les deux idées.
**Revue manuelle d'abord** pour la qualité artistique des variantes admissibles : vous (ou moi, rapport écrit) validez ; aucun classement automatique.

## 6. Critères d'acceptation du premier lot
- **A1** La requête finale (capturée, relue) contient : détail porteur, appui (surface + hauteur), caméra, lumière, backdrop/sol ; elle ne contient ni « intérêt en haut », ni consigne de pièce vide au-delà de l'emprise.
- **A2** Deux requêtes Remax distinctes, avec un tableau de différences (composition / lumière / détail) lisible sans titre.
- **A3** Zone : tests hors ligne — structure architecturale en bord d'emprise **acceptée** ; objet isolé, doublon, main, prop dans l'emprise **refusés** ; plus aucun score favorisant le vide.
- **A4** Déplacement : quatre contrôles M8 testés, cas refusés documentés.
- **A5** Photo : cas `NEEDS_BETTER_PHOTO` testé sur la Remax avec la vue demandée nommée.
- **A6** Budget : plan hors ligne chiffré, **pire cas ≤ 0,60 €** pour la tentative à deux idées ; sinon repli documenté. Plafond mensuel inchangé (5 €).
- **A7** Fidélité : pixels opaques identiques (écart 0) sur tous les rejeux ; aucun test existant cassé ; suites ciblées vertes.
- **A8** Bénéfice : aucune promesse non étayée dans les concepts ni dans les titres ; question ciblée posée lorsqu'elle manque.

## 7. Ce que je différerais
- Toute décision d'**exception pour un appareil secondaire** (décision séparée, rôle décrit).
- Recherche automatique de caractéristiques fiables (V2).
- Généralisation gourde / coffret : après la Remax.
- Rendu réel de la Phase C (nouvelle autorisation, plafond 0,60 €).
- Bibliothèque de décors, réglages de modèle, fournisseur, Shopify (aucun changement).
- Correction de la fiche Shopify (« trois »/« quatre » sorties) : sur votre autorisation uniquement.

## 8. Ordre de mise en œuvre (après validation, rien avant)
1. M1, M4, M6 (consigne et requête, sans toucher aux contrôles) + inspection de la requête sur la Remax.
2. M7 puis M8 (zone et déplacement) + rejeu sur les anciens décors.
3. M2, M5, M9 (contrat, appui, autre photo) + tests hors ligne.
4. M3 (deux idées) seulement si A6 est prouvé.
5. Revue manuelle des requêtes, puis seulement alors demande d'autorisation pour **un** rendu réel.
