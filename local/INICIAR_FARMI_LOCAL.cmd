@echo off
cd /d "%~dp0.."
call npm.cmd run local:start
pause
