@echo off
setlocal
cd /d "%~dp0"
title Askmedi
if not exist "backend\src\server.js" goto NO_PROJECT
if not exist "frontend\package.json" goto NO_PROJECT
where node >nul 2>nul
if errorlevel 1 goto NO_NODE
for /f "tokens=1 delims=." %%v in ('node -p "process.versions.node"') do set NODE_MAJOR=%%v
if %NODE_MAJOR% LSS 20 goto OLD_NODE
if not exist "docs\data" mkdir "docs\data"
if not exist "docs\logs" mkdir "docs\logs"
powershell.exe -NoProfile -ExecutionPolicy Bypass -File "%~dp0start-local.ps1" %*
if errorlevel 1 (
  echo.
  echo Local startup did not complete. Review the messages above and the docs\logs folder.
  pause
  exit /b 1
)
echo.
echo Askmedi is running at http://localhost:8000
echo Administrator sign-in: admin@askmedi.local / admin12345  (change it under My account)
echo Use app-stop.cmd to stop it and app-logs.cmd to see the logs.
endlocal
exit /b 0

:NO_PROJECT
echo [ERROR] The full project was not extracted. Run app.cmd from the Askmedi folder.
goto FAIL
:NO_NODE
echo [ERROR] Node.js 20 or later is required. Install the LTS version from https://nodejs.org and retry.
goto FAIL
:OLD_NODE
echo [ERROR] Node.js 20 or later is required. Current major version is %NODE_MAJOR%. Install the LTS version from https://nodejs.org
goto FAIL
:FAIL
echo.
pause
exit /b 1
