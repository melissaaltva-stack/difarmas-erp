@echo off
cd /d "%~dp0.."
echo Farmi Testing Local Completo - preparacion independiente
call npm.cmd run local:test
if errorlevel 1 goto error
call npm.cmd run local:prepare
if errorlevel 1 goto error
call npm.cmd run local:install
if errorlevel 1 goto error
echo Preparado. No se ha iniciado ninguna base.
pause
exit /b 0
:error
echo Preparacion detenida. No se borraron datos.
pause
exit /b 1
