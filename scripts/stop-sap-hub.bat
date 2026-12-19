@echo off
title Stop SAP Student Hub
echo Stopping SAP Student Hub background server...
powershell -NoProfile -Command "try { Invoke-RestMethod -Uri 'http://127.0.0.1:8787/api/shutdown' -Method POST -TimeoutSec 2 | Out-Null } catch {}; Get-CimInstance Win32_Process -ErrorAction SilentlyContinue | Where-Object { ($_.Name -eq 'powershell.exe' -or $_.Name -eq 'pwsh.exe') -and $_.CommandLine -match 'server\.ps1' } | ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue }"
echo Done! SAP Student Hub server has been stopped.
timeout /t 2 >nul
