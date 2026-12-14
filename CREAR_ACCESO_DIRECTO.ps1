# Explicit user action only; no overwrite of existing shortcuts.
$ErrorActionPreference='Stop'
$root=Join-Path $env:LOCALAPPDATA 'DIFARMAS-FarmiNativeProgram-v1'
$exe=Join-Path $root 'Farmi.exe'
if (-not (Test-Path -LiteralPath $exe -PathType Leaf)) { throw 'Farmi Native no instalado.' }
$desktop=[Environment]::GetFolderPath('DesktopDirectory')
if ([string]::IsNullOrWhiteSpace($desktop) -or -not (Test-Path -LiteralPath $desktop -PathType Container)) { throw 'Escritorio no disponible.' }
$link=Join-Path $desktop 'Farmi Native.lnk'
if (Test-Path -LiteralPath $link) { throw 'Ya existe acceso directo; no se sobrescribe.' }
$ws=New-Object -ComObject WScript.Shell
$s=$ws.CreateShortcut($link)
$s.TargetPath=$exe
$s.WorkingDirectory=$root
$s.Description='Farmi Native - DIFARMAS (piloto local)'
$s.Save()
Write-Output 'Acceso directo creado.'
