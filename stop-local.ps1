$root = Split-Path -Parent $MyInvocation.MyCommand.Path
$pidFile = Join-Path $root 'docs\data\local-processes.json'
if (-not (Test-Path $pidFile)) { Write-Host 'Askmedi is not running (no process file).'; exit 0 }
try {
    $p = Get-Content $pidFile -Raw | ConvertFrom-Json
    if ($p.api -and (Get-Process -Id ([int]$p.api) -ErrorAction SilentlyContinue)) {
        Stop-Process -Id ([int]$p.api) -Force
        Write-Host 'Askmedi stopped.'
    } else { Write-Host 'Askmedi was not running.' }
} catch { Write-Host "Could not stop Askmedi: $_" }
Remove-Item $pidFile -Force -ErrorAction SilentlyContinue
