# Nordla - comparaison des modeles des agents Croissance (chantier 2). A lancer par le proprietaire, apres son GO explicite.
# Demande les cles API sans les afficher, les garde dans ce seul processus, lance la comparaison, puis les efface.
# Usage : powershell -NoProfile -ExecutionPolicy Bypass -File scripts\growth-agent-compare.ps1 -Cases <cas.json> -MaxUsd <plafond> -Out <dossier> [-Sample]
param(
  [Parameter(Mandatory = $true)][string]$Cases,
  [Parameter(Mandatory = $true)][double]$MaxUsd,
  [Parameter(Mandatory = $true)][string]$Out,
  [switch]$Sample
)
$ErrorActionPreference = 'Stop'
$repo = Split-Path -Parent (Split-Path -Parent $MyInvocation.MyCommand.Path)

function Read-SecretKey([string]$label) {
  Write-Host "Collez la cle API $label (elle ne sera pas affichee), puis Entree :"
  $sec = Read-Host -AsSecureString
  $bstr = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($sec)
  try { return [Runtime.InteropServices.Marshal]::PtrToStringBSTR($bstr) } finally { [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($bstr) }
}

Write-Host "Nordla - comparaison des modeles. Plafond de depense de cette comparaison : $MaxUsd USD."
$env:GROWTH_AI_API_KEY = Read-SecretKey 'Anthropic (projet de test, avec limite de depense)'
$env:GROWTH_AI_OPENAI_API_KEY = Read-SecretKey 'OpenAI (projet de test, avec limite de budget)'
try {
  Push-Location $repo
  $argsList = @('scripts/growth-agent-compare.mjs', '--run', $Cases, '--max-usd', "$MaxUsd", '--out', $Out)
  if ($Sample) { $argsList += '--sample' }
  node @argsList
} finally {
  Pop-Location
  Remove-Item Env:\GROWTH_AI_API_KEY -ErrorAction SilentlyContinue
  Remove-Item Env:\GROWTH_AI_OPENAI_API_KEY -ErrorAction SilentlyContinue
  Write-Host 'Termine. Les cles ont ete retirees de cette session.'
}
