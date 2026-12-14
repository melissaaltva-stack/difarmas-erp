@echo off
setlocal
cd /d "%~dp0"
set "NODE_OPTIONS="
set "NODE_PATH="
set "FARMI_PG_BIN="
echo Genera el primer administrador de la base Native preparada. No sobrescribe usuarios.
"%~dp0runtime\node.exe" "%~dp0native\launcher.mjs" auth-admin
set "RESULT=%ERRORLEVEL%"
pause
exit /b %RESULT%
