$ErrorActionPreference = 'Stop'
$PSNativeCommandUseErrorActionPreference = $true
Get-Command magick,ISCC -ErrorAction SilentlyContinue | Select-Object Name,Source
Test-Path "${env:ProgramFiles(x86)}\Inno Setup 6\ISCC.exe"
Test-Path "$env:WINDIR\Microsoft.NET\Framework64\v4.0.30319\csc.exe"
$archive = "$env:RUNNER_TEMP\pg17.zip"
$hash = '520C8C6F19ABB3B31FA83EC5E486E2F769EEDD7593D94E60A7CDA8A5BFB4DF91'
npm.cmd install --prefix desktop --ignore-scripts --no-audit --no-fund
curl.exe --fail --silent --show-error --location --retry 2 -o $archive 'https://get.enterprisedb.com/postgresql/postgresql-17.12-2-windows-x64-binaries.zip'
if ((Get-FileHash $archive).Hash -ne $hash) { throw 'PostgreSQL checksum mismatch' }
7z x -bso0 -y $archive '-ostage' 'pgsql/bin/*' 'pgsql/share/*' 'pgsql/lib/*' 'pgsql/*.txt' 'pgsql/*.md' 'pgsql/COPYRIGHT*'
Get-ChildItem stage/pgsql -Name
Get-ChildItem stage/pgsql/bin -Name
Get-ChildItem stage/pgsql/share -Name
./stage/pgsql/bin/postgres.exe --version
./stage/pgsql/bin/pg_dump.exe --version
