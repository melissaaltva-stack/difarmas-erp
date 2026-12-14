@echo off
cd /d "%~dp0.."
node native\launcher.mjs stop
set "RESULT=%ERRORLEVEL%"
pause
exit /b %RESULT%
