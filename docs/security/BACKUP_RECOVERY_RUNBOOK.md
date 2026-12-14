# FARMI — Respaldo y recuperación

Fecha de revisión: 2026-12-02. Alcance: rama feat/orders-page-multidrafts y Farmi-testing. No se autoriza restaurar ni intervenir producción.

## Evidencia
- Commit 88fbd1f596f9418200d4e3c7e58f076379448743: CI aprobada (144 unitarias, 7 Chromium simuladas, 3 pruebas reales de concurrencia en PostgreSQL desechable y restauración sintética).
- Farmi-testing ACTIVE_HEALTHY, 2 cuentas, 2 snapshots ERP, 1 inventario compartido, 1755 productos, 2 eventos de inventario; 0 borradores en nube, registros de correlativos, recibos intercuentas, eventos comerciales y registros RRHH. Consulta de solo lectura; no se extrajo información personal ni comercial.
- La vista previa del commit apunta a Farmi-testing, no a producción. Existen cuentas Administrador y Ventas previamente autenticadas; pruebas de aceptación real pendientes.
- El conector disponible no permite verificar fecha/retención de los backups de base de datos ni descargar o restaurar una copia comercial independiente. No se ha certificado un backup comercial.
- La comparación de CI se amplía para incluir tablas RRHH, definiciones de funciones FARMI, triggers y permisos; nueva comprobación aprobada en CI (f30c98f). No es prueba de restauración completa de Supabase Auth o Storage.

## Procedimiento para el operador (antes de liberar)
1. Confirmar proyecto y entorno; identificar versión exacta de frontend, migraciones y fecha/hora de recuperación. Registrar la última copia exitosa y retención en el panel de Supabase (Database → Backups). No asumir que PITR está habilitado.
2. Obtener autorización de mantenimiento y congelar escrituras de todas las cuentas y clientes antiguos. Conservar configuración, revisión del inventario y conteos agregados previos.
3. Obtener una copia gestionada o un respaldo lógico conforme a la documentación oficial de Supabase, incluyendo datos de aplicación en public/private, registros de correlativos y auditoría, roles/permisos, Auth y metadatos de Storage cuando corresponda. Los objetos binarios de Storage requieren respaldo aparte. Guardar cifrado en almacenamiento privado con acceso restringido; nunca en GitHub ni en chat.
4. Restaurar en un entorno desechable independiente y no en el origen. Verificar conteos, integridad, referencias, saldos, correlativos, políticas y permisos. Confirmar autenticación, configuración de servicios y archivos. Repetir pruebas de POS, compras, caja, devoluciones y accesos con datos de prueba. Registrar resultado, tiempo medido, responsable y punto de recuperación.
5. Aprobar objetivos de pérdida de datos (RPO) y duración de recuperación (RTO) con el negocio. No fijarlos como garantías sin evidencia. Registrar fecha de copia, retención, ubicación segura, verificación y aprobación.

## Reversión
- Ante ventas duplicadas, diferencias de stock, permisos excesivos o errores de confirmación, suspender escrituras y conservar evidencia. No eliminar operaciones confirmadas ni volver a numerar documentos.
- Revertir aplicación únicamente a una versión compatible con el esquema actual y sin reabrir el acceso directo a snapshots antiguos; de no existir, mantener modo de mantenimiento.
- Recuperar datos solo con autorización expresa, identificando y conciliando transacciones posteriores al punto de respaldo. Restaurar primero en entorno independiente, validar y definir procedimiento controlado de reapertura.
- Prohibido reactivar clientes antiguos que escriban inventario separado. Un rollback de Vercel no revierte la base de datos.

## Criterios de cierre
- [x] Restauración lógica sintética ampliada en CI, versión f30c98f.
- [ ] Fecha y retención comprobadas de copia comercial.
- [ ] Restauración comercial independiente y conciliación.
- [ ] Auth/Storage, pruebas de dispositivos y caja real.
- [ ] RPO/RTO y plan de reversión aprobados.
- [ ] Aprobación de producción independiente.

Referencia de proveedor: https://supabase.com/docs/guides/platform/backups

## Incidente de capacidad — Farmi Testing, 13 diciembre 2026
Consultas de solo lectura: 26 copias automáticas y una manual, dos automáticas vencidas (18,786,012 bytes), 312,213,854 bytes almacenados de 314,572,800 permitidos; último respaldo 12 diciembre 14:55 UTC. Cron activo, cuatro ejecuciones fallidas. El cálculo puntual del payload V1 sin guardar arrojó 16,035,568 bytes; después de aplicar la retención actual el remanente estimado sería 5,109,390 bytes del límite de copias, y 46,316,125 bytes del límite preventivo de base. No se eliminó ni creó ninguna copia. La expiración no equivale a copia externa verificada. El siguiente respaldo puede variar; no se garantiza éxito.

Plan de cierre: descargar y custodiar fuera de la base al menos una copia completa reciente y los puntos de recuperación que deban conservarse; comprobar checksum y restaurar en entorno independiente, incluyendo Auth/Storage conforme alcance; confirmar capacidad/retención con operador; comprobar ejecución automática siguiente. No reducir retención ni aumentar límites ni borrar copias manualmente para forzar la migración. La prueba V2 de subconjunto fiscal en dos bases desechables aprobó (49158251989, job 151220783326, paso de recuperación); no equivale a restauración real. Se añade RPC diagnóstico de capacidad en código staged, usa tamaño de última copia como estimación de bajo costo (no el tamaño puntual del payload actual), distingue vencidas, margen de ambos límites y antigüedad, sin leer payload ni modificar copias; CI pendiente. Interfaz y solución externa pendientes.

## Fase 28 — capacidad visible y custodia independiente
Se incorpora aviso preventivo usando historial existente y panel avanzado detrás del flag fiscal de Testing, con sesión verificada, cancelación, validación de conteos/márgenes/antigüedad y actualización al refrescar historial. Cinco pruebas unitarias. No cambia retención, no elimina copias ni bloquea manualmente una operación basándose en estimaciones. El diagnóstico puede indicar margen negativo; no certifica que un respaldo se complete ni que exista copia externa.
Para custodia independiente: utilizar descarga de copia existente solo con administrador autorizado, conservar en almacenamiento privado cifrado fuera del proyecto, comprobar recuperación en una base separada. No subir payload a GitHub/chat. Hay capacidad técnica de provisionar almacenamiento privado externo, pero no se ha verificado destino, autorización de custodia, costo, cifrado/llaves ni restauración completa; no se crea servicio ni se transfiere información. Mantener migración fiscal bloqueada hasta evidencia de recuperación real y solución de capacidad. CI nuevo y prueba visual pendientes.

## Fase 29 — descarga exacta y verificación independiente
La descarga anterior reconstruye JSON en JavaScript y no conserva necesariamente el texto canónico PostgreSQL usado en el SHA-256 (precisión de números y representación). Se añade RPC administrativo staged que valida hash original, registra descarga y retorna el texto exacto como cadena, compatible con respaldos V1/V2. Cliente detrás del flag verifica identidad de sesión y SHA-256 antes de guardar, sin fallback silencioso si falla. Se agrega script local `python scripts/verify_backup_export.py archivo.json --expected-checksum HASH` para comparar una copia con el hash obtenido por canal confiable. No imprime contenido, no conecta a red y no cifra ni restaura. Pruebas SQL de precisión, integridad, auditoría y roles; cuatro pruebas unitarias. CI pendiente. El archivo debe custodiarse cifrado fuera del proyecto; nunca adjuntarlo al chat o GitHub. No se ha descargado ningún respaldo real ni configurado destino externo. Testing 13 diciembre 20:20 UTC sigue con 27 copias, último 12 diciembre 14:55 UTC y cron último fallido 13 diciembre 18:00 UTC. No cambiar retención ni activar fiscal hasta restauración real y solución de capacidad.

## Fase 30 — custodia cifrada independiente sin activar fiscal
Se desacopla descarga exacta de la activación fiscal: RPC usa la guarda administrativa de respaldos ya existente y frontend acepta flag exclusivo VITE_FARMI_VERIFIED_BACKUPS, independiente del flag fiscal. Permite una liberación aditiva de respaldo antes del resto de migraciones. Se amplía verificador Python para leer texto descifrado por stdin, sin escribir otra copia en claro. Pruebas sintéticas de archivo/stream, alteración y recuperación GPG con llave desechable. El operador debe confirmar la huella completa de su llave pública por canal independiente, conservar clave privada y frase fuera del chat, y usar una ubicación cifrada fuera del proyecto. Ejemplo en una terminal Bash confiable:

```bash
# HASH y FINGERPRINT deben obtenerse de fuentes confiables, no del archivo.
python3 scripts/verify_backup_export.py copia.json --expected-checksum "$HASH"
gpg --output /ruta/privada/copia.json.gpg --encrypt --recipient "$FINGERPRINT" copia.json
set -o pipefail
gpg --decrypt /ruta/privada/copia.json.gpg | python3 scripts/verify_backup_export.py - --expected-checksum "$HASH"
```

No sobrescribir archivos existentes; verificar salida exitosa de ambos comandos de la tubería. No enviar archivo, contraseña ni clave privada por chat o GitHub. Este procedimiento prueba integridad del contenido cifrado recuperado, no restauración completa ni autenticación. La copia JSON original debe permanecer bajo custodia segura conforme política del operador. No habilitar flag fiscal ni transferir datos automáticamente. La liberación independiente requiere CI aprobado, confirmación de entorno Testing y control de permisos; se conserva endpoint de descarga anterior. No se toca producción.

## Liberación parcial de respaldos — 13 diciembre 2026
- Fase 30 build 49159298587 y seguridad 49159298685 aprobados, incluida recuperación cifrada GPG y restauración fiscal sintética. Browser smoke 49159298555 seguía en ejecución al consultar.
- Migración remota aditiva aplicada únicamente a Farmi-testing (euqvcpoicbyzdhemzlwu), versión 20261213202546 testing_verified_backup_export. SQL exacto conservado en supabase/operations/staged_backup_verified_export.sql; no volver a aplicar sin verificar existencia. No se instaló registro fiscal. Consulta posterior: RPC presente, authenticated puede invocar sujeto a guarda de administrador, anon y service_role sin EXECUTE; invocación sin sesión rechazada. 27 respaldos conservados. Advisor advierte función SECURITY DEFINER ejecutable por authenticated (esperado en fachada RPC con control interno de rol); no equivale a aprobación de toda la seguridad del proyecto. https://supabase.com/docs/guides/database/database-linter?lint=0029_authenticated_security_definer_function_executable
- Vercel proyecto difarmas-erp: VITE_FARMI_VERIFIED_BACKUPS=true creado y confirmado solo preview rama feat/qa-farmi-81-revalidation, sin activar VITE_FARMI_STAGED_FISCAL_REGISTRY. URL Supabase de la rama previamente comprobada como Testing. Se registra esta liberación en GitHub para generar nuevo preview. No promover. Producción comprobada dpl_4J1QDxCTPdYD2F5GjJSVDaiGFt1a, commit 0b74b46c5634a6d47c3b815d7bf5bb0d494e2342.
- Pendiente comprobar nuevo preview READY y acceso real con administrador autorizado: descargar copia, verificar SHA-256 por canal confiable, cifrar y guardar fuera del proyecto, comprobar recuperación real y solución de capacidad. No se ha descargado contenido real ni provisionado almacenamiento externo. No eliminar respaldos ni activar fiscal.

## Acceso móvil al último respaldo
La interfaz nueva prepara una acción directa del último respaldo sin depender del filtro de fechas, muestra su SHA-256 y adapta el historial a filas móviles. La captura del 13/12 confirmó la descarga verificable habilitada pero no una descarga terminada; consulta agregada sin descargas registradas. Validación visual pendiente. Descargar y custodiar fuera de la base; verificar hash y restaurar por separado. No compartir datos de respaldo en el chat.

## Fase 36 — copia histórica insuficiente y exportación actual bajo demanda
Descarga del último respaldo confirmada en Testing el 13/12/2026 20:41:23 UTC, hash en servidor correcto. El manifiesto de la copia V1 del 12/12 14:55 UTC tiene 2 estados ERP, 1 inventario compartido, 4 espacios, 439 eventos de inventario, 63 comerciales, 3 roles y 0 correlativos. Testing actual: 24 ventas y 24 correlativos. La copia descargada no es un punto reciente suficiente para migrar. Se prepara exportación actual aditiva, usa el mismo contenido V1 y expansión de imágenes, una única consulta de datos, SHA-256 y metadatos de auditoría privados; no guarda payload ni altera historial o retención. Control de administrador, bloqueo compartido con backup, límite de frecuencia 5 minutos y 64 MiB de respuesta, falla sin exportar si excede. Rechaza V1 si está instalada la estructura fiscal. Nuevo flag de preview separado; pruebas SQL/cliente y CI pendientes. No se aplica a Testing hasta aprobar y reconciliar la definición; no se transfiere información ni se elimina copia. La recepción, cifrado, recuperación real y solución del respaldo automático permanecen pendientes.

## Despliegues — exportación actual habilitada exclusivamente en Testing (13 diciembre 2026)

- Base c0be555014877f02dd277b99f2d6831fa381de83; rama feat/qa-farmi-81-revalidation. Build 49161432084 aprobado; job SQL 151231010682 completó pruebas de seguridad, recuperación sintética y concurrencia. Preflight Testing: payload coincide con definición vigente, 24 correlativos, 15,870,379 bytes de texto, respuesta estimada 16,013,356 bytes. Migración aditiva 20261213204542 testing_current_verified_backup_export aplicada a Farmi-testing (euqvcpoicbyzdhemzlwu). Comprobación: endpoint presente, authenticated sujeto a guarda admin, anon/service_role sin ejecución, helper y auditoría privados, 27 respaldos conservados y 24 correlativos, 0 exportaciones actuales, fiscal ausente. Flag VITE_FARMI_CURRENT_BACKUP_EXPORT=true creado solo preview rama de QA, no fiscal. Este cambio documental dispara preview nuevo; comprobar READY y descarga real. No se han extraído datos reales, eliminado copias ni alterado retención. Recuperación independiente y respaldo automático pendientes; migración fiscal bloqueada. No promover.

---

## Recuperación — exportación directa compatible con registros fiscales V2 (13 diciembre 2026)

- Base b90552c6b730d1dc40b3a9587376ce028a6ae677; rama feat/qa-farmi-81-revalidation. Build 49181442705 aprobado; job SQL 151295040338 aprobó etapa de migraciones/pruebas (devoluciones gravadas y notas de crédito incluidas), recuperación sintética y restauración V2 de subconjunto; concurrencia aún en curso al consultar. Se prepara actualización de exportación directa V2, que debe aplicarse en misma transacción que respaldo fiscal: mantiene auditoría V1, autorización, límites y bloqueo, incluye cinco secciones fiscales en una lectura y rechaza payload incompleto; cliente acepta V1/V2 sin reserializar. Prueba sintética compara exportación V2 poblada con respaldo guardado, SHA-256, metadatos y acceso, sin consumir historial. Nuevo CI pendiente. No aplica migración ni activa fiscal. Sigue pendiente descarga actual, custodia, restauración real y capacidad automática.

---

## Recuperación — verificación local de manifiesto y correlativos (13 diciembre 2026)

- Base 7ff9481dd8625d0ed5fc6d5b32a2aa1a2f57b86d; rama feat/qa-farmi-81-revalidation. Build 49181597782 aprobado; SQL job 151295545994 completó migraciones, exportación directa V2, seguridad y recuperación sintética; concurrencia/navegador aún en ejecución. Se amplía verificador offline con --check-manifest y --expected-invoice-count: conserva SHA-256 y precisión, comprueba secciones V1/V2, identidad única de ventas y correlativos, correspondencia bidireccional, y vínculos de documentos fiscales. Emite solo conteos, nunca datos. Pruebas sintéticas positivas y negativas; nuevo CI pendiente. Procedimiento voluntario de diagnóstico previo a restauración, no acredita Auth/Storage ni recuperación real; una inconsistencia exige conciliación, no eliminación. No se toca Testing/producción ni se activa módulo fiscal.

---

Ejemplo local con HASH y COUNT obtenidos del registro confiable de la exportación, no del archivo:

```bash
python3 scripts/verify_backup_export.py copia.json --expected-checksum "$HASH" --check-manifest --expected-invoice-count "$COUNT"
```

Puede usarse con stdin descifrado siguiendo el procedimiento GPG anterior. Las ventas históricas sin correlativo o los registros huérfanos se rechazan para revisión; no se corrigen ni se borran automáticamente. No subir la copia a GitHub/chat.

## Recuperación — restauración de estado comercial vinculado al fiscal (13 diciembre 2026)

- Base daefad57db6803e257fcdbf932c54276073bc817; rama feat/qa-farmi-81-revalidation. Build 49181753296 y seguridad 49181753254 aprobados (verificador de manifiesto incluido); navegador en curso. Testing SELECT: 0 exportaciones actuales, 27 respaldos históricos, 24 correlativos, fiscal ausente, último automático fallido. Se amplía restauración sintética V2 del subconjunto fiscal: reconstruye estados ERP, inventario compartido, roles de cuentas ficticias existentes y registro, compara filas exactas, verifica lectura histórica por cada titular y denegación cruzada tras restaurar. Conserva triggers de integridad; auditoría generada por recuperación no se equipara a historial restaurado. El fixture conserva un hueco deliberado del monitor. No restaura Auth real, Storage, auditoría completa ni acredita recuperación comercial real. CI nuevo pendiente. No aplica cambios a Testing/producción. Requerida descarga actualizada por administrador y restauración independiente real.

---

## Recuperación — respaldo automático recuperado y orden de restauración (13 diciembre 2026)

- Base 862f74d238745f547ac4d2a0799175fcca256334; rama feat/qa-farmi-81-revalidation. Build 49182159800 y navegador 49182159798 aprobados; seguridad 49182159807 falló en restauración ampliada (job 151297378535): Original return lines required. El trigger de devoluciones requiere factura en OLD.sales y devoluciones previas; se restaura primero la venta y luego cada devolución en orden, conservando todos los triggers y comparación exacta del estado. CI nuevo pendiente; no se acredita restauración comercial ampliada aún. Testing SELECT: cron 14/12 00:00:00 UTC (13/12 18:00 Honduras) succeeded, nueva copia V1 con 24 correlativos y hash correcto; 25 copias conservadas por proceso automático, 0 exportaciones actuales, fiscal ausente. No se ejecutó eliminación manual ni cambio de retención. La copia reciente reemplaza la insuficiente del 12/12 como candidata a recuperación, pero falta descarga, custodia, restauración independiente y comprobar sostenibilidad de capacidad. Sin instalación fiscal ni cambios de datos reales por esta intervención. Producción intacta.

---

## Recuperación — restauración sintética ampliada aprobada y punto real conciliado (13 diciembre 2026)

- Base 3138f2b3bcc2852fe329603850ddfdbbf007eae5; rama feat/qa-farmi-81-revalidation. Build 49183318617 y seguridad 49183318659 aprobados, incluida recuperación de estado comercial y lectura fiscal autorizada; navegador 49183318641 en ejecución al consultar. Preview dpl_Cddt7Vux2p7MLGa6sZguYtEt3YEW READY, https://difarmas-hy8khh414-melissaaltva-2389.vercel.app, SHA exacto. Producción comprobada READY dpl_4J1QDxCTPdYD2F5GjJSVDaiGFt1a, SHA 0b74b46c5634a6d47c3b815d7bf5bb0d494e2342, intacta. Testing SELECT: copia automática 14/12 00:00:00 UTC, hash correcto, 24 ventas y 24 correlativos en respaldo, cero huérfanos y diferencias bidireccionales frente a ventas actuales; estados ERP e inventario compartido expandido coinciden exactamente, 3 roles y 4 espacios respaldados. 25 copias (300069222 bytes), 0 exportaciones actuales, fiscal ausente. No implica recuperación real, custodia, restauración de Auth/Storage ni capacidad sostenida. Prioridad operador: descargar último respaldo verificado (18:00 Honduras), custodiar cifrado fuera del proyecto, comprobar recuperación en entorno independiente, registrar evidencia. No enviar payload al chat/GitHub. No se aplica migración fiscal ni modifica datos reales. Este cambio documental puede generar nuevo preview; enlace anterior corresponde al SHA probado.

---

## Recuperación — descarga de respaldo reciente confirmada (13 diciembre 2026)

- Base afa157a126a45886b51e849b865789fabe48a48e; rama feat/qa-farmi-81-revalidation. Operador confirma descarga. Consulta de solo lectura a Farmi-testing: respaldo del 14/12 00:00:00 UTC (13/12 18:00 Honduras), último acceso download 14/12 00:21:41 UTC (13/12 18:21 Honduras), corresponde al último respaldo, hash en servidor correcto, 24 correlativos incluidos. Exportaciones actuales bajo demanda 0 (se usó descarga histórica verificada); módulo fiscal ausente. No se extrajo payload. La evidencia de descarga no certifica que el archivo local se conservó íntegro, cifrado, ni que se restauró. Siguiente paso: verificar el archivo descargado por canal local con SHA-256 confiable y manifiesto (24 correlativos), custodiar cifrado y restaurar en entorno independiente autorizado. No adjuntar archivo al chat ni GitHub, no restaurar sobre Testing o producción. No se instala fiscal ni se modifica base de datos. Producción sin intervención.

---
