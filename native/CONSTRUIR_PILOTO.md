> **Migración .NET 10 LTS pendiente de CI:** esta guía documenta exclusivamente el candidato histórico .NET 8, retirado para nuevas instalaciones. No ejecutar sus comandos. La nueva revisión será identificada tras revalidación; no instalar .NET 8 para Farmi.

# Farmi Native — construcción local del piloto

Candidato congelado: a992c51735cc0f138c217d1bfe3e4ab2b5e3b710.
Pruebas integrales: https://github.com/melissaaltva-stack/difarmas-erp/actions/runs/49405236344
Construcción local: https://github.com/melissaaltva-stack/difarmas-erp/actions/runs/49407212497

Solo para ensayo con datos ficticios en un equipo o VM independiente. No instalar en una computadora operativa de DIFARMÁS. El repositorio es público; no descargar un ejecutable de terceros ni subir paquetes, respaldos o credenciales.

## Requisitos para construir

Windows x64, Git, Node.js 22 x64 y SDK .NET 8 instalados desde sus fuentes oficiales. Para ejecutar Farmi se requieren además PostgreSQL 17 y .NET 8 Desktop Runtime. El paquete no los instala. No requiere Docker. No cambiar políticas de ejecución de PowerShell ni ejecutar como administrador para construir.

## Construcción

Abrir PowerShell en la cuenta Windows de ensayo. Las siguientes instrucciones crean una copia independiente en una carpeta nueva de Documentos; no cambian otras copias del repositorio. Requieren internet para obtener el código y las dependencias de compilación. Si falta un requisito, detenerse y resolverlo sin modificar una instalación existente.

```powershell
$ErrorActionPreference = 'Stop'
$sha = 'a992c51735cc0f138c217d1bfe3e4ab2b5e3b710'
$base = Join-Path ([Environment]::GetFolderPath('MyDocuments')) ('FarmiNativePiloto-' + [Guid]::NewGuid().ToString('N').Substring(0,8))
New-Item -ItemType Directory -Path $base -ErrorAction Stop | Out-Null
$repo = Join-Path $base 'codigo'
$out = Join-Path $base 'paquetes'
New-Item -ItemType Directory -Path $out -ErrorAction Stop | Out-Null
git clone --single-branch --branch desktop/farmi-native-windows https://github.com/melissaaltva-stack/difarmas-erp.git $repo
if ($LASTEXITCODE -ne 0) { throw 'No se pudo obtener el codigo.' }
git -C $repo checkout --detach $sha
if ($LASTEXITCODE -ne 0) { throw 'No se pudo seleccionar la revision.' }
$license = Join-Path (Split-Path (Get-Command node.exe -CommandType Application -ErrorAction Stop | Select-Object -First 1).Source -Parent) 'LICENSE'
if (-not (Test-Path -LiteralPath $license -PathType Leaf)) { throw 'Indica la licencia oficial de la instalacion local de Node 22.' }
& (Join-Path $repo 'native\build-pilot.ps1') -ExpectedCommit $sha -OutputDirectory $out -NodeLicense $license -Preview
```

Comprobar el resultado de Preview, que no genera el ZIP. Si todos los requisitos son correctos, en la misma sesión de PowerShell ejecutar:

```powershell
& (Join-Path $repo 'native\build-pilot.ps1') -ExpectedCommit $sha -OutputDirectory $out -NodeLicense $license
```

El resultado se encuentra dentro de la carpeta paquetes, en Farmi-Native-Pilot-win-x64-a992c51735cc. Contiene el ZIP y build-receipt.json. El SHA-256 del recibo corresponde a esa compilación local; puede diferir del generado por CI. No se afirma reproducibilidad binaria bit a bit ni firma digital. El constructor no instala nada.

## Próximo paso

Antes de instalar, verificar que el recibo coincide con el hash del ZIP mediante Get-FileHash, que el equipo de ensayo dispone de PostgreSQL 17 y .NET Desktop Runtime, y que no existe otro piloto Native. Extraer el ZIP en una carpeta nueva, verificar su integridad con el verificador empaquetado y seguir INSTALACION_NATIVE.md y PC_PILOT_CHECKLIST.md únicamente después de autorizar el ensayo local. No desactivar SmartScreen ni otras protecciones. Si Windows bloquea un ejecutable sin firma, detenerse: falta la firma Authenticode. No hay autorización para uso comercial, fiscal o importación de datos reales.
