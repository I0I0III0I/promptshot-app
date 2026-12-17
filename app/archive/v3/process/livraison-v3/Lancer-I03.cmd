@echo off
setlocal
powershell.exe -NoLogo -NoProfile -ExecutionPolicy Bypass -File "%~dp0Lancer-I03.ps1"
if errorlevel 1 pause
endlocal
