@echo off
cd /d "%~dp0.."
node native\launcher.mjs start
set "RESULT=%ERRORLEVEL%"
pause
exit /b %RESULT%
