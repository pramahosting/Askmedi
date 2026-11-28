@echo off
rem Applies ADMIN_EMAIL / ADMIN_PASSWORD from .env to the existing database.
cd /d "%~dp0"
echo Stopping Askmedi (if it is running)...
powershell.exe -NoProfile -ExecutionPolicy Bypass -File "%~dp0stop-local.ps1"
cd backend
node src\resetAdmin.js
cd ..
echo.
echo Now start Askmedi again with app.cmd
pause
