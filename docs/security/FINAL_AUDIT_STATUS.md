# FARMI — Control de salida de auditoría original (2026-12-02)

Rama: feat/orders-page-multidrafts. No se autoriza producción ni se repite la importación.

## Evidencia previa comprobada
- Commit 55e27ada474c75c75f5bf194ae06e001074a3056: build, Chromium, isolated-postgres y Vercel Preview Comments aprobados.
- Farmi-testing: migraciones de seguridad, inventario, devoluciones, caja, reportes consolidados y controles fiscales instaladas. Reembolsos y cobros en efectivo entre cuentas: las pruebas de escritura en CI pasaron, pero queda pendiente la ejecución directa con sesiones reales en Farmi-testing.
- Las pruebas Chromium usan un servidor simulado. No validan Auth real, impresoras físicas o concurrencia de red.
- El respaldo/restauración de CI es sintético; no acredita el respaldo de producción.
- La contabilidad consolidada lee asientos existentes, no contabiliza operaciones automáticamente.
- Documentos actuales son internos. Ver docs/FISCAL_READINESS_HN.md para bloqueantes SAR.
- El piloto es una empresa con inventario compartido e historiales por usuario; no equivale a un modelo multiempresa con membresías explícitas.

## Pruebas de concurrencia aprobadas en CI — 9fcb290
- Dos sesiones PostgreSQL independientes compiten por una última unidad de un producto de prueba.
- Dos cobros de 70 sobre una deuda de 100 compiten con la misma revisión de origen.
- Dos reintentos simultáneos de la misma solicitud de cobro en efectivo devuelven el mismo recibo sin duplicar la entrada.
- Cada prueba exige observar la segunda conexión esperando un bloqueo; no basta con ejecutar las operaciones en secuencia. Se usa una copia desechable de la base CI, no Farmi-testing.

Evidencia: 143/143 pruebas unitarias, 7/7 pruebas Chromium simuladas, 3/3 pruebas concurrentes PostgreSQL, restauración sintética correcta; npm audit informó 0 vulnerabilidades conocidas. [Resultados PostgreSQL](https://github.com/melissaaltva-stack/difarmas-erp/actions/runs/46880902811/job/143459361899).

## Revisión adicional de permisos
En Farmi-testing se comprobó que las seis políticas de RRHH y espacios de trabajo todavía evaluaban claims del JWT. Se añadió una migración (CI aprobada e instalada en Farmi-testing) para validar la cuenta vigente y su permiso en auth.users, incluyendo bloqueo por baja o suspensión. Se revoca DELETE directo a authenticated en RRHH para preservar el historial; la baja lógica continúa disponible.

## Criterios de liberación todavía abiertos
- [ ] Pruebas reales de Auth y permisos por cada rol, desactivación de sesión y acceso a módulos (incluidos RRHH y borradores).
- [ ] Validación cruzada desde dos dispositivos con usuarios reales de prueba, recuperación de conexión, revisión stale y comprobantes.
- [ ] Verificar escritura real de reembolsos y cobros externos, impresión física y conciliación con conteo de caja.
- [ ] Validar precios, costos, descuentos e ISV desde catálogo y autorización, no solo totales/stock. Revisar ajustes comerciales y registros históricos.
- [ ] Confirmar baja lógica, trazabilidad y autorización de datos maestros, y revisión de seguridad de las políticas de RRHH y borradores.
- [ ] Respaldo comercial verificable, restauración independiente y plan de reversión.
- [ ] Preflight de solo lectura y conciliación de inventario/finanzas antes de cualquier intervención de producción.
- [ ] Confirmar autorización fiscal real si se emitirán documentos fiscales; de lo contrario, uso interno explícito.
- [ ] Aprobación explícita de ventana y despliegue. No aplicar migraciones o cutover en producción automáticamente.

La lista es una puerta de salida, no una declaración de cumplimiento. Una prueba aprobada en CI no sustituye la aceptación operativa.

## Integridad de maestros (CI aprobada e instalada en Farmi-testing)
La eliminación de productos se valida contra existencias y referencias de los historiales compartidos y de todos los espacios de trabajo ERP; la interfaz espera confirmación antes de cerrar. Clientes y proveedores conservan su identidad y se desactivan en vez de eliminarse. No se modifican datos actuales. Las referencias heredadas por nombre y los borradores externos a erp_state requieren revisión adicional; no se ha establecido un modelo relacional completo de maestros.

## Revisión de precios e ISV (CI aprobada e instalada en Farmi-testing)
Consulta de solo lectura Farmi-testing: 1755 productos, 0 importes negativos, 5 minoristas en cero, 15 mayoristas en cero, 2 costos en cero, 4 minoristas bajo costo, 13 mayoristas bajo costo, 1753 sin clasificación ISV y 2 marcados exentos. Los grupos pueden solaparse. No se modificó ningún producto.
Nuevo guard de ventas comprueba precio de lista vigente, costo de catálogo por presentación, desglose de descuento, ISV explícito y aritmética. POS conserva desglose de descuento y rechaza productos gravados (usar estándar); precios con impuesto incluido se bloquean por falta de tratamiento explícito. Cotizaciones/pedidos con precios históricos diferentes requieren revisión antes de emitir. Los descuentos de 0–100% conservan la política existente; no constituyen aprobación de un límite comercial. Se mantiene la clasificación desconocida para documentos internos, sin presunción de exención fiscal. FEFO todavía usa costo de catálogo para la venta; valorar costo real de lotes y política de redondeo fiscal con el contador. No se certifican tasas ni se recalculan documentos históricos.

## Aceptación y recuperación
La vista previa de 88fbd1f está READY y su URL pública de Supabase corresponde a Farmi-testing. Dos cuentas activas (Administrador/Ventas); otros cinco roles sin cuenta real. No se certifican sesiones ni impresoras. Consulta de inventario y alcance de respaldo realizada sin escrituras. Ver BACKUP_RECOVERY_RUNBOOK.md. Respaldo comercial y restauración independiente siguen pendientes, no disponibles mediante el conector. La huella ampliada de restauración sintética pasó en CI (f30c98f).

## Cierre documental
Informe técnico emitido con reservas: [FINAL_AUDIT_REPORT.md](FINAL_AUDIT_REPORT.md). La aceptación real y el respaldo comercial siguen abiertos. No autorizado liberar producción.
