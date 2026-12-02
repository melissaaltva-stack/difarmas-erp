# FARMI — Informe de cierre técnico de auditoría original

**Empresa:** DIFARMÁS. **Fecha:** 2 de diciembre de 2026.
**Rama auditada:** feat/orders-page-multidrafts.
**Versión técnica verificada:** f30c98f42f380d1de7b82ea9a5166e526592f7e8.
**Entorno:** Farmi-testing (aislado). No se repitió la importación ni se intervino producción.

## 1. Dictamen

Cierre de la revisión técnica automatizada con resultado favorable dentro del alcance probado. **Liberación comercial no autorizada.** La aceptación de usuarios, respaldo comercial restaurado de forma independiente, conciliación previa al corte y autorización fiscal (si corresponde) siguen siendo puertas de salida. No es una certificación de ausencia de vulnerabilidades ni de cumplimiento SAR.

## 2. Evidencias verificadas

| Evidencia | Resultado | Fuente |
|---|---|---|
| Compilación y pruebas unitarias | 144/144 en 16 archivos | [Build](https://github.com/melissaaltva-stack/difarmas-erp/actions/runs/46886455605/job/143478811506) |
| Navegador Chromium con API simulada | 7/7 | [Browser](https://github.com/melissaaltva-stack/difarmas-erp/actions/runs/46886455544/job/143478809828) |
| PostgreSQL aislado | Aprobado; 3 escenarios concurrentes con espera de bloqueo real | [Database](https://github.com/melissaaltva-stack/difarmas-erp/actions/runs/46886455575/job/143478810010) |
| Restauración lógica sintética | Huella y permisos coincidentes; incluye RRHH, triggers y funciones FARMI | Mismo job Database |
| Dependencias | npm audit: 0 vulnerabilidades conocidas reportadas en esa ejecución | Mismo job Build |
| Vercel Preview Comments | Aprobado | [Check](https://github.com/melissaaltva-stack/difarmas-erp/runs/143479059953) |

Versión de aplicación 88fbd1f: preview READY y configuración de URL de Supabase de la rama coincide con Farmi-testing. Las consultas de verificación mostraron 1755 productos, 0 existencias negativas y 2 espacios ERP. Dos cuentas activas, Administrador y Ventas, con inicios de sesión anteriores. No se verificó un inicio de sesión operativo nuevo. Los demás perfiles requieren aceptación. No se extrajeron credenciales ni datos de clientes.

## 3. Alcance y resultados por área

| Área | Controles técnicos revisados | Límites de la evidencia |
|---|---|---|
| Acceso y usuarios | RLS, permisos vigentes en servidor, roles, aislamiento de cuentas, revocación en RRHH y borradores | No se certifican todas las sesiones reales, invitaciones, recuperación o dispositivos |
| Inventario y FEFO | Stock compartido, revisión de concurrencia, kardex, lotes, fraccionamiento, transferencias, protección de eliminación | Conciliación física y costo real de lotes pendientes |
| POS y facturación | Confirmación servidor antes de impresión, correlativos únicos, cantidades, precios/costos de lista, descuentos y aritmética | Impresión física pendiente; documentos internos, no autorización fiscal; precios históricos de cotizaciones y pedidos pueden necesitar revisión |
| Compras y devoluciones | Validaciones de recepción, referencias, saldos, devoluciones y obligaciones de reembolso | Aceptación real por operador y verificación del pago externo |
| CxC, CxP y caja | Pagos y cobros reconciliados, movimientos vinculados, cobros intercuentas idempotentes, cierres y reportes | No se ejecutan pagos bancarios; arqueo físico y pruebas reales pendientes |
| Contabilidad | Asientos balanceados, historial, mayor y balance consolidado de asientos registrados | No hay contabilización automática integral de operaciones |
| Reportes | Consolidación de operaciones, resultados, saldos y caja; bloqueo de resultados ambiguos | No equivalen a estados financieros certificados |
| RRHH y maestros | Permisos vigentes, baja lógica, controles de identidad, historial de productos entre cuentas | Referencias heredadas por nombres y borradores externos requieren revisión; no hay directorio relacional completo |
| Respaldo | Restauración sintética ampliada aprobada | No acredita backup comercial, Auth/Storage gestionados ni RPO/RTO |

Modelo actual: una empresa con inventario compartido e historiales por cuenta, más consultas consolidadas autorizadas. No se certifica aislamiento multiempresa.

## 4. Hallazgos comerciales (solo lectura)

| Observación | Cantidad |
|---|---:|
| Productos | 1755 |
| Precios/costos negativos | 0 |
| Minorista cero | 5 |
| Mayorista cero | 15 |
| Costo cero | 2 |
| Minorista bajo costo | 4 |
| Mayorista bajo costo | 13 |
| Sin clasificación ISV explícita | 1753 |
| Marcados exentos | 2 |

Grupos pueden solaparse. No se modificaron importes, inventario ni impuestos. Confirmar clasificación tributaria con asesor autorizado; no inferir exención. El POS no calcula ISV para productos gravados: el control exige facturación estándar; precios con impuesto incluido requieren revisión. Los descuentos de 0–100% conservan la política existente y requieren definición/aprobación comercial. La valoración de ventas FEFO aún utiliza costo de catálogo, no necesariamente el costo real de cada lote. Los documentos internos no sustituyen autorización SAR; ver [preparación fiscal](../FISCAL_READINESS_HN.md).

## 5. Matriz de cierre

| Etapa | Estado |
|---|---|
| Instalación de controles pendientes en Farmi-testing | Completada y verificada por metadatos/consultas de solo lectura |
| Validación técnica comercial | Completada en CI e instalada; hallazgos comerciales/fiscales abiertos |
| Aceptación operativa real | Parcial: entorno y 2 cuentas verificados, 0/7 perfiles certificados mediante nuevas sesiones reales |
| Respaldo y recuperación | Parcial: restauración sintética aprobada y procedimiento documentado; respaldo comercial no verificado |
| Informe final técnico | Entregado |

## 6. Puertas de salida obligatorias antes de producción

- **Operador/administrador:** verificar los 7 roles, permisos revocados, 2 dispositivos, reconexión, venta/compra/devolución/cobro, comprobantes impresos y arqueo; usar datos de prueba, sin operaciones bancarias reales.
- **Responsable comercial/contador:** clasificar ISV de los 1753 productos sin dato explícito, revisar precios cero/bajo costo, autorización de descuentos, costo FEFO, redondeo y tratamiento fiscal. Validar autorización SAR si se emitirán documentos fiscales.
- **Responsable técnico:** confirmar fecha y retención del respaldo comercial, restaurar independientemente, documentar RPO/RTO medidos/aprobados y plan de reversión; ver [procedimiento](BACKUP_RECOVERY_RUNBOOK.md). El conector disponible no acredita la existencia de una copia comercial recuperable.
- **Responsables comercial y técnico:** ejecutar preflight de solo lectura en la base objetivo autorizada, conciliar inventario y finanzas y aprobar ventana de mantenimiento. No sumar snapshots duplicados ni reabrir accesos antiguos.
- **Propietario:** aprobar explícitamente el corte y despliegue. Mantener producción intacta hasta entonces.

## 7. Decisión

Cierre técnico documental: **emitido con reservas**. Aceptación operativa y autorización de producción: **pendientes**. Las pruebas sintéticas no reemplazan la evidencia comercial. No se requiere reimportar ni alterar el catálogo como parte de este cierre.
