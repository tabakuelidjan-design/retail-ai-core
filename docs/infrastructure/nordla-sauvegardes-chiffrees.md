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

## Restauration réelle (sinistre)
- **Base** : nouveau projet Supabase (PostgreSQL 17) → `pg_restore --no-owner --no-privileges --clean --if-exists --schema=public` puis
  `pg_restore --data-only --schema=auth --schema=storage` (ces schémas existent déjà dans un projet Supabase) → réappliquer la
  configuration Auth → resynchroniser Shopify.
- **Fichiers Storage** : présents en clair dans l'archive ouverte (`storage/...`) ; à téléverser dans le même compartiment.
- **Volume nordla-app** : les fichiers ouverts sont lisibles sur le PC (JSON, photos) ; leur retour dans un volume Railway demande une
  étape manuelle encore à outiller (mode d'import), à décider avant d'en avoir besoin.

## Stockage et coût estimés (tarifs publics Railway à confirmer)
- Base aujourd'hui : 27 Mo en place → dump compressé de quelques Mo ; Storage : 0,3 Mo ; volume nordla-app : quelques dizaines de Mo au plus.
- 14 archives de chaque sorte : moins de **~1,5 Go** sur le volume `/backups` → environ **0,25 $/mois** (0,15 $/Go/mois).
- Service toujours actif, ~50 Mo de mémoire, quasi aucun calcul : environ **0,5 à 1 $/mois** ; téléchargements vers le PC : quelques centimes.
- **Total estimé : ~1 à 2 $/mois.** Le plan Pro de Supabase garde en plus ses propres sauvegardes quotidiennes (gérées par Supabase).

## Clé perdue ou phrase oubliée
- Les archives scellées pour cette clé sont **définitivement illisibles**. Créer une nouvelle clé, remplacer la clé publique dans Railway :
  les nouvelles archives utiliseront la nouvelle clé ; garder l'ancienne clé tant que d'anciennes archives peuvent servir.
