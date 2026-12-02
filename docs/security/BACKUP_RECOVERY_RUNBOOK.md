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
