# Plan d'évolution : un directeur artistique de Creator capable du niveau « référence », pour tout produit

Statut : **LOT A FAIT HORS LIGNE (2026-11-07, résultats en section 6 ter), le reste est une proposition. Aucun appel payant. Le parcours normal n'est pas encore branché sur le mode « produit visible » (lot B, section 6 quater).** T1 (`t1-9a91f28c1d85d235`) reste une proposition en attente : il sert ici de **cas d'étude de ce qui est écrit à la main**, pas de modèle de décor.

## 0. Ce que la référence fixe, et ce qu'elle ne fixe pas
La référence (flacon sur blocs empilés, béton à pores, faisceaux dans la brume, ouverture ronde) fixe un **niveau de maîtrise**, mesurable en six critères. Elle ne fixe ni un décor, ni une palette, ni une composition.

| # | Critère (rubrique de métier) | Ce que la référence en montre | Principe déjà présent dans le cerveau (`src/creative-brain/knowledge.js`) |
|---|---|---|---|
| R1 | Profondeur en plans lisibles | avant-plan, plan moyen, fond ; 3 plans nets | `COM-DEPTH` |
| R2 | Matières crédibles et variées | béton à pores, cuir, verre, sol poli ; échelle de grain juste | `PRE-MATERIAL` |
| R3 | Lumière qui a une source, une direction, une qualité, et qui construit l'image | faisceaux dans la brume, tache claire à gauche, hautes lumières chaudes et ombres froides | `PRE-LIGHT` |
| R4 | Un foyer et un parcours du regard | rayons, puis la pile, puis le reflet, puis l'ouverture ronde | `ATT-FOCAL`, `ATT-ENTRY` |
| R5 | Intégration du sujet : contact, ombre, échelle, lumière d'accord | le flacon est ancré, son ombre suit la lumière | `PRE-INTEGRATION` |
| R6 | Retenue et zone calme | plus de la moitié de l'image est de l'espace négatif | `PRE-RESTRAINT`, `COM-NEGATIVE` |

**Ces critères ne sont pas des minimums imposés : chacun doit être JUSTIFIÉ PAR LE CONCEPT.** Un concept graphique et plat (`FLAT_FIELD`) est valide s'il le justifie ; une scène dense l'est si le concept l'argumente. Le contrôle existe déjà dans le code : chaque élément de la direction artistique doit porter une raison qui reprend un mot significatif du concept (`REASON_IN_THE_CONCEPT`, `art-direction.js`). La rubrique juge donc deux choses, **la décision est-elle justifiée par le concept ?** puis **est-elle exécutée dans l'image ?** ; « non applicable, justifié » est une réponse admise. La profondeur (`depth_model`), les matières (`material_language`), l'espace négatif (`negative_space_strategy`) sont des décisions du concept, jamais des seuils.

**Conclusion de cette lecture** : le directeur artistique « sait » déjà ces principes (ils sont dans ses instructions). Ce qui manque est ailleurs : voir section 3.

## 1. Comment les décisions se prennent aujourd'hui (parcours normal)
| Étape | Reçoit | Décide | Ce qui arrive au générateur d'image |
|---|---|---|---|
| BRIEF / EXAMEN | objectif, fiche Shopify, profil de marque, photo | mesure la photo, détoure, côté éclairé (`packshot-light.js`) | seulement la géométrie de la plaque |
| FRAME | brief + faits | quoi montrer, quoi retenir, les leviers (`problem-frame.js`) | rien directement |
| IDEATE / SELECT | cadre | 3 concepts distincts, puis choix (`concept.js`, `concept-selection.js`) | rien directement |
| ART_DIRECT | concept | atmosphère, matières, intention de lumière (texte, 300 caractères, **sans chiffre**), profondeur, relation au produit, éléments narratifs par zone (`art-direction.js`) | 3 phrases + profondeur + éléments narratifs, **après un filtre « sans produit »** |
| STAGE | concept + direction | décor, ton, finition du sol, lumière (5 types), caméra, support (1 niveau), accessoires (`stage-contract.js`) | tableaux de mots fermés (`scene-engine.js`) ; **les accessoires ne sont pas envoyés** |
| Génération | la requête | une scène **sans produit** (« ENVIRONMENT FIRST ») | un cadre gris vide |
| Compositeur | décor + produit | colle le produit, ajoute le texte | pixels authentiques |

## 2. Où le niveau se perd (diagnostic, avec preuves dans le code)
- **D1 — La requête résume trop.** Le générateur reçoit `atmosphere`, `matières`, `lumière` en une phrase chacune (`buildSceneRequest`, `scene-engine.js`). La structure par plans, la lumière en tant que construction (source, qualité, brume), le parcours du regard n'ont pas de place dans la requête.
- **D2 — Le vocabulaire de STAGE est fermé et étroit** : 3 décors, 6 tons, 5 types de lumière (aucun soleil, aucune brume, aucun faisceau), 5 supports d'**un seul niveau** (une pile de deux blocs est inexprimable), 7 formes et 7 matières d'accessoires. Le champ `wanted_but_not_available` existe précisément pour consigner ce qui ne peut pas s'exprimer : c'est la preuve du plafond.
- **D3 — Les décisions deviennent des tables de mots** (`TONE_WORDS`, `FLOOR_WORDS`, `LIGHT_KIND_WORDS`…) : le style est limité aux entrées des tables, donc au goût de ceux qui les ont écrites.
- **D4 — Le générateur ne voit pas le produit.** Il ne peut donc ni accorder la lumière, ni dessiner une ombre de contact, ni choisir une échelle (essai B0 : quand il le voit, la scène s'intègre ; il redessine alors le produit, géré par la restauration à la pose).
- **D5 — Le filtre « sans produit »** retire des instructions tout ce qui nomme un câble, un appareil, une personne : il supprime l'idée du concept (trace `narrative_elements_requested: []`).
- **D6 — Aucune rubrique de métier au moment de juger.** Le critique mesure la force du concept, pas R1 à R6 sur l'image obtenue ; la décision de réussite reste manuelle et sans grille partagée.
- **D7 (apparu avec B0)** — L'échelle et la pose du produit sont fixées par la géométrie de la plaque, pas par le concept ni par la lisibilité de ses marquages.

## 3. Le plus petit changement général
Trois changements, plus le lot déjà proposé (qui reste valable). **Aucun nouveau type de décor, de lumière ou de matière n'est ajouté à une liste** : c'est ce qui préserve la liberté de style.

**C1. Un composeur de requête « produit visible », par sections, valable pour tout produit** (`product-visible-request.js`). Il assemble, dans l'ordre déjà validé par B0 : idée, géométrie utile, lumière et profondeur, matières, invariants, interdits. Chaque section est remplie par des **champs de décision** (C2) et des **mesures** (C3) ; il ne contient aucune phrase écrite pour un produit. Il remplace les tables de mots pour ce mode ; le mode actuel reste inchangé (opt-in).

**C2 (révisé après l'examen de `scene-composer.js`, section 3 bis). Aucun nouveau champ au départ.** Les décisions de lumière, de composition et d'échelle existent déjà : `lighting_intent` (texte), `narrative_elements` par zone, `product_relationship`, `negative_space_strategy`, `depth_model` côté direction artistique ; caméra, support, lumière côté STAGE ; classe d'échelle SMALL / MEDIUM / LARGE dans `describeZone`. Le changement se réduit à : (a) élever la limite de texte de `lighting_intent`, `atmosphere` et `material_language` de 300 à environ 600 caractères ; (b) guider le directeur artistique par l'instruction (paramètre `hints` déjà existant) sur ce qu'une bonne intention de lumière contient (source, direction, qualité, atmosphère) ; (c) ne pas appliquer le filtre « sans produit » dans ce mode. **Un champ n'est ajouté que si la couverture de transmission (section 3 bis) montre une décision qu'aucun champ existant ne peut exprimer**, constatée sur les réponses de la phase 1 (`wanted_but_not_available`).

**C3. La fiche d'examen du produit alimente le directeur artistique comme des faits, jamais comme un décor** : côté éclairé et vue (déjà mesurés), classe de tonalité du produit (clair, moyen, sombre), longueur du câble pendant, taille du plus petit marquage à préserver (donne le **plancher d'échelle**), liste des marquages, ports et câbles (un appel de vision, validé une fois par le propriétaire), détourage corrigé. Le directeur artistique reçoit ces faits dans l'instruction ; ils contraignent le résultat (la lumière doit venir du côté éclairé de la photo ; le contour du produit doit rester lisible, section 3 ter) sans imposer un décor, une palette ni une valeur de fond.

### 3 bis. `scene-composer.js` : ce qu'il fait déjà, et ce qui manque réellement
**Ce qu'il fait** (`src/creative-brain/scene-composer.js`, utilisé par le cerveau et le runtime, **pas** par le parcours autonome) : `composeScene` structure la direction artistique en une **spécification de scène** (couches par zone avec leur raison dans le concept, zone d'intégration dont la surface vient de `product_relationship`, interdits, rendu : réalisme, profondeur, température émotionnelle) ; `describeZone` donne la place sémantique du produit (début / centre / fin, haut / milieu / bas, **petit / moyen / grand**) ; `projectSceneRequest` la traduit en requête, produit jamais décrit.

**Mesure sur les archives** (`scripts/creative-autonomy/replay-decision-coverage.mjs`, 11 jeux de décisions archivés : 4 Remax, 7 Mini noire ; les entrées sont enveloppées d'espions qui notent chaque champ lu) :
- `composeScene` accepte **les 11** directions sans erreur : le contrat est compatible, rien à convertir.
- Champs de la direction artistique **jamais lus par le parcours autonome** (11 sur 11) : `product_relationship`, `emotional_temperature`, `permitted_secondary_elements`, `visual_rhythm`, `visual_tension`, `text_image_relationship`.
- Champs **jamais lus par le composeur** (11 sur 11) : `negative_space_strategy`, `visual_rhythm`, `visual_tension`, `text_image_relationship` ; et il **ignore STAGE en entier** (caméra, lumière, support, accessoires).
- L'**union** des deux lit presque tout : seuls `visual_rhythm`, `visual_tension` et `text_image_relationship` ne sont lus par aucun des deux (le premier et le dernier relèvent de la mise en page). **STAGE.props n'est lu par aucun.**
- Longueur des requêtes : 951 à 1 610 caractères (autonome), 1 090 à 1 308 (composeur), contre 3 237 pour T1 écrit à la main.

**Conclusion : on réutilise `composeScene` comme enregistrement canonique des décisions d'art et on ne crée pas de nouvelle structure.** Ce qui manque réellement est étroit :
1. une **projection « produit visible »** qui fusionne les couches du composeur, la caméra, la lumière et le support de STAGE, et les faits mesurés (le composeur affirme « produit jamais décrit » et réserve une zone vide ; ici la zone est occupée par le produit de l'image 1) : **une fonction, pas une structure** ;
2. la **classe d'échelle** `describeZone.extent` est une **sortie** de la boîte du produit ; il faut la rendre **entrée** : la classe choisie par le concept fixe la part de hauteur du produit dans la trame, bornée par les marquages à préserver ;
3. le **support à plusieurs niveaux** et les accessoires (`STAGE.props`, lus par personne) s'expriment aujourd'hui comme un **élément narratif de plan moyen** (texte libre) ; on le vérifie en phase 1 avant d'ajouter quoi que ce soit ;
4. les **limites de texte** (300 caractères) et le **filtre « sans produit »**, qui retirent précisément les phrases utiles dans ce mode.

### 3 ter. Exigence de lisibilité (remplace « produit clair = fond sombre »)
**Énoncé donné au directeur artistique, sans valeur de fond imposée** : *le contour du produit doit se détacher de ce qui l'entoure, par la valeur, par la teinte ou par un liseré de lumière, au choix.* Un fond clair, lumineux ou coloré est donc ouvert ; ce qui est refusé, ce sont les zones où le produit se fond dans son décor.

**Mesure sur l'image obtenue** (`scripts/creative-autonomy/readability.py`) : écart de couleur CIELAB (ΔE76) entre le bord intérieur du produit (3 px) et la moyenne locale du décor juste à l'extérieur (anneau de 4 à 10 px), par section du contour ; la base (contact, ombre) est rapportée à part. On regarde la part du contour hors base avec ΔE ≥ 15 (nettement visible), le ΔE médian et la part avec ΔE < 8 (presque invisible).

**Calibrage (archives + fonds synthétiques)**, même produit, même pose :
| Cas | Part ΔE ≥ 15 | ΔE médian | Part < 8 |
|---|---|---|---|
| B0 v1 restaurée (décor sombre + disque pâle) | 0,56 | 16,8 | 0,13 |
| B0 v2 restaurée | **0,44** | **13,4** | 0,23 |
| D3 refusée (bleu pâle sur terracotta) | 1,00 | 61,2 | 0,00 |
| Référence (flacon, masque rectangulaire approximatif) | 0,59 | 18,2 | 0,21 |
| Bleu pâle sur blanc | 0,82 | 26,7 | 0,11 |
| Bleu pâle sur gris très clair | 0,75 | 21,4 | 0,10 |
| **Corail saturé / jaune vif / menthe vive** | **1,00 / 1,00 / 1,00** | 73,9 / 90,1 / 45,1 | 0,00 |
| Rose pâle | 0,92 | 26,1 | 0,00 |
| **Bleu pâle sur bleu pâle (même teinte)** | **0,34** | **11,3** | 0,30 |
| Bleu marine / noir | 1,00 / 1,00 | 60,8 / 72,9 | 0,00 |
Lecture : les décors **lumineux et colorés passent largement** (corail, jaune, menthe, rose) ; ce qui échoue, ce sont les zones de **même valeur et de même teinte** : le disque pâle derrière le sommet du produit dans B0 v2, ou un fond bleu pâle. La mesure confirme au passage que la v2 se lisait mal en haut.
**Seuil provisoire de signalement** : part ΔE ≥ 15 hors base inférieure à 0,50, ou ΔE médian inférieur à 13, ou plus de 25 % presque invisible. Il **signale « À vérifier par le propriétaire »**, il ne rejette jamais seul. Calibré sur deux rendus réels, une référence approximative et des fonds synthétiques : à reprendre sur plus de produits.

**Reprise du lot précédent** (déjà décrit) : détourage corrigé dans l'examen, direction retenue conservée (`owner_direction`), restauration à la pose réelle dans le compositeur, mise en page sensible au décor et garde de promesse étayée, enregistrement du coût dans le budget mensuel, signalements de revue.

**Nouveauté de ce plan pour la revue** : une **rubrique R1 à R6** appliquée à l'image obtenue, mesurée quand c'est possible (profondeur : nombre de plans distincts ; lumière : cohérence de direction entre produit et scène ; intégration : écart de contour et d'ombre ; zone calme : contraste du texte) et sinon signalée « À vérifier par le propriétaire », jamais notée automatiquement. Le jugement final reste côte à côte avec la référence.

## 4. T1 décomposé : ce qui est automatique, ce qui est décidé par le directeur artistique, ce qui a été écrit à la main
| Phrase ou élément de T1 | Origine aujourd'hui | Origine après C1 à C3 |
|---|---|---|
| « Premium advertising photograph, 4:5 portrait, for a Belgian gift and tech store » | écrit à la main | **automatique** (format du brief, type de boutique et pays du profil de marque) |
| « in the spirit of a high-end architectural product still life » | écrit à la main | **décidé** (`atmosphere`, `realism`) |
| L'idée (objet précieux sur piédestal, soleil bas à travers la brume) | écrit à la main | **décidé** (concept + `product_relationship`) |
| « product about 38% of the frame height » | écrit à la main | **règle** : classe d'échelle du concept, bornée par le plancher d'échelle mesuré |
| Piédestal : cube marine et bloc de pierre bleue | écrit à la main | **décidé** (`composition_plan`, matières) ; **les pourcentages** (62, 64, 74, 84 %) restent **automatiques** (déjà dérivés de la trame) |
| Caméra « slightly above the cube top, three-quarter view » | écrit à la main | **mesuré** (vue 3/4 de la photo) |
| Lumière « from the upper left » | écrit à la main | **mesuré** (côté éclairé de la photo) ; la **qualité** (brume, faisceaux) est **décidée** (`light_plan`) |
| « The wall directly behind the product stays in deep shadow » | écrit à la main (spécifique à T1) | **exigence de lisibilité mesurée sur le résultat** (section 3 ter) : le directeur artistique choisit comment, par la valeur, la teinte ou un liseré ; fond clair, coloré ou sombre sont tous ouverts |
| Trois plans : sol poli, pile, mur de dalles avec ouverture ronde | écrit à la main | **décidé** (`depth_model`, éléments narratifs par zone) |
| Matières et palette (pierre bleue, terracotta) | écrit à la main | **décidé**, dans les règles de marque (pas de beige, pas de végétal, pas de faux or) |
| « lowest 14% calm for a title » | écrit à la main | **automatique** (zone de texte de STAGE) |
| Invariants : « 45W », « REMAX », anneau, ports, câbles… | écrit à la main | **mesuré** (fiche d'examen, validée une fois) |
| Interdits ciblés | écrit à la main (général) | **automatique** (liste générale + exclusions du profil) |

Ce qui était **spécifiquement écrit pour T1 et ne doit pas survivre** : tout le contenu de la colonne « décidé » (pierre bleue, cube, cercle terracotta, faisceaux). Ce qui est **réutilisable tel quel** : l'ordre des sections, le négatif ciblé, la dérivation des pourcentages, la règle d'invariants.

## 5. Comment d'autres styles, palettes et compositions restent possibles
- **Aucune scène par défaut** : les exemples donnés au directeur artistique décrivent des **qualités de métier** (R1 à R6), jamais un contenu (pas de « béton », pas de « rayons », pas de « pile »). La référence n'est pas un exemple dans l'instruction.
- **Idéation inchangée** : trois concepts distincts (`CONCEPTS_ARE_DISTINCT`), puis sélection ; la direction retenue n'intervient que si le propriétaire l'a validée.
- **Garde-fous de marque** : profil HABB (marine, terracotta, pas de beige, pas de végétal, pas de faux luxe) ; pour un autre client, son propre profil.
- **Garde-fous de compatibilité avec la photo** (mesurés, pas esthétiques) : lumière compatible avec le côté éclairé, **lisibilité du contour mesurée sur le résultat (section 3 ter, sans valeur de fond imposée)**, lisibilité des marquages, câble pendant.
- **Diversité entre produits** : le protocole vérifie que les scènes de trois produits diffèrent (palette, matières, composition) ; un contrôle de redite signale deux scènes de même signature.

## 6. Protocole de validation : Remax et deux produits différents
Même parcours pour les trois, **faits et photos propres à chacun**, aucun décor imposé, **aucun prompt final écrit à la main** (chaque requête est produite par C1 à partir des décisions du directeur artistique ; son empreinte est journalisée et comparée au texte envoyé).

| Produit | Pourquoi il est utile | Photo et faits disponibles |
|---|---|---|
| **Remax FC-02 bleue** | produit clair, 3/4 par-dessus, câble pendant, marquages fins | photo `source-8e47bf25c928fa2e.png` ; fiche Shopify du 2026-11-07 (quatre sorties confirmées par le propriétaire) |
| **Batterie Mini noire** | même catégorie, produit **sombre** : le contraste doit s'inverser (fond plus clair), sans câble pendant | `nordla-trials/batterie/batterie-noir.png` ; fiche `shopify-batterie-mini-noir-20261105.json` ; plusieurs essais archivés (plan10 à plan22) |
| **Gourde TYESO noire** | forme haute et cylindrique, matière réfléchissante, usage différent (boisson, Namur) | essai archivé `creative-autonomy-trial/gourde-noire` ; fiche `shopify-gourde-tyeso.json` |

Si vous préférez une coque personnalisée plutôt que la gourde (produit coloré et imprimé), la fiche `shopify-coque-iphone12.json` et les photos des coques existent.

### Phase 0 : vérifications gratuites avec les archives (aucun appel)
1. **Composeur sur décisions archivées** : appliquer C1 aux concepts, directions artistiques et mises en scène **déjà archivés** de la Remax (essai D3), de la Mini noire et de la gourde, pour vérifier que les sections se remplissent, que les pourcentages et la zone de texte sont dérivés, que les invariants viennent de la fiche, et qu'aucun texte n'est écrit à la main.
2. **Couverture de transmission** : pour chaque jeu de décisions, mesurer la part des décisions qui atteint la requête finale (recorder de transmission de C1) et lister celles qui sont perdues (accessoires, support à deux niveaux, brume). C'est la preuve chiffrée de D1 à D3, avant et après.
3. **Restauration et mise en page** sur les deux sorties B0 : déjà vérifiés ; rejouer sur les sorties archivées des autres produits quand elles existent.
4. **Non-régression** : le mode actuel (décor vide) doit produire exactement les mêmes requêtes qu'avant, tests existants verts.
5. **Plancher d'échelle et tonalité** : calculés sur les trois photos et comparés à ce qu'un humain choisirait.

### Phase 1 : texte seul, sans image (appel payant, très faible)
Pour chaque produit : FRAME, IDEATE, SELECT, ART_DIRECT, STAGE avec les nouveaux champs ; le propriétaire lit les **concepts**, les **directions** et les **requêtes finales produites**, sans rendu. Critères : concepts distincts entre eux et entre produits, aucune trace de T1, requêtes complètes. Coût d'un essai de texte seul par produit, calculé par le script de plan : **attendu 0,018 €, pire cas 0,075 €** ; trois produits : environ 0,053 € attendu, 0,23 € au pire.

### Phase 2 : un rendu par produit (appel payant, sur autorisation)
Un appel d'édition, deux variantes, une image envoyée par produit, le même mode que B0 : **0,0715 € au maximum par produit**, 0,2145 € pour trois. Plus un appel de vision pour la fiche d'invariants (un par produit, quelques millièmes d'euro, à chiffrer au plan). Chaque rendu est autorisé séparément avec son identifiant de plan et son plafond. Pire cas cumulé des phases 1 et 2 : **environ 0,45 €**, chaque produit restant sous le plafond de 0,60 € par run ; il reste environ 4,69 € sur le budget mensuel.

### Critères de réussite
- **Processus** : zéro intervention manuelle sur la requête (empreinte du texte envoyé = texte produit) ; les portes automatiques passent (corrélation de pose, pixels authentiques, aucun doublon).
- **Image** : jugée par le propriétaire **côte à côte avec la référence** (`compare_with_reference.py`), sur R1 à R6, séparément pour l'impact visuel et pour la publication.
- **Généralité** : les trois scènes diffèrent clairement ; aucune ne reprend le contenu de T1 sans que le concept l'ait choisi ; chaque scène s'adapte au produit (tonalité, échelle, câble).

### Signalements de revue pour les contrôles encore incertains
Chacun apparaît « À vérifier par le propriétaire », avec la mesure quand elle existe, le recadrage et l'étape à reprendre : contours durs ou dentelés à 300 %, reste de silhouette générée, cohérence de l'ombre et du contact, lumière du produit contre la scène, netteté plus forte que le décor, échelle et pose changées par le modèle, chiffres du titre, promesse du titre, diversité entre produits (redite de signature), parcours du regard.

## 6 bis. Résultats de l'étape hors ligne (2026-11-07, aucun appel)
### Faits mesurés sur les photos disponibles (`scripts/creative-autonomy/product_facts.py`, premier jet de la fiche d'examen)
| | Remax FC-02 bleue | Batterie Mini noire | Gourde TYESO |
|---|---|---|---|
| Photo locale | oui (1234 × 1275) | oui (`batterie-noir.png`, 800 × 799) | **non en pleine résolution** : seule une planche de vignettes de 90 × 150 px existe localement ; le packshot de 2 000 px est sur le CDN Shopify (téléchargement en lecture seule, **à confirmer par vous**) |
| Produit (largeur × hauteur) | 870 × 1 262, rapport 0,69 | 506 × 469, rapport 1,08 | non mesuré |
| Tonalité (luminance moyenne) | CLAIR (0,73) | MOYEN (0,33 ; p10 0,11 ; p90 0,81 : noir brillant avec reflets) | noire en vignette, non mesurée |
| Côté éclairé | **GAUCHE** (+0,104) | **DROITE** (−0,093) | à mesurer |
| Partie pendante | 16,6 % de la hauteur | non calculée (examen archivé antérieur à cette règle) | non applicable |
| Défaut de détourage | **7 565 px** transparents à tort (1,2 % ; 420 zones) | **1 px** : le défaut n'existe pas ici (produit sombre sur fond blanc) | à mesurer |
Deux conséquences : la **lumière de la scène doit s'inverser** d'un produit à l'autre (gauche pour la Remax, droite pour la Mini noire), automatiquement, depuis la mesure ; et le défaut de détourage dépend du produit (produits clairs à inscriptions sombres), il faut donc le mesurer à chaque examen.

### Invariants qui restent à confirmer (lecture manuelle de ma part sur les photos, signalée « à confirmer », jamais envoyée comme vérité)
- **Remax** : marquages « 45W », « REMAX », « 20000mAh », texte de l'anneau, affichage « 100 % » ; ports USB-C et USB-A orange ; prise latérale ; boucle de câble et câble pendant avec connecteur USB-C. **À confirmer** : lesquels sont prioritaires (plancher d'échelle), la prise latérale est-elle une sortie, et le **nombre de sorties : quatre selon vous, « trois » dans la fiche Shopify** (fiche à corriger).
- **Mini noire** : coque noire brillante translucide aux reflets d'arête, agrafe métallique à droite, **deux câbles tressés** (USB-C et Lightning) avec leurs embouts. **À confirmer** : aucune inscription visible sur la photo ; l'affichage LED cité par la fiche **n'est pas visible** (donc non montrable) ; **les deux fiches Shopify se contredisent** (un câble USB-C et un cordon de cou, ou deux câbles USB-C et Lightning) ; la photo montre deux câbles, ce qui soutient la fiche du 2026-11-05.
- **Gourde** : gourde sport en inox, couvercle verrouillable à paille avec anse, marque « TYESO » petite sur le bas du corps, plusieurs couleurs (gris, rose, bleu, blanc, noir…). **À confirmer sur la photo pleine résolution** : lisibilité de « TYESO », pièces du couvercle, reflets ; **quelle couleur utiliser** (l'archive est noire ; une couleur vive ajouterait de la diversité avec la Remax bleue).

### Archives disponibles pour la phase 0
Remax : 4 jeux de décisions archivés ; Mini noire : 7 ; **gourde : aucun** (l'essai archivé s'est arrêté sur une erreur avant la direction artistique). La couverture de transmission est donc mesurée sur Remax et Mini noire ; la gourde ne sera mesurée qu'en phase 1.

### Appel de vision pour les invariants, chiffré séparément (prix de référence du dépôt, 1 USD = 1 €)
| Photo | Pire cas (sortie ≤ 1 200 jetons) | Pire cas (sortie ≤ 2 200) | Attendu (≈ 600 jetons) |
|---|---|---|---|
| Remax 1 234 × 1 275 | 0,0132 € | 0,0182 € | 0,0054 € |
| Mini noire 800 × 799 | 0,0132 € | 0,0182 € | 0,0054 € |
| Gourde 2 000 × 2 000 | 0,0169 € | 0,0219 € | ≈ 0,006 € |
Trois produits : **attendu ≈ 0,017 €, pire cas ≈ 0,043 €** (≈ 0,086 € si chaque réponse devait être redemandée une fois). C'est un appel distinct de la phase 1 : le texte du directeur artistique ne dépend pas de lui pour être jugé, mais la requête finale de la phase 2 en a besoin.

## 6 ter. Résultats du lot A (2026-11-07, hors ligne, aucun appel)
### Sujet 1 : examen du produit
- **Cause racine du défaut de détourage trouvée et corrigée à la source** (`examine_product.py`), au lieu de la retouche après coup : une règle destinée à retirer le **reflet de sol d'un produit sombre** (« une zone claire juste sous du sombre, sans sombre en dessous, est une ombre portée ») s'appliquait aussi à un **produit clair à inscriptions sombres** et retirait tout ce qui est clair sous une inscription, un port ou le texte de l'anneau. Elle est maintenant limitée aux produits sombres. Sur la Remax : **7 565 pixels transparents à tort → 434**, 13 956 pixels restitués ; marquages, anneau et ports propres sur blanc, terracotta et marine. Le test reproduit le défaut avec l'ancien script (2 160 pixels sur 2 520 retirés sous une inscription synthétique) et vérifie qu'il disparaît. Les produits sombres (Mini noire : 1 pixel) ne changent pas.
- **Faits mesurés dans `examen.json`** : tonalité (clair, moyen, sombre), luminance, côté éclairé (même formule que `packshot-light.js`). Remax : clair, éclairée par la **gauche** ; Mini noire : moyen (noir brillant à reflets), éclairée par la **droite**.
- **Fiche produit** (`product-sheet.js`, données `test/fixtures/creative-autonomy/product-sheets/`) : chaque fait porte son **statut** et sa **source**. Un fait Shopify doit citer un extrait qui existe vraiment dans la fiche ; une confirmation du propriétaire est gardée avec sa date et sa formulation ; deux sources qui divergent donnent un fait **contradictoire** ; seuls les faits lus sur Shopify ou confirmés peuvent étayer une promesse. **Remax** : « quatre sorties au total » est une confirmation du propriétaire (2026-11-07) qui supplante « trois sorties » de la fiche Shopify (signalée à corriger, jamais modifiée). **Mini noire** : deux contradictions signalées (nombre de câbles intégrés ; cordon tour de cou) et l'affichage LED, cité par les deux fiches mais non visible sur la photo, tous **gardés en attente**. **Gourde** : photo pleine résolution absente.
- **Lisibilité du contour** : `readabilityFlag` signale « À vérifier par le propriétaire » (ne rejette jamais) dans le pack de revue, avec une ligne de plus dans le tableau défaut → étape à reprendre ; la mesure vient de `readability.py` (calibrée en section 3 ter). Le calcul de la mesure à chaque run sera branché au lot B.

### Sujet 2 : projection « produit visible » et preuve de transmission
`product-visible-request.js` construit la requête depuis le concept, la direction artistique, STAGE, la fiche produit et la géométrie de la trame ; elle **réutilise `composeScene`** (validation et couches par zone) sans créer de structure. Rejeu sur les **11 jeux de décisions archivés** (`replay-decision-coverage.mjs`) :
| | Avant (parcours autonome) | Après (produit visible) |
|---|---|---|
| Champs de la direction artistique jamais lus | 6 sur 11 jeux (`product_relationship`, `emotional_temperature`, `permitted_secondary_elements`, `visual_rhythm`, `visual_tension`, `text_image_relationship`) | seuls `visual_rhythm`, `visual_tension`, `text_image_relationship` (décisions de mise en page) et les exclusions (envoyées au négatif) ne sont pas dans la scène |
| Accessoires de STAGE (`props`) | 0 transmis | **13 transmis** (avec leur extrait) |
| Taille de la requête | 951 à 1 610 caractères (composeur : 1 090 à 1 308) | 3 200 à 3 551 caractères |
| Preuve | champs lus | **152 extraits retrouvés à leur position exacte dans le texte, 6 requêtes sur 6** (≈ 25 décisions par requête, dont ≈ 10 mot pour mot et ≈ 15 traduites en mots) |
- **Onze jeux archivés, six requêtes construites.** Les **cinq refusés** le sont par la règle « un élément de scène ne nomme pas le produit ni son genre » (`ELEMENT_NAMES_THE_PRODUCT`) : ces archives contenaient une batterie ou un chargeur comme élément de décor. Le garde-fou amont (`assertArtDirectionGuard`) **abandonne son filtre de noms de produit quand `productless` est faux** : la vérification est donc refaite ici, sur les éléments seulement ; le directeur artistique peut toujours parler du produit dans la lumière ou la relation.
- **Règle de lumière** (la même que STAGE) : sur les six requêtes construites, **trois** archives de STAGE sont refusées parce que leur lumière contredit la photo (Mini noire, éclairée par la droite) ; elles ont été produites avant cette règle.
- **Avertissements** (la requête est construite, l'appelant décide) : **quatre des cinq jeux Mini noire construits reposent sur le « cordon tour de cou »**, une information contradictoire gardée en attente, et plusieurs éléments montrent une main ou une personne, ce que le négatif interdit : contradiction signalée.
- **Le « négatif » du cerveau** (« pas de texte, pas de logo, pas d'étiquette ») interdirait les marquages du produit (REMAX, 45W) : ces termes nus sont remplacés par l'interdiction ciblée (texte ajouté, inscriptions supplémentaires, marques ajoutées, marquages modifiés) ; les autres exclusions sont gardées.
- **Pertinence artistique** : la reprise d'un mot du concept par la raison d'un élément reste un **indice** (reporté dans la fiche de lecture) ; l'utilité des choix de composition, de lumière et de matières pour l'idée est le **jugement du propriétaire**, sur des fiches de lecture avec extraits vérifiables.

### Sujet 3 : contrat de la direction artistique réduit (mode `PRODUCT_VISIBLE`, optionnel)
Limite de texte de 300 à **600 caractères** pour l'atmosphère, les matières et l'intention de lumière ; **un seul paragraphe de l'instruction remplacé** (le générateur voit le produit ; profondeur, matières et espace négatif justifiés par le concept, « aucun minimum » ; contour lisible, toute palette ouverte) ; faits mesurés du produit transmis comme faits. **Aucun champ ajouté.** Le mode par défaut est inchangé : 57 tests existants du cerveau et de l'autonomie passent. Une intention de lumière de 400 caractères est gardée mot pour mot en mode produit visible, pas en mode par défaut ; les règles sur les substituts du produit restent.

## 6 quater. Lot B (à valider) : brancher ces pièces sur le parcours normal
1. `run.js` : option « produit visible » (directeur artistique en mode `PRODUCT_VISIBLE` avec les faits mesurés, STAGE avec le côté éclairé, puis `buildProductVisibleRequest` et sa preuve de transmission enregistrée dans la proposition).
2. Calcul de la lisibilité sur l'image obtenue et passage au pack de revue.
3. Exécuteur de l'appel de vision (plan `v1-…`), puis fiche d'invariants proposée au propriétaire.
4. Les plans de la phase 1 sont à **recalculer après ce branchement** : leur identifiant dépend de l'empreinte du code.

## 6 quinquies. Résultats du lot B (2026-11-07, hors ligne, aucun appel payant, non commité)
**Branché dans le parcours normal** (`run.js`, `scene-engine.js`, option `productVisible`) : le directeur artistique est interrogé en mode `PRODUCT_VISIBLE` avec les faits mesurés de la fiche produit ; un élément de scène qui nomme le produit est refusé dès ART_DIRECT (le circuit de réparation peut agir) ; la requête est construite depuis les décisions, **chaque extrait est relu dans le prompt avant l'appel** (`PRODUCT_VISIBLE_TRANSMISSION_NOT_PROVEN` sinon) ; une décision qui représente une formulation **en attente** (`HELD_CLAIM_DEPICTED`) ou une lumière contraire à la photo arrête le run **avant** tout appel payant ; la preuve (`product_visible_request.json`, extraits et positions) est écrite à côté du rendu et reprise dans la trace et la proposition ; la lisibilité du contour est mesurée sur le composite final (`readability_on_result.py`) et passée au pack de revue ; la recherche de pose de `scene_check.py` est élargie dans ce seul mode (échelles 0,80 à 1,12 au pas de 0,01, 90 px). `trial --scene --product-visible` produit les plans correspondants.
**Vérifié** : 3 tests de bout en bout (moteurs locaux réels, fournisseur simulé) : parcours complet, refus avant appel pour un élément nommant le produit, refus avant appel pour une formulation en attente. Tests ciblés (scène, lot A, environnement local, pack de revue, B0) verts, hors le résultat du fichier de scène complet indiqué dans le bilan.
**Vérifié sur archives réelles** (photo Remax, décisions archivées du run d3, vraies sorties Qwen de B0, `verify-lotB-archive.mjs`) :
- détourage corrigé : l'examen du parcours normal produit le détourage issu de la correction à la source (empreinte `58a9bf81…`, identique à celui de l'examen hors ligne) ; ce n'est **pas** le détourage corrigé après coup de B0 (`370aaab8…`), qui est remplacé ; faits Remax : « quatre sorties » confirmé, « trois sorties » en attente ; 26 décisions transmises avec extrait relu (lumière de la photo : gauche, aucun avertissement).
- **pose réelle** : les sorties de B0 sont dessinées par le modèle à l'échelle 0,88 et 0,92 ; l'ancienne recherche du parcours normal (0,94 à 1,06, 28 px) les **refusait** (« produit introuvable »). Avec la recherche élargie, la pose trouvée (0,89 et 0,92 ; position à 1 px de celle de `restore_pair.py`) est la bonne.
- **Point bloquant restant** : le contrôle « contour fantôme » du parcours normal refuse ensuite **les deux** sorties réelles (48 % et 42 % de la bordure ressemble au produit, limite 20 %), alors que B0 les avait jugées à l'œil sans fantôme visible. La mesure n'est pas calibrée pour un produit clair redessiné par le modèle ; **tant que ce point n'est pas tranché, un rendu payant dans ce parcours risque d'être refusé après paiement**.
- les archives de B0 ont été dessinées sur une autre trame (produit 219 px plus haut) : elles ont été **translatées** à la position de la plaque pour ce test ; le résultat prouve la recherche de pose, pas un rendu de bout en bout.
**Pixels encore transparents à tort sur la Remax** : en comparant le détourage corrigé à la photo (écart à la couleur du fond > 20), il reste **53 pixels** (122 avec un seuil de 12), répartis en **deux endroits** : un liseré de 1 pixel sous le bord inférieur de la fiche métallique du connecteur, et des pixels isolés le long du bord inférieur droit du boîtier (franges d'anticrénelage). Aucun marquage, aucun port, aucune inscription n'est touché ; le chiffre de 434 de la section 6 ter est celui de l'ancienne mesure (seuil différent) et **ne change pas ce constat**.
**Échecs dépendant de Python** : les deux (`the real cut-out: a LIGHT mirror image…` et `trial --execute…`) **passent avec Python**.
**Défauts incertains dans la revue** : la ligne « Lisibilité du contour » affiche « À vérifier par le propriétaire » (jamais un rejet), avec les raisons chiffrées ; sur les mesures archivées : B0 v1 lisible, B0 v2 à vérifier (44 % du contour se détache), bleu sur bleu synthétique à vérifier (34 %, médiane 11,3, 31 % presque invisible) ; non mesurée sans mesure. Les formulations en attente et les contradictions de la Mini arrêtent le run avant l'appel si une décision les représente ; les mains et personnes dans un élément sont signalées dans la proposition.

## 6 sexies. Parcours « décor d'abord » : corrections générales et essais réels (2026-11-07/08)

**Ce qui a changé (commits 4c947982 à 0bb28be5).** Le cadrage énonce l'intention commerciale et les contraintes physiques de la photo, sans choisir le décor ; chaque concept porte une composition et un levier de valeur ; une action que la route ne peut pas exécuter (déplacer un câble, dessiner un appareil) est refusée, un simple mot du produit déclenche seulement une vérification, une action niée n'en est pas une, un contact est à vérifier ; SELECT applique son verdict (rien n'est produit si aucun concept n'atteint la barre relevée) et garde ses conseils ; la requête de décor transmet les pièces de décor, les détails permis, le support, les négatifs entiers, la perspective de la photo, et signale toute coupe avant génération ; chaque run écrit `reprise.json` et peut reprendre là où il s'est arrêté (`--resume-from`), sans racheter ce qui a été acheté ; un énoncé non confirmé n'entre jamais dans un titre.

**Essais réels (enveloppe de 1 €, unité du registre : 0,6488 € utilisés ; usage déclaré par Alibaba : 0,09 € de texte et 2 images à 0,0715 USD).**

| Produit | Résultat | Cause / état |
|---|---|---|
| Remax FC-02 bleue | Décor et annonce produits, produit restauré pixel pour pixel (écart 0), contrôles techniques réussis | Le critique visuel n'a pas rendu de réponse conforme (non mesuré) ; le titre passe sur une bande d'acier claire ; jugement artistique au propriétaire |
| Mini noire | Deux décors générés et conservés, aucun accepté par les contrôles | Le générateur a posé un objet dans la zone réservée au produit (`PARASITE_OBJECT_NEAR_PRODUCT`, `PRODUCT_ZONE_NOT_EMPTY`) |
| Gourde TYESO noire | Pas d'image : la direction artistique a été refusée trois fois (reprise comprise) | Le modèle écrit « produit » / « objet » dans la lumière ; la réparation unique tombe sur une fausse alerte de la garde « isolation » (« en isolant le geste ») ; les limites de réparation ont été gardées |

**À corriger plus tard, non fait sans accord.** La garde d'invention de capacités reconnaît « isolant » comme une isolation thermique même quand c'est un participe (« en isolant le geste »). Le critique visuel doit être revu (réponse non conforme). Le garde du prompt a révélé que le script d'essai ne passait pas le profil du marchand au moteur de scène : corrigé.

## 7. Risques et limites, dites sans détour
- **Rien ne prouve encore qu'un modèle de texte prenne de lui-même les décisions de la section 4 à ce niveau** : c'est l'hypothèse de ce plan, que la phase 1 teste à bas coût avant tout rendu.
- **Le générateur peut ne pas atteindre le niveau** même avec une requête complète (B0 : le produit est redessiné, la boucle plus floue) ; la restauration garantit les pixels du produit, pas la qualité de la scène.
- **La fiche d'invariants par vision peut se tromper** : elle est donc validée une fois par le propriétaire.
- **Le 38 % de T1 n'est pas une règle** : le plancher d'échelle doit être calibré sur plusieurs produits.
- **Les limites de texte plus larges peuvent produire des réponses plus longues ou moins fiables** : mesuré en phase 1 (réparations nécessaires). Aucun champ n'est ajouté tant que la phase 1 ne montre pas un besoin.
- **Le seuil de lisibilité n'est pas une règle de goût** : il signale, il ne note pas ; il est calibré sur peu de cas.
- **Une partie de la fiche est une lecture manuelle** (invariants) : elle doit être confirmée avant d'entrer dans une requête.

## 8. Ordre d'implémentation proposé (après validation, un commit par sujet)
1. C3 d'abord (examen : détourage corrigé, tonalité, côté éclairé, **lisibilité du contour**, fiche d'invariants) : sans appel, testable sur les photos ; `product_facts.py` et `readability.py` en sont les premiers jets.
2. C1 (projection « produit visible » **sur `composeScene` et STAGE**, pas de nouvelle structure) avec la couverture de transmission : testable sur les 11 jeux archivés.
3. C2 réduit (limites de texte, guidage de l'instruction, filtre « sans produit » levé dans ce mode) : testable hors ligne, puis phase 1.
4. Restauration à la pose, mise en page et garde de promesse, budget, signalements : reprise du lot précédent.
5. Phase 2 sur autorisation.
