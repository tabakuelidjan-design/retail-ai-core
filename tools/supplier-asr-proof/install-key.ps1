# Installs the Soniox API key for the supplier ASR proof WITHOUT ever displaying it.
#   powershell -ExecutionPolicy Bypass -File tools\supplier-asr-proof\install-key.ps1
# - the key is typed or pasted at a hidden prompt (nothing is echoed, nothing goes in the shell history or in the chat);
# - it is written to %USERPROFILE%\.nordla\supplier-asr.env, OUTSIDE the repository, readable only by your Windows account;
# - afterwards `node tools/supplier-asr-proof/run.mjs --check-key` reports "present, N characters" and never the value.
# Optional EU region (after Soniox approves it in the console): add a second line  SONIOX_API_BASE=https://api.eu.soniox.com  to the same file.
# To remove the key: delete the file, and revoke the key in the Soniox console (API Keys).
param(
  [string]$Path = (Join-Path $env:USERPROFILE '.nordla\supplier-asr.env'),
  [string]$KeyFromEnv = ''   # automated tests only: name of an environment variable holding a DUMMY key
)
$ErrorActionPreference = 'Stop'
$dir = Split-Path -Parent $Path
New-Item -ItemType Directory -Force -Path $dir | Out-Null
$me = "$env:USERDOMAIN\$env:USERNAME"
& icacls $dir /inheritance:r /grant:r "${me}:(OI)(CI)F" | Out-Null

if ($KeyFromEnv) { $plain = [Environment]::GetEnvironmentVariable($KeyFromEnv) }
else {
  $secure = Read-Host 'Collez la cle Soniox (rien ne s affiche), puis Entree' -AsSecureString
  $bstr = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($secure)
  try { $plain = [Runtime.InteropServices.Marshal]::PtrToStringBSTR($bstr) } finally { [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($bstr) }
}
if ($plain -notmatch '^\S{16,}$') { throw 'La valeur saisie ne ressemble pas a une cle (16 caracteres minimum, sans espace). Rien n a ete ecrit.' }

$existing = ''
if (Test-Path $Path) { $existing = (Get-Content -Raw $Path) -replace '(?m)^SONIOX_API_KEY=.*\r?\n?', '' }
[IO.File]::WriteAllText($Path, "SONIOX_API_KEY=$plain`r`n$existing", (New-Object Text.UTF8Encoding $false))
& icacls $Path /inheritance:r /grant:r "${me}:(R,W)" | Out-Null
$n = $plain.Length
Remove-Variable plain, secure -ErrorAction SilentlyContinue
Write-Host "Cle installee ($n caracteres) dans $Path - lisible par votre compte seulement. Valeur jamais affichee."
