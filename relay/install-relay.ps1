# CHOOB TUBE WEB relay installer.
# Run with:  powershell -ExecutionPolicy Bypass -File install-relay.ps1
# Copies this folder to the desktop created-apps path, writes secrets (DPAPI),
# adds a Startup shortcut, and starts the relay. Never prints secret values.
param(
  [string]$Dest = "C:\Users\jacob\OneDrive\Desktop\created apps\CHOOB TUBE Web\relay",
  [string]$SecretsIn = "",
  [switch]$Lan,
  [int]$Port = 8766,
  [switch]$NoStart
)
$ErrorActionPreference = 'Stop'
$here = Split-Path -Parent $MyInvocation.MyCommand.Path
function Info($m) { Write-Host $m }

# Find pythonw / pyw
$pyw = (Get-Command pyw.exe -ErrorAction SilentlyContinue).Source
$pyArgs = "-3 choob_tube_relay.pyw"
if (-not $pyw) {
  $pyw = (Get-Command pythonw.exe -ErrorAction SilentlyContinue).Source
  $pyArgs = "choob_tube_relay.pyw"
}
if (-not $pyw) {
  Write-Host "Python (pyw.exe / pythonw.exe) was not found. Install it from https://www.python.org/downloads/ and run this again."
  exit 1
}

New-Item -ItemType Directory -Force -Path $Dest | Out-Null
# Copy code + site; do not overwrite an existing secrets file already on the PC
$copy = @("choob_tube_relay.py", "choob_tube_relay.pyw", "install-relay.ps1", "config.example.json", "secrets.example.json")
foreach ($f in $copy) {
  $src = Join-Path $here $f
  $dst = Join-Path $Dest $f
  if ((Test-Path -LiteralPath $src) -and ($src -ne $dst)) { Copy-Item -LiteralPath $src -Destination $dst -Force }
}
$siteSrc = Join-Path $here "site"
$siteDest = Join-Path $Dest "site"
if ((Test-Path -LiteralPath $siteSrc) -and ($siteSrc -ne $siteDest)) {
  New-Item -ItemType Directory -Force -Path $siteDest | Out-Null
  Copy-Item -Path (Join-Path $siteSrc "*") -Destination $siteDest -Recurse -Force
}

$config = @{ bind = $(if ($Lan) { "0.0.0.0" } else { "127.0.0.1" }); port = $Port; lan = [bool]$Lan; site_dir = "site" }
$configPath = Join-Path $Dest "config.json"
($config | ConvertTo-Json) | Set-Content -LiteralPath $configPath -Encoding UTF8
Info "Wrote config.json (bind=$($config.bind) port=$Port)."

# Secrets: use a provided file, or an already-installed secrets.dpapi / secrets.json, or prompt.
Add-Type -AssemblyName System.Security
function Protect-SecretsFile([string]$jsonPath, [string]$destDpapi) {
  $bytes = [System.IO.File]::ReadAllBytes($jsonPath)
  $prot = [System.Security.Cryptography.ProtectedData]::Protect($bytes, $null, [System.Security.Cryptography.DataProtectionScope]::CurrentUser)
  [System.IO.File]::WriteAllBytes($destDpapi, $prot)
}

$dpapi = Join-Path $Dest "secrets.dpapi"
$plainDest = Join-Path $Dest "secrets.json"
$needSecrets = -not (Test-Path -LiteralPath $dpapi)
if ($SecretsIn -and (Test-Path -LiteralPath $SecretsIn)) {
  Protect-SecretsFile $SecretsIn $dpapi
  Info "Stored secrets with DPAPI (CurrentUser)."
  $needSecrets = $false
} elseif ((Test-Path -LiteralPath $plainDest) -and $needSecrets) {
  Protect-SecretsFile $plainDest $dpapi
  Info "Encrypted existing secrets.json with DPAPI (CurrentUser)."
  $needSecrets = $false
}
if ($needSecrets) {
  Info "No secrets file found. Enter the page PIN, playlist link and guide link. They stay on this PC."
  $pin = Read-Host "Page PIN"
  $m3u = Read-Host "M3U playlist link"
  $epg = Read-Host "XMLTV guide link (optional)"
  $key = -join ((1..32) | ForEach-Object { "{0:x2}" -f (Get-Random -Maximum 256) })
  $tok = -join ((1..32) | ForEach-Object { "{0:x2}" -f (Get-Random -Maximum 256) })
  $obj = @{ page_pin = $pin; m3u_url = $m3u; epg_url = $epg; relay_key = $key; token = $tok }
  $tmp = Join-Path $env:TEMP ("ctw-secrets-" + [guid]::NewGuid().ToString() + ".json")
  ($obj | ConvertTo-Json) | Set-Content -LiteralPath $tmp -Encoding UTF8
  Protect-SecretsFile $tmp $dpapi
  Remove-Item -LiteralPath $tmp -Force -ErrorAction SilentlyContinue
  Info "Stored secrets with DPAPI (CurrentUser)."
}

# Startup shortcut (same style as Media Grappler: pyw, no console)
$startup = [Environment]::GetFolderPath('Startup')
$ws = New-Object -ComObject WScript.Shell
$lnkPath = Join-Path $startup "CHOOB TUBE Web Relay.lnk"
$lnk = $ws.CreateShortcut($lnkPath)
$lnk.TargetPath = $pyw
$lnk.Arguments = $pyArgs
$lnk.WorkingDirectory = $Dest
$lnk.WindowStyle = 7
$lnk.Description = "CHOOB TUBE WEB local relay (127.0.0.1:$Port)"
$ico = Join-Path $Dest "site\assets\icon-192.png"
# .png is not a valid shortcut icon; use a shell icon
$lnk.IconLocation = "$env:SystemRoot\System32\shell32.dll,165"
$lnk.Save()
Info "Startup shortcut: $lnkPath"

if (-not $NoStart) {
  # stop a previous copy on this port if we can find a pid file
  $pidFile = Join-Path $Dest "relay.pid"
  if (Test-Path -LiteralPath $pidFile) {
    $old = Get-Content -LiteralPath $pidFile -ErrorAction SilentlyContinue
    if ($old) { Stop-Process -Id $old -Force -ErrorAction SilentlyContinue }
  }
  $proc = Start-Process -FilePath $pyw -ArgumentList $pyArgs -WorkingDirectory $Dest -WindowStyle Hidden -PassThru
  $proc.Id | Set-Content -LiteralPath $pidFile
  $ok = $false
  for ($i = 0; $i -lt 20; $i++) {
    Start-Sleep -Milliseconds 400
    try {
      $r = Invoke-WebRequest -UseBasicParsing -Uri "http://127.0.0.1:$Port/v1/health" -TimeoutSec 2
      if ($r.StatusCode -eq 200) { $ok = $true; break }
    } catch {}
  }
  if ($ok) { Info "Relay is up: http://127.0.0.1:$Port/" } else { Info "Relay started (pid $($proc.Id)) but health did not answer yet. Open http://127.0.0.1:$Port/ after a moment." }
} else {
  Info "Not started (--NoStart). Start later with: `"$pyw`" $pyArgs"
}
Info "Open on this PC: http://127.0.0.1:$Port/"
