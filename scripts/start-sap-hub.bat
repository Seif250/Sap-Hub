@echo off
title SAP Student Hub - Local Server
for %%I in ("%~dp0..") do set "ROOT_DIR=%%~fI"
if exist "%ROOT_DIR%\sap-hub-server.exe" (
  echo Starting SAP Student Hub Local Server (Rust Turbo Engine - Zero Admin)...
  "%ROOT_DIR%\sap-hub-server.exe" --background --port 8787 --open
) else (
  echo Starting SAP Student Hub Local Server (PowerShell fallback)...
  powershell -NoProfile -ExecutionPolicy Bypass -File "%ROOT_DIR%\server\server.ps1" -Port 8787
)
