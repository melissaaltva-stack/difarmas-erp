# Respaldos Farmi Native piloto (N03.11a)

Solo clúster local PostgreSQL 17 identificado, no Docker ni servicios en nube. Desde el repositorio en Windows, con Farmi iniciado:

```powershell
node native/launcher.mjs backup-create
node native/launcher.mjs backup-daily
node native/launcher.mjs backup-verify
```

`backup-create` crea una copia independiente; `backup-daily` crea una por fecha de Honduras o verifica la existente; `backup-verify [identificador]` verifica la más reciente o una específica. Directorio: `%LOCALAPPDATA%\DIFARMAS-FarmiNativePilot-v1\backups`. Cada paquete incluye `database.dump` (formato custom) y `manifest.json` (fecha, bytes, SHA-256, versión y plan). No imprime datos ni credenciales ni elimina copias completadas. Un bloqueo huérfano requiere revisión manual: comprueba que no hay proceso de respaldo antes de retirar exclusivamente el directorio vacío .backup-lock.

El archivo contiene la base de datos completa, incluidos datos sensibles y credenciales de aplicación en forma de hashes. No está cifrado; permanece en el directorio local protegido. No copiar a destinos compartidos sin protección. No incluye roles globales de PostgreSQL, contraseñas de conexión del clúster, archivos de instalación ni configuración externa. La comprobación de SHA-256 y catálogo no equivale a una restauración exitosa ni a protección contra manipulación deliberada. La restauración aislada, recreación de roles, cifrado/copia fuera del equipo, política de retención y programación Windows siguen pendientes. No se crea ninguna tarea programada en esta fase.
