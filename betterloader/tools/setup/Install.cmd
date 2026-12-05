@echo off
setlocal DisableDelayedExpansion
"%SystemRoot%\System32\WindowsPowerShell\v1.0\powershell.exe" -NoLogo -NoProfile -File "%~dp0Install.ps1" -Action Menu
set "setup_result=%ERRORLEVEL%"
pause
exit /b %setup_result%
