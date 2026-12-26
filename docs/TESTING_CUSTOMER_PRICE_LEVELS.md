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

**Estado 25 dic 19:50 (Honduras):** CI de seguridad del commit 19ab35e
confirmó delta y snapshot en PostgreSQL desechable. Se verificó que el preview
de la rama de Testing apunta al proyecto Farmi-testing, separado de Producción.
Se conservó la definición anterior coincidente con `testing_pos_isv.sql`, se
aplicó el validador en Farmi-testing con guardia de versión y se ejecutaron las
pruebas sintéticas del helper sin escribir registros reales; la función sigue
privada. Bandera habilitada exclusivamente para la rama preview Testing:
`feat/qa-farmi-81-revalidation`. Pendiente comprobar desplegado READY y CI de
la nueva revisión; no se cambió Producción. El SQL valida que cada línea usa el precio configurado para
ese producto y nivel; rechaza nombres desconocidos y duplicados, y mantiene
costos, redondeo, impuestos, descuentos y totales bajo el control anterior.
