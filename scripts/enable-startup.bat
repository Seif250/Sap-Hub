@echo off
title Enable Startup - SAP Student Hub
for %%I in ("%~dp0..") do set "APP_DIR=%%~fI"

if not exist "%APP_DIR%\sap-hub-server.exe" (
  echo ERROR: sap-hub-server.exe was not found in "%APP_DIR%".
  pause
  exit /b 1
)

echo Adding SAP Student Hub to Windows Startup Apps (Zero Admin)...
powershell -NoProfile -Command "$ws = New-Object -ComObject WScript.Shell; $startup = [Environment]::GetFolderPath('Startup'); $lnk = $ws.CreateShortcut((Join-Path $startup 'SAP Student Hub.lnk')); $lnk.TargetPath = (Join-Path $env:APP_DIR 'sap-hub-server.exe'); $lnk.Arguments = '--background --port 8787'; $lnk.WorkingDirectory = $env:APP_DIR; $lnk.Description = 'SAP Student Hub Local Turbo Server'; $lnk.Save(); Write-Host 'Created:' $lnk.FullName -ForegroundColor Green"

echo Starting SAP Student Hub silently in the background now...
"%APP_DIR%\sap-hub-server.exe" --background --port 8787

echo.
echo Done! SAP Student Hub will now start silently every time you sign in to Windows.
echo You can see or toggle it anytime in: Settings ^> Apps ^> Startup (or Task Manager ^> Startup apps).
echo To remove it later, double-click scripts\disable-startup.bat.
pause
