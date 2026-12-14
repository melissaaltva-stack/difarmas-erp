# Farmi Native — fase N01 (Windows, sin Docker)

**Base técnica experimental, no ERP listo para operar.** Esta rama `desktop/farmi-native-windows` conserva el código de Farmi Local 0.2 como referencia y añade un núcleo PostgreSQL nativo. No conecta la interfaz existente a esta base: el cliente Supabase aún debe sustituirse. No usar datos de DIFARMÁS, CAI ni respaldos reales. No desplegar ni fusionar con Testing o Producción.

## Arquitectura objetivo

- Farmi.exe (interfaz de escritorio que reutiliza React/TypeScript), sin credenciales de base en el renderer. Electron es candidato, no instalado ni empaquetado todavía.
- API/servicio Windows local con autenticación propia, sesiones revocables, permisos actuales y catálogo explícito de operaciones. No exponer SQL ni RPC arbitrario. Conexiones de usuario con rol de ejecución limitado; el propietario de migraciones no es la identidad del servicio.
- PostgreSQL 17 nativo, puerto 56432 dedicado, escucha en 127.0.0.1, contraseña aleatoria SCRAM, carpeta de datos propia y manifiesto de esquema. El piloto crea y controla un proceso privado; todavía no registra un servicio Windows.
- Reutilizar las funciones transaccionales existentes. Las funciones auth.uid()/auth.jwt() son un contrato SQL interno para futura API; no constituyen un sistema de login. No hay usuarios predeterminados ni autenticación nueva en N01.
- Próximas fases: API y autenticación, adaptador de frontend, pruebas por módulo sin internet, respaldo cifrado y restauración en clúster independiente, actualizador firmado y rollback de esquema, instalador y accesos directos. Red local solo tras evaluación de HTTPS, autenticación y seguridad.

## Validación técnica N01

1. Instalar Node.js 22 y los binarios oficiales de PostgreSQL 17 para Windows x64, o usar la instalación existente de **binarios** sin utilizar su base. [Distribución oficial](https://www.postgresql.org/download/windows/).
2. Descargar esta rama en otra carpeta. No reutilizar la carpeta del piloto Docker.
3. Ejecutar `node --test native/native.test.mjs`, luego `node native/launcher.mjs start` o `native\INICIAR_BASE_NATIVA.cmd`. Se crea un clúster nuevo bajo `%LOCALAPPDATA%\DIFARMAS-FarmiNativePilot-v1`; si hay una instalación incompleta no se sobrescribe. La primera instalación de PostgreSQL/Node requiere internet, no el lanzador.
4. Si los binarios no están en la ubicación oficial, configurar `FARMI_PG_BIN` con la ruta absoluta de la carpeta bin de PostgreSQL 17. No proporcionar URL ni credenciales remotas.
5. `node native/launcher.mjs status` verifica identidad y esquema; `node native/launcher.mjs smoke` ejecuta escritura sintética con rollback, no crea cuentas permanentes. `node native/launcher.mjs stop` detiene únicamente el clúster identificado, conservando datos.

No abrir el frontend heredado para operar: aún utiliza Supabase y no está conectado al motor nativo. No hay Farmi.exe ni acceso LAN. No borrar el directorio para solucionar fallos. El manifiesto rechaza cambios de esquema; todavía no existe actualización o recuperación automática. La contraseña del propietario se mantiene fuera de Git en el directorio local protegido: el piloto no es una implementación definitiva de custodia de secretos.

CI de Windows utiliza los binarios PostgreSQL 17 nativos preinstalados en el runner; no ejecuta Docker. Verificar los resultados antes de instalar. No se acredita funcionamiento en el equipo de la farmacia hasta prueba física.

## Corrección N01.1

El primer CI Windows detectó ETIMEDOUT de pg_ctl y bloqueo de identidad al detener. El lanzador inicia el proceso sin capturar tuberías de salida heredables; conserva el log local y comprueba la IP con host(inet_server_addr()). No se debilita la verificación de identidad ni se borran datos. Pendiente revalidar arranque y reinicio en CI.

## N02.1 — núcleo de autenticación (en validación)

N01 aprobado en CI Windows 49321677998. El nuevo módulo explícito `npm run native:auth-prepare` instala un esquema independiente con manifiesto, credenciales scrypt con sal individual, sesiones opacas de ocho horas (solo huella SHA-256 persistida), revocación y validación de actividad/rol/credencial actuales. `npm run native:auth-smoke` verifica límites de acceso y caducidad con rollback. El rol gateway sigue NOLOGIN y no pertenece a authenticated; no existe servicio HTTP, provisionamiento de usuarios permanentes ni sesión real desde la interfaz. La función de emisión supone una KDF verificada por un proceso de confianza, que todavía debe integrarse; no exponerla al navegador. Pendientes: API con límites de intentos, administración segura, credencial de ejecución limitada y pruebas end-to-end. No modifica N01 ni habilita fiscal.

## N02.2 — servicio de autenticación piloto (en validación)

N02.1 aprobado en Windows, ejecución 49322631670. Con base nativa iniciada y `native:auth-prepare` aprobado, `npm run native:auth-service-prepare` instala un módulo separado con rol de conexión limitado, contraseña aleatoria fuera del repositorio y manifiesto. `npm run native:auth-admin` crea el primer administrador, genera su contraseña y rechaza duplicados; guardar la contraseña de forma segura. `npm run native:auth-serve` abre únicamente 127.0.0.1:56433 (API HTTP, no aplicación ni LAN). Rutas fijas login/session/logout, token Bearer, controles de origen y tamaño, límite temporal de intentos en memoria, sin RPC ni SQL arbitrario. La validación inicial utiliza el propietario; las peticiones usan un rol distinto, pero el proceso piloto corre bajo el mismo usuario de Windows, no hay separación OS de secretos aún. El limitador se reinicia al detener el proceso. No se conecta la interfaz ni se habilita uso real. Pendientes: verificación Windows del flujo completo, integración de acceso React, separación de procesos/secretos, límites persistentes, recuperación de credenciales, gestión de usuarios, operaciones ERP autorizadas. No exponer fuera de localhost.

## N03.1 — primera interfaz nativa (en validación)

N02.2 aprobado en CI Windows 49323205105. Después de preparar el servicio N02.2 y crear el primer administrador, `npm run native:ui-prepare` instala un módulo aditivo de consulta paginada; `npm run native:ui-smoke` prueba permisos y proyección sin persistir datos ficticios; `npm run native:ui-serve` abre http://127.0.0.1:56433. Se sirve HTML/CSS/JS de rutas fijas con la apariencia de acceso Farmi, sin recursos externos ni almacenamiento de token en navegador. La consulta limita a código, nombre, id y existencia (50 filas); verifica sesión y rol cada vez. No da acceso a costos, datos de otras operaciones ni escrituras; usa rol gateway sin acceso directo a tablas. Esta pantalla es una integración inicial separada, no el ERP React completo. La interfaz previa con Docker permanece sin cambios. CI Edge Windows pendiente; no se ha probado desconexión física. Cerrar página pierde token en memoria, la sesión de servidor caduca o se revoca al cerrar sesión. Pendientes: adaptar interfaz existente, operaciones transaccionales, administración, respaldos, instalador y protección de secretos. Solo piloto ficticio.

## N03.2a — inventario: búsqueda y filtros (en validación)

Módulo aditivo `npm run native:inventory-search-prepare` tras N03.1; `npm run native:inventory-search-smoke` prueba 53 productos sintéticos con rollback. La interfaz incluye búsqueda literal insensible a mayúsculas por nombre/código/laboratorio, categorías y presentación visibles, existencia/mínimo, filtros activos/disponibles/bajos/sin stock/archivados y 50 filas por página. No expone costos ni datos internos. La API POST es de solo lectura y valida sesión, rol y filtros; no habilita escrituras. `native:ui-serve` requiere el nuevo manifiesto. Pendiente CI, edición/alta de productos con revisión y validaciones del ERP, movimientos y FEFO. No usar datos reales.

## N03.2b — alta y edición de catálogo (en validación)

N03.2a aprobado en CI Windows 49324741751. Módulo aditivo `npm run native:catalog-prepare`; `npm run native:catalog-smoke` valida alta, edición, rechazo de stock, duplicado de código, revisión antigua, auditoría y rol de solo lectura con rollback. El servidor usa el commit central del ERP y solo permite al Administrador consultar costos y modificar un conjunto explícito de campos. Nuevos productos con stock cero; costo de productos con stock no editable, lotes e históricos preservados, precios e ISV configurables. UI compacta con formulario y botones de alta/edición, prueba Edge con datos ficticios. Sin eliminación ni ajustes de existencias, sin compras, sin emisión fiscal. No es el ERP React completo. Nuevo CI pendiente.

## N03.2c — primera apertura de lote (en validación)

N03.2b aprobado en CI Windows 49325441718. Módulo aditivo `npm run native:lot-prepare` y prueba `npm run native:lot-smoke`. Solo Administrador: apertura de un lote inicial en producto nuevo con stock cero, sin historial ni FEFO previo. Cantidad entera, código, vencimiento vigente, motivo obligatorio y costo del catálogo. El commit central registra stock, lote, Kardex, movimiento general, FEFO y auditoría de forma atómica; revisión compartida y rechazo de apertura repetida. Consulta hasta 100 lotes y 100 movimientos por producto, UI con diálogo Lotes. Pruebas SQL con rollback y Edge. No permite aperturas múltiples, correcciones de stock, recepciones de compras, consumo FEFO, lotes vencidos iniciales ni facturación; esos flujos requieren desarrollo independiente. Solo datos ficticios. CI pendiente.

## N03.2c.1 — diagnóstico de regresión de lotes

CI 49326435133 aprobó las ocho pruebas unitarias, arranque, autenticación, búsqueda, catálogo e instalación del módulo de lotes. La prueba lot-smoke falló con psql código 3; la protección de diagnóstico no mostró el error SQL. Edge no se ejecutó. Se agregan checkpoints al fixture y un extractor acotado de SQLSTATE/contexto, solo para el fixture sintético explícito en runner hospedado de GitHub Actions. No se imprime SQL ni detalle; en uso local se conserva el error genérico. Se mantiene el esquema y el manifiesto sin cambios hasta identificar la causa. No se implementan ajustes ni se habilita uso real. Revalidación pendiente.

## N03.2c.2 — corrección de referencia ambigua del fixture

CI 49326901667: 9/9 unitarias; los checkpoints confirmaron apertura, conciliación, rechazo de duplicados y auditoría antes de fallar en check_permissions. SQLSTATE 42702, columna id ambigua en el bloque de prueba. Se renombra la variable a product_id y se califica auth.users.id en la actualización y comprobación final de rollback. Sin cambios en lot-opening.sql, manifiesto, permisos o lógica de stock. Pendiente revalidar el rol de solo lectura, rollback final y Edge.

## N03.2d — ajustes de inventario sobre lotes existentes (en validación)

N03.2c aprobado en CI Windows 49327438868. Módulo aditivo `npm run native:adjustment-prepare` y prueba `npm run native:adjustment-smoke`. Solo Administrador: corrección física de saldo de un lote ya registrado, entradas/salidas enteras con motivo, revisión y conciliación previa, sin inventario negativo ni entrada a lote vencido; costo del lote debe coincidir con costo de catálogo (casos de valoración diferente requieren flujo contable). Se conserva identidad, se actualiza saldo total, lote, Kardex y movimiento general mediante commit central; auditoría y rechazo de revisión obsoleta. Prueba SQL con rollback y Edge con ajustes positivos y negativos. Sin nuevas recepciones, ventas, cambios de costo, asientos contables ni creación de lotes adicionales. Solo piloto ficticio; CI pendiente.

## N03.3 — clientes y proveedores (en validación)

N03.2d SQL aprobado en CI 49328048049, Edge pendiente al consultar. Módulo aditivo `npm run native:directory-prepare` y `npm run native:directory-smoke`. Alta, edición y desactivación de clientes/proveedores en los arrays personales del ERP, solo Administrador, sin eliminación; búsqueda literal y paginación de 50, código único por directorio/cuenta, revisión personal, permisos verificados por sesión y commit central. Los campos se limitan a código, nombre, teléfono, RTN, correo, dirección, activo; no se permite cambiar crédito ni datos históricos. Pantallas separadas y formularios compactos. Pruebas SQL con dos cuentas sintéticas y rollback, Edge. No se comparte aún el directorio entre cuentas ni se implementan CRM, CxC/CxP, compras o importación real. CI pendiente.

## N03.3.1 — corrección de selectores y reapertura de formularios

CI 49328048049: SQL de ajustes aprobado; Edge llegó al saldo 5 después de ajuste negativo, pero agotó 30 s esperando la etiqueta exacta Tipo de ajuste para la operación positiva. CI 49328523098: etapa SQL de ajustes y directorios aprobada al consultar, Edge todavía pendiente. Se separan las etiquetas de los cinco selectores HTML de sus opciones y se verifican combobox accesibles con nombre exacto; se libera el indicador de guardado antes de refrescar la lista tras cerrar el formulario, evitando descartar una reapertura inmediata. La prueba espera el diálogo abierto y comprueba la opción seleccionada antes de guardar. No cambia SQL ni permisos; pendiente CI completo. No se añade compras hasta revalidación.

## N03.4a — motor de recepción directa de compra (en validación)

N03.3.1 aprobado en CI Windows 49328888021. Módulo aditivo `npm run native:purchase-prepare` y `npm run native:purchase-smoke`: una factura directa para un producto físico ya reconciliado FEFO, hasta cinco lotes con costo común, sin ISV/descuentos ni fraccionamiento, proveedor activo de la cuenta local. El servidor calcula cantidades, total, costo promedio, IDs, fechas, lotes, Kardex, historial de costos y movimiento; crédito genera cuenta por pagar con fecha obligatoria, efectivo/transferencia no. Revisión compartida y personal, duplicado factura, lotes vencidos y entradas inválidas rechazados. Commit central y pruebas SQL rollback más integración HTTP/Edge con consulta posterior. CI pendiente. No existe aún formulario de compra, compras de varios productos, recepción inicial FEFO sin apertura, impuestos, descuentos, orden de compra, asientos contables ni pagos; no usar con datos reales.

## N03.4b — pantalla de Nueva compra (en validación)

N03.4a aprobado en CI Windows 49330870189. Pantalla Compras con buscadores de productos/proveedores de la cuenta, selección de resultados (hasta 50; refinar búsqueda), factura, pago efectivo/transferencia/crédito, vencimiento de deuda, costo común, 1–5 lotes, cálculo preliminar de cantidad/total/costo promedio, confirmación con valores del servidor. Se conservan revisiones de selección y se invalidan ante conflicto; sin reintento automático ni escrituras extra. Se preserva el motor SQL aprobado sin modificar manifiestos. Edge añade compra real de dos lotes a crédito en entorno sintético, confirma saldo y lotes. CI pendiente. Limitado a un producto ya FEFO activo y sin ISV por factura; todavía sin historial visual de compras, recepción de varios productos, apertura inicial por compra, descuentos, órdenes ni asientos contables. Solo piloto.

## N03.4b.1 — revalidación de interfaz de compras

CI 49331639304: nueve pruebas unitarias, arranque/reinicio, autenticación, directorios, ajustes y recepción SQL aprobados. Edge falló antes de llegar al formulario de compras: selector global `getByText('FEFO activo')` coincidía con el texto oculto de Nueva compra y el resumen del diálogo de lotes. Se acota al resumen visible del diálogo abierto. Se amplía la prueba de compras para comprobar el estado inicial, agregar/quitar/renumerar filas y validar la respuesta HTTP real (saldo 13, total 28, promedio 12.16). Fecha mínima de deuda alineada al día UTC del servidor y no se muestra promedio estimado sin costo positivo. No cambia el motor de compras ni manifiestos. CI pendiente; historial y compras multiproducto no añadidos hasta revalidación.

## N03.4c.1 — historial de compras y costos (en validación)

N03.4b.1 CI 49332803201: etapas SQL aprobadas, Edge pendiente al consultar. Se desarrolla un módulo aditivo de solo lectura, sin alterar recepción ni manifiestos existentes: `npm run native:history-prepare` y `npm run native:history-smoke`. Historial de facturas y costos por línea de recepción con proveedor, código/nombre de producto, factura, cantidad, costo unitario, pago y vencimiento según tipo de consulta. Filtros literales insensibles a mayúsculas, paginación de 50, proyección acotada al administrador de la cuenta actual. Nueva sección dentro de Compras, prueba SQL con dos cuentas sintéticas, rollback e integración Edge después de recibir una compra. No incorpora alertas de variación, comparación automática, compras multiproducto, descuentos, impuestos ni pagos. Nuevo CI pendiente.

## N03.4c.2 — comparación histórica de proveedores (en validación)

N03.4b.1 CI 49332803201 aprobado. Nuevo módulo aditivo de consulta por producto, cuenta administrativa actual: agrupa las líneas de lote por factura, calcula costo unitario ponderado, identifica proveedor por ID si está disponible (nombre normalizado para registros antiguos), compara última y anterior factura según ID de recepción y calcula variación porcentual solo con costo anterior positivo. Orden por menor último costo, fecha y factura visibles, paginación de 50, indicador de aumento y mínimo histórico reciente entre proveedores. No son ofertas vigentes; no cambia precios ni registra compras. Prueba SQL con tres facturas, dos proveedores, varios lotes, aislamiento y rollback; Edge consulta un proveedor. Nuevo CI pendiente. Impuestos, descuentos, multiproducto y alertas globales no incluidos.

## N03.4d.1 — motor de recepción multiproducto (en validación)

Historial CI 49333375724 aprobado; comparación CI 49333769915 SQL aprobado, Edge pendiente al consultar. Módulo aditivo `npm run native:multi-purchase-prepare` y `npm run native:multi-purchase-smoke`. Ruta fija POST /erp/purchase/receive-multi, una factura, 2–5 productos distintos ya reconciliados FEFO, 1–5 lotes por producto hasta 10 totales, costo común por producto, sin impuestos, descuentos, fracciones ni apertura inicial. Límites JSON 7500 bytes y HTTP 8192 solo en ruta multiproducto. Construcción de cambios en memoria bajo bloqueo, único commit central con un movimiento por producto, historial por lote, costo ponderado independiente y una cuenta por pagar si crédito. SQL comprueba 2 productos, 3 lotes, costo y deuda, rechazo completo si segundo producto inválido y rollback. CI pendiente; no se ha conectado la pantalla existente al nuevo endpoint ni ejecutado prueba HTTP multiproducto. Solo datos ficticios.

## N03.4d.2 — interfaz de compras multiproducto (en validación)

Comparador CI 49333769915 aprobado completo; motor multiproducto CI 49334314989 SQL aprobado y Edge pendiente al consultar. Nueva compra conserva el flujo simple y añade una lista de productos preparados antes del único registro final. Permite agregar/quitar productos, lotes y costos separados, total acumulado, seleccionar proveedor y pago una sola vez; una línea pendiente también puede formar parte del envío. Máximo cinco productos distintos, diez lotes totales, cinco por producto; revisiones de inventario deben coincidir, ante conflicto se conserva borrador visible pero se bloquea registro hasta limpiar y comprobar datos. No hay escritura al añadir/quitar. Compra de un producto usa endpoint validado anterior; varias líneas usan nuevo endpoint. Edge crea segundo producto, registra apertura, agrega/quita líneas, compra a crédito por 105 L, confirma dos saldos y única factura en historial. CI pendiente. Sin impuestos/descuentos, primera recepción, órdenes ni uso real.

## N03.4e.1 — motor de compra con ISV y descuento (en validación)

Motor multiproducto CI 49334314989 aprobado completo; interfaz CI 49334773111 SQL aprobado, Edge pendiente al consultar. Módulo aditivo `npm run native:priced-purchase-prepare` / `npm run native:priced-purchase-smoke`, ruta fija POST /erp/purchase/receive-priced. Uno a cinco productos FEFO ya activos, hasta diez lotes. Costo unitario bruto sin ISV, descuento fijo monetario por unidad (centavos, menor al costo), tasa explícita 0/15/18 por producto, conforme al selector editable de compras del ERP existente. Costo de inventario neto del descuento y sin ISV, impuesto redondeado por producto a dos decimales; deuda por total de factura. Se persiste desglose bruto/descuento/subtotal/ISV/total y datos históricos; un solo commit central. SQL sintético verifica 15/18 y 0%, rechazo de descuento/tasa inválidos, costos netos, deuda, rollback. Nuevo CI pendiente. No se conecta aún al formulario; no contempla impuesto incluido, descuentos globales/porcentuales, bonificaciones, criterio fiscal por producto, crédito fiscal ni asientos. Primera recepción FEFO pendiente: el validador central exige apertura previa; no se simula una apertura para eludirlo. Solo piloto.

## N03.4e.2 — interfaz de compras con ISV y descuentos (en validación)

Interfaz multiproducto CI 49334773111 aprobado completo; motor con ISV/descuento CI 49335423069 SQL aprobado, Edge pendiente al consultar. Campos de descuento monetario por unidad y tasa de compra editable 0/15/18 (predeterminada según catálogo), desglose de subtotal bruto, descuento, neto, ISV y total. Previsualización en centavos enteros BigInt con redondeo por producto; servidor autoritativo. Compra sin impuesto/descuento conserva rutas anteriores; si el catálogo indica ISV o existe tasa/descuento aplicado usa ruta priced. Prueba Edge mantiene flujos previos y añade factura por 156.17 con 15/18, saldos 20/10, costos 12.66/22.40, historial. No modifica SQL previo. CI pendiente. Primera recepción FEFO, descuento porcentual/global, impuestos incluidos, contabilidad fiscal y uso real pendientes.

## N03.4f.1 — primera recepción directa FEFO (en validación)

Interfaz ISV/descuento CI 49335869631 aprobado completo. Módulo exclusivo del piloto nativo, no toca migraciones Supabase ni manifiestos instalados anteriores. Añade función privada de elegibilidad/reconciliación de primera recepción y adapta dos condiciones exactas del validador FEFO instalado, conservando el resto. Solo productos físicos nuevos con stock cero, sin historial en inventario ni cuentas, sin unidades/fracciones/precio con impuesto incluido; requiere compra real, factura, proveedor, activación FEFO en el mismo patch, lotes no apertura, Kardex Compra, referencias y cantidades/costos conciliados. Ruta fija receive-initial reutiliza motor priced y un commit central; admite productos ya activos junto a nuevos. SQL rollback prueba primera recepción mixta (producto nuevo 5 unidades costo 13; existente 7), rechazo sin documento, deuda, impuestos, permisos, historial y segunda recepción; CI vuelve a ejecutar apertura y priced tras instalar adaptación. CI pendiente, interfaz y prueba HTTP específicas pendientes; ampliar pruebas negativas del validador central antes de uso real. No cambia cloud ni piloto Docker.

## N03.4f.2 — primera recepción desde Nueva compra (en validación)

Motor primera recepción CI 49336693343 aprobado completo. UI acepta FEFO activo o elegibilidad de producto nuevo devuelta por lot_detail, muestra aviso de activación en la primera compra y dirige una factura con cualquier línea nueva a receive-initial con los campos priced incluso si ISV y descuento cero. Rutas anteriores conservadas para reposición; no cambia el motor ni manifiestos. Edge crea producto nuevo, sin apertura, compra mixta con producto existente por L111, verifica existencias 5/12, costos 13/22.50, historial y un solo movimiento Compra con referencia de factura. Smoke amplía pruebas directas de validador FEFO: candidato válido y rechazo de referencias de lote/Kardex y cantidad histórica alteradas, permiso insuficiente. Nuevo CI pendiente. Sigue piloto, producto ya registrado en catálogo, stock cero sin historial; no creación automática desde compra ni uso real.

## N03.5a — motor de órdenes de compra (en validación)

Primera recepción CI 49337395978 aprobado completo. Módulo SQL/HTTP aditivo: órdenes confirmadas de planificación con proveedor activo, hasta 20 productos distintos de catálogo, cantidades enteras, costos antes de ISV y tasas 0/15/18, fecha de entrega opcional, notas y forma de pago prevista. Documento compatible con purchaseLogistics/procurement, IDs y número OC en servidor, oferta interna única y total calculado. Consulta paginada 50, detalle de líneas, cancelación exclusiva de órdenes nativas confirmadas sin recepción ni compra registrada, preservando documento. Permisos administrador, cuenta propia y revisión; commit central solo purchaseLogistics, sin inventario ni deuda. Prueba sintética orden 169 (145+24), búsqueda, aislamiento, revisión y cancelación, ausencia de mutaciones ajenas y rollback. CI pendiente. Sin interfaz, recepción vinculada, solicitudes de cotización, envío/impresión o productos no registrados. No usar orden como compra directa; vinculación pendiente.

## N03.5b — interfaz de órdenes de compra (en validación)

Motor órdenes CI 49342627114 en ejecución al consultar. Ventana independiente desde Compras, buscadores de producto/proveedor, hasta 20 líneas de catálogo con cantidad, costo e ISV previstos, totales en centavos, entrega prevista, forma de pago, notas, historial filtrable y detalle, cancelación explícita de orden confirmada no recibida. Revisiones y permisos del motor; una mutación invalida el borrador de recepción con proveedor seleccionado. No se reciben lotes desde esta ventana. Edge prueba orden 169 L, quitar/reagregar línea, consulta y cancelación, y saldos de inventario intactos. CI pendiente. Sin recepción vinculada, solicitudes de cotización, productos manuales ni impresión; no usar compra directa para recibir una orden.

## N03.5c.1 — motor de recepción completa vinculada (en validación)

Motor órdenes CI 49342627114 aprobado; interfaz CI 49343075453 SQL aprobado, Edge pendiente al consultar. Ruta fija receive de purchase-order, solo orden nativa confirmada de cuenta propia, productos FEFO ya activos, proveedor activo sin cambio de nombre, recepción completa de 1–20 productos y hasta 40 lotes (máx. 5 por producto), vigencia mínima de seis meses según regla logística existente. Cliente aporta orden, factura, fecha, vencimiento de pago y lotes; cantidades, costos, ISV y forma de pago provienen de orden, sin descuentos ni cambios de precio. Dos llamadas al commit central dentro de la MISMA transacción y subtransacción de excepción: prepara datos de factura, luego registra estado Recibida, compra, deuda si crédito, lotes, Kardex, historial y costo ponderado. No queda preparación persistida si recepción falla. SQL fixture 169 L, dos productos, tres lotes, stock 12/7, costos 11.67/22.14, una deuda; rechazo de parcial, exceso, fecha corta, doble recepción, cancelación posterior, cuenta ajena y rollback. CI pendiente. UI y pruebas HTTP específicas pendientes. Productos sin FEFO en órdenes aún no se pueden recibir: la regla de primera recepción excluye historial de órdenes, requiere adaptación estricta futura; tampoco recepción parcial, cambios de precio, descuentos ni productos manuales. No usar compra directa para recibir una orden.

## N03.5c.2 — interfaz de recepción completa vinculada (en validación)

Interfaz órdenes CI 49343075453 aprobada; motor recepción CI 49343573538 en ejecución al consultar. Botón Recibir orden en confirmadas nativas, ventana de recepción con consulta de FEFO/revisión de cada producto, factura/fecha/pago, precios y cantidades de orden fijos, lotes editables hasta 5 por línea y 40 totales, vencimiento mínimo seis meses, conciliación de cantidades y bloqueo de registro incompleto. Ruta receive vinculada, revisión personal/de inventario, sin reintento automático y ante conflicto conserva datos hasta cerrar/revalidar. Historial de orden y compra actualizado; acciones recibir/cancelar desaparecen al recibir. Edge conserva prueba cancelación y agrega orden L169, 3 lotes, rechazo visual de cantidad parcial, saldos 25/15 y costos 12.93/23, historial. Nuevo CI pendiente. No cambia SQL ni habilita parciales, productos sin FEFO, cambios de precio, descuentos o impresión. Solo piloto.

## N03.5d.1 — motor de entregas parciales (en validación)

Motor recepción completa CI 49343573538 aprobado; interfaz CI 49344002698 SQL aprobado, Edge pendiente al consultar. Módulo aditivo independiente, conserva recepción completa. Solo orden nativa, productos FEFO activos, una factura real que cubre todo el pedido (importe explícito debe coincidir con total de orden), referencia única de entrega, costos/ISV/pago de orden, lotes con seis meses mínimos. Primera entrega registra factura y deuda completa si crédito, pero stock solo recibido; posteriores preservan factura/deuda intactas y anexan historial y lotes bajo mismo purchaseId. Saldo por producto, estado Recepción parcial o Recibida, rechazo de exceso, factura diferente, referencia duplicada y revisión obsoleta. Consulta de progreso solo cuenta propia. Fixture sintético dos entregas de 3 y luego 2+3 unidades, factura 169, deuda única, inventario 10/4 y luego 12/7, rollback. Nuevo CI pendiente. No UI/HTTP específico probado, ni múltiples facturas por orden, cambios de precio, primera recepción sin FEFO o entrega sin factura. Las cifras estimadas por entrega no son documentos fiscales independientes; impuesto de factura se conserva. Solo piloto.

### N03.5c.2 / N03.5d.1 — corrección de prueba Edge

CI 49344002698 falló antes de arrancar Edge por redeclaración léxica de receiptResponse en auth-service-ci.mjs; SQL de recepción completa aprobado. Se aísla el escenario nuevo en un bloque léxico y añade node --check para los cuatro archivos JS/MJS antes de CI. Revalidación pendiente, motor parcial de e0ca001 pendiente.

## N03.5d.2 — interfaz de entregas parciales (en validación)

Motor parcial CI 49344629433 SQL aprobado, revalidación de sintaxis CI 49344738402 aprobada, Edge pendiente al consultar. Conserva recepción completa y añade Recibir entrega parcial/Continuar recepción. Consulta saldo por línea, lotes opcionales en productos no entregados, impide exceso y entrega vacía. Primera entrega exige importe real de factura igual al total y confirmación explícita de que cubre todo el pedido; posteriores bloquean factura, fecha, vencimiento de pago e importe. Referencia única por entrega, API parcial, revisiones y bloqueo ante conflicto sin reintento automático. Edge prueba dos entregas de orden L169, rechazo de importe de factura parcial, cantidades pendientes 2/3 y cierre 30/18 en inventario, misma compra y una factura en historial. CI pendiente, sin cambios SQL. No admite varias facturas o recepción sin factura, ni productos sin FEFO. Solo piloto.

## N03.5e.1 — solicitudes de cotización (motor, en validación)

Revalidación recepción completa CI 49344738402 aprobada; pantalla parcial CI 49345203485 SQL aprobado, Edge pendiente al consultar. Módulo SQL/HTTP aditivo para solicitudes SC en purchaseLogistics/procurement, estado Solicitada/Cancelada, hasta veinte productos activos distintos del catálogo, cantidades enteras, ISV previsto, costo referencial derivado del catálogo, fecha prevista opcional y notas. No proveedor asignado, oferta, orden confirmada, compra, stock ni deuda; total 0. Paginación/búsqueda, detalle y cancelación preservando documento, administrador y cuenta propia, revisiones. Fixture sintético de dos líneas y rechazo de totales/proveedor/producto inyectados, conflicto, aislamiento y rollback. CI pendiente. UI, ofertas reales de proveedores, comparación y conversión a orden, productos manuales y exportación/impresión pendientes; no se ha enviado ninguna solicitud externa. Solo piloto.

## N03.5e.2 — interfaz de solicitudes de cotización (en validación)

Recepciones parciales CI 49345203485 aprobado completo. Motor solicitudes CI 49345786043 en ejecución al consultar. Botón Solicitudes de cotización al inicio de Compras y ventana independiente: selección de catálogo, cantidades e ISV referencial, costo derivado del catálogo no editable, máximo 20 líneas, fecha y notas. Historial separado con filtros, detalle y cancelación explícita. Revisiones y permisos del motor, borrador invalidado ante conflicto, sin reintento automático. Edge crea SC de dos productos, quita/reagrega línea, filtra, consulta y cancela; conserva tres órdenes anteriores y saldos 30/18/5. CI pendiente. No cambia SQL, no registra ofertas ni envía documentos; conversión, productos manuales e impresión pendientes. Solo piloto.

## N03.5e.3a — ofertas y comparación (motor, en validación)

Motor solicitudes CI 49345786043 aprobado; UI CI 49346178146 pendiente al consultar. Módulo aditivo SQL/HTTP: hasta 20 ofertas inmutables, una por proveedor activo de cuenta propia, por cada solicitud nativa abierta. Una entrada por línea, cotizado/no cotizado, costo unitario positivo antes de ISV, cantidad disponible, fecha real no futura y notas. Precios no cotizados null, disponibilidad 0. Solo ofertas completas y proveedor todavía activo con mismo nombre comparables: subtotal por cantidades solicitadas, ISV por línea, total, diferencia frente a mínimo; incompletas sin total comparable. Solicitud conserva líneas, estado y total cero, sin stock, orden, factura ni deuda. Prueba sintética A L169, B L153.96, C incompleta sin total, diferencia 15.04, permisos, duplicidad, conflicto, líneas ajenas, cancelación preservada y rollback. CI pendiente. UI, edición de oferta, conversión, productos manuales y exportación pendientes; no consulta automática de precios ni envío externo. Solo piloto.

## N03.5e.3b — interfaz de ofertas (en validación)

Solicitudes CI 49346178146 aprobado completo; motor ofertas CI 49346657781 en ejecución al consultar. Ventana Ofertas desde historial SC, selección proveedor activo sin oferta, cotizado/no cotizado, costo antes de ISV, disponibilidad, fecha/notas, vista previa solo de oferta completa, comparación autoritativa del servidor, diferencia al mínimo, detalle y conservación de ofertas canceladas. Bloqueo ante revisión obsoleta; sin reintento automático. Edge crea tres ofertas A 169, B 153.96, C incompleta, verifica ranking/diferencia 15.04, detalle, tres ofertas en historial y regresión de cancelación e inventario. CI pendiente. Sin editar ofertas, convertir a orden, productos manuales ni envío externo. Solo piloto.

## N03.5e.4a — conversión de oferta en orden (motor, en validación)

Motor ofertas CI 49346657781 aprobado; interfaz CI 49347081046 pendiente al consultar. Módulo SQL/HTTP aditivo para convertir la misma solicitud SC nativa abierta en OC confirmada, con oferta completa seleccionada, proveedor activo sin cambio de nombre y productos de catálogo compatibles; compara identidad/presentación/laboratorio/unidad con solicitud, deriva importes de oferta (antes de ISV e ISV por línea), fecha de entrega y pago explícitos. Conserva id, fecha, notas, número SC y todas las líneas/ofertas, incluyendo costo referencial; guarda fecha original de entrega y fecha de conversión. Sin compra, stock ni deuda hasta recibir. Proyección detail_v2 muestra costos elegidos (no referenciales) y datos de origen e historial de ofertas; las rutas existentes de recepción consumen items. Prueba sintética A169/B153.96/C incompleta, conversión B, rechazo de duplicidad/incompleta/conflicto/ajeno/inyección, conservación exacta, orden única; recepción de orden convertida con FEFO ya activo, deuda 153.96, stock 12/7, costos 10.83/21.71 y rollback. CI pendiente. UI de conversión y visualización del historial de ofertas en OC pendientes; no edición de ofertas, productos no registrados ni activación FEFO inicial por orden. Solo piloto.

## N03.5e.4b — interfaz de conversión de ofertas (en validación)

Motor conversión CI 49347685433 e interfaz comparador CI 49347081046 aprobados. Botón Convertir en orden solo para ofertas completas comparables de solicitud abierta, confirmación explícita de proveedor/total/fecha/pago, bloqueo ante conflicto sin reintentos, actualización del historial SC y acceso a orden OC desde Compras. Orden muestra número SC, costos de oferta elegida, fecha de conversión e historial íntegro de ofertas con detalle y selección. Edge conserva escenario cancelación y agrega SC independiente con A169/B153.96/C incompleta, verifica conversión única, precios 12/24, historial de tres ofertas, sin stock alterado. CI pendiente, sin cambios SQL. No productos manuales ni edición de ofertas. Solo piloto.

## N03.5f.1 — solicitudes con productos no registrados (motor, en validación)

Motor conversión CI 49347685433 aprobado; UI CI 49348899589 en ejecución al consultar. Módulo aditivo create/detail v2, rutas existentes. Solicitudes mixtas o solo manuales hasta 20 líneas; manual incluye nombre, concentración, presentación, laboratorio y unidad, cantidad e ISV, identidad UUID de línea sin productId, costo referencial null. Rechazo de campos extra, identidad ambigua y duplicados manuales por descripción normalizada (sin distinguir mayúsculas ni espacios extremos). Ofertas existentes admiten línea manual por UUID; conversión se bloquea por falta de producto vinculado. Sin alta automática, compra, stock o deuda. Fixture mixto con oferta 201 L, manuales de distinta concentración, cancelación, rechazo, aislamiento y rollback. CI pendiente. UI y vinculación explícita aún pendientes; no recibir ni convertir una línea manual sin vincular. Solo piloto.

## N03.5f.2 — interfaz de productos no registrados (en validación)

Conversión UI CI 49348899589 aprobada; motor manual CI 49349334338 en ejecución al consultar. Formulario modal Producto no registrado dentro de solicitudes, nombre/concentración/presentación/laboratorio/unidad/cantidad/ISV, líneas mixtas o manuales, duplicados por descripción y eliminación individual. Solicitud manual sin costo de catálogo, revisión de inventario actual para solicitud exclusivamente manual; identificación clara en historial y ofertas por descripción, conversión oculta si hay línea sin vincular, sin alta de inventario. Edge prueba dos concentraciones, duplicidad, quitar una, solicitud exclusivamente manual, oferta L32 y ausencia de alta. CI pendiente, sin cambios SQL. Vinculación explícita, edición de ofertas, impresión y primera recepción por orden pendientes.

## N03.5f.3b — vinculación desde solicitud (en validación)

Desde Ver solicitud, Vincular producto permite seleccionar una coincidencia de catálogo y confirmar. Registrar producto crea ficha separada con stock y costo cero; después se confirma el vínculo. El alta nativa admite Unidad y nombre compuesto de hasta 120 caracteres; no se convierten unidades automáticamente. Si no se confirma, la ficha permanece en catálogo. Las ofertas conservan sus identificadores. CI pendiente; primera recepción por orden aún no admitida para FEFO inicial.

## N03.5g.2 — primera recepción completa por orden (validación visual pendiente)

En Órdenes de compra → Recibir orden, un producto nuevo con stock cero y sin lotes/Kardex puede iniciar recepción completa; el servidor verifica que no exista otro antecedente comercial incompatible y activa FEFO en la misma transacción de compra. Primera entrega parcial de un producto sin FEFO permanece bloqueada. Los costos e ISV provienen de la orden confirmada. La prueba SQL de N03.5g.1 pasó; Edge pendiente de revalidación.

## N03.7a — impresión comercial de compras

Desde Ver solicitud / Ver orden, Imprimir solicitud / Imprimir orden abre una vista previa carta. Solo documentos guardados; la solicitud no expone costos referenciales ni ofertas. La orden verifica precios, ISV y total guardado. Imprimir documento reconsulta la revisión y abre el diálogo estándar de impresión del sistema; permite seleccionar impresora o PDF según Windows. No es factura fiscal. La impresión física requiere validación operativa.

## N03.8b — Compras inteligentes

Desde Nueva compra, Compras inteligentes abre una ventana independiente de planificación sin guardar compras. Ventana de ventas 30/60/90 días, cobertura objetivo 7–90 días, búsqueda y paginación. Se muestran ventas brutas, promedio diario, stock y stock apto FEFO, mínimos, órdenes pendientes y compra sugerida. Sin ventas o FEFO conciliado no se genera una cantidad. No mide aún devoluciones ni tiempo real de venta de cada lote; la fiabilidad depende del historial de facturación. No sustituye la revisión del comprador.

## N03.9b — POS Venta piloto

Desde el menú POS Venta, administrador puede buscar productos disponibles, añadir hasta 30 líneas únicas, editar cantidades y elegir detalle/mayor. Verificar carrito consulta precio vigente, ISV y asignación FEFO; cada edición borra los importes confirmados. No reserva ni descuenta inventario, no genera número ni factura. Cobrar permanece deshabilitado hasta completar motor de ventas y facturación. Los datos del carrito se descartan al cerrar con confirmación.

## N03.9e.2 — Simulación de cobro

Después de verificar un carrito se puede abrir Simular cobro, elegir efectivo o transferencia ficticia y comprobar cambio e importe. La confirmación reconsulta el carrito sin reserva de stock; si cambia la revisión exige verificar nuevamente. No realiza transacciones ni confirma fondos bancarios. Cobrar real permanece deshabilitado.

## N03.9f.1 — Historial de ventas piloto

Desde POS Venta se consulta Historial de ventas, con filtros por número/producto y tipo, paginación y detalle. Solo ventas piloto guardadas de la cuenta local; simulaciones no se registran. No incluye edición, anulación, emisión fiscal ni cobro. La prueba SQL crea y revierte una venta sintética.

## N03.9f.2 — Integración sintética de ventas

La prueba Edge en GitHub Actions hospedado guarda una venta ficticia usando el motor privado al final del flujo, consulta el historial y verifica descuento único de stock. El comando requiere condiciones sintéticas y no está expuesto al HTTP; no se usa en instalaciones de clientes. Cobrar real permanece deshabilitado.

## N03.9g — Comprobante piloto

En el detalle de una venta piloto guardada, Imprimir comprobante piloto abre una vista previa carta con referencia interna, productos, subtotales, ISV y pago ficticio. Se comprueba identidad y conciliación de importes al abrir e imprimir. El documento está marcado NO FISCAL y usa el diálogo de impresión estándar; no es factura SAR ni acredita pago real. Impresión física pendiente.

## N03.9h.2 — Configuración fiscal (borrador)

El administrador puede comprobar datos ficticios de RTN, CAI, serie, rango y fecha límite. La consulta local devuelve una vista previa del número y disponibilidad según el registro local. No guarda datos, no reserva números, no certifica autorización SAR. Al cerrar se limpia el formulario. La emisión fiscal sigue deshabilitada.

## N03.9h.3a — Borradores fiscales persistentes

Módulo de almacenamiento separado, acceso por administrador y cuenta propia, revisiones y revalidación al guardar. Solo datos ficticios (RTN ceros, CAI X, serie 998-998-01). No es almacenamiento de autorizaciones reales, ni reserva, ni emisión. Interfaz de guardado pendiente.

## N03.9h.3b — Cargar y guardar borrador fiscal ficticio

Al abrir Configuración fiscal se carga el borrador propio. Comprobar valida los campos y Guardar borrador solo se habilita con datos ficticios verificados. Los cambios invalidan la comprobación. Cargar borrador descarta cambios previa confirmación; Limpiar formulario no elimina el registro. Ante conflicto, recargar antes de guardar. La emisión sigue deshabilitada.

## N03.9h.4a — Auditoría de borradores

La auditoría registra cambios efectivos desde la instalación del módulo, en la misma transacción del borrador. No incluye CAI, RTN ni tokens. Consulta paginada por cuenta de administrador; sin edición ni borrado por el gateway. No reconstruye cambios anteriores, no es un registro de emisión fiscal ni demuestra autorización SAR.

## N03.9h.4b — Historial fiscal visual

Desde Configuración fiscal → Historial de cambios fiscales, se consultan eventos de creación/modificación de borradores ficticios. El detalle muestra campos modificados, valores anterior/nuevo y revisiones. Solo lectura; no incluye CAI ni RTN ni acredita emisión fiscal. Al cerrar se conserva el formulario.

## N03.10a — Finanzas: resumen de registros

El resumen por período y cuenta separa ventas piloto, compras registradas y saldo actual de proveedores (todas las fechas). No es saldo de caja ni estado de resultados. La fecha es local de Honduras y las operaciones de consulta no modifican datos. Interfaz y libro de caja pendientes.

## N03.10b — Interfaz Finanzas

Finanzas presenta ventas piloto y compras registradas del período, métodos de pago y cuentas por pagar actuales (todas las fechas). Permite hoy, mes o rango personalizado. Los importes no son caja conciliada ni dinero real; no modifica registros. El libro de caja será un módulo separado.

## N03.10c.1 — Apertura de caja ficticia

Turno independiente por cuenta administrador, saldo inicial de prueba, sin efecto en caja real, ERP ni ventas. UUID de operación y una sola apertura vigente por cuenta. Interfaz, movimientos y cierre pendientes; no usar para operación comercial.

## N03.10c.2 — Ventana Caja piloto

Desde Finanzas → Caja piloto, consultar turno y abrir con saldo inicial ficticio y confirmación. Si una apertura no se confirma, actualizar antes de reintentar. Una caja abierta se recupera al volver a la ventana. No representa caja real ni modifica el ERP. Movimientos y cierre pendientes.

## N03.10d.1 — Movimientos ficticios de caja

Ingresos y egresos independientes de ventas, pagos o bancos. El saldo se calcula desde apertura y movimientos. No se admiten egresos que excedan saldo; los reintentos idénticos no duplican movimientos. Historial de solo lectura y revisión del turno. Interfaz y cierre pendientes; no usar con dinero real.

## N03.10d.2 — Interfaz de movimientos de caja

La ventana Caja piloto presenta saldo calculado, ingresos, egresos e historial. Registrar requiere concepto, importe y confirmación de datos ficticios. Ante resultado incierto confirma el mismo intento sin duplicarlo. No se admiten egresos mayores al saldo. Cierre y arqueo pendientes; caja real no habilitada.

## N03.10e.1 — Arqueo y cierre ficticio

El motor compara saldo esperado del libro con efectivo contado ficticio. Una diferencia exige motivo. Cierre transaccional, idempotente y de solo lectura posterior; se permite nueva apertura. Historial independiente del ERP y sin dinero real. Interfaz pendiente.

## N03.10e.2 — Interfaz de arqueo y cierres

Caja piloto → Arqueo y cierre de turno compara saldo esperado y contado ficticio. Una diferencia exige motivo y confirmación. Tras cierre se recupera el estado actual y se puede abrir otro turno. Historial de cierres muestra diferencias y detalles, solo lectura. No usar dinero real.

## N03.10e.3 — Comprobante de arqueo ficticio

Historial de cierres → Ver cierre → Vista previa de arqueo → Imprimir arqueo piloto. Se vuelve a leer el cierre antes de cada impresión; si el registro ya no está en la página, actualizar historial. Impresión mediante diálogo estándar de Windows/Edge, sin validez fiscal. No acredita efectivo real. Prueba física pendiente.

## N03.10f.1 — Cuentas por cobrar y pagar

Consulta de saldos existentes por cuenta, con búsqueda, filtros, vencimientos y detalle de historial registrado. CxC incorpora notas de crédito/débito; excesos y pagos no conciliados se identifican para revisión. No crea ni modifica deudas, notas o abonos. Interfaz y pagos piloto pendientes.
