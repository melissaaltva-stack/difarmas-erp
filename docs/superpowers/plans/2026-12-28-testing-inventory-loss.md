# Habilitación segura de pérdidas en Testing
**Goal:** registrar una baja definitiva únicamente en Farmi Testing, con stock/lote/Kardex atómicos y sin efectos financieros.
**Architecture:** RPC explícita con CAS existente; validador privado reconstruye exclusivamente el delta de stock y el registro de baja, y trigger en inventario protege la inmutabilidad incluso frente a rutas genéricas. Frontend permite únicamente host Testing y fixture; no fallback a guardado genérico.
**Constraints:** no tocar producción ni generar una baja real como prueba; DDL aditiva de Testing y fingerprint antes/después. Solo administrador activo, pedidos pendientes de cualquier cuenta/traslado, stock/lote exacto, fechas, costo, UUID, observación, registro inmutable, no dinero. Mantener simulación explícita de CI.
- [x] RED SQL: RPC ausente, casos contra dos productos sintéticos y dos cuentas.
- [x] Implementar SQL y verificar con PostgreSQL desechable, incluyendo permisos, concurrencia CAS, inmutabilidad, rechazo de reservas/traslados y sin cambios personales.
- [x] RED UI: gating de host Testing y RPC dedicada, no fallback. Implementar cliente y verificación.
- [x] Verificar test completo, build y DDL Testing sin modificar estado.
- [ ] Verificar CI remota y despliegue Testing.
