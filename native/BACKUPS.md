# Respaldos Farmi Native piloto (N03.11a)

Solo clúster local PostgreSQL 17 identificado, no Docker ni servicios en nube. Desde el repositorio en Windows, con Farmi iniciado:

```powershell
node native/launcher.mjs backup-create
node native/launcher.mjs backup-daily
node native/launcher.mjs backup-verify
```

`backup-create` crea una copia independiente; `backup-daily` crea una por fecha de Honduras o verifica la existente; `backup-verify [identificador]` verifica la más reciente o una específica. Directorio: `%LOCALAPPDATA%\DIFARMAS-FarmiNativePilot-v1\backups`. Cada paquete incluye `database.dump` (formato custom) y `manifest.json` (fecha, bytes, SHA-256, versión y plan). No imprime datos ni credenciales ni elimina copias completadas. Un bloqueo huérfano requiere revisión manual: comprueba que no hay proceso de respaldo antes de retirar exclusivamente el directorio vacío .backup-lock.

El archivo contiene la base de datos completa, incluidos datos sensibles y credenciales de aplicación en forma de hashes. No está cifrado; permanece en el directorio local protegido. No copiar a destinos compartidos sin protección. No incluye roles globales de PostgreSQL, contraseñas de conexión del clúster, archivos de instalación ni configuración externa. La comprobación de SHA-256 y catálogo no equivale a una restauración exitosa ni a protección contra manipulación deliberada. La restauración aislada, recreación de roles, cifrado/copia fuera del equipo, política de retención y programación Windows siguen pendientes. No se crea ninguna tarea programada en esta fase.

## Restauración aislada de verificación (N03.11b)

`node native/launcher.mjs backup-restore-check [identificador]` verifica un paquete local de confianza y restaura una copia en PostgreSQL 17 temporal, puerto 56434, bajo el directorio privado de Farmi. No reemplaza la base activa ni inicia la interfaz. Recrea roles de compatibilidad sin LOGIN, comprueba plan, controles y tablas principales, detiene y elimina el clúster temporal, y guarda `restore-proof-*.json` junto al respaldo (huella del archivo, tablas recuperadas y comprobaciones). El manifiesto de respaldo permanece inmutable; la evidencia es independiente. En CI sintética, `--compare-synthetic-source` compara recuentos y huellas contra el origen sin escrituras. Fuera de CI no se compara una base activa con un respaldo anterior. No restaura contraseñas globales, servicio de autenticación ni instalación completa; la recuperación operativa sigue pendiente. Los archivos contienen datos sensibles: usa exclusivamente respaldos propios y confiables. No importar dumps externos; un archivo PostgreSQL puede contener código ejecutable. Si la detención falla, conserva el directorio temporal para revisión. No borres un clúster en ejecución.

## Programación diaria Windows (N03.11c)

Desde PowerShell, como el usuario de Windows que utiliza Farmi, con la instalación local ya preparada y Node/PostgreSQL 17 disponibles:

```powershell
.\native\backup-schedule.ps1 -Action Preview -At 18:00
.\native\backup-schedule.ps1 -Action Install -At 18:00
.\native\backup-schedule.ps1 -Action Status
```

La tarea usa el Programador de tareas de Windows, sin administrador adicional ni contraseña guardada, con el usuario conectado. A las 18:00 (hora local de Windows, editable) inicia el ciclo diario y permite intentos cada hora, al iniciar sesión y cuando una ejecución omitida pueda recuperarse. Si PostgreSQL está detenido, el comando falla de forma segura: no inicia ni detiene el clúster. La siguiente ejecución con Farmi activo puede crear la copia del día; no reconstruye estados de días pasados. `backup-daily` evita duplicados de fecha de Honduras y verifica el archivo existente. `-Action Remove` retira únicamente la tarea reconocida, no los respaldos. `-PgBin` permite indicar una ruta absoluta alternativa. Las rutas del ejecutable y del repositorio quedan fijadas en la tarea: reinstala la programación si cambias la ubicación. Si la política de PowerShell impide ejecutar scripts, revisa la política con el administrador de Windows; no se deshabilita desde el script. CI comprueba XML y comando en base sintética, no instala la tarea. Aún requiere instalarla y probarla en el equipo de destino. No hay retención automática ni copia externa/cifrada todavía.

## Protección y copia externa (N03.11d)

`node native/launcher.mjs backup-key-create` genera una clave aleatoria de 256 bits en `backup-recovery.key` dentro del directorio privado de Farmi, sin mostrarla ni sobrescribirla. Guarda una copia de la clave en otro medio seguro y separado: sin ella no se puede descifrar el respaldo tras pérdida del equipo.

```powershell
node native/launcher.mjs backup-export-encrypted E:\FarmiRespaldos
node native/launcher.mjs backup-verify-encrypted E:\FarmiRespaldos\<id>.encrypted\database.farmi
node native/launcher.mjs backup-import-encrypted E:\FarmiRespaldos\<id>.encrypted\database.farmi D:\Claves\backup-recovery.key
node native/launcher.mjs backup-retention-report 30
```

El destino debe existir, estar fuera del directorio de instalación y no contener la clave; comprueba personalmente que sea un disco físico distinto. El exportador usa AES-256-GCM, nonce aleatorio de 96 bits y manifiesto autenticado (metadatos no cifrados); comprueba el archivo antes de publicar. Importación descifra temporalmente en el directorio privado, autentica y verifica SHA-256 y catálogo antes de publicar un respaldo local; no restaura la base ni sobrescribe paquetes. Clave opcional por ruta absoluta, nunca por contenido en argumentos. El original local continúa sin cifrar. El informe de conservación (30 días por defecto, 7–3650 configurable) solo identifica copias para revisión y protege la última válida; no borra archivos. No configura un disco externo ni copia automática en él, ni recupera la instalación completa. Probar recuperación con la clave desde otro equipo antes de depender de ella.

## Auditoría de recuperación (N03.11e)

La prueba integrada de Windows usa un respaldo PostgreSQL real de la base sintética, cifra la copia, la importa a un directorio diferente, restaura esa copia importada en el clúster aislado y compara las huellas con el origen en reposo. El comando `backup-protection-ci` está limitado al runner alojado de CI; no debe ejecutarse sobre datos reales. Se normaliza la zona horaria en las huellas, se corrige el orden de copias cerca de medianoche UTC y se retira la salida descifrada incompleta si falla la autenticación. La prueba no acredita recuperación del instalador, acceso de usuarios ni copia física fuera del equipo. No sustituye una prueba con el medio externo y la clave custodiada por DIFARMÁS.

## N03.17b — acceso nativo al Programador de tareas

El botón del lanzador reemplaza la llamada PowerShell por la API COM de Windows. La tarea conserva Node empaquetado, argumentos fijos, SID, horario 18:00 y reintentos, sin contraseña ni elevación. Se prueba registro/consulta/conflicto/retiro de tarea temporal deshabilitada en CI; no acredita ejecución automática real. En PC del usuario, backup-create y backup-verify correctos (777787 bytes); backup-restore-check verificó 11 tablas en clúster aislado, sin comparación de registros con base activa. Error del botón anterior compatible con política de scripts bloqueada. Pendiente revalidar y entregar actualización del binario sin reemplazar datos.
