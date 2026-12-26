# Farmi Testing — niveles adicionales de precios
El formulario de Cliente utiliza el catálogo actual de productos. Los nombres de los
niveles son claves comerciales normalizadas; los IDs propios de cada producto
no se usan para emparejar niveles de productos diferentes. Si un SKU carece de
ese nombre, tiene duplicados ambiguos, un importe no positivo, unidades distintas
de una unidad base, o incompatibilidad con la tasa del producto, no se utiliza
un precio alternativo silenciosamente. Para presentaciones válidas de varias
unidades se multiplica el precio adicional unitario por las unidades base. Los
precios minorista/mayorista conservan su contrato anterior.

## Habilitación separada y reversible, solo Testing
1. Validar el archivo `supabase/operations/testing_customer_price_levels.sql`
   y las pruebas `supabase/tests/testing_customer_price_levels.sql` en una base
   desechable, después del validador `testing_pos_isv.sql`. La CI de seguridad
   ejecuta este último validador, las pruebas nuevas y las anteriores en
   transacción aislada con rollback.
2. Confirmar el proyecto **Farmi Testing**, no Producción; respaldar la definición
   actual de `private.farmi_validate_sale_pricing(jsonb,jsonb)` antes de
   instalar la operación. La operación reemplaza el validador y no modifica los
   registros del negocio. No ejecutar comandos contra producción.
3. Una vez instalada y verificada con operaciones sintéticas, habilitar
   `VITE_FARMI_ADDITIONAL_PRICING=1` únicamente en el despliegue Testing.
   Por defecto el selector de niveles adicionales se conserva deshabilitado:
   evita que un cliente de una versión desplegada antes de su base de datos
   obtenga un cobro inconsistente. La variable no sustituye el control servidor.
4. Verificar POS, Factura estándar, Pedidos y Cotizaciones con cliente de prueba,
   precio adicional distinto del minorista, descuentos, ISV, recibo y registro.
   Probar producto con nivel ausente y duplicado, presentación, dos clientes
   con niveles diferentes, y reabrir borrador. Confirmar que la numeración y
   existencias siguen sus controles vigentes y que el recibo no repricia
   documentos históricos. Si cambió el precio vigente de un documento reservado,
   revisar el documento antes de facturar.
5. La deshabilitación de la variable vuelve a restringir UI. No restaurar el
   validador previo si ya existen borradores especiales sin revisar; conservar
   documentos y coordinar el retroceso exclusivamente en Testing.

Ninguna habilitación ni operación SQL de esta tarea se ejecutó contra una base
de datos conectada. El SQL valida que cada línea usa el precio configurado para
ese producto y nivel; rechaza nombres desconocidos y duplicados, y mantiene
costos, redondeo, impuestos, descuentos y totales bajo el control anterior.
