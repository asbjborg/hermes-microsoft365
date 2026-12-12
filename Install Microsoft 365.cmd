@echo off
setlocal
title Microsoft 365 for Hermes Canary
echo Checking the local Hermes Canary profile. Review the Windows prompt before installing.
"%SystemRoot%\System32\WindowsPowerShell\v1.0\powershell.exe" -NoProfile -STA -File "%~dp0scripts\install-hermes.ps1" -Interactive
if errorlevel 1 (
  echo Installation did not finish. Check the message above.
  pause
  exit /b 1
)
