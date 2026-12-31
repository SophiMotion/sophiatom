@echo off
cd /d "%~dp0"
where node >nul 2>nul
if errorlevel 1 (
  echo Node.js 22 is required for the local preview.
  pause
  exit /b 1
)
if not exist "dist\index.html" (
  echo Run npm ci and npm run build:desktop before opening the preview.
  pause
  exit /b 1
)
node scripts\serve.mjs --open --flash
if errorlevel 1 pause
