@echo off
title Cero Station
cd /d C:\Cero\02-Cero-Ecosystem-Code

echo.
echo  Starting Cero Station...
echo  - C6 router   http://127.0.0.1:8080
echo  - Carbon White http://127.0.0.1:3000
echo  - Launchpad   http://127.0.0.1:3001/launchpad
echo.

where pnpm >nul 2>&1
if errorlevel 1 (
  echo pnpm not found. Open a new terminal after install, or reinstall Node.
  pause
  exit /b 1
)

start "C6 Router" cmd /k "cd /d C:\Cero\02-Cero-Ecosystem-Code && pnpm --filter @cero/c6-router dev"
timeout /t 2 /nobreak >nul
start "Carbon White" cmd /k "cd /d C:\Cero\02-Cero-Ecosystem-Code && pnpm --filter @cero/carbon-white dev"
timeout /t 2 /nobreak >nul
start "Cero Labs Web" cmd /k "cd /d C:\Cero\02-Cero-Ecosystem-Code && pnpm --filter @cero/cero-labs-web dev"
timeout /t 5 /nobreak >nul
start "" "http://127.0.0.1:3001/launchpad"

echo.
echo  Launchpad should open in your browser.
echo  Keep the three small black windows open while you work.
echo.
pause
