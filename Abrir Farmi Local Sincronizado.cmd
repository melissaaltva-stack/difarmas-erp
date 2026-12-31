@echo off
setlocal
cd /d "%~dp0"
if exist "%LOCALAPPDATA%\Programs\DockerDesktop\resources\bin\docker.exe" set "PATH=%LOCALAPPDATA%\Programs\DockerDesktop\resources\bin;%PATH%"
if exist "%LOCALAPPDATA%\FarmiLocalTools-v1\node_modules\@supabase\cli-windows-x64\bin\supabase.exe" set "PATH=%LOCALAPPDATA%\FarmiLocalTools-v1\node_modules\@supabase\cli-windows-x64\bin;%PATH%"
where docker.exe >nul 2>&1 || goto tools
where supabase.exe >nul 2>&1 || goto tools
where node.exe >nul 2>&1 || goto tools
call npm.cmd run local:sync:active:start
if errorlevel 1 pause
goto :eof
:tools
echo No se encontraron Docker, Supabase CLI o Node. Abre Docker Desktop y solicita revision.
pause
