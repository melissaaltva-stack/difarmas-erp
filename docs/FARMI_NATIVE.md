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
