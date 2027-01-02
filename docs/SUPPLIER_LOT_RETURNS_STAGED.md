# Devoluciones por lote: candidato protegido de Testing

**No habilitar en producción ni aplicar a datos reales sin validación de restauración y aprobación de la migración.**

La aplicación corregida no permite registrar, despachar ni reponer un producto FEFO sin una selección explícita de su lote de compra. La opción por lote queda deshabilitada por defecto. Para habilitarla en Testing se necesitan conjuntamente:

1. Verificación y respaldo restaurable del entorno de Testing.
2. Aplicación aislada y prueba de `20270102185000_supplier_return_exact_lot.sql` sobre la versión exacta de los validadores instalados. La migración verifica la huella del validador de devoluciones y dos anclas del validador FEFO; no reconstruye este último y conserva el plazo de caducidad de compra directa y el alta manual de lotes que ya existan.
3. La función `farmi_supplier_lot_returns_capability()` debe devolver 1 para un usuario autorizado. La aplicación verifica la capacidad **antes de guardar** cada registro, despacho y reposición por lote, incluso si la versión frontend fue compilada con el indicador.
4. Compilar solo el preview de Testing con `VITE_FARMI_SUPPLIER_LOT_RETURNS=true`, ejecutar los recorridos sintéticos y verificar el contrato de recuperación/revisión tras pérdida de confirmación. No utilizar datos de venta reales como fixture.
5. Revisar las devoluciones pendientes antiguas y lotes de apertura/historia sin referencia inequívoca: el sistema no inventa ni rellena procedencia.

La identificación del lote requiere factura de origen única del proveedor, línea de costo original, código, caducidad, cantidad recibida, costo y fecha exacta de recepción, con correspondencia única en ambas direcciones. No se usa la regla global FEFO de venta para una entrega al proveedor. Los lotes históricos sin esos datos o con coincidencias ambiguas se bloquean. Se registra una línea de compra/lote por solicitud en el formulario; varios lotes se registran como solicitudes independientes. El costo y la cantidad corresponden al lote y a la compra originales.

La reposición FEFO admitida es deliberadamente limitada: devolución enviada y no resuelta, un solo lote original inequívoco, cantidad completa, costo original, nueva referencia/documento del proveedor, código de lote recibido y caducidad vigente. El resultado crea un nuevo lote y movimientos vinculados a la devolución, no una nueva factura ni deuda. Los reemplazos parciales/múltiples o sin trazabilidad requieren conciliación aparte. Las devoluciones de productos sin FEFO conservan sus opciones, con guardado tras confirmación remota; no se modifica inventario ni estado visible antes de confirmarse la operación.

## Transferencias

Se conserva el control físico dentro de una sucursal. Se muestra aviso de que las existencias siguen siendo globales, y se bloquea una nueva salida si origen y destino se identifican como sucursales distintas. Etiquetas ambiguas/no vinculadas conservan el aviso; no se afirma aislamiento operativo multisucursal. Los traslados históricos no se transforman ni se destruyen.

## Pruebas

- `npm test -- src/services/supplierReturnLots.test.ts src/services/inventoryTransferScope.test.ts`
- En entorno PostgreSQL desechable: `supabase/tests/supplier_return_exact_lot.sql` después de la migración y sus prerrequisitos. Este archivo revierte fixtures. Ejecutar también pruebas originales de devoluciones, FEFO y entradas de lotes.
- Compilar fixture sin conexión real con `VERCEL=1 VITE_SUPABASE_URL=https://farmi-e2e.invalid VITE_SUPABASE_PUBLISHABLE_KEY=sb_publishable_test_fixture VITE_FARMI_SHARED_INVENTORY=true VITE_FARMI_CLOUD_WORKSPACES=true VITE_FARMI_SUPPLIER_LOT_RETURNS=true npm run build`, más `VERCEL=1 VITE_FARMI_SUPPLIER_LOT_RETURNS=true npm run test:browser -- -g "exact supplier return and replacement"`.

Automatización aislada: `bash scripts/test-supplier-lot-sql.sh` crea su propio PostgreSQL 17 temporal sin puertos publicados, sin red externa ni URL de conexión proporcionada. Aplica únicamente los prerrequisitos enumerados y valida los 17 escenarios SQL, permisos y conservación de reglas previas. El workflow `.github/workflows/supplier-lot-return-validation.yml` añade también los tres recorridos Chromium habilitados y una compilación sintética con indicador desactivado.
