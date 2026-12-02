# Copie PC des sauvegardes Nordla : télécharge les archives CHIFFRÉES que ce PC n'a pas encore, puis les vérifie (sans phrase secrète).
# Le jeton de lecture est fourni par `railway run` au seul processus de téléchargement : il n'est ni affiché, ni écrit, ni gardé.
# Aucune archive n'est ouverte ici : pour cela, voir Exercice-Restauration.ps1.
param(
  [Parameter(Mandatory = $true)][string]$ProjetRailway,
  [string]$Dossier = (Join-Path $env:USERPROFILE 'Documents\Nordla-Sauvegardes'),
  [string]$Service = 'nordla-backup',
  [string]$Environnement = 'production'
)
$ErrorActionPreference = 'Stop'
$cli = Join-Path $PSScriptRoot 'cli.mjs'
$archives = Join-Path $Dossier 'archives'
New-Item -ItemType Directory -Force -Path $archives | Out-Null
Write-Host "Téléchargement des nouvelles archives chiffrées vers $archives ..."
railway run -p $ProjetRailway -e $Environnement -s $Service -- node $cli pull $archives
if ($LASTEXITCODE -ne 0) { throw 'Téléchargement refusé ou incomplet : rien n''a été supprimé sur ce PC.' }
Write-Host 'Vérification de toutes les archives présentes sur ce PC (sans phrase secrète) ...'
node $cli verify $archives
if ($LASTEXITCODE -ne 0) { throw 'Au moins une archive est endommagée : voir les lignes BAD ci-dessus.' }
Write-Host 'Copie PC à jour et vérifiée.'
