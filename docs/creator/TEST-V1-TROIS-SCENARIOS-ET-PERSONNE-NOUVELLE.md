# Creator V1 — les trois scénarios et le test par une personne qui découvre Nordla

## Définition (retrouvée)
Je n'ai pas retrouvé, dans le dépôt ni dans les archives lues, le texte écrit de la « section 9 » des scénarios. La définition ci-dessous est celle que le propriétaire a rappelée par écrit le 2026-11-08 ; elle n'est ni remplacée ni étendue. À la revue ou à l'export s'ajoutent : revue, acceptation, export, conservation du travail, reprise après défaut.

1. **Un détail essentiel de la direction est perdu avant le rendu** : le signaler avant paiement et permettre une correction.
2. **Un appui incertain** : montrer le recadrage, l'incertitude et une action utile.
3. **Une proposition à retravailler** : conserver produit et brief, puis reprendre l'étape concernée.

## Où chacun vit dans Creator (route `--route ad`)
| Scénario | Ce que fait Creator | Vérifié hors ligne par |
|---|---|---|
| 1 | Avant la seconde autorisation, l'écran montre les quatre propositions, le choix, le **texte exact** envoyé, la **preuve** que chaque décision y figure, ce qui n'est pas envoyé (raisonnement, titre, exclusions coupées par la limite de 500 caractères). Une demande qui se contredit (personne ou main demandée dans la scène alors que le négatif les interdit ; affirmation produit non confirmée) est **refusée avant tout paiement** : le bouton d'autorisation est désactivé et le serveur refuse (409). On peut annuler sans dépense supplémentaire et recommencer, la campagne restant à l'écran. | `creator-ad-route.test.js` ADR-1, ADR-4 ; `creator-ad-route-live.test.js` (aperçu avant paiement) ; `scene-engine.prepare` (affirmation non confirmée) |
| 2 | Le résultat affiche un bloc « À vérifier par vous avant d'accepter » : appui sur le support, support dessiné, contour du produit, chacun avec son statut, ses raisons et **une action utile**, et les **recadrages à 100 % et 300 %**. Si rien n'est signalé, l'écran dit que les contrôles automatiques ne remplacent pas le regard. | `creator-ad-route-live.test.js` (champs, recadrages servis en PNG) ; `creator-c4-review-pack.test.js` (règles du paquet de revue) |
| 3 | « Retravailler » avec une note : le produit, la variante, la **campagne** et le **brief** sont conservés ; une **nouvelle création** attend sa propre autorisation (estimation affichée). Note sur la scène : la proposition retenue est gardée, la **composition est refaite** pour la note (un appel texte), puis une nouvelle image (graine différente) ; note sur une autre idée : le parcours complet reprend avec la note. Le travail précédent reste intact (décision, résultat, images). Note sur le titre ou sa place : retouche locale sans appel payant (existant). | `creator-ad-route-live.test.js` (révision de scène complète) |

## Essais gratuits (déjà prêts)
`npm run creator:live-sim -- --route ad` ouvre l'écran réel sur des fournisseurs **simulés** (aucune dépense, aucun réseau). Les textes et décors y sont des exemples mécaniques : ils servent à voir les écrans et les contrôles, pas à juger l'art.

## Test par une personne qui découvre Nordla (à faire par une vraie personne : non fait)
**Qui** : une personne qui n'a jamais utilisé Nordla, ni vu ce dépôt. **Où** : l'écran simulé (gratuit) d'abord ; le réel seulement avec l'autorisation consolidée du propriétaire. **Durée** : 25 à 30 minutes. L'observateur ne guide pas : il note.

Tâches, données une par une, sans explication préalable :
1. « Créez une annonce pour la gourde noire. Le public : personnes actives qui emportent une boisson partout. » (observer : trouve-t-elle les champs de campagne ? comprend-elle que Nordla propose les idées ?)
2. « Avant de payer, dites-moi ce qui sera envoyé et si quelque chose manque. » (observer : lit-elle les quatre propositions, le texte exact, ce qui n'est pas envoyé ? comprend-elle pourquoi le bouton est désactivé quand il y a un avertissement ?)
3. « Le résultat est prêt. Dites-moi ce que vous vérifieriez avant d'accepter. » (observer : voit-elle l'aperçu téléphone, le bloc « À vérifier », les recadrages ? comprend-elle l'action utile ?)
4. « Vous voulez un décor plus clair : retravaillez, sans perdre le produit ni le brief. » (observer : trouve-t-elle « Retravailler » ? voit-elle que produit et campagne sont conservés et qu'une nouvelle autorisation est demandée ?)
5. « Acceptez puis exportez le résultat. Fermez l'écran, rouvrez-le : retrouvez votre travail. » (observer : exporte-t-elle ? retrouve-t-elle les deux créations ?)
6. Si possible, **interrompre** le serveur pendant une création : au retour, le travail interrompu doit être marqué et rien de payé en double.

À noter : tâches réussies seules / avec aide / échouées, phrases d'hésitation, mots non compris, étape où elle s'arrête, ce qu'elle croit que Nordla a fait seule, ce qu'elle croit avoir dû écrire elle-même. Critère : elle accomplit 1 à 5 sans aide sur l'essentiel, et ne croit pas avoir dû écrire d'idée ni de consigne d'image.

**Cette session ne peut pas déclarer ce test effectué : il exige une vraie personne.**
