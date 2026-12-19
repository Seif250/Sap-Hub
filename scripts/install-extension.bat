@echo off
title Install Extension Helper - SAP Student Hub
for %%I in ("%~dp0..") do set "ROOT_DIR=%%~fI"
set "EXT_DIR=%ROOT_DIR%\extension"

if not exist "%EXT_DIR%\manifest.json" (
  echo ERROR: extension folder not found at "%EXT_DIR%".
  pause
  exit /b 1
)

powershell -NoProfile -Command "Set-Clipboard -Value $env:EXT_DIR"

where msedge >nul 2>&1
if %ERRORLEVEL% EQU 0 (
  start "" msedge "edge://extensions"
) else (
  start "" chrome "chrome://extensions"
)

echo =========================================================
echo   SAP Student Hub Extension Helper
echo =========================================================
echo.
echo The extension folder path has been COPIED to your Clipboard:
echo   %EXT_DIR%
echo.
echo Finish in 3 clicks (takes ~5 seconds):
echo   1. Enable "Developer mode" on the extensions page that just opened.
echo   2. Click "Load unpacked".
echo   3. Press Ctrl + V in the folder box and press Enter.
echo.
echo Tip: If you want ZERO browser extension, just double-click sap-hub-app.exe!
echo =========================================================
pause
