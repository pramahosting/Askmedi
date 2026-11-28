@echo off
cd /d "%~dp0"
if not exist "docs\logs\server.log" (
  echo No logs yet. Start Askmedi with app.cmd first.
  pause
  exit /b 0
)
echo ===== docs\logs\server-error.log (last 40 lines) =====
powershell.exe -NoProfile -Command "if (Test-Path 'docs\logs\server-error.log') { Get-Content 'docs\logs\server-error.log' -Tail 40 }"
echo.
echo ===== docs\logs\server.log (live; press Ctrl+C to close) =====
powershell.exe -NoProfile -Command "Get-Content 'docs\logs\server.log' -Tail 60 -Wait"
