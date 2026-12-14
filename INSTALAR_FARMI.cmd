@echo off
setlocal
cd /d "%~dp0"
set "NODE_OPTIONS="
set "NODE_PATH="
"%~dp0runtime\node.exe" "%~dp0package-install.mjs" --install
if errorlevel 1 goto failed
echo.
echo Programa instalado. Para crear acceso directo, ejecuta CREAR_ACCESO_DIRECTO.ps1 desde PowerShell.
echo Los datos existentes no se modificaron.
pause
exit /b 0
:failed
echo Instalacion no completada. No se sobrescribieron los datos.
pause
exit /b 1
