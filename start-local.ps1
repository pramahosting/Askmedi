# Starts Askmedi on this Windows computer: installs packages on first launch, builds the
# web app, starts the API (which also serves the web app) on http://localhost:8000 and
# opens the browser. Use  app.cmd -Rebuild  to force a fresh web build.
param([switch]$Rebuild)
$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $MyInvocation.MyCommand.Path
Set-Location $root
$logDir = Join-Path $root 'docs\logs'
$runDir = Join-Path $root 'docs\data'          # only the process id lives here (safe to delete)
# Your database is kept OUTSIDE the app folder, so replacing the app with a new version never touches it.
if ($env:ASKMEDI_DATA_DIR) { $dataDir = $env:ASKMEDI_DATA_DIR }
elseif ($env:LOCALAPPDATA) { $dataDir = Join-Path $env:LOCALAPPDATA 'Askmedi\data' }
else { $dataDir = Join-Path $HOME '.askmedi\data' }
New-Item -ItemType Directory -Force -Path $logDir,$runDir,$dataDir | Out-Null

$node = (Get-Command node.exe -ErrorAction Stop).Source
$npm = Get-Command npm.cmd -ErrorAction SilentlyContinue
if (-not $npm) { throw 'npm was not found. Repair the Node.js installation and retry.' }

function Install-Packages($dir, $label) {
    $lock = Join-Path $dir 'package.json'
    $hash = (Get-FileHash -Algorithm SHA256 $lock).Hash
    $stamp = Join-Path $dir 'node_modules\.askmedi-installed'
    if (-not (Test-Path $stamp) -or (Get-Content $stamp -Raw).Trim() -ne $hash) {
        Write-Host "[SETUP] Installing $label packages (first launch needs internet)..."
        Push-Location $dir
        try {
            & $npm.Source install --no-audit --no-fund | Out-Host
            if ($LASTEXITCODE -ne 0) { throw "$label package installation failed. Check internet access." }
        } finally { Pop-Location }
        Set-Content -Path $stamp -Value $hash -Encoding ASCII
        return $true
    }
    return $false
}

$backendDir = Join-Path $root 'backend'
$frontendDir = Join-Path $root 'frontend'
Install-Packages $backendDir 'server' | Out-Null
$frontChanged = Install-Packages $frontendDir 'web app'

# Build the web app when it is missing, when its source changed, or when asked.
$dist = Join-Path $frontendDir 'dist\index.html'
$srcStamp = Join-Path $runDir 'web-build.stamp'
$latest = (Get-ChildItem -Recurse -File (Join-Path $frontendDir 'src'), (Join-Path $frontendDir 'index.html') | Sort-Object LastWriteTimeUtc -Descending | Select-Object -First 1).LastWriteTimeUtc.Ticks
if ($Rebuild -or $frontChanged -or -not (Test-Path $dist) -or -not (Test-Path $srcStamp) -or (Get-Content $srcStamp -Raw).Trim() -ne "$latest") {
    Write-Host '[SETUP] Building the web app...'
    Push-Location $frontendDir
    try {
        $vite = Join-Path $frontendDir 'node_modules\vite\bin\vite.js'
        $b = Start-Process -FilePath $node -ArgumentList "`"$vite`" build" -WorkingDirectory $frontendDir -NoNewWindow -Wait -PassThru `
            -RedirectStandardOutput (Join-Path $logDir 'web-build.log') -RedirectStandardError (Join-Path $logDir 'web-build-error.log')
        if ($b.ExitCode -ne 0) { throw 'The web app build failed. See docs\logs\web-build-error.log.' }
    } finally { Pop-Location }
    Set-Content -Path $srcStamp -Value "$latest" -Encoding ASCII
}

# Stop a copy that is already running.
$pidFile = Join-Path $runDir 'local-processes.json'
if (Test-Path $pidFile) {
    try {
        $old = Get-Content $pidFile -Raw | ConvertFrom-Json
        if ($old.api -and (Get-Process -Id ([int]$old.api) -ErrorAction SilentlyContinue)) { Stop-Process -Id ([int]$old.api) -Force -ErrorAction SilentlyContinue; Start-Sleep -Seconds 1 }
    } catch { }
}

# Database: a DATABASE_URL in .env (Neon, Northflank, local PostgreSQL) is used as it is.
# Without one, an embedded PostgreSQL (PGlite) is kept in your data folder; nothing to install.
$envFile = Join-Path $root '.env'
$extDb = $false
if (Test-Path $envFile) { foreach ($line in Get-Content -LiteralPath $envFile) { if ($line -match '^\s*DATABASE_URL\s*=\s*postgres') { $extDb = $true } } }
if ($extDb) { Write-Host '[SETUP] Using the PostgreSQL database from .env.' }
else { Write-Host "[SETUP] Using the built-in database in $dataDir\pgdata" }

$env:ASKMEDI_DATA_DIR = $dataDir
$env:WEB_DIR = Join-Path $frontendDir 'dist'
if (-not $env:PORT) { $env:PORT = '8000' }
$env:FRONTEND_ORIGIN = "http://localhost:$($env:PORT)"
$env:HOSTED = 'false'

Write-Host '[START] Starting Askmedi...'
$apiProc = Start-Process -FilePath $node -ArgumentList 'src\server.js' -WorkingDirectory $backendDir -WindowStyle Hidden -PassThru `
    -RedirectStandardOutput (Join-Path $logDir 'server.log') -RedirectStandardError (Join-Path $logDir 'server-error.log')
@{ api = $apiProc.Id } | ConvertTo-Json | Set-Content -Encoding UTF8 $pidFile

$deadline = (Get-Date).AddMinutes(3)
$ready = $false
while ((Get-Date) -lt $deadline) {
    if ($apiProc.HasExited) { throw 'The server stopped during startup. See docs\logs\server-error.log and docs\logs\server.log.' }
    try {
        $health = Invoke-RestMethod -Uri "http://127.0.0.1:$($env:PORT)/api/v1/health?deep=1" -TimeoutSec 2
        if ($health.ok) { $ready = $true; break }
    } catch { }
    Start-Sleep -Seconds 2
}
if (-not $ready) { throw 'Askmedi did not become ready in three minutes. Review the docs\logs folder.' }
Write-Host "[READY] Opening http://localhost:$($env:PORT)/ ..."
Start-Process -FilePath "http://localhost:$($env:PORT)/"
