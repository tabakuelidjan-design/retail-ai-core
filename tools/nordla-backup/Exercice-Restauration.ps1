# Exercice de restauration, sur CE PC uniquement : ouvre la dernière archive de base de données (phrase secrète tapée au clavier,
# jamais affichée), la restaure dans un PostgreSQL 17 local et jetable (Docker), compte les lignes, puis efface tout ce qui a été déchiffré.
# Rien n'est envoyé nulle part. Une base de production n'est jamais touchée.
param(
  [string]$Dossier = (Join-Path $env:USERPROFILE 'Documents\Nordla-Sauvegardes'),
  [string]$Cle = (Join-Path $env:USERPROFILE 'Documents\Nordla-Sauvegardes\cle\cle-privee-nordla.json')
)
$ErrorActionPreference = 'Stop'
$cli = Join-Path $PSScriptRoot 'cli.mjs'
$derniere = Get-ChildItem -Path (Join-Path $Dossier 'archives\database') -Filter '*.nbk' | Sort-Object Name | Select-Object -Last 1
if (-not $derniere) { throw 'Aucune archive de base de données sur ce PC : lancez d''abord Actualiser-Sauvegardes-Nordla.ps1.' }
$travail = Join-Path $env:TEMP ("nordla-exercice-" + [guid]::NewGuid().ToString('N'))
$conteneur = 'nordla-exercice-restauration'
$mdp = [guid]::NewGuid().ToString('N')   # mot de passe jetable de la base locale, jamais réutilisé
try {
  Write-Host "Archive : $($derniere.Name)"
  node $cli restore $derniere.FullName $travail --key $Cle
  if ($LASTEXITCODE -ne 0) { throw 'Ouverture refusée (phrase secrète, clé ou archive) : rien n''a été écrit.' }
  docker run -d --rm --name $conteneur -e "POSTGRES_PASSWORD=$mdp" postgres:17 | Out-Null
  for ($i = 0; $i -lt 60; $i++) { docker exec $conteneur pg_isready -U postgres *> $null; if ($LASTEXITCODE -eq 0) { break }; Start-Sleep -Seconds 1 }
  Start-Sleep -Seconds 2
  docker exec $conteneur psql -U postgres -c 'create database exercice' | Out-Null
  # les rôles que les règles d'accès Supabase nomment (sans droit de connexion) : la restauration locale les retrouve
  docker exec $conteneur psql -U postgres -d exercice -c 'create role anon nologin; create role authenticated nologin; create role service_role nologin; create role authenticator nologin; create role supabase_auth_admin nologin; create role supabase_storage_admin nologin;' | Out-Null
  docker cp (Join-Path $travail 'database\nordla.dump') "${conteneur}:/tmp/nordla.dump"
  # base locale vierge : --clean --if-exists remplace les schémas créés par défaut ; les objets propres à Supabase absents ici sont signalés, pas bloquants
  docker exec $conteneur pg_restore -U postgres -d exercice --no-owner --no-privileges --clean --if-exists /tmp/nordla.dump
  Write-Host 'Lignes restaurées par table (schéma public) :'
  docker exec $conteneur psql -U postgres -d exercice -At -c "select relname || ' : ' || n_live_tup from pg_stat_user_tables where schemaname = 'public' order by relname"
  Write-Host 'Exercice terminé : comparez ces nombres avec la base de production si besoin.'
} finally {
  docker rm -f $conteneur *> $null
  if (Test-Path $travail) { Remove-Item -Recurse -Force -Path $travail }
  Write-Host 'Données déchiffrées et base locale effacées.'
}
