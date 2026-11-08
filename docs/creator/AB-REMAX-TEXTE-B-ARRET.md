# Texte B (A/B Remax) : arrêt du 2026-11-08, causes et règles réellement actives

Plan exécuté : `trial-37f4423040ac37ac` (autorisé, un seul essai). Arrêt à ART_DIRECT après 6 appels. Usage déclaré par Alibaba : ≈ 0,0185 € (registre de sécurité : 0,0963 €). Aucune image envoyée.
Le texte B arrêté est **conservé tel quel comme résultat de la comparaison, avec ses faiblesses** : copie figée `nordla-trials/remax/tb-text-stopped-archive/` (31 fichiers, empreintes SHA-256 dans `MANIFEST-SHA256.json`), dossier d'origine identique.

## 1. Cause de l'arrêt et correctif (commit `ba6cf202`)
Le champ `rationale` portait l'idée publicitaire (phrase destinée au générateur). Le contrat générique refuse tout chiffre dans ce champ. Le modèle y a écrit « Remax FC-02 » (réponse 1), puis la réparation unique y a remis « 20 000 mAh ». Une instruction plus une réparation ne corrigent pas une règle qui contredit l'usage du champ.
Traitement explicite : les **références vérifiées** du produit (numéro de modèle, caractéristiques vérifiées), dérivées du texte vérifié que le cadreur a reçu (titre, variante, description, caractéristiques), sont les seuls chiffres admis, uniquement dans `rationale`, écrites telles que listées (`product_facts.verified_references`). Toute autre valeur (taille, pourcentage, nombre, code couleur) reste refusée avec un message qui la nomme. Rien n'est réécrit par le code.
Vérifié hors ligne sur les réponses archivées : références dérivées `20 000 mAh`, `45W`, `FC-02` ; la réponse réparée est acceptée (refusée par l'ancien contrat pour la même raison que dans le run) ; `38%`, `FC-03`, `25 000 mAh`, `#ff8800`, « 2 steps » refusés. Répétition de la reprise avec un fournisseur factice sans réseau : les 4 appels archivés sont rejoués sans divergence, le premier appel réel est ART_DIRECT, avec le paragraphe FIGURES et la liste des références.
Note : la réponse 1 aurait aussi été refusée plus loin (`narrative_elements[1]` : raison sans mot du concept, car écrite en anglais) ; la réparation l'avait corrigée. Ce refus n'est pas un défaut : la raison doit rester dans la langue du concept.

## 2. Règles annoncées comme corrigées et règles réellement actives dans ce run
`route = sceneProductless ? ROUTE_ENVIRONMENT_FIRST : null` (`run.js`). Le texte B est en mode **produit visible** (`productless = false`) : `route` vaut `null`, donc **aucune des corrections du parcours décor d'abord ne s'applique**.

| Annoncé comme corrigé | Où | Actif dans le texte B ? |
|---|---|---|
| Le cadrage énonce l'intention commerciale et les contraintes de la photo, **sans choisir le décor** (aucune surface, mur, sol, matière, lumière) | `ENVIRONMENT_FIRST_FRAME_HINT` + contrôle `FRAME_PRESCRIBES_DECOR` | **Non.** FRAME a reçu l'instruction générique (« You do not propose a concept, a layout or a scene here. You never use numbers. »). Le cadre a choisi « béton ciré gris clair » et « fine ligne de lumière bleue qui suit le contour ». |
| « You never use numbers » dans FRAME | phrase de l'instruction | **Non appliquée** : le cadre contient « 20 000 mAh », « 45W », « FC-02 » ; le contrat de FRAME n'a pas de règle chiffres. |
| Chaque concept énonce une composition du décor et un levier de valeur (texte d'exigence) | `ENVIRONMENT_FIRST_COMPOSITION_REQUIREMENT` | **Champs oui** (`composition`, `value_lever` sont dans le contrat de toutes les routes), **texte d'exigence non**. |
| Une idée non exécutable par la route est refusée (bouger un câble, entourer ou suivre la forme du produit…) | `route-executability.js` | **Non.** Et pas de règle équivalente pour le mode produit visible : le concept « ligne de lumière qui épouse le contour » a passé. |
| SELECT : question de faisabilité de la route, verdict appliqué | route | **Non.** Critère générique FEASIBILITY. |
| Bénéfice présenté comme vérifié sans fait source | contrôle de cadrage | **Oui** (toutes routes). |
| Ombre orpheline (dans un décor vide) | `productless` seulement | Non (sans objet ici). |
| Matière interdite par la direction artistique reprise par STAGE | contrôle STAGE | Non atteint (arrêt avant STAGE). |
| Textes du générateur écrits en anglais par le modèle | mode produit visible (nouveau) | **Oui, et ça a fonctionné** : première réponse entièrement en anglais, hors un « boîtier » isolé (une seule lettre accentuée, sous le seuil). |

## 3. Pourquoi la contradiction sur la lueur n'est pas détectée
La direction artistique demande, dans quatre champs, ce que sa propre liste d'interdits proscrit : `atmosphere` (« soft internal glow »), `lighting_intent` (« edge highlight », « luminescence »), `narrative_elements[0]` (« blue light trace hugging the … edge of the object »), `rationale` (« blue contour glow ») **contre** `forbidden_decorative_noise` : « simulated glow around edges, or artificial highlights ».
Aucune règle ne compare, **à l'intérieur de la direction artistique**, ce qui est demandé à ce qui est interdit. Les croisements existants sont d'autres paires : STAGE contre direction (matières et accessoires seulement), mots interdits de la marque, capacités non vérifiées, vocabulaire du produit dans les éléments. De plus, dans la requête B, les interdits des décisions vont au négatif, et le bras B envoie le négatif de A : la contradiction ne se verrait même pas dans la requête envoyée. L'idée naît dès le cadrage et le concept 1 (« veine lumineuse bleue qui épouse sa courbe »), que rien n'a arrêtés (voir §2).
Un halo collé au contour est aussi le cas le plus fragile pour la restauration des pixels du produit.

## 4. Minimum nécessaire pour exécuter sans réécriture artistique manuelle
1. Correctif des références vérifiées : **fait** (`ba6cf202`).
2. Reprise à ART_DIRECT en rejouant FRAME, IDEATE et SELECT archivés (cadre, concepts et choix conservés, béton et ligne bleue compris) : plan de reprise `trial-b1c6d708eca5aa67`, à autoriser. ART_DIRECT, puis STAGE, sont des appels réels.
3. Inconnues restantes : STAGE et le titre n'ont jamais été atteints ; ils peuvent révéler un autre refus. Le texte B reste « ce que Nordla sait faire aujourd'hui ».

## 5. Recommandations (rien n'est implémenté)
- RECOMMANDÉ : version « produit visible » du texte de cadrage (décor ouvert) et de l'exigence de composition ; les textes actuels disent « décor généré d'abord, vide », faux ici.
- RECOMMANDÉ : contrôle de cohérence interne de la direction artistique (demandé contre interdit), sur un lexique d'effets visuels (glow, highlight, reflection, haze) avec la portée de négation déjà existante.
- RECOMMANDÉ : appliquer ou retirer la phrase « You never use numbers » de FRAME.
- PLUS TARD : règle d'exécutabilité propre au produit visible (effet qui épouse le contour du produit contre restauration des pixels).
