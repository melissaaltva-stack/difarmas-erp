@echo off
cd /d "%~dp0.."
node native\launcher.mjs status
set "RESULT=%ERRORLEVEL%"
pause
exit /b %RESULT%
