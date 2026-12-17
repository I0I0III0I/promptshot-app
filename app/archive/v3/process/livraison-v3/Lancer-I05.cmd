@echo off
setlocal
powershell.exe -NoLogo -NoProfile -ExecutionPolicy Bypass -File "%~dp0Lancer-I05.ps1"
if errorlevel 1 pause
endlocal
