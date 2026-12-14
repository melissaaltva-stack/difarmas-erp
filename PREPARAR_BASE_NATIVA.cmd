@echo off
setlocal
cd /d "%~dp0"
set "NODE_OPTIONS="
set "NODE_PATH="
set "FARMI_PG_BIN="
echo SOLO para una base nueva de Farmi Native. No importa ni reemplaza bases existentes.
choice /C SN /M "Preparar nueva base local"
if errorlevel 2 exit /b 1
"%~dp0runtime\node.exe" "%~dp0native\launcher.mjs" desktop-prepare
set "RESULT=%ERRORLEVEL%"
pause
exit /b %RESULT%
