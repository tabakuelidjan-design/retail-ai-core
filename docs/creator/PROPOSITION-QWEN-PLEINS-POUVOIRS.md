# Proposition : donner à Qwen les mêmes moyens qu'un générateur premium (à relire et critiquer)

Statut : **B0 EXÉCUTÉ le 2026-11-07 (section 12) ; sections 4, 7 et 8 harmonisées avec la section 10 ; étape 0 : section 11. B1 et C non décidés.** Rédigée pour être relue par une seconde IA (ChatGPT) et par le propriétaire. Date : 2026-11-07. Fournisseur : **Qwen (Alibaba Model Studio, `qwen-image-3.0-pro`) uniquement** ; aucun changement de fournisseur n'est demandé.

## 1. Le problème
Les images générées par Nordla Creator sont techniquement conformes (pixels du produit identiques à la photo, texte lisible, coût maîtrisé) mais **pas dignes d'une campagne HABB** : produit qui paraît posé ou flottant, ombre et lumière non crédibles, composition générique, deux variantes presque identiques, aucun bénéfice raconté. Le propriétaire compare ce résultat à la finition des modèles d'image d'OpenAI et pense que Qwen peut faire aussi bien si on lui donne les mêmes moyens.

## 2. Ce que la documentation permet (sources officielles lues le 2026-11-07)
**OpenAI** (guide de prompt et guide API) recommande :
- une structure fixe : scène, puis sujet, détails, contraintes ; **l'usage prévu** (« premium ad photo ») dans la consigne ;
- un langage de photographie concret (plan, angle, objectif, qualité de lumière, matières, placement) ;
- pour une retouche : « change only X, keep everything else the same » + **liste d'invariants répétée à chaque itération** ;
- des images de référence **numérotées** et leur interaction décrite ;
- l'itération par petits changements ; les paramètres `quality`, `n`, plusieurs images, masque, édition multi-tours.

**Qwen Image 3.0** (référence API et guide d'édition) permet :
- **1 à 3 images en entrée**, référencées par leur position (« image 1 », « [image 1] ») ; exemple officiel : « place l'objet de l'image 1 à côté du vase de l'image 2 » ;
- ajouter, déplacer, supprimer des objets, transférer un style ; il faut dire ce qui doit rester identique ;
- `prompt_extend` (réécriture de la consigne, **activé par défaut**, recommandé pour les consignes simples) et `enable_thinking` (activé par défaut, **exige** `prompt_extend`) ;
- `negative_prompt` (série 3.0), `seed`, `n` de 1 à 6, taille jusqu'à 2048×2048, consigne jusqu'à 4 500 jetons.
- **Non documenté sur ces pages (donc non supposé) :** qualité réglable, masque, fond transparent, mémoire multi-tours, équivalent d'`input_fidelity`.

## 3. Ce que Creator donne à Qwen aujourd'hui (relevé dans le code)
| Levier | État actuel |
|---|---|
| Produit visible par le modèle | **Non** : une seule image (cadre gris vide), le produit est interdit (négatif « product ») |
| Plusieurs images indexées | **Non** |
| `prompt_extend` | **Désactivé** |
| `enable_thinking` | **Désactivé de fait** (il exige `prompt_extend`) |
| Usage prévu et photographie | Partiel (« photorealistic commercial photograph », hauteur, lumière) ; pas de « premium ad », pas d'objectif ni de composition |
| Invariants | Aucun (le produit n'est pas dans la requête) |
| Détail porteur de l'idée | Retiré par le filtre « sans produit » (trace : `narrative_elements_requested: []`) |
| Variantes | n=2 à partir de la **même** requête ; classement favorisant le décor le moins structuré |
| Itération | Aucune |
| Esprit de la consigne | Défensif : « milieu simple, calme, vide ; intérêt dans les 32 % du haut » |

**Conclusion de l'audit :** le modèle n'est pas privé de capacités ; Creator n'en utilise presque aucune. Ce n'est **pas** une preuve que Qwen égalera OpenAI.

## 4. La proposition : un mode « Qwen à pleins pouvoirs » (opt-in, à côté du mode actuel)
Un nouveau mode de génération, désactivé par défaut, qui ne remplace pas le mode « décor vide ».

1. **Entrées (jusqu'à 3 images, rôles distincts).** Génération : image 1 = le produit authentique (détouré **avec l'alpha restauré**, voir section 11) posé sur le cadre, à la position et à l'échelle prévues ; image 2 (facultative) = référence de style approuvée, **reportée** au premier essai. Retouche : image 1 = le résultat à corriger, image 2 = le produit authentique (identité), image 3 = style si utile.
2. **Consigne structurée, dans l'ordre corrigé de la section 10** (anglais seulement) : (1) l'**idée publicitaire** (quel aspect réel du produit devient désirable, par quelle relation visuelle) ; (2) la **géométrie utile** : support, point de contact, hauteur de caméra, direction et qualité de la lumière **compatibles avec la photo** (éclairée par la gauche, vue 3/4 par-dessus), espace pour le titre ; (3) les matières ; (4) les **invariants** : image 1 = seule référence du produit, **liste des inscriptions, ports et câbles de la photo à conserver**, « aucune inscription **supplémentaire** » (et non « aucun texte », qui contredit « conserver REMAX ») ; (5) les interdits réellement nécessaires. Aucun mot creux du type « luxury ».
3. **Paramètres :** `prompt_extend` désactivé en **B0**, activé avec `enable_thinking` en **B1** (effet combiné, annoncé comme tel ; le guide Qwen recommande de couper `prompt_extend` pour une consigne détaillée, donc l'intérêt de B1 est une **hypothèse**). `n` = 2 par configuration, `seed` de départ identique, `negative_prompt` limité aux défauts réels (mains, texte **supplémentaire**, doublon du produit).
4. **Variantes réellement différentes :** deux requêtes distinctes (deux idées de photographie), pas deux tirages de la même.
5. **Retouche en deux temps, facultative (C) :** « Image 1 = résultat précédent ; image 2 = produit authentique ; garder le produit identique ; corriger l'ombre de contact et la cohérence de la lumière » (invariants répétés à chaque itération).
6. **Restauration des pixels authentiques** du produit par-dessus la sortie du modèle, avec masque propre ; on **garde** les ombres, reflets et lumière de bord créés par le modèle autour du produit. La garantie d'identité vient **de cette restauration, pas de la consigne**. Risques à **mesurer** (pas à supposer) : ombre qui suit une silhouette déplacée, reflet d'une autre version, lumière du modèle recouverte, halo, fragments. Le **contrôle de bord** (pixels semi-transparents) est à ajouter : la preuve actuelle ne couvre que les pixels opaques.
7. **Contrôles :** fidélité des pixels opaques (écart 0 après restauration), **contrôle séparé des bords semi-transparents (halo, découpe)**, doublon du produit, texte parasite, main ou personne, refus des promesses non étayées. Aucune règle de fidélité n'est assouplie.

## 5. Ce qu'on ne fait pas
Pas de changement de modèle ni de fournisseur. Pas de bibliothèque rigide de décors. Pas de nouvelles règles de contrôle pour compenser. Pas de suppression des restrictions HABB actuelles (appareils, objets qui touchent le produit) sans décision séparée. Pas de modification de Shopify ni des photos sources.

## 6. Risque principal, à regarder en face
Ce mode **a déjà été essayé** (« scène autour du produit ») et abandonné : le modèle redessinait le produit, ajoutait une main ou dupliquait l'objet. On ignore si la cause était le modèle ou des consignes trop courtes et défensives. Le test ci-dessous doit le trancher ; si la dérive du produit reste trop forte, ce mode est abandonné.

## 7. Protocole de test (Remax FC-02 Bleu) — version corrigée (remplace la version initiale ; détail de la correction : « Protocole corrigé » en section 10)
- **Étape 0 (gratuite, faite le 2026-11-07, section 11)** : audit de la photo avant tout rendu.
- **A** : référence actuelle archivée (0 € si comparable). **B0** : produit sur le cadre (image 1), consigne structurée, `prompt_extend` désactivé. **B1** : même entrée et même consigne, `prompt_extend` + thinking activés. **C** : retouche de la meilleure base (image 1 = résultat, image 2 = produit authentique). **D** (style de référence) : **reporté**.
- **Hasard :** B0 et B1 en n = 2, même `seed` de départ ; ordre de présentation caché pour la revue.
- **Mesures automatiques, par attribut (pas de moyenne) :** dérive du produit par recalage sur la photo (inscriptions « REMAX », « 20000mAh », « 45W », affichage « 100 % », ports, couleur, forme du câble), contour séparé des bords, doublon, fragment, main, texte supplémentaire, tenue de l'ombre et de la direction de lumière.
- **Mesure humaine :** inspection à 100 % des inscriptions, ports et câbles, puis jugement à la taille réelle, sans titre puis avec titre ; notes séparées (impact visuel, décision de publication).
- **Rejet d'un résultat :** attribut commercial du produit modifié, doublon ou fragment visible, halo ou découpe visible, ombre incohérente au format de publication. L'échec d'une configuration arrête cette configuration, sans prouver que l'approche est impossible.
- **Coût :** 5 à 6 images à ≈ 0,036 € plus le texte, soit ≈ 0,20–0,25 € (estimation, non calculable par le script tant que le mode n'est pas implémenté) ; plafond de tentative 0,60 € et mensuel 5 € inchangés ; aucun appel sans autorisation explicite et sans identifiant de plan recalculé.

## 8. Critères d'acceptation (alignés sur la section 10)
- **Q0** Étape 0 documentée **avant** tout rendu : lumière, vue, contact, câble, inscriptions à conserver, **défauts du détourage** ; la scène demandée est compatible avec elle.
- **Q1** La requête construite contient, dans l'ordre corrigé : idée, géométrie utile, matières, invariants (liste tirée de l'étape 0, « aucune inscription **supplémentaire** »), interdits ; 1 à 3 images avec les rôles prévus ; une seule langue ; vérifiée par inspection hors ligne.
- **Q2** `prompt_extend` désactivé en B0, activé avec `enable_thinking` en B1 ; le mode actuel est inchangé (tests existants verts).
- **Q3** Après restauration, pixels opaques du produit identiques (écart 0) **et contrôle de bord séparé** (halo, découpe) sur tous les essais ; la dérive du modèle avant restauration est mesurée par attribut et consignée.
- **Q4** Deux idées = deux requêtes différentes (tableau de différences lisible sans titre).
- **Q5** Rapport de test comparant A, B0, B1, C (coût réel, dérive, jugement manuel), sans décider d'en faire le mode par défaut ; il établit seulement si Qwen atteint le niveau publiable HABB, sans promettre le niveau d'OpenAI.

## 9. Questions à poser à la seconde IA (relecture critique)
1. Cette lecture de l'écart (« nous n'utilisons presque aucun des moyens de Qwen ») est-elle juste, ou manque-t-il une cause plus importante (photo source, perspective, étapes de retouche, taille de sortie, `seed`, résolution) ?
2. La consigne structurée de la section 4.2 suit-elle bien les pratiques qui donnent un rendu premium ? Que changerais-tu (ordre, longueur, vocabulaire de photographie, langue chinoise ou anglaise) ?
3. Comment garantir qu'un modèle d'édition garde un produit **identique** quand on le lui montre ? Quelles formulations d'invariants marchent le mieux avec Qwen (images numérotées, « keep everything else the same ») ?
4. La restauration des pixels authentiques par-dessus la sortie du modèle est-elle une bonne façon de combiner finition et fidélité ? Quels artefacts de bord, d'ombre ou de reflet faut-il anticiper et corriger ?
5. Le protocole A/B/C/D est-il suffisant et bien mesuré ? Quels critères d'abandon et seuils de dérive proposes-tu ?
6. Que faut-il ajouter ou retirer pour obtenir un niveau « campagne », sans refondre Creator ni changer de fournisseur ?
7. Y a-t-il un risque que je sous-estime (juridique, sécurité des données, coût, réglementation des images générées) ?
Réponds par un avis argumenté, en distinguant ce qui est établi par la documentation, ce qui est une hypothèse, et ce que tu ne peux pas savoir sans test.

---

## 10. Revue de ChatGPT : ce que je retiens, corrige ou écarte (après vérification dans le code et la documentation)

| Point de ChatGPT | Vérification | Décision |
|---|---|---|
| L'explication est trop centrée sur les fonctions désactivées ; la **photo source** (lumière, perspective, pose) peut être la cause principale | Cohérent avec nos mesures : packshot éclairé par la gauche (`photo_lr = +0,105`), vue 3/4 par-dessus, câble pendant sous la base (≈ 209 px), décor généré « à mi-hauteur » | **Retenu**, devient l'**étape 0** du protocole (audit gratuit de la photo avant tout rendu) |
| `prompt_extend` améliore surtout les consignes **simples** ; son effet sur une consigne précise est à mesurer | **Il a raison, et je corrige mon texte.** Le guide d'édition Qwen dit de le garder pour les consignes brèves et de le couper pour les consignes détaillées. Mon affirmation « on se prive de la réécriture et du raisonnement » est donc une **hypothèse**, pas un défaut prouvé. Particularité : `enable_thinking` **exige** `prompt_extend` | **Retenu** : B0 (réécriture désactivée) contre B1 (réécriture + thinking) |
| L'idée est supprimée avant la requête ; le classement favorise le vide | Prouvé dans les traces (`narrative_elements_requested: []`, score `-structure_share`) | Confirmé ; déjà dans le plan C1/C3 |
| L'idée publicitaire avant les détails photographiques ; décrire la géométrie utile (contact, orientation du support, hauteur de caméra, direction de lumière, espace pour le titre) plutôt que « premium / luxury » ; limiter les consignes concurrentes | Cohérent avec nos constats (consignes « vide, calme » en conflit avec « raconter une histoire ») | **Retenu** (ordre de la consigne ci-dessous) |
| Commencer en anglais | Qwen documente anglais et chinois ; aucune preuve que le chinois soit meilleur | **Retenu** : une seule langue au premier essai |
| Aucune formulation ne garantit des pixels identiques ; la garantie vient de la restauration | Exact | **Retenu** : la proposition ne promet que ce que la restauration garantit |
| « Interdire le texte » contredit « conserver REMAX » | **Vrai dans le code** : le mode décor vide envoie `text` en négatif ; les deux modes envoient « Do not add any text, letters… anywhere in the image » ; le mode produit a `changed printed text` en négatif | **Retenu** : « aucune inscription **supplémentaire** ; conserver celles du produit », liste tirée de l'examen de la photo |
| Pour la retouche, renvoyer aussi la **référence authentique** avec un rôle distinct | Bonne idée, compatible avec 3 images maximum | **Retenu** : image 1 = résultat à corriger, image 2 = produit authentique (identité), image 3 = style si utile |
| La restauration peut annuler du réalisme (ombre qui suit une silhouette déplacée, reflet d'une autre version, lumière du modèle recouverte, halo, fragments) | Plausible, à vérifier sur les sorties | **Retenu comme risques à mesurer** ; la scène doit s'adapter à la lumière du produit dès la direction artistique |
| Comparer au calque source préparé au format final ; redimensionnement et JPEG changent les pixels ; contrôler séparément les bords semi-transparents | Déjà le cas : la preuve compare à un calque mis à l'échelle de façon déterministe, sortie en PNG sans perte. **Les bords semi-transparents ne sont pas couverts** (seuls les pixels opaques le sont) | **Retenu** : contrôle de bord séparé à ajouter (halo, découpe) |
| Protocole : B change trop de choses, un passage est sensible au hasard ; séparer B0/B1 ; critères par attribut, pas de moyenne ; rejet si doublon, fragment, halo ; inspection à 100 % des inscriptions, ports, câbles | Justifié | **Retenu** (protocole corrigé ci-dessous) |
| Quatre interventions V1 (idée préservée, scène adaptée à la source, classement corrigé, deux concepts avant deux images) | Identique au plan C1-C3 | **Retenu** |
| Ne pas promettre le niveau OpenAI | Honnête | **Retenu** : le test établit seulement si Qwen atteint le niveau publiable HABB |
| Coût réel d'un résultat publiable ; relance après un timeout | Les 0,036 € viennent du run archivé (réglé 0,118 € : 2 images + texte). Aucune relance automatique n'est active (`retryTransient` désactivé par défaut) | **Confirmé** ; le budget du test couvre texte, images rejetées et retouche |
| Conservation des données (30 jours), ZDR non prouvé, région réelle à vérifier | La politique acceptée dit 30 jours et `zdr_status: NOT_CONFIRMED` ; la génération d'image est déclarée en périmètre **mondial** | **Retenu** : vérifier la région réelle de l'endpoint avant tout usage client |
| Sécurité des entrées (URL), journaux | Les téléchargements sont limités au CDN Shopify en HTTPS sans redirection ; le téléversement est local. **Non vérifié** : si les journaux conservent des URL de résultat encore valides (24 h) ou des images encodées | **À vérifier** avant toute ouverture aux utilisateurs |
| Publicité trompeuse et transparence (article 50 du règlement européen sur l'IA) | Je ne peux pas trancher juridiquement | **À soumettre** au propriétaire (et à un conseil si nécessaire) : mention « image générée », décor suggérant un accessoire inclus |

### Protocole corrigé (remplace la section 7)
- **Étape 0 — audit gratuit de la source (Remax).** Direction de la lumière, vue (de face, 3/4, dessus), ligne de contact du boîtier, câble pendant, inscriptions et éléments à conserver (« REMAX », « 20000mAh », « 45W », affichage « 100 % », ports, câbles). La scène demandée **doit être compatible** avec cette lumière et cette vue.
- **A** : référence actuelle archivée (0 € si comparable). **B0** : produit sur le cadre (image 1), consigne structurée, `prompt_extend` désactivé. **B1** : même entrée et même consigne, `prompt_extend` et thinking activés (effet combiné, annoncé comme tel). **C** : retouche de la meilleure base (image 1 = résultat, image 2 = produit authentique). **D** (style de référence) : reporté.
- **Hasard :** B0 et B1 en n = 2 chacune, même `seed` de départ ; ordre de présentation caché pour la revue.
- **Coût estimé :** 5 à 6 images à ≈ 0,036 € plus le texte, soit ≈ 0,20–0,25 € ; plafond de tentative 0,60 € et mensuel 5 € inchangés ; aucun appel sans autorisation explicite et sans identifiant de plan recalculé.
- **Rejet d'un résultat :** attribut commercial du produit modifié, doublon ou fragment visible, halo ou découpe visible, ombre incohérente au format de publication. **Inspection à 100 %** des inscriptions, ports et câbles, puis jugement à la taille réelle.
- **Arrêt :** l'échec d'une configuration arrête cette configuration ; il ne prouve pas que l'approche entière est impossible.

### Ordre de la consigne corrigé
1. L'idée publicitaire : quel aspect réel du produit devient désirable, par quelle relation visuelle. 2. La géométrie utile : support, point de contact, hauteur de caméra, direction et qualité de la lumière (compatible avec le produit), espace pour le titre. 3. Les matières. 4. Les invariants (image 1 = seule référence du produit ; liste des inscriptions, ports et câbles de la source à conserver ; aucune inscription **supplémentaire**). 5. Les interdits réellement nécessaires. Une seule langue (anglais), aucun mot creux du type « luxury ».

---

## 11. Étape 0 faite (2026-11-07, gratuite, sans appel) : audit de la photo réelle de la Remax
Photo source 1234 × 1275, fond blanc. Gros plans et mesures : `C:\Users\etaba\nordla-trials\remax\etape0\`.
- **Lumière** : clé venue de la **gauche** (`photo_lr` = +0,105). Les scènes doivent être éclairées par la gauche.
- **Vue** : 3/4 par-dessus, légèrement depuis la gauche. Le dessous n'est **pas photographié** : le contact est une ligne inférée, la base est un V dont la pointe basse est à gauche et dont le bord remonte d'environ 10° vers la droite.
- **Câbles** : une boucle intégrée en haut à gauche (tissée, bleu pâle) et un câble USB-C pendant sous la base (≈ 16 % de la hauteur) : il demande un bord de support devant lequel pendre.
- **À conserver** : « REMAX », « 20000mAh », « 45W » (gris foncé), le trait vertical, l'affichage « 100 % » avec l'éclair vert, l'anneau « FAST CHARGING POWER BANK 20000mAh », les deux ports du dessus (USB-C, USB-A orange), la prise latérale, le connecteur USB-C, la teinte bleu pâle (≈ 210°).
- **Défaut de détourage (nouveau, prouvé)** : 14 073 pixels sont rendus transparents alors que la source n'y est **pas** blanche (pixels entourés par la silhouette) : une bande sous chaque glyphe de « 45W », « REMAX », « 20000mAh » (≈ 3 500 px), sous le texte de l'anneau (≈ 4 200 px), dans les deux ports (≈ 1 800 px) et en haut de la vitre (≈ 2 200 px). Sur fond terracotta ou marine, ces zones laissent passer le décor : c'est l'origine du « relief orange » sous les inscriptions des annonces déjà produites. La règle « fond enclos laissé transparent » ne se vérifie que sur le fond blanc d'origine (erreur 0). Restaurer l'alpha des pixels non blancs enclos supprime l'essentiel, mais laisse de fins liserés d'une ligne autour de certains glyphes et ports. **À corriger avant tout rendu** : c'est un préalable de Q3.
- **Limite du parcours** : la direction choisie ne survit pas à IDEATE (section « Direction retenue » du compte rendu du 2026-11-07).

---

## 12. Bilan de l'essai B0 (2026-11-07, plan `b0-95e42b927af47943`, concept B « Cent pour cent »)
**Ce qui a tourné.** Un appel d'édition, `qwen-image-3.0-pro`, point d'accès de Francfort, périmètre Global, `n` = 2, `size` 1080*1350, `seed` 424242, `prompt_extend` faux (`enable_thinking` non envoyé), une image envoyée (la trame : produit authentique détouré sur gris), aucun appel de texte ni de vision. Coût enregistré **0,07151 €** (table de prix ; la facture se lit dans la console Alibaba), plafond de la tentative 0,10 €, requête `1446fc64-2484-9142-b4a7-f4d7ac2c6b94`, 17,9 s. Sonde d'invocation omise sur décision du propriétaire. Une tentative par plan : le verrou est consommé.

**Résultat sur le produit.** Les sorties brutes sont des publicités convaincantes (mur aubergine, disque de lumière, bloc graphite, câble pendant, ombres douces). Mais le modèle a **redessiné le produit** : plus petit et décalé (échelle 0,88 en v1, 0,92 en v2 par rapport à la trame ; position (316, 446) et (304, 408) pour (276, 362) prévu), texte de l'anneau déformé, ports simplifiés, boucle plus floue. La consigne « position et taille exactes » n'a pas été respectée. Dérive avant restauration, à la vraie pose (corrélation de luminance) : marquages 0,85 / 0,90, anneau 0,95 / 0,97, ports 0,73 / 0,83, boucle 0,49 / 0,27, câble 0,81 / 0,83, base 0,78 / 0,79 (v1 / v2).

**Restauration.** La première version (décalage de ±8 px) a échoué : v1 non retrouvé, v2 collé à la position prévue avec un doublon de la boucle (conservée comme preuve : `run1/restored_vN.png`). La version corrigée cherche la pose réelle (échelle et position) : v1 échelle 0,88 en (316, 446) corrélation 0,976 ; v2 échelle 0,92 en (304, 408) corrélation 0,977 ; pixels authentiques exacts (écart 0 sur les pixels pleinement opaques) ; marquages, texte de l'anneau et ports restitués. Fichiers : `run1/raw_vN.png` (brute, octet pour octet), `run1/restore_fixed/restored_vN.png`, `pair_vN.png`, `crops_vN.png`, `drift_vN.json` ; index et empreintes dans `B0-RESULTATS.json` (dossier de l'essai, hors dépôt).

**Contrôle de v2 restaurée (à 100 % et 300 %).** Aucun reste de silhouette générée visible autour de la boucle, du câble ni de la base. Les contours authentiques sont plus nets que le décor doux ; à 300 %, la pointe métallique du connecteur apparaît pointillée (reflets de la photo). Les couleurs de la bande de bord du détourage ne sont pas plus claires que l'intérieur (0,1 % des pixels de bord plus clairs de plus de 12 niveaux) ; une extension de couleur des bords a été essayée et **rejetée** (elle éclaircit les bords : 47 %). L'ombre de contact et l'ombre du câble dessinées par le modèle restent cohérentes avec la silhouette authentique (écart de contour de 1 à 2 px sous la base). Non mesuré automatiquement : halo, reste de silhouette, cohérence de l'ombre ; jugement à l'œil sur v2 seulement.

**Limites connues.** Pose = échelle uniforme + translation (ni rotation ni perspective) ; seuil de confiance 0,85 calibré sur deux poses réelles et des cas synthétiques. La boucle authentique est plus nette que la scène ; le produit reste éclairé de face alors que le disque brille derrière lui ; aucun étalonnage de lumière appliqué. Le détourage garde l'ancien matte sur 3 px de bord (759 pixels s'écartent de plus de 20 niveaux de la source sur blanc).

**Décisions en attente.** B1 (`prompt_extend` + thinking) ou C (retouche) ; ce qui manque pour passer par le parcours normal de Creator (section 13).

---

## 13. Ce qui manque pour utiliser cette approche depuis le parcours normal de Creator (2026-11-07)
Parcours normal aujourd'hui : FRAME, IDEATE, SELECT, ART_DIRECT, STAGE, scène **sans produit**, compositeur (pixels authentiques + texte), critique, pack de revue. B0 a été lancé à part, avec une consigne écrite à la main. Pour aller vers une annonce HABB complète (titre étayé, composition lisible) il manque, dans l'ordre :
1. **Détourage corrigé dans l'examen de la photo** (`examine_product.py`) : alpha restauré, test sur fond blanc, terracotta et marine. Préalable à tout envoi du produit.
2. **Un mode de scène « produit visible »** dans le moteur de scène : construire la trame (produit + gris), **écrire la consigne à partir du concept, de la direction artistique et de la mise en scène** (au lieu du texte de B0), désactiver dans ce mode le filtre « sans produit », appeler `n` = 2, restaurer à la pose. La direction retenue par le propriétaire doit y arriver intacte (enregistrement « direction validée », travail différé n° 5).
3. **Restauration intégrée au compositeur** : le compositeur colle aujourd'hui le produit à la position prévue. Il doit accepter « image déjà générée + pose (échelle et position) », garder brute et restaurée dans la proposition, et refuser si la corrélation est sous le seuil.
4. **Texte sur l'image restaurée** : la mise en page doit utiliser la silhouette réelle du produit **à la pose retrouvée** et la zone calme demandée au modèle (bas de l'image), mesurer le contraste sur l'image obtenue. Le **titre étayé** existe déjà (garde de titre sur les faits Shopify : 20 000 mAh, jusqu'à 45 W, deux câbles intégrés, trois sorties, 49,00 €) ; il reste à l'appliquer ici et à le faire approuver par le propriétaire.
5. **Contrôles automatiques** : dérive par zone avec seuils figés avant l'essai, contrôle de bord (halo, reste de silhouette), cohérence de l'ombre et de la lumière, doublon ou fragment, texte supplémentaire ; le pack de revue C4 doit montrer brute | restaurée, la pose et la dérive, avec des verdicts manuels séparés.
6. **Autorisations et budget** : une autorisation média par photo source qui couvre les rendus dérivés (la trame contient les pixels du produit) au lieu d'un fichier par trame ; plafond par run ; écriture dans le journal mensuel de Creator ; politique de relance après échec ; région réelle et conservation à vérifier.
7. **Décisions de produit** : B1 (`prompt_extend` + thinking) et C (retouche) ; accepter l'échelle choisie par le modèle (0,88 à 0,92 observée) ou la contraindre ; étalonnage de la lumière du produit (différé, désactivé par défaut) ; produits sans câble ni texte.
8. **Orchestration** : mode choisi par client (opt-in), repli sur le mode actuel, journal des tentatives, tests de non-régression du mode actuel.
