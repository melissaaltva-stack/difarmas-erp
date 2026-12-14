@echo off
setlocal
cd /d "%~dp0.." || exit /b 1
echo Farmi Local - Preparacion del piloto para datos ficticios.
echo Se instalaran las dependencias del proyecto. No se inicia la base de datos.
where node.exe >nul 2>nul || goto node_error
where npm.cmd >nul 2>nul || goto node_error
node -e "const [major,minor]=process.versions.node.split('.').map(Number); process.exit(major===22 && minor>=12 || major>=24 ? 0 : 1)" || goto node_error
call npm run local:test || goto failed
call npm run local:prepare || goto failed
call npm run local:install || goto failed
echo Preparacion completa. Abre Docker Desktop y ejecuta INICIAR_FARMI_LOCAL.cmd.
if /i not "%~1"=="--ci" pause
exit /b 0
:node_error
echo Instala Node.js 22.12 o posterior de la serie 22 o Node.js 24 LTS.
:failed
echo No se completo la preparacion. Revisa el mensaje anterior.
if /i not "%~1"=="--ci" pause
exit /b 1
