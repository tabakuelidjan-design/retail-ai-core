# Sauvegardes chiffrées Nordla (copie Railway + copie PC)

## Principe
- Les archives sont **chiffrées pour la clé publique du propriétaire** (RSA-4096 + AES-256-GCM). Les serveurs ne détiennent que cette
  clé publique : ils peuvent sceller une archive, **jamais l'ouvrir**.
- La **clé privée** est un fichier sur le PC du propriétaire, lui-même chiffré par sa **phrase secrète** (scrypt + AES-256-GCM).
- La phrase secrète est **tapée au clavier, sans écho**, uniquement par le propriétaire, uniquement sur son PC (création de la clé et
  ouverture d'une archive). Elle n'est jamais un argument, une variable, un fichier, une ligne de journal ni une entrée d'historique.
- Toute archive se **vérifie sans la phrase secrète** (format, date, clé, aucun octet modifié). L'ouverture vérifie en plus chaque fichier.

## Ce qui est sauvegardé
| Source | Contenu | Où | Fréquence |
|---|---|---|---|
| Base Supabase de production | `pg_dump` format custom des schémas `public`, `auth`, `storage`, `supabase_migrations` | archive `database/nordla-db-*.nbk` | chaque jour (heure UTC réglable) |
| Supabase Storage | tous les objets de tous les compartiments (aujourd'hui : `finance-inbox`, privé) | même archive, `storage/<compartiment>/...` | idem |
| Volume nordla-app (`/app/data/sourcing`) | dossiers Sourcing, photos, espace de travail, Stock & Achats, journaux Core et d'accès, marque, créations | archive `volumes/nordla-app-*.nbk`, scellée par nordla-app | chaque jour |

## Ce qui n'est PAS inclus
- **Volume analytics-app** (`/app/reports`) : rapports recalculés automatiquement à partir de la base.
- **Volume Finance (ancien service de production)** : l'ancien code ne peut pas sceller son volume ; ce service ne doit pas être modifié.
  Filet possible : les sauvegardes de volume natives de Railway (instantanés, non chiffrés par votre clé, non téléchargeables).
- **Variables et secrets Railway**, réglages Supabase (Auth, URL, clés d'API) : à recréer ; leurs noms sont dans les rapports de mise en service.
- **Clés du coffre Supabase (Vault)** : 0 secret aujourd'hui ; un secret du coffre ne serait pas lisible dans un autre projet.
- **Données des boutiques** (Shopify) : la source reste Shopify ; une nouvelle synchronisation les recharge.
- **Données locales des navigateurs** (espace de travail hors ligne) : copiées sur le serveur à chaque synchronisation, donc dans l'archive du volume.
- **Staging** : non sauvegardé (données de test).

## Mise en place (une fois)
1. **Propriétaire, sur son PC** : `node tools/nordla-backup/cli.mjs keygen "%USERPROFILE%\Documents\Nordla-Sauvegardes\cle"`
   (phrase secrète tapée deux fois). Copier `cle-privee-nordla.json` sur une clé USB rangée ailleurs ; noter la phrase secrète sur papier
   et dans un gestionnaire de mots de passe. **Sans le fichier ET la phrase, aucune archive ne s'ouvre.**
2. **Railway, service `nordla-backup`** (production) : Dockerfile `deploy/backup/Dockerfile`, démarrage
   `/app/entrypoint.sh node src/backup/serve.js`, contrôle `/healthz`, volume monté sur `/backups`, domaine Railway.
   Variables : `NORDLA_BACKUP_PUBLIC_KEY` (contenu de `cle-publique-nordla.pem`, public), `SUPABASE_URL`,
   `SUPABASE_SERVICE_ROLE_KEY` (référence au Core), `NORDLA_BACKUP_DATABASE_URL` (chaîne **Session pooler** de Supabase, saisie par le
   propriétaire), `NORDLA_BACKUP_READ_TOKEN` et `NORDLA_BACKUP_PUSH_TOKEN` (deux secrets générés par Railway, différents),
   `NORDLA_BACKUP_KEEP` (14), `NORDLA_BACKUP_HOUR_UTC` (2).
3. **nordla-app** : `NORDLA_BACKUP_PUBLIC_KEY` (même clé publique), `NORDLA_BACKUP_PUSH_URL=http://nordla-backup.railway.internal:<port>`,
   `NORDLA_BACKUP_PUSH_TOKEN` (référence au jeton d'écriture du service), puis redéploiement. Le journal doit dire
   « volume sealed for the owner's public key and sent to the backup service (no passphrase on this server) ».

## Actualiser et vérifier la copie PC
- `powershell -File tools\nordla-backup\Actualiser-Sauvegardes-Nordla.ps1 -ProjetRailway <id du projet>` : télécharge les archives que
  le PC n'a pas encore dans `Documents\Nordla-Sauvegardes\archives\`, vérifie chaque archive (sans phrase secrète). Rien n'est supprimé.
- Le jeton de lecture n'est fourni par `railway run` qu'au processus de téléchargement (ni affiché ni enregistré).

## Prouver qu'une archive est restaurable
- `powershell -File tools\nordla-backup\Exercice-Restauration.ps1` : ouvre la dernière archive de base (phrase tapée), la restaure dans
  un PostgreSQL 17 **local et jetable** (Docker), affiche les lignes par table, puis **efface** les données déchiffrées et la base locale.
- Recommandé : une fois par mois, et après chaque changement de la procédure.

## Restauration réelle (sinistre) — pas à pas
Rien de ce qui suit n'est exécuté tant que vous ne le décidez pas. Tout se prépare **sur votre PC** ; les serveurs ne peuvent jamais ouvrir une archive.

### 0. Préparer (PC)
1. `node tools/nordla-backup/cli.mjs pull "%USERPROFILE%\Documents\Nordla-Sauvegardes\archives"` (via `railway run -s nordla-backup`, voir plus haut) ou, si Railway est perdu, utiliser les archives déjà présentes sur le PC.
2. `node tools/nordla-backup/cli.mjs verify <archive.nbk>` : doit afficher `OK` (sans phrase secrète).
3. Ouvrir : `node tools/nordla-backup/cli.mjs restore <archive.nbk> <dossier vide> --key "%USERPROFILE%\Documents\Nordla-Sauvegardes\cle\cle-privee-nordla.json"` → vous tapez la phrase ; chaque fichier est revérifié (SHA-256) avant d'être écrit ; un dossier non vide est refusé.

### A. Base de données (archive `database/nordla-db-*.nbk`)
Contenu ouvert : `database/nordla.dump` (format custom `pg_dump`, schémas `public`, `auth`, `storage`, `supabase_migrations`) et `storage/<compartiment>/<fichier>`.
1. Créer un **nouveau projet Supabase** (PostgreSQL 17), noter la chaîne de connexion « Session pooler » (saisie par vous, jamais écrite dans un fichier du dépôt).
2. Public (remplace ce qui existe) :
   `pg_restore --no-owner --clean --if-exists --schema=public --exit-on-error -d "<chaîne>" nordla.dump`
3. Identités et fichiers de Storage (les schémas existent déjà dans un projet neuf : données seulement) :
   `pg_restore --no-owner --data-only --schema=auth --schema=storage --exit-on-error -d "<chaîne>" nordla.dump`
4. Fichiers Storage : téléverser `storage/<compartiment>/...` dans le **même compartiment** (tableau de bord Supabase, aujourd'hui `finance-inbox`, quelques fichiers).
5. Réappliquer la configuration Auth (URL du site, redirections, double authentification), mettre à jour `SUPABASE_URL` / clés dans Railway, resynchroniser Shopify.
**Essai sur données fictives (fait, test `DATABASE rehearsal`)** : base source avec `auth.users`, `storage.objects`, `public.merchant_members` et 40 commandes → dump → scellé → ouvert avec clé + phrase → restauré dans une base **neuve de type Supabase** (schémas `auth` / `storage` déjà présents et vides) avec exactement les commandes 2 et 3 → mêmes lignes dans `public`, `auth` et `storage` ; fichier Storage identique.

### B. Fichiers du volume nordla-app (archive `volumes/nordla-app-*.nbk`)
Contenu ouvert : les fichiers de `/app/data/sourcing` (dossiers, photos, espace de travail, Stock & Achats, journaux, marque, créations).
1. Ouvrir sur le PC (étape 0.3) dans un dossier vide, p. ex. `%TEMP%\restauration-volume`.
2. Emballer : `node tools/nordla-backup/cli.mjs volume-pack "%TEMP%estauration-volume" "%TEMP%olume.nvb"` (jamais d'écrasement ; le paquet **n'est pas chiffré** : il ne vit que le temps de la restauration). La commande affiche le **SHA-256 du paquet** et l'**empreinte de l'arborescence** : notez-les.
3. Sur Railway : le service `nordla-app` doit avoir son volume **vide** (nouveau volume ou volume vidé ; ne jamais importer sur un volume qui contient des données). Importer **dans le conteneur**, en deux temps :
   - vérification sans rien écrire : `railway ssh -s nordla-app` puis `node src/backup/volume-import.js - /app/data/sourcing --sha256 <SHA-256 noté> --check < volume.nvb` → doit afficher « Bundle OK » et **la même empreinte** ;
   - import : la même commande sans `--check`. Le script refuse un paquet dont le SHA-256 diffère (transfert coupé ou altéré : rien n'est écrit), refuse un dossier non vide, vérifie le SHA-256 de chaque fichier, refuse tout nom dangereux, n'écrase rien, affiche le nombre de fichiers et **l'empreinte de l'arborescence** (comparez-la à celle notée à l'étape 2).
   **Prérequis non fait et non testé ici** : une clé SSH enregistrée par vous sur votre compte Railway (`railway ssh`), et le passage d'un paquet binaire par ce canal (entrée standard : prouvé en local avec un tube, pas à travers `railway ssh`). Si le canal ne supporte pas l'entrée binaire, le contrôle `--sha256` le détectera avant toute écriture ; il faudra alors un autre moyen de transfert (à décider avec vous). Je ne peux pas l'essayer sans service Railway ni clé : c'est le seul maillon non prouvé.
4. Redémarrer `nordla-app` ; au démarrage le journal doit relire le journal de décisions et le journal d'accès (chaînes revérifiées). Contrôles ensuite : `/healthz` répond ; connexion avec votre compte ; un dossier Sourcing, une photo et le journal de décisions s'ouvrent ; `/healthz/backup` redevient vert après la première sauvegarde suivante.
   **Si quelque chose ne va pas** : ne rien « réparer » dans le volume. Arrêter l'import, vider le volume, recommencer depuis l'archive (l'archive scellée n'est jamais modifiée).
5. Effacer le paquet et le dossier ouvert du PC (`Remove-Item -Recurse -Force`).
**Essai sur données fictives (fait, test `VOLUME rehearsal`)** : dossier de données synthétique (dossier, photo binaire, journal) → scellé par `nordla-app` pour la clé publique seule → vérifié sans phrase → ouvert avec clé + phrase → emballé → importé dans un volume neuf vide → **arborescence identique octet pour octet**. Essai aussi par les **vraies lignes de commande** (paquet envoyé par un tube sur l'entrée standard, comme `railway ssh ... < volume.nvb`) : même empreinte à l'emballage et à l'import ; paquet coupé ou mauvais `--sha256` refusé sans rien écrire ; `--check` n'écrit rien ; second import refusé. Refus prouvés : mauvaise phrase (rien d'écrit), second import (volume non vide), octet modifié, nom dangereux (`../`, chemin absolu, `\`), nom en double, paquet illisible, dossier vide.

### Ce qui reste hors de portée de cette procédure
Variables et secrets Railway, réglages Supabase Auth, volume Finance de l'ancien service, volume Analyses (recalculé). Voir « Ce qui n'est PAS inclus ».

## Stockage et coût prévus pour l'option A (tarifs publics Railway lus le 03/12/2026)
Tarifs publiés (docs.railway.com/reference/pricing/plans, railway.com/pricing) : volume **0,15 $/Go/mois** ; mémoire **10 $/Go/mois** ; CPU **20 $/vCPU/mois** ; sortie réseau **0,05 $/Go** ; trafic du réseau privé : **tarif non publié** (compté 0 ici, à confirmer). Plans : Hobby 5 $ (5 $ d'usage inclus), Pro 20 $ (20 $ d'usage inclus) — l'usage inclus est consommé par l'ensemble du projet.

| Poste | Hypothèse | Coût / mois |
|---|---|---|
| Mémoire du service `nordla-backup` | ~50 Mo en continu (0,05 Go × 10 $) | **0,50 $** |
| Mémoire pendant `pg_dump` | ~0,2 Go, ~5 min/jour (≈ 2,5 h/mois) | 0,01 $ |
| CPU pendant la sauvegarde | ~1 vCPU, ~5 min/jour (≈ 2,5 h/mois) ; inactif ≈ 0 | 0,07 $ |
| Volume `/backups` | 14 archives de base + 14 de volume ; base 27 Mo + Storage 0,3 Mo, volume nordla-app « quelques dizaines de Mo » (compté 60 Mo). Cas prudent sans compression : (30 + 80 Mo) × 14 ≈ 1,5 Go ; cas attendu après compression ≈ 0,3 Go | **0,05 à 0,23 $** |
| Sortie réseau vers votre PC | 4 téléchargements/mois ≤ 0,11 Go chacun ≈ 0,44 Go × 0,05 $ | 0,02 $ |
| Envoi de `nordla-app` vers le service | réseau privé Railway (`*.railway.internal`) | 0 $ (non publié) |
| Supabase (pooler, sauvegardes propres) | déjà inclus dans votre plan | 0 $ |
| Copie PC | ≈ 1,5 Go de disque | 0 € |
| **Total** | | **≈ 0,65 $ à 0,83 $ par mois, plafond prudent 1 $** |

Ce n'est pas un montant facturé « exact » : Railway facture l'usage réel à la seconde. Les postes sont proportionnels : si la taille des données double, seul le poste Volume double (+ 0,05 à 0,23 $). Les chiffres de taille viennent de lectures antérieures (27 Mo de base, 0,3 Mo de Storage) et d'une hypothèse (volume ≤ 60 Mo) : aucune donnée réelle n'a été lue pour ce calcul. Vérification possible une fois le service créé : l'onglet *Usage* du projet Railway après une semaine.

## Clé perdue ou phrase oubliée
- Les archives scellées pour cette clé sont **définitivement illisibles**. Créer une nouvelle clé, remplacer la clé publique dans Railway :
  les nouvelles archives utiliseront la nouvelle clé ; garder l'ancienne clé tant que d'anciennes archives peuvent servir.
