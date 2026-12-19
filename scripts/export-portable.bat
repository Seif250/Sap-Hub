@echo off
title Export Portable Package - SAP Student Hub
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0export-portable.ps1"
pause
