@echo off
title Disable Startup - SAP Student Hub
echo Removing SAP Student Hub from Windows Startup Apps...
powershell -NoProfile -Command "$p = Join-Path ([Environment]::GetFolderPath('Startup')) 'SAP Student Hub.lnk'; if (Test-Path $p) { Remove-Item $p -Force; Write-Host 'Removed from Startup:' $p -ForegroundColor Green } else { Write-Host 'Not found in Startup folder.' -ForegroundColor Yellow }"
echo.
set /p STOP_NOW="Stop the running background server too? (Y/N): "
if /i "%STOP_NOW%"=="Y" (
  powershell -NoProfile -Command "try { Invoke-RestMethod -Uri 'http://127.0.0.1:8787/api/shutdown' -Method POST -TimeoutSec 2 | Out-Null; Write-Host 'Server stopped.' -ForegroundColor Green } catch { Write-Host 'Server was not running.' -ForegroundColor Gray }"
)
pause
