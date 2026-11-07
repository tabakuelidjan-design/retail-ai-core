# Nordla Créateur — direction artistique : plan unique à quatre changements (2026-11-06)

Statut : **PLAN FUSIONNÉ (phase B). C1 est CLÔTURÉ hors ligne (validé le 2026-11-06, commit `ed506add`). C2 est commité (`6cd1ef35`, `894990c6`). C3 est commité (`b4aeac95`, `1a9c35ad`). C4 est commité (travail de revue hors ligne, validé). Le choix entre D1 et D3 reste ouvert. Aucune génération d'image, aucun rejeu, aucun appel payant. Plafond 0,60 € inchangé.**

## 0. Ce que ce document remplace
Les neuf modifications M1-M9 du plan `56a897f2` sont regroupées en **quatre changements**. Deux sont **différées** et une est **remplacée**.

| Changement | Reprend | État |
|---|---|---|
| **C1 Transmission de STAGE** | M4, M6, une partie de M5, un M1 minimal | **Fait hors ligne** (section 4). Le contrat ART_DIRECT suffit pour le détail ; l'appui ajoute un champ ; l'écran produit est appliqué **avant** le rendu. |
| **C2 Ancrage du produit** | M5 (appui), M9 | Au plan. Le contact se prend sur le **corps**, pas sur le câble ; statut « à vérifier par le propriétaire ». |
| **C3 Zone et déplacement** | M7, M8 | Au plan. Emprise = masque + appui ; plus de bonus au vide ; déplacement borné par la composition de STAGE. |
| **C4 Revue artistique manuelle** | validation visuelle | Au plan. Pièces de revue et étape à reprendre pour chaque défaut. |

**Différé :** M2 (quatre champs de photographie dans le contrat de concept, porte de distinction visuelle) et M3 (`TOP_2` : deux rendus réels). **Remplacé :** « deux idées rendues » devient « deux directions comparées **sur texte**, une seule rendue après validation séparée » (sections 4 et 5).

## 0 bis. Exigence de liberté créative
Le directeur artistique choisit **la lumière, la palette, les matières et le décor** à partir de quatre sources : le produit, le bénéfice vérifié, la marque et le packshot. Une image peut être lumineuse, colorée, graphique, douce ou contrastée ; **aucune ambiance n'est un défaut du système**. La référence au parfum fixe un niveau de maîtrise (lumière cohérente, contact crédible, intégration), jamais un style. Conséquences pour le plan :
- deux directions comparées doivent différer par **l'idée visuelle et la composition** ; un changement de palette ou d'intensité à composition identique **ne les distingue pas** (D1 et D3 diffèrent par l'idée, la place du produit, l'appui, le détail porteur ET la palette) ;
- aucune formulation par défaut ne doit pousser vers le sombre ou le vide **indépendamment du brief** : audit en section 1 bis ;
- la direction retenue garde son détail visuel et son intention lumineuse **jusque dans la requête finale** : vérifié hors ligne pour D1 et D3 (section 4).

## 1. Faits établis (traces et code relus ; numéros de ligne vérifiés le 2026-11-06)
1. **Le détail porteur disparaît.** `scene_variants.json` : `narrative_elements_requested: []`. Les deux éléments (« câble déroulé en diagonale », « ombre portée nette ») tombent dans l'écran produit (`scene-engine.js`, ancienne `PRODUCT_FREE_RE` `:70`) et étaient enregistrés sous `people_or_hands_withheld` alors que la raison est un mot produit : **la trace était trompeuse**.
2. **Cause racine : deux listes de mots, une seule appliquée trop tard.** L'ART_DIRECT refuse `SUBSTITUTE_LEXICON` (`creative-brain/substitutes.js` : product, phone, device, screen, case, boîtier…) mais **accepte** « câble », « batterie », « USB » ; le constructeur de requête retire ces mots en silence. Le directeur n'a donc jamais su que son idée serait coupée.
3. **Le décor vide est imposé par la requête** (voir 1 bis, B1) ; les deux chambres archivées sont vides avec une fente de fenêtre.
4. **La plupart des décisions de STAGE n'atteignaient pas le générateur** : seuls la hauteur de caméra, le côté et la température de la clé, le fond et le sol partaient. Jamais envoyés : `accent_lights`, `key_light.kind/intensity/purpose`, `camera.framing`, `props`, `rationale`.
5. **Le classement favorise le vide, mais seulement dans les rejeux.** `score = -structure_share` (`scene-engine.js`). Run payant : deux variantes refusées (0,111 et 0,146 contre 0,025). Rejeux gratuits (`cr-8f2d2ab5f8c5`, `cr-f7d2922f5d04`) : v1 passe après +40 px à 0,0246 (marge 0,0004), v2 après +120 px à 0 ; v2 gagne.
6. **Le produit se déplace sans nouvelle vérification** (`environment-suitability.js:106-114` : 7 pas de 40 px, 26 % de la largeur). Six contrôles de réalisme sont sautés sans produit (`scene_check.py:138-219`).
7. **Le point d'appui est faux pour un produit pâle.** `ground_contact` n'est établi que sur des pixels sombres (`examine_product.py:224`) ; `null` pour la Remax ; le placement retombe sur le bas de la boîte, soit la **pointe du câble** (`scene_plate.py:23-27`). **Mesuré sur le masque archivé** (1234×1275) : bas du boîtier ligne 1059, bas de la boîte ligne 1268, soit 209 px (16,5 %) et environ **110 px de flottement** sur la plaque.
8. **Le packshot est éclairé par la gauche** : `photo_lr = +0,105` (`scene_check.py:207-213`, positif = gauche plus claire). Ce contrôle n'était pas appliqué sans produit.
9. **Rendu archivé** (`cr-f7d2922f5d04/.../proposition_r0.png`) : boîtier flottant sur un bloc gris, vue 3/4 par-dessus contre horizon à hauteur d'œil, lumière de fenêtre différente de celle du produit, chambranle de teinte sable malgré le terme négatif.

## 1 bis. Audit « sombre / vide » : formulations par défaut de FRAME, ART_DIRECT et du prompt de décor
**Question :** une formulation pousse-t-elle les propositions vers une ambiance sombre ou un studio vide indépendamment du brief ? Réponse : **oui, trois biais confirmés dans le code, un dans la marque, un dans FRAME, une hypothèse.** Aucun mot « dark », « sombre » ou « studio » n'est écrit dans les instructions FRAME et ART_DIRECT elles-mêmes.

| # | Biais | Fichier | Statut | Plus petit ajustement |
|---|---|---|---|---|
| B1 | La requête réserve **toute la zone** du produit avec « keep that whole area calm, open and uncluttered », « no window, lamp or bright source is placed there », et (avant C1) « keep the middle plain, all the interest in the upper X % and the outer sides » | `scene-engine.js` (phrase supprimée par **C1**) ; `scene-engine.js:81` et `qwen-image-edit.js:54` (**restent, C3**) | **Confirmé, indépendant du brief.** Cause directe des chambres vides | C1 : phrase supprimée. C3 : consigne limitée à l'emprise produit + appui |
| B2 | Repli silencieux `?? 'a dark tone'` pour toute teinte sans mots | `scene-engine.js:98` | **Confirmé** | **Fait (C1)** : la teinte est nommée par son propre nom |
| B3 | Le vocabulaire de décor de STAGE est un **studio** : `BACKDROP` = SEAMLESS_SWEEP, INFINITE_DARK, WALL_AND_FLOOR ; le seul « infini » est sombre ; la formule « Setting: fond en teinte, sol de finition » s'applique à toute direction | `stage-contract.js:19-21` ; `scene-engine.js:98` | **Confirmé** ; n'empêche pas une scène claire ou colorée (TONE a WHITE, COOL_GREY, BRAND_NAVY, BRAND_TERRACOTTA, D3 le prouve) mais interdit extérieur, intérieur, aplat graphique | Décision à part : une valeur `INFINITE_LIGHT` en miroir d'`INFINITE_DARK` (une valeur, quelques caractères). **Non fait** |
| B4 | Les stratégies d'espace négatif sont toutes « calme » (SURROUNDING_REST, DIRECTIONAL_LEAD, GROUP_SEPARATION, ASYMMETRIC_RESERVE) et l'instruction ART_DIRECT dit « it must leave a calm area for the product » | `art-direction.js:23, 98` ; `scene-engine.js:55` | **Confirmé** (modéré) | Reformuler « keep the area of the product free » ; une valeur `FULL_FIELD` plus tard. **Non fait** |
| B5 | FRAME décrit le décor et l'humeur alors que son instruction le lui interdit : `what_we_show` de la Remax = « posée sur un sol texturé et sobre, décor minimaliste… lumière douce mais affirmée » ; `felt` = « calme confiant » | `problem-frame.js:23, 109-110` | **Confirmé** sur la trace archivée | M1 minimal, sans changer le schéma : définir `what_we_show` comme *ce que le client doit comprendre du produit*, sans lieu, lumière ni humeur. **Non fait** (hors C1) |
| B6 | La marque HABB dit « retenue, lumière, matière et justesse **plutôt que brillance** », et le principe `PRE-RESTRAINT` dit « toujours pour une marque premium » | `config/merchants/habb/creative-brand.json` `creative_requirements[3]` ; `creative-brain/knowledge.js:89-91` | **Confirmé** ; « brillance » est ambigu (éclat factice ou luminosité) | Fichier du propriétaire, non modifié : proposer « plutôt que faux éclat (dorures, paillettes) ou superlatifs » |
| B7 | Référence plate gris moyen (118) décrite au modèle comme « empty neutral frame » | `scene_plate.py:20` ; `qwen-image-edit.js:52` | **Hypothèse, non prouvée** : les trois décors archivés (deux produits, deux concepts) sont gris/sombres, mais la marque (B6) est un facteur concurrent | Ne rien changer sans mesure ; la teinte de la plaque pourrait suivre `backdrop_tone`. À tester sur le seul rendu réel, pas avant |

**Vérifié, non biaisé :** l'instruction STAGE dit qu'« un simple packshot sur fond est un échec sauf si le concept parle du vide » ; le choix `CHARCOAL` du run archivé est celui du modèle (le risque « le bleu se perd sur un fond proche » figure dans les `generic_risks` de FRAME).

## 2. Règles HABB maintenues (aucune exception demandée)
`config/merchants/habb/creative-brand.json` : `creative_requirements[5]` (le décor se construit sans produit ; rien ne touche, n'entoure ni ne s'accroche aux câbles ; aucun appareil, écran, main, personne, texte) ; `forbidden_decor` (beige, crème, sable, écru, taupe, ivoire, cœur, feuillage, doré, marbre, velours, bokeh…) ; `facts_rule` (seuls les faits vérifiés de la fiche). Le plan **ne retire aucune de ces règles**. Pour la Remax, le câble pendant fait partie des pixels du produit : il reste visible, il n'est jamais ajouté au décor.

## 3. Bénéfice retenu pour préparer la scène
Fait archivé (`faits.json` du run) : **« Deux câbles intégrés »**, avec 20 000 mAh et 45 W. Bénéfice déduit sans surpromesse : *rien d'autre à emporter pour recharger*.
**Ce que le visuel permet effectivement de voir :** sur le packshot, deux extrémités de câble sont visibles (une boucle en haut à gauche, un câble pendant avec sa prise USB-C) et les inscriptions « 45W » et « 20000mAh » sont imprimées sur le boîtier. **Il ne permet pas de voir :** le type de la seconde prise, la longueur des câbles, le fait de charger quoi que ce soit, ni le nombre d'appareils chargeables. Le décor ne montre jamais de câble (règle HABB) : le câble visible est celui du packshot.
**« 4 appareils » reste en attente.** Le plan `56a897f2` signale un écart (fiche : trois sorties ; documentation du propriétaire : quatre, 45 W non garantis simultanément). Le nombre de sorties utilisables et la charge simultanée sont à confirmer séparément ; le titre « 4 appareils. Une seule batterie. » n'est pas utilisé. La fiche Shopify n'est pas modifiée sans autorisation.

---

## 4. Les quatre changements et leurs critères d'acceptation

### C1 — Transmission de STAGE jusqu'au prompt final (FAIT hors ligne)

**Le contrat existant suffit-il ? Non pour l'appui, oui pour le reste.**

| Besoin | Contrat existant | Verdict |
|---|---|---|
| Détail visuel porteur | `ART_DIRECT.narrative_elements[]` : `element` ≤ 140 car., `reason`, `zone`, 6 éléments (`art-direction.js:29-40`) | **Suffisant.** Pas de `scene_brief`. Le défaut est l'écran appliqué trop tard (fait 2). |
| Surface d'appui | `STAGE.props` : `PLINTH` + `BENEATH` est le seul appui (`stage-contract.js` `PLINTH_IS_BENEATH`), jamais lu par la requête, bloc refusé par le propriétaire | **Insuffisant** → champ `support_surface` (FLOOR, LEDGE, STEP, BENCH, TABLE), optionnel. **Pas de hauteur d'appui** : la ligne de contact est fixée par la plaque (`scene_plate.py` `BASE_Y` 0,84) ; une hauteur choisie par le modèle contredirait la zone réservée. |
| Cadrage | `camera.height`, `framing`, `product_position` | Suffisant ; **maintenant transmis** (hauteur + cadrage). |
| Intention lumineuse | `key_light` (type, côté, intensité, température), `accent_lights`, `art.lighting_intent` | Suffisant ; **maintenant transmis** en entier, y compris l'appoint. |

**Raison réelle du retrait du détail.** Le détail « câble déroulé en diagonale vers le vide » nomme un câble : inadmissible pour deux raisons (règle HABB `creative_requirements[5]` ; l'écran existe parce que le 2026-11-05 le modèle d'image a dessiné une batterie tenue par une main quand on lui nommait le produit). L'ART_DIRECT l'a accepté parce que sa liste de mots n'est pas celle du rendu.

**Reformulation retenue, avant génération.** L'écran produit est **une seule source** (`src/creative-autonomy/product-free-screen.js`) appliquée à `atmosphere`, `material_language`, `lighting_intent` et `narrative_elements[].element` **à l'étape ART_DIRECT**, dans le mode « décor sans produit » : un mot produit ou une personne déclenche un refus ciblé sur le champ, puis la réparation par patch déjà prévue avec la consigne *« réécris sans X ; garde l'idée ; dis-la avec une ligne, une bande de lumière, une ombre, une arête, une surface »*. Le constructeur de requête garde le même écran comme filet et enregistre ce qu'il retire **sous sa vraie raison** (`people_or_hands_withheld` pour les personnes, `narrative_withheld_for_product_words` pour les mots produit). Dans les modes où le modèle voit le produit, le comportement est inchangé.

**Deux mises en scène comparées sur texte** (fixtures dans `test/fixtures/creator-c1/remax-directions.js`, aucune image générée). Elles diffèrent par l'idée, la composition et l'appui ; un changement de palette seul n'aurait pas suffi.

| | **D1 — Le rebord** | **D3 — Deux lignes** |
|---|---|---|
| Idée | Tout est déjà en place : un rebord de béton nu, **une seule** bande de lumière basse qui s'arrête sur une arête d'ombre nette | Un **double trait** : deux bandes de lumière parallèles sur un mur terracotta, devant un banc marine |
| Détail retenu **sans titre** | La bande unique de lumière sur le béton nu et son arête d'ombre | Les deux bandes parallèles nettes sur l'aplat terracotta |
| Pourquoi pour la Remax | Le **rebord** donne un bord réel sur lequel le câble pendant peut retomber ; la bande en diagonale fait écho à la diagonale du câble ; le calme dit « rien d'autre à préparer » | Le terracotta est la **couleur complémentaire** du bleu pâle du packshot (il s'en détache) ; **deux** bandes font écho aux **deux** câbles intégrés sans en dessiner aucun |
| Composition | Produit au tiers gauche, texte colonne droite, horizontales dominantes, cadrage moyen, camera haute | Produit **au centre**, texte en haut à droite, diagonales parallèles dominantes, cadrage moyen, camera haute |
| Appui | `LEDGE` | `BENCH` |
| Lumière et mise en valeur | Source douce à gauche, un peu au-dessus, neutre-froide ; la bande basse ne touche que le dessus du rebord ; liseré froid à droite : **intention douce et basse, source principale douce** | Source principale **douce et égale** à gauche sur le dessus du banc (zone du produit, comme le packshot) ; **appoint franc, en bande, intensité haute**, qui trace les deux lignes sur le mur **loin du centre du banc** : **intention franche et contrastée portée par l'appoint, source principale douce** |
| Compatible avec le packshot (éclairé à gauche) | Oui | Oui |
| Risque | Peut se lire comme une pièce vide : la revue C4 (question 1) tranche | Les deux bandes ne doivent pas traverser le dessus du banc, sinon la zone du produit n'est plus en lumière douce et égale ; à vérifier au rendu (C4) |

**D2 « Le seuil »** (porte entrouverte, contre-jour par la droite) **n'est pas une piste à rendre** : c'est la fixture qui prouve la règle de lumière, car sa clé vient de l'arrière contre un packshot éclairé à gauche.

**La sélection de la direction à rendre est une décision séparée du propriétaire.**

**Requêtes finales construites hors ligne** (`buildSceneRequest` puis `buildProductEditPrompt`, mode décor sans produit, plaque archivée de la Remax). Pour D1, les quatre éléments sont repérables :

> a photorealistic commercial photograph, real materials, real optics, **[CADRAGE]** seen from slightly above, medium framing. Atmosphere: Un ordre tranquille du matin, sans mise en scène. Materials: Béton coulé mat, pores fins, gris froid. **[LUMIÈRE]** Light: Lumière basse et douce venue de la gauche, qui dépose une seule bande diagonale sur le rebord et finit sur une arête d'ombre nette; the key light comes from the left, a soft, wide source, medium intensity, neutral in colour; an accent: a rim of light from the right, low intensity. Setting: a wall meeting the floor behind it in charcoal grey, a floor of a matte surface. **[APPUI]** Support: a continuous low ledge; its top surface is a clean horizontal plane that runs under the reserved area and beyond it on both sides, its straight front edge just below the reserved area, and the face under that edge stays plain. Depth: a clear foreground, middle ground and background. In the foreground: L'arête avant du rebord, droite et franche, avec sa face verticale unie en dessous. **[DÉTAIL]** In the middle ground: Une seule bande de lumière basse, en diagonale sur le dessus du rebord, qui s'arrête sur une arête d'ombre nette.

Pour D3, après correction de la cohérence lumineuse (l'intention décrit ce que font les deux sources et STAGE dit la même chose), la requête garde :
> **[LUMIÈRE]** Light: Une lumière douce et égale venue de la gauche sur le dessus du banc. une seconde source franche et haute, à travers une grille, trace deux bandes parallèles nettes sur le mur, loin du centre du banc; the key light comes from the left, a soft, wide source, medium intensity, neutral in colour; an accent: a narrow strip of light from the left, high intensity. Setting: a wall meeting the floor behind it in terracotta, a floor of a matte surface. **[APPUI]** Support: a low bench; its top surface is a clean horizontal plane that runs under the reserved area and beyond it on both sides, its straight front edge just below the reserved area, and the face under that edge stays plain. **[DÉTAIL]** In the background: Deux bandes de lumière parallèles, nettes, en diagonale sur le mur terracotta. **[CADRAGE]** seen from slightly above, medium framing.

**Comparaison des intentions lumineuses dans la demande finale :**

| | D1 — Le rebord | D3 — Deux lignes |
|---|---|---|
| Intention écrite par le directeur | « Lumière basse et douce venue de la gauche… une seule bande diagonale… arête d'ombre nette » | « Une lumière douce et égale venue de la gauche sur le dessus du banc ; une seconde source franche et haute… deux bandes parallèles nettes sur le mur » |
| Source principale décidée par STAGE | douce (`SOFTBOX`), gauche, intensité moyenne | douce (`SOFTBOX`), gauche, intensité moyenne |
| Appoint décidé par STAGE | liseré (`RIM`) à droite, intensité faible | **bande (`STRIP`) à gauche, intensité haute** |
| Ce que dit la demande finale | douce, basse, un seul trait de lumière, arête d'ombre nette | douce sur le banc, **franche et haute sur le mur**, deux traits parallèles |
| Palette dite au modèle | gris charbon, béton froid | terracotta, banc marine |
| Contradiction entre intention et source principale | aucune | **aucune** (corrigée) |

Les deux demandes partagent la même plaque de réserve (celle de la Remax archivée) : la comparaison porte sur le texte, la zone n'est pas recalculée pour la position centrale de D3 (C3).

**Ce que la requête préserve, selon la mise en scène :** l'intention lumineuse (douce et basse pour D1, franche et contrastée pour D3) arrive **telle que le directeur l'a écrite**, complétée par le type de source, l'intensité et l'appoint décidés par STAGE. **Ce qui reste identique pour toutes les directions** (à traiter en C3) : « Reserved area… no window, lamp or bright source is placed there », « keep that whole area calm, open and uncluttered », et la formule « Setting: mur et sol » (B1, B3).

**Fichiers modifiés par C1** (worktree Creator, non commités) : `src/creative-autonomy/` — `product-free-screen.js` (nouveau), `packshot-light.js` (nouveau), `brand-guard.js`, `art-violations.js`, `scene-engine.js`, `stage-contract.js`, `stage-violations.js`, `run.js` ; tests — `test/creator-c1-stage-transmission.test.js` et `test/fixtures/creator-c1/` (nouveaux) et **un seul test existant modifié**, `creative-product-appearance.test.js` (voir section 6).

**Critères d'acceptation C1 : résultat hors ligne**
- **A1.1** Requête finale de D1 : détail, appui, cadrage, lumière présents ; phrase des « 32 % » absente : **OK** (test).
- **A1.2** La réponse ART_DIRECT archivée de la Remax est **refusée** dans le mode décor sans produit (`lighting_intent` d'abord, `narrative_elements[0].element` ensuite, mots « câble », « batterie »), et la réparation unique reçoit tous les champs : **OK** (test). La version en vocabulaire de scène passe : **OK**.
- **A1.3** Deux tampons séparés : **OK**.
- **A1.4** `support_surface` optionnel (sans hauteur) ; un STAGE sans ce champ garde l'ancien comportement : **OK**.
- **A1.5** Règle de lumière : D1 et D3 (gauche) acceptés, D2 (arrière) refusé avec `LIGHT_SIDE_DIFFERS_FROM_PHOTO`, règle muette sans côté mesuré : **OK**. Côté éclairé mesuré sur le masque archivé de la Remax : voir section 6.
- **A1.6** Comparaison D1/D3 champ par champ : **OK** (ci-dessus). Intention lumineuse cohérente jusque dans la demande finale, pour D1 **et** D3 (test) : **OK**.
- **A1.7** Hors du mode sans produit, rien ne change pour l'ART_DIRECT (test) : **OK**.

### C2 — Ancrage du produit (FAIT hors ligne, à valider)

**Changement.** Le contact se prend sur le corps : dernière ligne dont la largeur opaque atteint au moins 60 % du maximum (repli : critère sombre actuel). Le point de contact et la hauteur du placement viennent de ce contact. La boîte englobante ne fixe plus la hauteur. Le câble reste dans le calque, visible, non coupé, non recouvert, et les pixels opaques restent identiques.

**Critère propre à la Remax.** Sur le masque archivé (`examen/produit_rgba.png`) :
- **A2.1** ligne de contact = **1059 ± 3 px**, abscisse dans l'emprise du corps ; `ground_contact` non nul ;
- **A2.2** la hauteur de placement est déduite de ce contact : le bas du boîtier est sur la ligne d'appui, la pointe du câble est environ 110 px plus bas à l'échelle de la plaque, entièrement dans le cadre et jamais recouverte ;
- **A2.3** pixels opaques identiques (écart 0) ; la détection reste inchangée (±3 px) pour les produits sombres déjà traités.

**Statut « à vérifier par le propriétaire »** (`SUPPORT_UNCONFIRMED`, distinct de `SCENE_OK` et de `NEEDS_BETTER_PHOTO`). Il couvre le cas où **la requête décrit correctement un support** : décrit n'est pas vérifié (`verified_in_image: false`, `scene-engine.js:120`, ne passe à vrai que par une mesure). Il est posé si l'un de ces cas se présente :
- (i) aucune rupture horizontale (arête ou changement de plan) mesurée à ± N px de la ligne d'appui prévue sur au moins la largeur de la base ;
- (ii) contact ambigu après la règle du corps ;
- (iii) support demandé introuvable dans l'image ;
- (iv) base sans continuité après un déplacement (C3).

La sortie est un **recadrage** : zone de contact agrandie trois fois et image complète sans titre, avec le libellé « À vérifier par le propriétaire » et les mesures. Il n'y a ni acceptation ni refus automatique, et aucun bloc dessiné pour compenser.
- **A2.4** Quand la requête contient un support correctement décrit mais que l'image n'en montre pas : statut `SUPPORT_UNCONFIRMED` (cas synthétique testable sur les salles archivées, qui n'ont pas de rebord).
- **A2.5** Avec `support_surface: FLOOR` et un câble pendant sous la base : `SUPPORT_UNCONFIRMED`, car la relation en trois dimensions ne se mesure pas.
- **A2.6** `NEEDS_BETTER_PHOTO` est conservé quand aucun appui crédible n'existe même après ajustement du placement ; la vue demandée est nommée (ex. « de face, câble relevé »).
- **A2.7** Le bloc dessiné après coup reste désactivé (test).

**Résultats C2 hors ligne, sur le masque archivé de la Remax** (`test/fixtures/creator-c2/`, 1234×1275, examen archivé sans `ground_contact`) :

| Critère | Résultat mesuré |
|---|---|
| **A2.1** Contact sur le boîtier | La largeur du corps (lignes ≥ 60 % de la plus large) donne un bas de boîtier à la ligne 1059 de la source, soit **0,8345 de la hauteur de la boîte** ; largeur du pied **323 px** sur la plaque. Sur la plaque 1080×1350, le pied du boîtier tombe sur la ligne **1134** : **écart 0** avec la ligne de contact décidée par STAGE (0,84 de 1350), à l'abscisse 313 (le tiers gauche). |
| **A2.2** Placement déduit du contact, câble visible | La boîte est décalée de **110 px** vers le bas : boîte de 582 à **1244**, dans le cadre (1350). La pointe du câble est à 110 px sous le contact. Avant C2, le pied du boîtier tombait à la ligne 1024, soit **110 px au-dessus de la ligne de contact** (le boîtier flottait). Le corps est sur le créneau, la boucle de câble le déborde à gauche. |
| **A2.3** Pixels préservés | Compositeur sur la nouvelle géométrie : **163 048 pixels opaques contrôlés, écart maximal 0, aucun masqué** (câble inclus), `support: null` (aucun bloc ajouté). Un produit sans partie pendante garde exactement le placement par la boîte (test). |
| **A2.4** Décrit n'est pas vérifié | Sur la salle archivée, pour un `LEDGE` demandé : **non confirmé**. L'arête la plus proche est à la ligne 1106, soit 28 px du contact, marche 5,8 niveaux (il en faut 6 ou plus), 81 % de la largeur du pied d'accord, tolérance 12 px. |
| **A2.5** Sol uni + partie pendante | Pour un `FLOOR` : le sol est bien trouvé (ligne mur/sol à la ligne 1075, 59 px au-dessus du contact), mais **non confirmé** : la partie pendante (110 px) flotte ou traverse le sol, relation en trois dimensions non mesurable. |
| **A2.6** `NEEDS_BETTER_PHOTO` | **Non fait.** La plaque refuse un placement dont la partie pendante sortirait du cadre (`PRODUCT_HANGING_PART_OUTSIDE_FRAME`) ; le statut utilisateur « autre photo » et sa vue demandée restent à brancher. |

**Ancrage détecté et contact confirmé sont deux faits distincts** (`src/creative-autonomy/support-contact.js`) : l'ancrage est mesuré sur le **produit** et il est toujours connu (`detected_on: BODY_WIDTH`) ; le contact est mesuré sur le **décor sans produit** et vaut `SUPPORT_CONFIRMED` ou `SUPPORT_UNCONFIRMED` (« À vérifier par le propriétaire »), jamais compensé par un bloc dessiné. Aucune des deux salles archivées ne confirme un contact.

**Recadrage prévu pour la revue « À vérifier »** : agrandissement ×3, en pixels durs, du pied, de la ligne de contact (trait cyan) et de tout ce qui pend dessous (ici 505×330 px, du pied à la pointe du câble), tel que produit sur la salle archivée.

**Ce qui manque pour confirmer le contact de la Remax :**
1. un **appui dessiné par le décor à la ligne de contact** : une arête horizontale à ±12 px de la ligne 1134, de marche ≥ 6 niveaux, sur ≥ 80 % de la largeur du pied (le rebord ou le banc demandés par D1 et D3) ;
2. pour la partie pendante, **que cette arête passe sous la boucle de câble** : la pointe doit retomber devant une face visible, pas flotter au-dessus d'un sol uni ;
3. une **ombre ou une référence de lumière du décor** compatible avec la lumière du packshot (gauche) : non mesurée en C2, à voir en C4 ;
4. la **revue du propriétaire** sur le recadrage tant que ces trois points ne sont pas mesurés.

**Fichiers C2** (non commités) : `scripts/creative-autonomy/body_anchor.py` (nouveau), `scene_plate.py`, `examine_product.py`, `compose_stage.py` ; `src/creative-autonomy/support-contact.js` (nouveau), `scene-engine.js` (la phrase d'appui place l'arête **à la ligne de contact** et la zone réservée au-dessous) ; tests `creator-c2-body-anchor.test.js` (8) et `test/fixtures/creator-c2/` (nouveaux), `creative-local-environment.test.js` (le module local `body_anchor` est déclaré).

### C3 — Zone et déplacement (FAIT hors ligne, à valider)

**Emprise utile.** La zone protégée est : masque du produit (`scene_plate.png.mask.png`, déjà écrit) élargi de la marge actuelle de 8 %, plus la bande d'appui sous la base qui couvre la retombée du câble. Le rectangle plein est abandonné (Remax : 457×662 px ; le masque couvre 56 % de la boîte englobante). La consigne au générateur est limitée à cette emprise ; la phrase « milieu simple » est **déjà supprimée par C1** ; `qwen-image-edit.js:54` et `scene-engine.js:81` (« no window, lamp or bright source ») sont raccourcis à l'emprise. Le test `ENVIRONMENT FIRST end to end` (déjà en échec sur `56a897f2`) est remis d'accord avec la règle de repositionnement.

**Bonus au vide retiré.** `score` ne lit plus `structure_share` (`scene-engine.js:253`). Toutes les variantes admissibles sont proposées **sans classement** (ordre d'index) pour revue manuelle. La limite de 0,025 reste inchangée, avec sa marge consignée.

**Cas de test archivés** (zone calculée sur la plaque et le masque de chaque run) :
- **Architecture admissible :** Remax, `cr-91a98dda0c0e` v1 et v2 (chambranle et seuil de fenêtre au bord gauche, sans objet). Attendu : admissible, sans déplacement ou avec un déplacement plus petit.
- **Objet parasite :** `nordla-trials/batterie/plan18/.../scene_v2` (main et appareil dessiné sur un bloc ; doublon `shape_ncc` 0,33 / `detail_ncc` 0,50) et `plan18 scene_v1` (appareil monté sur un pilier). Attendu : refusés quel que soit l'emplacement du produit.
- **Limite connue :** `plan22 scene_v1` (plante au bord de la zone, lumière chaude) peut passer la mesure de zone, car le feuillage interdit n'est contrôlé que dans le texte, pas dans les pixels. Il reste à la revue manuelle (C4) ; c'est signalé, pas masqué.

**Si le produit est déplacé** (chaque contrôle est consigné dans le rapport) :
- (a) **Appui crédible :** l'appui mesuré (même mesure que C2) couvre toute la largeur de la base à la nouvelle position, sinon le déplacement est refusé.
- (b) **Texte libre :** la silhouette opaque (pas la boîte) est disjointe de la colonne de texte avec une marge fixe.
- (c) **Compatible avec STAGE :** le centre du produit reste à ± 5 % de la largeur du centre de son créneau (LEFT_THIRD : 0,29 de la largeur ; la plaque archivée donne 313 px sur 1080). Cette borne remplace les 26 % actuels.
- (d) **Pas d'arête verticale forte** dans l'emprise.

- **A3.1** Surface de l'emprise de la Remax ≤ **70 %** du rectangle ; valeur mesurée consignée.
- **A3.2** Architecture admissible acceptée ; objets parasites et doublons refusés ; aucune lecture de `structure_share` dans le choix.
- **A3.3** Valeurs de contrôle sur le rejeu archivé : v1 (centre à 353 px, soit 0,327) dans la tolérance de ± 5 % ; v2 (433 px, soit 0,401) **hors tolérance** et signalé « déplacé hors composition » ; sur le rendu archivé, le bord droit de la boîte de v2 (662 px) touche la colonne de texte (environ 667 px, valeur lue sur le rendu, à mesurer).
- **A3.4** Quatre contrôles testés, avec un cas refusé documenté pour chacun.

**Résultats C3 hors ligne** (module `src/creative-autonomy/footprint-zone.js`, branché dans `scene-engine.js` ; non commité, à valider) :

| Critère | Résultat mesuré |
|---|---|
| **A3.1** Emprise ≤ 70 % du rectangle | Remax : corps 323 px de large, de la boîte (ligne 582) à la ligne de contact + 40 px (1174) = 323 × 592 px, soit **63,2 %** du rectangle 457 × 662. |
| **A3.2** Architecture acceptée, objets refusés, plus de score | La structure est découpée en composantes : **architecture** (touche le bord du cadre et couvre au moins 45 % d'un côté, ou ligne mur/sol) ou **objet** (compact, au moins 4 blocs). Test synthétique : un chambranle pleine hauteur dans la boîte, à côté du corps, refuse l'ancien rectangle et est **accepté** par l'emprise. Le classement `-structure_share` et `repositionZone` sont **supprimés** du moteur (test de non-régression) ; la première variante admissible est retenue, les autres restent listées. |
| **Aucun contournement par déplacement** | Si la zone du corps n'est pas calme au créneau de STAGE, tout objet compact dans la zone atteignable (± 5 % de la largeur) refuse la variante **quel que soit le déplacement**. Test : un objet que 40 px de déplacement feraient disparaître est refusé (la même salle serait calme après le déplacement : seul le garde-fou la refuse). Une salle calme au créneau est acceptée comme avant, sans passer par ce garde-fou. |
| **A3.3** Déplacement borné | 5 % de la largeur (54 px), pas de 40 px : essais 0, +40, −40. Remax v1 : déplacé de 40 px, **admissible** (l'ancienne règle : 40 px). Remax v2 : **refusée** (l'ancienne règle la glissait de 120 px, hors composition). |
| **A3.4** Contrôles après déplacement retenu | Quatre contrôles, un cas refusé testé pour chacun : zone du corps calme, **appui** (un appui confirmé au créneau qui ne l'est plus après déplacement est refusé, `MOVE_BREAKS_SUPPORT`), **câble** dans le cadre avec 24 px de marge (`MOVE_BREAKS_CABLE_VISIBILITY`), **titre** : la zone choisie par STAGE reste libre, géométrie du compositeur (`MOVE_BREAKS_TITLE_SPACE`). |

**Rejeu des décors archivés** (`scripts/creative-autonomy/replay-footprint-zone.mjs`, ancienne règle contre nouvelle) :

| Décor | Ancienne règle | Nouvelle règle |
|---|---|---|
| Remax v1 | glissé de 40 px, accepté | **admissible**, déplacement 40 px |
| Remax v2 | glissé de 120 px, accepté | **refusé** (`PRODUCT_ZONE_NOT_EMPTY`, aucun objet : structure non évitable dans ± 54 px) |
| plan18 v1 (appareil sur un pilier) | refusé | refusé (`PARASITE_OBJECT_NEAR_PRODUCT`) |
| plan18 v2 (main et appareil) | refusé | refusé (`PARASITE_OBJECT_NEAR_PRODUCT`) |
| plan22 v1 (plante) | glissé de 80 px, **accepté** | **refusé** (`PARASITE_OBJECT_NEAR_PRODUCT`) : la limite connue est levée sur ce cas |
| plan22 v2 (salle calme) | accepté | accepté sans déplacement |

**Les deux tests en échec sur `56a897f2`, résultat attendu rétabli.** Les deux échouaient parce que la règle de repositionnement du 2026-11-06 faisait glisser le produit loin de l'objet sombre de la fixture. Désormais l'objet est dans la zone du corps et le déplacement ne l'esquive plus : « aucune salle calme » s'arrête proprement (`STOPPED_ERROR`, un seul appel payant) ; « bout en bout » donne `[true, false]`. Une seule assertion change : le motif de refus de la variante 2 est `PARASITE_OBJECT_NEAR_PRODUCT`, plus précis que `PRODUCT_ZONE_NOT_EMPTY` (qui reste pour une structure qui n'est pas un objet).

**Cas D3 avec le produit centré** (plaque recalculée avec le stage de D3 : `CENTER`, `TOP_RIGHT`) : la boîte commence à la ligne 582, la zone de titre va de 88 à 361 px (marge 32 px comprise : 393 px). **Aucun déplacement de ± 54 px ne peut l'atteindre** (vérifié à −54, −40, 0, 40, 54). Pour D1 (`RIGHT_COLUMN`, tiers gauche) : libre aussi. La zone de D3 n'est donc plus une limite : la plaque est recalculée pour la position centrale.

**Défaut trouvé et corrigé pendant la régression.** Si la colonne de titre était déjà touchée par la silhouette au créneau (produit centré avec `RIGHT_COLUMN` ou `LEFT_COLUMN`), le contrôle « titre libre » ne comparait que libre / non libre : un déplacement qui empiétait **davantage** sur la colonne n'était pas détecté. Cas qui le reproduit : test `DEFECT found on D3-like layouts` (corps de 450 à 730, colonne à 754 avec marge 32 px, architecture à gauche du corps : le seul déplacement qui l'esquive, +40 px, mange la colonne). Il échouait avec l'ancienne condition (vérifié) et passe avec le correctif minimal : le contrôle compte les pixels de silhouette dans la zone (`overlap_samples`) et refuse tout déplacement qui augmente ce compte.

**Tests** (hors ligne, sans génération) : `creator-c3-footprint-zone` 13/13 ; scénarios + suites C1, C2, local-environment, product-appearance, environment-horizon avec Python : 48/48 ; suite scène avec Python en quatre groupes : 101/101 ; suites rapides (`NORDLA_PYTHON=none`, tous les autres fichiers) : 4 807 réussis, 66 ignorés, 8 échecs **identiques sur `894990c6` sans mes changements** (nordla-design-system, icon-library-v2, visual-unification x2, sourcing x3, creator-app ; modules sans rapport avec C3).

**Marges sous le plafond de 0,60 €** (aperçu de plan, sans réseau, C3 ne change aucun texte envoyé aux modèles) : scène 0,5935 € (marge 0,0065 €), idéation 0,5984 € (marge 0,0016 €). Inchangées.

**Limites restantes :**
1. Le garde-fou « objet » ne s'applique que si la zone du corps n'est pas calme au créneau ; une salle calme avec un petit objet dans la tolérance de 0,025 reste acceptée, comme avant.
2. Un objet compte à partir de 4 blocs de structure forte ; un objet plus petit ou très peu contrasté peut passer la mesure (revue manuelle, C4). La mesure ne distingue pas un objet d'une texture dense.
3. Le titre vérifié est le bloc du titre de STAGE (273 px de haut) ; le bloc des faits (nom, prix, enseigne) placé dessous n'est pas inclus. Le compositeur peut aussi changer de zone s'il y a collision : c'est sa propre règle, inchangée.
4. Les anciennes plaques (plan18, plan22) n'ont pas la géométrie C2 : l'emprise y est reconstruite (largeur de base = 90 % de la boîte) ; le rejeu est indicatif.
5. L'appui n'est jamais « confirmé » sur les salles archivées de la Remax ; le contrôle d'appui ne bloque qu'une dégradation, il n'exige pas la confirmation.
6. Un déplacement ne change pas le texte de la demande : la phrase d'appui décrit le créneau de STAGE, pas la position déplacée.

### C4 — Revue artistique manuelle (FAIT hors ligne, validé)

**Pièces de revue** (aucun classement automatique) : (1) le composite **sans titre** (aujourd'hui `decor_r0.png` n'est que la salle vide : il faut sauvegarder produit + décor avant la mise en page) ; (2) le contact, le câble et les contours à taille réelle puis à 300 % ; (3) l'image finale avec titre.

**Ordre de jugement :**
1. **Sans titre :** que raconte la scène sur ce produit ? Où va le regard à taille mobile ?
2. **À taille réelle :** le produit est-il posé (contact, ombre) et éclairé (côté, niveau) dans le décor ? Contours propres, sans halo ? Teinte interdite (beige…) présente ?
3. **Avec titre :** la promesse est-elle étayée par les faits, et l'image la renforce-t-elle ?

**Défaut → étape à reprendre**

| Défaut | Étape |
|---|---|
| Idée générique, scène vide, hiérarchie illisible | Concept / ART_DIRECT (détail), puis STAGE (position, lumière) |
| Support absent ou incohérent | STAGE (`support_surface`) ou génération |
| Produit flottant, base sans appui | C2 (contact) ou compositing |
| Lumière ou ombre incohérentes | STAGE (côté de la clé), puis génération |
| Halo ou contour | Compositing (masque) |
| Teinte interdite ou objet parasite hors emprise | Génération (termes négatifs, autre variante) |
| Texte sur le produit | Mise en page / C3 |
| Promesse non étayée | Titre et faits (jamais l'image) |

- **A4.1** Les trois pièces sont produites pour chaque rendu ; chaque refus nomme l'étape ; le verdict est consigné comme jugement manuel, **séparément** pour l'impact visuel et pour la décision de publication.

**Résultats C4 hors ligne** :

| Élément | Réalisé |
|---|---|
| **Composite sans titre** | `compose_stage.py` sauvegarde `<image>.notitle.png` **avant** les voiles de texte et les glyphes (produit authentique, décor, ombre, couches) ; le rapport du compositeur donne aussi la boîte du produit (`placement`). Test : même taille, plus de 2 000 pixels différents avec le titre, pixels du produit identiques avec et sans titre. |
| **Pack de revue** | `src/creative-autonomy/review-pack.js` : quatre pièces (`1-sans-titre.png` ; `2-appui-100.png` et `3-appui-300.png`, recadrage du pied, de la ligne de contact (trait cyan) et du câble jusqu'à sa pointe ; `4-avec-titre.png`), `revue.json`, `revue.html`. `run.js` le construit à côté de chaque proposition (`proposition.review`), **facultatif** : un échec est consigné (`REVIEW_PACK_NOT_BUILT`), il n'arrête pas le run. |
| **Ancrage et contact, deux blocs** | Bloc 1 « ancrage du boîtier » : mesuré sur le **produit** (ligne de contact, largeur du pied, mesure sur le corps, câble pendant et visible dans le cadre). Bloc 2 « contact avec le décor » : mesuré sur le **décor sans produit** ; « Contact confirmé » ou « **À vérifier par le propriétaire** » avec ce qui manque, en français. Un support décrit n'est jamais « vérifié » (`verified_in_image` = résultat de la mesure). |
| **Action utile si le contact est ambigu** | Une action par cause (pas de bord net au contact ; câble qui pend sur un sol uni ; pas de ligne mur/sol), plus la comparaison à l'œil de la lumière, non mesurée automatiquement. Chaque action nomme l'étape à reprendre (STAGE, support, ou autre variante). |
| **Ordre de jugement** | (1) sans titre : idée, hiérarchie ; (2) à taille réelle : appui, lumière, contours (pièce 1 à 100 % + recadrages 100 % et 300 %) ; (3) avec titre : promesse étayée. Chaque étape a ses questions. |
| **Défaut → étape à reprendre** | Les 8 lignes du tableau ci-dessus, dans la page du propriétaire, avec l'étape où le défaut se voit. |
| **Verdicts** | Deux enregistrements **séparés et vides** (`impact_visuel`, `decision_publication`) : rien dans le pipeline ne les remplit ; aucun classement automatique (`automatic_ranking: false`). |

**Vérification sur une proposition archivée** (`scripts/creative-autonomy/replay-review-pack.mjs`, run `cr-f7d2922f5d04`, stage et décor archivés, géométrie C2 recalculée, compositeur local) : 0 défaut technique, écart de fidélité 0 ; ancrage **posé sur la ligne prévue** (y = 1134, pied 323 px, câble 110 px, pointe à y = 1244 dans le cadre) ; contact **« À vérifier par le propriétaire »** (`HANGING_PART_ON_A_PLANE` : le câble pend sur un sol uni). Ce que la revue montre : la base du boîtier, vue de trois quarts, descend sous la ligne de contact ; la pointe du câble flotte au-dessus du sol sans ombre. La promesse archivée « 4 appareils. Une seule batterie. » n'est **pas étayée** par les faits (« 2 câbles intégrés + 2 ports ») : défaut « promesse non étayée », étape à reprendre : titre et faits.

**Deux défauts trouvés pendant C4, corrigés** :
1. **Fausse confirmation du contact** dans ma première version du pack : le point de contact était passé sans l'ancrage (`anchored`, `drop_px`), donc le câble pendant était ignoré et le sol était « confirmé ». Cas de reproduction : la proposition archivée ci-dessus (confirmé à tort, puis « À vérifier » après correction) ; test `uncertain contact (cable hanging on a plain floor)`.
2. **L'ancrage de C2 n'arrivait pas à la méta du décor dans un vrai run** : la méta normalisée par le contrôle de scène ne portait ni `contact_front` ni `body_anchor` (le code de C3 qui les décale n'y trouvait rien). Correctif minimal dans `scene-engine.js` : après le choix de la variante, copier la géométrie de la plaque dans la méta du décor, décalée du déplacement retenu. Test : le scénario `ENVIRONMENT FIRST end to end` vérifie que le pack mesure l'ancrage et le contact (ni l'un ni l'autre « non mesuré »).

**Critères d'acceptation C4 et critères reportés de C2 couverts, et ce qui reste à tester :**

| Critère | État |
|---|---|
| A4.1 pièces produites pour chaque rendu | **Couvert hors ligne** (scénario bout en bout et rejeu archivé) ; non testé sur un rendu réel. |
| A4.1 jugements manuels séparés | **Structure couverte** (deux enregistrements vides, page avec deux cases) ; l'enregistrement d'un verdict (formulaire, stockage) n'existe pas. |
| A4.1 chaque refus nomme l'étape | **Couvert pour les défauts relevés à la revue** (tableau). **Reste à faire :** relier les codes de refus automatiques du run (`PARASITE_OBJECT_NEAR_PRODUCT`, `PRODUCT_ZONE_NOT_EMPTY`, défauts du compositeur) à l'étape à reprendre dans le rapport. |
| A2.4 / A2.5 statut « À vérifier » et recadrage (reportés de C2) | **Couverts** : statut, recadrage 100 % et 300 %, action utile. |
| A2.6 `NEEDS_BETTER_PHOTO` | **Non fait** : le statut « autre photo » et la vue demandée ne sont pas branchés. |
| Lumière compatible du décor (mesure) | **Non mesurée** : signalée comme comparaison à l'œil. |
| Qualité visuelle réelle (impact, halo, teinte) | **Non testable hors ligne** : jugement du propriétaire sur un vrai rendu, après autorisation séparée. |
| Écran client du Créateur | **Non branché** : le pack est une page autonome à côté de la proposition ; l'écran du Créateur ne l'affiche pas. |

**Éléments encore absents de l'écran client du Créateur** (le pack C4 existe côté pipeline ; l'écran ne montre que `result.results[i].image`) :
1. Le composite **sans titre** et les recadrages du pied à 100 % et 300 % (pièces 1 à 3) ne sont ni listés ni servis (pas de route d'image pour `revue/`).
2. Les **deux blocs** « ancrage du boîtier » et « contact avec le décor », le statut « À vérifier par le propriétaire » et l'**action utile** n'y sont pas affichés.
3. L'ordre de jugement en trois étapes (sans titre, taille réelle, avec titre) et le tableau **défaut → étape à reprendre** n'y figurent pas.
4. Les **deux verdicts séparés** (impact visuel ; décision de publication) n'y sont ni saisissables ni enregistrés : l'écran n'a que la décision accepter / refuser / réviser.
5. Le statut `NEEDS_BETTER_PHOTO` (« autre photo », vue demandée) n'est pas branché.
6. Les codes de refus automatiques du run (`PARASITE_OBJECT_NEAR_PRODUCT`, `PRODUCT_ZONE_NOT_EMPTY`, défauts du compositeur) ne nomment pas encore l'étape à reprendre.

**Critères d'ouverture qui restent à satisfaire** (avant un rendu réel ; C1 à C4 sont validés hors ligne) :
- **O1** Le propriétaire choisit la direction (D1 ou D3). Décision séparée, non prise.
- **O2** Autorisation **séparée** d'**un** rendu réel, avec le coût maximal recalculé sous le plafond de 0,60 € (porte dure : le pire cas prouvé tient sous le plafond). Non donnée.
- **O3** Les deux autorisations médias de la photo (production de la scène ; contrôle visuel) et le journal de dépense (limite par tentative et par mois). Non données pour cet essai.
- **O4** Une promesse (titre) **étayée par les faits vérifiés** du produit, relus dans Shopify en lecture seule le 2026-11-07 : 20 000 mAh, jusqu'à 45 W, deux câbles intégrés, trois sorties, affichage numérique, 49,00 €.
- **O5** La décision de réussite porte sur **l'image obtenue**, jugée à la main dans l'ordre de la revue (sans titre, taille réelle, avec titre). Aucun critère automatique ne vaut réussite.
- **O6** Non bloquants pour ouvrir un rendu, mais à faire avant d'exposer le pack aux clients : les points 1 à 6 ci-dessus.

---

---

## 5. Budget recalculé
**Mesuré sur le run archivé** (`trace.json`, `scene_variants.json`) : coût réglé **0,1180 €** = texte 0,0465 € (STAGE 0,0148 + deux réparations 0,0158 et 0,0159) + images 0,0715 € (**0,0358 € par image**, n = 2). FRAME → ART_DIRECT sont enregistrées à 0 € dans le journal (non mesuré).

**Effet de C1 sur le plan de coût** (aperçu de plan hors ligne `creative-autonomy-trial.mjs --plan`, gratuit, sans réseau) :

| Plan | Pire cas prouvé avant C1 | Version brute de C1 | **C1 final** | Marge sous 0,60 € |
|---|---|---|---|---|
| Essai en scène (`--scene`) | 0,5906 € | 0,6015 € (**dépasse**) | **0,5935 €** | 0,0065 € |
| Répétition texte (`--ideation`) | 0,5955 € | 0,6044 € (**dépasse**) | **0,5984 €** | **0,0016 €** |

La porte « le pire cas prouvé tient sous le plafond » est **dure** : mes premières consignes l'ont franchie. Elles ont été raccourcies (liste de mots dédupliquée avec celle que l'instruction ART_DIRECT imprime déjà, conseil de reformulation déplacé dans la demande de réparation, payée seulement en cas de réparation, hauteur d'appui supprimée). **Le plafond d'application reste à 0,60 € (décision du propriétaire).** **Marges consignées le 2026-11-06 (aperçu de plan, hors ligne) : essai en scène 0,0065 €, répétition texte 0,0016 €.** La marge de la répétition texte est faible : tout texte ajouté en C2, C3 ou C4 doit être payé par un autre. **Le pire cas sera recalculé avant toute génération réelle.**

**Parcours « une direction rendue » (après validation séparée) :**

| Poste | Estimation |
|---|---|
| Comparaison D1/D3 sur texte | **0 €** (rédigée ici) |
| FRAME → SELECT | 0 € (rejeu gratuit des réponses acceptées) |
| ART_DIRECT + STAGE de la direction retenue | typique 2 appels ≈ 0,032 € ; pire cas 5 appels + appel de titre ≈ 0,089 € |
| Image, une requête | n = 1 : 0,036 € ; **n = 2 : 0,072 €** ; n = 3 : 0,107 € |
| **Total typique (n = 2)** | **≈ 0,10 €** (archivé : 0,118 €) |
| **Total pire cas (n = 2)** | **≈ 0,16 €** |

Plafond de tentative 0,60 €, mensuel 5 € : inchangés. Hypothèses : coût par appel de STAGE appliqué à ART_DIRECT, prix de liste ; facturation réelle à relever à la console. **Le « pire cas prouvé » du parcours choisi doit être recalculé par l'aperçu de plan au moment de la demande** (l'identifiant du plan change avec le code). **Aucune génération avant cette étape et une autorisation séparée.**

## 6. Résultats des vérifications hors ligne de C1 (bilan final, 2026-11-06)
**Tests**
- `test/creator-c1-stage-transmission.test.js` : **11/11**, dont la cohérence lumineuse de D1 et de D3.
- Suites rapides ciblées (20 fichiers, moteurs Python coupés) : **213 réussis, 98 ignorés, 1 échec** qui n'est qu'un artefact de ce mode (un test non lent qui appelle Python) ; il réussit avec Python.
- `creative-scene.test.js` **complet avec les vrais moteurs Python** (99 scénarios, joués en quatre passes) : **97 réussis, 2 échecs**.
- **Les 2 échecs sont déjà présents sur `56a897f2`, avec les mêmes assertions et les mêmes valeurs** (rejoués sur une copie propre du commit) :
  - `ENVIRONMENT FIRST end to end` attend `[true, false]` pour les deux variantes et reçoit `[true, true]` ;
  - `ENVIRONMENT FIRST: when every room has an object in the reserved area…` attend `STOPPED_ERROR` et reçoit `PROPOSALS_READY_FOR_OWNER`.
  Cause commune : la règle de repositionnement du 2026-11-06 fait passer des variantes que ces tests supposent refusées. **À traiter en C3**, pas en C1.

**Fixtures et tests existants modifiés : un seul**

| Test | Attente avant | Attente après | Ce qui reste vérifié |
|---|---|---|---|
| `creative-product-appearance.test.js` « the product-free prompt… » | la requête contient « Keep the middle of the frame plain… » et « stays in the upper 32 % of the frame » | ces deux phrases sont **absentes** (c'est le but de C1) ; la zone réservée au produit est présente | l'histoire (« Warm light trails of a departing train ») et les matières (« Wet concrete and dark steel ») atteignent le modèle ; la zone réservée est calculée sur la vraie géométrie |

Une seconde modification avait été faite sur `creative-autonomy-forbidden-word-repair.test.js` (un élément « propre » nommait un câble). **Elle est annulée** : une fois l'écran limité au mode décor sans produit, ce test réussit sans changement (9/9). Dans les autres modes, le comportement de l'ART_DIRECT est inchangé, ce que couvre un test dédié.

**Écran limité au mode décor sans produit.** Les scénarios existants qui acceptent une main, un câble ou un écran dans l'ART_DIRECT tournent en mode « le modèle voit le produit » : ils sont intacts, et le constructeur de requête continue d'y enregistrer ses propres retraits.

**Côté éclairé du packshot de la Remax**, mesuré par le nouveau module sur le masque archivé : `lr = +0,1039`, soit **GAUCHE** (la trace donnait +0,105).

## 7. Rôle des pièces visuelles montrées jusqu'ici
| Pièce | Nature | Ce qu'elle permet de juger | Ce qu'elle ne permet pas |
|---|---|---|---|
| **Triptyque** (`plan18` v1 et v2, `plan22` v1 ; essais de la batterie noire Mini) | **Archive** de décors refusés, d'un **autre produit** | Cas **négatifs de C3** : appareil monté sur un pilier, main et appareil sur un bloc (doublon `shape_ncc` 0,33 / `detail_ncc` 0,50), plante au bord de la zone. Montre aussi ce que fait le modèle quand on lui nomme le produit | Ni D1, ni D3, ni la Remax ; ne sert pas de référence de style |
| **Salle vide** (`cr-f7d2922f5d04/.../decor_r0.png`) | **Archive** d'un décor refusé de **la Remax** (variante 2 du run `cr-91a98dda0c0e`) | Le « **avant** » de C1 : ce que produit la requête d'aujourd'hui (pièce vide, fente de fenêtre, teinte sable) ; cas de test d'**architecture admissible** de C3 (chambranle au bord gauche) | Ne **illustre pas D1** : **aucune image de D1 ou de D3 n'existe** ; elles sont jugées sur texte |
| Rendu composé (`proposition_r0.png`) | **Archive** d'une annonce refusée | Exemple de défauts pour la revue C4 (flottement, lumière, vue) | Pas un standard |
| Packshot (`examen/produit_rgba.png`) | **Référence** du produit réel | Cas de test de C2 (contact, câble) et mesure de la lumière | Aucun jugement de style |

## 8. Différé
M2 et M3 ; `INFINITE_LIGHT` et `FULL_FIELD` (B3, B4) ; reformulation de `what_we_show` (B5, M1) ; reformulation « plutôt que brillance » (B6, fichier du propriétaire) ; test de la teinte de la plaque (B7) ; transmission des `props` (le décor passe par `narrative_elements`) ; exception pour un appareil secondaire ; détection de teintes interdites et de feuillage dans les pixels ; généralisation gourde et coffret ; rendu réel (autorisation séparée) ; correction de la fiche Shopify.

### 8 bis. Travaux différés après l'essai Remax D3 (2026-11-07, essai refusé ; retouches arrêtées par le propriétaire)
Essai réel : plan `trial-6df9fa3002df7191`, 0,084 €, image refusée (produit devant le banc, câble suspendu). Référence conservée : `~/nordla-trials/remax/support-montage/REFERENCE-VERSION-3/` (montage local, version 3, avec ses limites). **Rien de ce qui suit n'est codé**, sauf la phrase de zone réservée (premier point, non commité).
1. **Phrase de zone réservée selon le support** : faite (`scene-engine.js`, test `creator-c1-stage-transmission`) ; non commitée.
2. **Recalage** : critère du bord de support (marche plate, longue et droite, au-dessus d'une face unie qui finit sur une seconde marche), vraie pointe basse du corps (la règle de largeur se trompait d'environ 30 px), pose derrière le bord, refus `SUPPORT_NOT_DRAWN` / `PRODUCT_DOES_NOT_FIT`. Le sol ne change pas. Validé sur **une** archive seulement.
3. **Ombres** depuis la silhouette (contact + portée sur le dessus, ombre du câble sur la face), bornées aux bandes mesurées ; repli sur l'ellipse actuelle.
4. **Harmonisation de la lumière** : réglage borné, désactivé par défaut (`lightMatch: OFF | PROPOSE`), coefficients **calculés** par produit et décor (0,90/0,75 est propre à cet essai), preuve de fidélité en deux volets (source conservée ; pixels harmonisés avec bornes d'identité), choix du propriétaire pour chaque rendu.
5. **Enregistrement « direction validée »** (saute IDEATE et SELECT ; ART_DIRECT et STAGE refaits sous les mêmes gardes plus une vérification de l'univers décidé) ; le parcours libre reste inchangé sans lui.
6. **Détourage de la Remax** : restaurer l'alpha des pixels non blancs enclos (14 073 px, voir `PROPOSITION-QWEN-PLEINS-POUVOIRS.md` section 11) : préalable à tout rendu qui montre le produit sur un fond non blanc.
Ordre proposé : 6 et 2 d'abord, puis 3, puis 4 ; 5 selon la décision du propriétaire.
7. **Essai B0 « Qwen pleins pouvoirs » exécuté le 2026-11-07** (plan `b0-95e42b927af47943`, 0,07151 €) : bilan, pose, limites et ce qui manque pour le parcours normal dans `PROPOSITION-QWEN-PLEINS-POUVOIRS.md` sections 12 et 13. Le détourage de la Remax (point 6) a été corrigé hors pipeline et reste à intégrer à l'examen.

## 9. Ordre de mise en œuvre (après validation, rien avant)
1. **C1 : fait hors ligne** (reste à valider par le propriétaire).
2. **C2 : fait hors ligne** (à valider) ; reste à brancher `SUPPORT_UNCONFIRMED` et `NEEDS_BETTER_PHOTO` dans le rapport de run (avec les pièces de C4).
3. **C3 : fait hors ligne** (à valider ; non commité) : emprise, plus de score, contrôles de déplacement, deux tests `ENVIRONMENT FIRST` remis d'accord, rejeu des décors archivés.
4. **C4 : fait hors ligne** (validé ; commité) : pièces de revue, statut « À vérifier », étape à reprendre ; reste le branchement de `NEEDS_BETTER_PHOTO`, des codes de refus et de l'écran du Créateur.
5. Revue manuelle des requêtes, **choix de la direction par le propriétaire**, puis demande d'autorisation d'**un** rendu, avec le coût recalculé.
