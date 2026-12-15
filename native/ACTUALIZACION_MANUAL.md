# Actualización manual supervisada — piloto Farmi Native (N03.18g)

Estado: preparación; activación local todavía **no habilitada**. Este procedimiento no certifica el ERP para uso comercial, no cambia PostgreSQL ni requiere reinstalar. Los comandos se ejecutan individualmente en PowerShell interactivo normal, sin modificar la política de ejecución. No ejecutar toda la guía de golpe.

## 1. Condiciones de autorización

- Revisión exacta aprobada en CI: pruebas de Windows, Programador de tareas, respaldo/restauración real de PostgreSQL de prueba, sustitución y reversión con ejecutables compilados.
- Confirmar commit aprobado antes de descargar/construir. No reutilizar el candidato 99f4638 que falló.
- Equipo piloto, una sola sesión de Windows, sin ventas o escrituras pendientes, sin otros operadores ni comandos directos durante mantenimiento. No detener procesos por fuerza ni modificar tareas ajenas.
- No ejecutar INSTALAR_FARMI.cmd, PREPARAR_BASE_NATIVA.cmd, ni comandos de inicialización. No copiar datos a otro entorno.
- Paquete local no firmado: SHA-256 verifica integridad, no identidad del editor; la revisión y huellas deben validarse por separado. Sin descargas/actualizaciones automáticas.

## 2. Comprobaciones y construcción independiente

Conservar la instalación en su ruta actual. Comprobar el programa con su propio Node 22:

```powershell
$installed = Join-Path $env:LOCALAPPDATA 'DIFARMAS-FarmiNativeProgram-v1'
& "$installed\runtime\node.exe" "$installed\package-install.mjs" --verify
dotnet --list-sdks
```

Si el resultado no confirma integridad y SDK 10, detenerse. Crear un checkout independiente con el commit que se indique **después** de aprobar CI. No usar rama móvil como fuente final. No modificar Node del sistema. Con el checkout limpio y revisión confirmada, preparar un directorio de trabajo separado del programa y los datos. Las variables $repo, $published y $package deben indicar rutas absolutas independientes, y $package no debe existir.

```powershell
dotnet publish "$repo\native\desktop\Farmi.csproj" -c Release -r win-x64 --no-self-contained -o "$published"
& "$installed\runtime\node.exe" "$repo\native\package-build.mjs" "$published" "$package" "$installed\runtime\LICENSE"
& "$package\runtime\node.exe" "$package\package-install.mjs" --verify
```

Cada comando debe terminar con código 0 antes de continuar. Construir con el mismo Node portátil que la instalación permite verificar compatibilidad estricta. Si difieren archivos protegidos (incluidos cambios de formato), investigar, no regenerar manifiestos para ocultar diferencias.

## 3. Comparación de solo lectura y preparación

Registrar las huellas SHA-256 de ambos manifiestos para revisión. No equivalen a firmas.

```powershell
$oldHash = (Get-FileHash "$installed\package-manifest.json" -Algorithm SHA256).Hash.ToLowerInvariant()
$newHash = (Get-FileHash "$package\package-manifest.json" -Algorithm SHA256).Hash.ToLowerInvariant()
& "$package\runtime\node.exe" "$repo\native\program-update-stage.mjs" --check "$package" $oldHash $newHash
```

Revisar el resultado, particularmente changed y plan. Sólo se permiten los componentes .NET del lanzador y los documentos permitidos. Si se rechaza, detenerse. Una vez autorizado:

```powershell
& "$package\runtime\node.exe" "$repo\native\program-update-stage.mjs" --stage "$package" $oldHash $newHash
```

Conservar la ruta devuelta. Contiene previous, candidate y stage-receipt.json. La versión instalada permanece intacta. No renombrar manualmente las carpetas.

## 4. Respaldo inmediatamente anterior a activación

Cerrar Farmi normalmente antes del mantenimiento; confirmar que no quedan escrituras, servicio HTTP o respaldos en ejecución. La base PostgreSQL puede seguir funcionando. Generar un respaldo manual con el programa instalado y anotar el identificador exacto.

```powershell
& "$installed\runtime\node.exe" "$installed\native\launcher.mjs" backup-create
```

Con el ID recién mostrado, ejecutar (sustituir ID por ese identificador):

```powershell
& "$installed\runtime\node.exe" "$installed\native\launcher.mjs" backup-restore-check "ID"
& "$package\runtime\node.exe" "$repo\native\program-update-backup.mjs" --check-local "ID"
```

Se exige respaldo de máximo una hora, plan idéntico, SHA-256/catálogo PostgreSQL 17 y evidencia de restauración aislada de las 11 tablas. No compara automáticamente con datos activos; no sustituye la base. Repetir si vence. No eliminar bloqueos desconocidos. No copiar ni publicar datos o claves.

## 5. Activación y recuperación (pendientes)

No existe comando autorizado de activación en el equipo del usuario en esta revisión. Las rutas --update-ci-guard y --ci-transaction son exclusivamente para fixtures CI; no simular variables de CI. Falta integrar guardia operativa con mutex real, exclusión de otras sesiones, comprobación de tarea y procesos, respaldo recién verificado y recuperación supervisada.

Cuando se apruebe esa fase: mantener acceso a la copia anterior, verificar ambas versiones antes de renombrar, persistir intención de activación, comprobar integridad posterior y conservar versión apartada. Ante interrupción detener operaciones y verificar el estado del registro y de las carpetas antes de recuperar. No usar comandos de borrado, no restaurar la base por un fallo de ejecutable.

## 6. Validación física posterior

- Abrir Farmi desde el acceso habitual, comprobar disponibilidad y entrar con usuario existente.
- Revisar inventario, compras, ventas, caja y correlativos sin crear transacciones reales de prueba.
- Abrir Respaldos, configurar a las 18:00 y confirmar tarea; comprobar ejecución manual controlada y la siguiente ejecución real.
- Confirmar respaldo nuevo, catálogo e integridad. Mantener el programa anterior hasta aceptación.
- Si falla, conservar evidencia, cerrar Farmi y aplicar únicamente la reversión de programa autorizada. No sustituir PostgreSQL ni datos.

Producción, Testing y Docker permanecen fuera del alcance.
