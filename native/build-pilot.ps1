# Build-only pilot packaging, never installs, publishes, or opens a database.
[CmdletBinding()]
param(
 [Parameter(Mandatory=$true)][ValidatePattern('^[a-fA-F0-9]{40}$')][string]$ExpectedCommit,
 [Parameter(Mandatory=$true)][string]$OutputDirectory,
 [Parameter(Mandatory=$true)][string]$NodeLicense,
 [switch]$Preview
)
$ErrorActionPreference='Stop'
if ($env:OS -ne 'Windows_NT' -or -not [Environment]::Is64BitOperatingSystem) { throw 'Windows x64 requerido.' }
$root=[IO.Path]::GetFullPath((Join-Path $PSScriptRoot '..'))
function Get-SafeDirectory([string]$p) {
 if (-not [IO.Path]::IsPathRooted($p) -or $p -match '["%\r\n]') { throw 'Ruta absoluta local requerida.' }
 $full=[IO.Path]::GetFullPath($p)
 $item=Get-Item -LiteralPath $full -ErrorAction Stop
 if (-not $item.PSIsContainer -or ($item.Attributes -band [IO.FileAttributes]::ReparsePoint)) { throw 'Directorio redirigido o invalido.' }
 return $full.TrimEnd('\')
}
function Is-Within([string]$path,[string]$base) {
 return $path.Equals($base,[StringComparison]::OrdinalIgnoreCase) -or $path.StartsWith($base.TrimEnd('\')+'\',[StringComparison]::OrdinalIgnoreCase)
}
function Invoke-Checked([string]$exe,[string[]]$argv) {
 & $exe @argv
 if ($LASTEXITCODE -ne 0) { throw "Proceso local fallo: $([IO.Path]::GetFileName($exe)) ($LASTEXITCODE)." }
}
$root=Get-SafeDirectory $root
$out=Get-SafeDirectory $OutputDirectory
if (Is-Within $out $root) { throw 'Destino debe estar fuera del repositorio.' }
foreach ($name in @('DIFARMAS-FarmiNativeProgram-v1','DIFARMAS-FarmiNativePilot-v1')) {
 if ($env:LOCALAPPDATA -and (Is-Within $out (Join-Path $env:LOCALAPPDATA $name))) { throw 'Destino no puede ser el programa ni la base.' }
}
$git=(Get-Command git.exe -CommandType Application -ErrorAction Stop | Select-Object -First 1).Source
$node=(Get-Command node.exe -CommandType Application -ErrorAction Stop | Select-Object -First 1).Source
$dotnet=(Get-Command dotnet.exe -CommandType Application -ErrorAction Stop | Select-Object -First 1).Source
$actual=(& $git -C $root rev-parse HEAD | Out-String).Trim()
if ($LASTEXITCODE -ne 0 -or $actual -ne $ExpectedCommit.ToLowerInvariant()) { throw 'El checkout no corresponde al commit solicitado.' }
$changes=(& $git -C $root status --porcelain --untracked-files=all | Out-String).Trim()
if ($LASTEXITCODE -ne 0 -or $changes) { throw 'Checkout no limpio: utiliza una copia de trabajo independiente y revisada.' }
if (-not [IO.Path]::IsPathRooted($NodeLicense)) { throw 'Indica la ruta absoluta de la licencia de Node 22 instalado.' }
$license=Get-Item -LiteralPath $NodeLicense -ErrorAction Stop
if ($license.PSIsContainer -or ($license.Attributes -band [IO.FileAttributes]::ReparsePoint) -or $license.Length -le 0) { throw 'Licencia de Node no valida.' }
$version=(& $node -p "process.platform+' '+process.arch+' '+process.versions.node" | Out-String).Trim()
if ($LASTEXITCODE -ne 0 -or $version -notmatch '^win32 x64 22\.') { throw 'Node 22 x64 requerido.' }
$sdks=(& $dotnet --list-sdks | Out-String)
if ($LASTEXITCODE -ne 0 -or $sdks -notmatch '(?m)^10\.') { throw 'SDK .NET 10 requerido para construir el lanzador.' }
$name='Farmi-Native-Pilot-win-x64-'+$actual.Substring(0,12)
$target=Join-Path $out $name
if (Test-Path -LiteralPath $target) { throw 'Destino ya existe; no se sobrescribe.' }
if ($Preview) {
 Write-Output "Revision: $actual"
 Write-Output "Destino previsto: $target"
 Write-Output 'Solo construccion local; no instalacion ni publicacion. Vista previa completada.'
 return
}
# All generated files go in a unique sibling directory. Publish directory only
# after verifying the extracted ZIP and writing an integrity record.
$temp=Join-Path $out ('.farmi-build-'+[Guid]::NewGuid().ToString('N'))
New-Item -ItemType Directory -Path $temp -ErrorAction Stop | Out-Null
$published=Join-Path $temp 'publish'
$package=Join-Path $temp 'package'
$extract=Join-Path $temp 'extract'
$delivery=Join-Path $temp 'delivery'
$zip=Join-Path $delivery ($name+'.zip')
try {
 New-Item -ItemType Directory -Path $delivery -ErrorAction Stop | Out-Null
 # Explicit isolated build output; no application or database command.
 Invoke-Checked $dotnet @('publish',(Join-Path $root 'native\desktop\Farmi.csproj'),'-c','Release','-r','win-x64','--no-self-contained','-o',$published,('--artifacts-path'),(Join-Path $temp 'artifacts'))
 Invoke-Checked $node @((Join-Path $root 'native\package-build.mjs'),$published,$package,$license.FullName)
 Invoke-Checked (Join-Path $package 'runtime\node.exe') @((Join-Path $package 'package-install.mjs'),'--verify')
 Compress-Archive -Path (Join-Path $package '*') -DestinationPath $zip -ErrorAction Stop
 Expand-Archive -LiteralPath $zip -DestinationPath $extract -ErrorAction Stop
 Invoke-Checked (Join-Path $extract 'runtime\node.exe') @((Join-Path $extract 'package-install.mjs'),'--verify')
 $after=(& $git -C $root rev-parse HEAD | Out-String).Trim()
 if ($LASTEXITCODE -ne 0 -or $after -ne $actual) { throw 'Revision cambio durante la construccion.' }
 $changes=(& $git -C $root status --porcelain --untracked-files=all | Out-String).Trim()
 if ($LASTEXITCODE -ne 0 -or $changes) { throw 'Checkout cambio durante la construccion.' }
 $sha=(Get-FileHash -LiteralPath $zip -Algorithm SHA256).Hash.ToLowerInvariant()
 $record=[ordered]@{kind='FARMI_NATIVE_PILOT_LOCAL_BUILD';format=1;commit=$actual;file=[IO.Path]::GetFileName($zip);sha256=$sha;bytes=(Get-Item -LiteralPath $zip).Length;builtAt=[DateTime]::UtcNow.ToString('o');codeSigned=$false;ciCertified=$false;published=$false;installed=$false}
 $record | ConvertTo-Json | Set-Content -LiteralPath (Join-Path $delivery 'build-receipt.json') -Encoding UTF8
 if (Test-Path -LiteralPath $target) { throw 'Destino ocupado; no se sobrescribe.' }
 Move-Item -LiteralPath $delivery -Destination $target -ErrorAction Stop
 Write-Output "Paquete local: $target"
 Write-Output "SHA-256: $sha"
 Write-Output 'Integridad verificada; sin firma Authenticode, sin certificacion CI, sin publicar.'
} finally {
 if (Test-Path -LiteralPath $temp) { Remove-Item -LiteralPath $temp -Recurse -Force -ErrorAction Stop }
}
