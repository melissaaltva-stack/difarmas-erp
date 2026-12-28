## Testing · Reestructuración visual integral Farmi (21/12/2026)

- Diseño centralizado en farmi-design-system.css, preservando tema, acento, preferencias y densidad. Componentes FarmiFields mantienen controles HTML nativos, referencias y eventos. Acciones ordinarias migradas a FarmiButton.
- Controles táctiles de 44 px, casillas uniformes, inputs de 16 px en móvil, navegación, campos, filtros y atajos coherentes. Geometría de controles especializados, tablas densas e impresión preservada.
- Configuración > Apariencia > Vista previa del diseño ofrece ejemplos sin modificar datos comerciales.
- Validación automática: check:design, prueba sintética de 1440, 1024, 768, 390 y 320 px, temas claro/oscuro, interacción y cero escrituras. Estado de pruebas se confirma tras ejecución CI.
- No hay migraciones de datos ni cambios de lógica de negocio; despliegue solo de Testing.

## Testing · Descripciones opcionales (21/12/2026)

- Configuración > Apariencia > Mostrar descripciones de páginas y ventanas. Preferencia personal por cuenta y navegador, inicialmente desactivada; exportable e importable con las preferencias de apariencia.
- Las descripciones de interfaz se marcan explícitamente con data-farmi-description; el selector se aplica solo a pantalla. Se conservan campos, etiquetas, cifras, avisos, errores, contexto fiscal y de seguridad, y contenido de impresión. El texto explicativo del registro rápido POS puede mostrarse al activar la preferencia; continúa oculto por defecto.
- Validación: pruebas de normalización, persistencia por cuenta y exportación; prueba sintética de apariencia, persistencia tras recarga, página y modal POS, validación de campo y aviso fiscal. Browser smoke comprueba primero la navegación y capa de notificaciones del registro de cliente. Sin cambios de datos, lógica de negocio ni producción.

## Testing · Registro rápido de cliente desde POS (21/12/2026)

- Base 51722774. Se elimina el texto explicativo de Nuevo cliente y se mueve su modal fuera del panel de cobro para que la campana y el contador de alertas queden detrás del fondo modal. Los avisos flotantes conservan su estado y capa original al cerrar el registro.
- Prueba sintética de capas, vista móvil, cancelación sin escritura y reapertura de notificaciones; se ejecuta al principio de Browser smoke. Sin cambios de negocio, datos, inventario o producción.

## Testing · Diseño uniforme de Farmi (21 de diciembre de 2026)

- Base f77cbdad. Se comparten estilos de pantalla para formularios, filtros, búsquedas, paginación y tablas. Se migraron acciones de registros, búsquedas de inventario y compras, tablas de recepción, precios y devoluciones. Se mantienen los controles especializados de caja y la impresión.
- Verificar el grupo de interfaz en Browser smoke, incluida la comparación de estilos efectivos en siete pantallas con tema claro de escritorio y oscuro móvil. Sin cambios de datos ni de producción.

# Continuidad — Compras por cotización (Testing, 20/12/2026)

- Rama: `feat/qa-farmi-81-revalidation`. Producción / main sin modificaciones.
- Nueva compra: tipo de documento Solicitud de cotización, incluso si todos los productos existen en catálogo. Las solicitudes no reciben inventario ni generan deuda.
- Historial de órdenes: ofertas con disponibilidad, precio neto, vencimiento ofrecido, plazo, forma y términos de pago; comparador por producto y selección manual o por mejor precio elegible.
- Generación por proveedor en una sola confirmación de snapshot: solicitud original bloqueada y órdenes independientes enlazadas. Se conserva la conversión histórica de una sola oferta; no se divide una misma línea entre varios proveedores.
- La recepción y CxP existentes se mantienen: productos vinculados, factura real guardada, recepciones parciales y deuda una sola vez por factura/orden. La interfaz de recepción permite varios lotes FEFO por línea, con límite acumulado de unidades pendientes. Los vencimientos ofrecidos son informativos; los reales se capturan al recibir.
- Validación de 4e58037: Vercel READY, compilación y 716 pruebas unitarias aprobadas (85 archivos), grupo de compras integrado y UX operativo aprobados en GitHub Actions (ejecución 50694392487). Producción sin cambios.
- Ampliación de la validación: prueba sintética específica de recepción a crédito de tres lotes en dos entregas, rechazo de exceso y fecha de vencimiento ausente, una sola compra y una sola CxP; el grupo de compras se ejecuta primero en Browser smoke. Consultar su resultado antes de promover. Impresión física y aceptación con usuarios reales aún pendientes. No promover automáticamente.

---

## Testing · Experiencia de usuario — fase 12 (20 diciembre 2026)

- Rama feat/qa-farmi-81-revalidation; base 988d7066ef6ea7d1abe551f72ebe4219453f4199. Fase 11: 33 casos prioritarios y 159 de batería completa aprobados, 16 omitidos; run 50683767521 aprobado. Build, integración, seguridad y rendimiento aprobados.
- Petición: botones realmente uniformes entre páginas. Implementado FarmiButton y contrato visual único de variantes/estados/tamaños, con 440 instancias en 69 componentes; los eventos, tipos de botón, atributos, clases heredadas y reglas de negocio se conservan. Se exceptúan controles especializados (escaneo, cantidades, cobro compacto, pestañas/navegación, cierre de diálogo). Sin cambios en datos, SQL, permisos, fiscalidad o producción.
- Pruebas de navegador de diseño compartido: 10 módulos en claro/escritorio y oscuro/móvil y editor de producto; regresión general e integración selectiva. Primer CI: 33 casos prioritarios aprobados y 1 fallo del nuevo contrato (Reporte inicial no tenía botón migrado; run 50691780865). Se migran descarga de reporte/catálogo de dos iconos, descarga histórica, recepción de transferencia y búsqueda de imagen. Segunda validación: 33 aprobadas y 1 fallo por captura de transición hover en botón detrás del editor, tras aprobar 10 módulos y catálogo escritorio. Se normaliza transición y se mide estado final, acotando el diálogo. Nueva CI pendiente. No promover a producción sin aceptación operativa.

## Testing · Experiencia de usuario — fase 11 (20 diciembre 2026)

- Rama feat/qa-farmi-81-revalidation, base 3a14a0035caf0b69d7e649ff4542e23214d1158d: fase 10 READY, pruebas prioritarias de navegador, build, seguridad e integración aprobadas; regresión completa: 156 aprobadas, 16 omitidas, 1 fallo (run 50682325472, botón Cancelar de editor de producto a 36 px en perfil móvil apaisado). Se retira la imposición de altura ordinaria de fase 10 únicamente en el pie especializado del editor para recuperar su altura táctil previa.
- La anchura de acciones de inventario se adapta a los tres tamaños de densidad; tipografía y padding responden a preferencias. Pestañas con texto legible, glifos compartidos, foco visible y cierre táctil de 44 px; se revela la pestaña activa al navegar o cambiar el ancho solo dentro de la tira horizontal. Submenús móviles más legibles. No se modifican reglas de negocio, facturación, permisos, datos, SQL ni producción.
- Dos regresiones nuevas con datos sintéticos incluidas en CI prioritaria. Pendiente validar CI y preview del nuevo commit, luego realizar aceptación física (impresión, dispositivos simultáneos, inventario y restauración de respaldo real en aislamiento). No promover a producción.

## Testing · Experiencia de usuario — fase 7 (20 diciembre 2026)

- Rama feat/qa-farmi-81-revalidation, base cf1635e5: fase 6 READY; 713 unitarias, 22 casos específicos de navegador, 153 de batería completa y 16 omitidos, workflows aprobados. Auditoría de 211 mediciones automatizadas de pantalla (197 casos identificados): sin desbordamiento general ni acciones fuera de ancho en los casos medidos, en perfiles de escritorio, portátil, tablet y móvil (temas claro/oscuro según perfil). No equivale a revisión visual manual ni dispositivos físicos.
- Corrección transversal: usar página 1 en la misma renderización al cambiar filtros/tamaño de página, aunque el número de páginas disminuya; paginación superior anuncia cambios, controles táctiles de 44 px. Filtros de columnas: búsqueda sin tildes y palabras en cualquier orden, foco inicial y retorno al cerrar con Esc/aplicar, cierre al perder foco o abandonar contexto, posicionamiento acotado al viewport visual, controles táctiles y protección del atajo F2 en desplegables. Reglas de filtros, orden, exportaciones, impresión y persistencia existentes conservadas. Dos pruebas sintéticas nuevas de regresión; ejecución CI pendiente. Producción intacta, sin cambios SQL.
- Siguiente fase: validar resultados de CI de fase 7 y pruebas de aceptación operativa pendientes con usuarios (impresión física, dos dispositivos simultáneos, inventario y recuperación de respaldo real aislado).

## Testing · Experiencia de usuario — fase 6 (20 diciembre 2026)

- Rama feat/qa-farmi-81-revalidation. Base 30ff904a: build, 713 unitarias, integración selectiva, seguridad DB, rendimiento y 18 casos específicos de navegador aprobados; batería completa: 149 aprobados y 16 omitidos, todos los workflows success. Reportes tabulares con paginación en pantalla y exportación/impresión completa de registros filtrados; los reportes de datos actuales identifican su alcance sin fechas engañosas. RRHH: búsqueda de personal, asistencia y permisos, filtros y paginación; Redes sociales: búsqueda, filtros de canal/etapa, alta disponible y catálogo completo buscable; Notificaciones: búsqueda, filtros, contadores y aclaración de alcance de marcar todas. No se alteran reglas de registro, permisos, impuestos, SQL ni datos reales. Preview 1908d491 READY; 713 unitarias e integración selectiva aprobadas. Navegador específico: 21 aprobadas, 1 fallo al resolver la etiqueta Estado (encabezado en vez del selector después de marcar individualmente). Se explicitan nombres accesibles de los filtros y se revalida; se conserva el período de otros reportes al limpiar el texto de una consulta actual. CI de la corrección pendiente. Producción intacta.
- Siguiente fase: auditoría UX transversal, accesibilidad móvil/teclado y validaciones operativas pendientes (impresión física, dos dispositivos, respaldo real).

## Testing · Experiencia de usuario — fase 5 (20 diciembre 2026)

- Rama feat/qa-farmi-81-revalidation. Base f74d88fd: build, 713 unitarias, seguridad DB y 14 casos específicos de navegador de fase 4 aprobados; suite completa en ejecución al iniciar esta fase. Contabilidad: navegación accesible común, filtros de período, búsqueda en diario/mayor/catálogo, paginación e indicador de cuadre del borrador; impresión y cálculos permanecen completos, sin modificar asientos ni persistencia. Configuración: filtros de usuarios por búsqueda, rol y estado, conserva ediciones visibles; protección de formatos no guardados al cambiar subsección y estado de preferencias. Tablas consolidadas usan FarmiTable sin cambiar RPC. Pruebas sintéticas nuevas y regresión de impresión y cuentas registradas incorporadas al navegador específico. Validación CI del nuevo commit pendiente; producción intacta.
- Siguiente fase propuesta: Reportes especializados, RRHH, Redes sociales, Notificaciones y auditoría visual transversal.

## Testing · Experiencia de usuario — fase 4 (20 diciembre 2026)

- Rama feat/qa-farmi-81-revalidation. Base ec014f34: fase 3 READY; 713 pruebas unitarias y pruebas específicas de navegador, integración selectiva, seguridad DB, rendimiento, compras integradas, aceptación POS y pérdidas aprobadas; batería completa de navegador aprobada: 145 casos, 16 omitidos por configuración; todos los workflows success. Finanzas: búsqueda F2/Esc en CxC/CxP, filtros de facturas en CxC y estados semánticos compartidos; vista de saldo estimado sin escritura en abonos/pagos y notas; búsqueda en historiales de gastos, ventas, cobros/pagos, movimientos y cierres con exportaciones coherentes; controles de compras recibidas y reportes. Consulta de cierre confirmado usa los importes guardados; muestra otros movimientos netos, no inventa el desglose. Sin cambios de reglas financieras, permisos, impresión, impuestos ni SQL. Pruebas sintéticas específicas y regresión de Finanzas. Preview eb17ad52 READY, build y 713 unitarias aprobadas, integración selectiva aprobada. Navegador específico: 13/14 aprobadas; el caso de caja confirmó importes y bloqueo de edición hasta la etiqueta de Observaciones, que no se resolvió por nombre exacto. Se explicita el nombre accesible y se revalida. Producción intacta.
- Próxima fase: Reportes especializados, Contabilidad y Configuración.

## Testing · Experiencia de usuario — fase 3 (20 diciembre 2026)

- Rama feat/qa-farmi-81-revalidation. Base bca6253d: corrección ISV POS desplegada, validador SQL aplicado únicamente a Testing; validaciones unitarias, navegador selectivo y seguridad DB aprobadas. Ahora Clientes, Proveedores y Compras comparten búsqueda operacional F2/Esc, contador y alta en directorios, búsqueda de personas y proveedores sin tildes, navegación de filas con teclado, edición de proveedor con estructura visual de cliente y resumen de compra alineado. No cambia identidad, validación de duplicados, compras, inventario, impresión ni impuestos; sin operaciones SQL. Se incorpora una prueba sintética integral y cuatro casos unitarios del buscador. Preview df31b6c READY, 713 pruebas unitarias aprobadas e integración selectiva aprobada. Navegador: 8/9 aprobadas; caso nuevo validó búsqueda, teclado y apertura de formulario hasta la selección de pago, cuyo nombre accesible exacto no se resolvió. Se explicitan etiquetas accesibles de estado, condiciones de pago y plazo; revalidación completa aprobada en ec014f34 (9 casos específicos, 145 de la suite completa y 16 omitidos; todos los workflows success). Producción intacta.
- Siguiente fase propuesta: Finanzas y caja. Revisar estados, filtros, tablas y formularios de CxC y CxP sin alterar contratos contables.

## Testing · ISV en Ventas/POS (20 diciembre 2026)

- Rama feat/qa-farmi-81-revalidation. Corrección versionada POS 1: toma la tasa 0/15/18 de la configuración vigente del producto, calcula descuentos por línea y factura, base neta e ISV redondeados por línea, total, cambio, utilidad sin ISV, historial, devoluciones e impresión ticket/carta. El formato de una venta gravada muestra subtotal, descuento e ISV aun si su plantilla los ocultaba; no modifica las plantillas guardadas. Precios explícitamente con ISV incluido y tasas inválidas conservan bloqueo de revisión, compartido con el contrato estándar. La tasa no se infiere en productos legados sin configuración.
- Se actualiza únicamente el validador de precios Testing en supabase/operations/testing_pos_isv.sql: preserva catálogo, permisos y precisión anterior para estándar y POS legado sin impuestos. Los documentos históricos no cambian. Pruebas unitarias de centavos, tasas y devoluciones; navegador sintético de carrito mixto de tasas, impresión, stock y rechazo; pruebas SQL directas y RPC delta/commit en transacción desechable. Vercel READY, 709 pruebas unitarias, seguridad DB y navegador selectivo aprobados; validador aplicado y comprobado únicamente en Farmi-testing. Producción intacta.

## Testing · Experiencia de usuario — fase 2 (20 diciembre 2026)

- Rama feat/qa-farmi-81-revalidation. Base 74c83651: build, navegador y seguridad DB success, preview READY. Se incorpora búsqueda operacional F2/Esc/limpiar en POS, documentos comerciales e Inventario, acciones de carrito accesibles, aviso previo del bloqueo existente de productos con ISV en POS, indicador FEFO en Facturación estándar y restablecimiento de filtros de inventario. No altera cálculo fiscal, correlativos, FEFO, escrituras, permisos ni impresión.
- Se añaden dos pruebas sintéticas específicas a la primera etapa del workflow de navegador. Validar resultado CI y preview. Producción intacta. Próxima fase: Clientes, Proveedores y Compras.

## Testing · Experiencia de usuario y sistema de diseño — fase 1 (19 diciembre 2026)

- Rama feat/qa-farmi-81-revalidation. Se revisaron capas CSS compartidas y se agregó un contrato UX de pantalla sobre tokens existentes: buscador de módulos por nombre/sinónimos (Ctrl+K, flechas, Enter y Escape), filtrado por permisos reales, accesos rápidos de Dashboard, selección de navegación, foco, estados de sincronización, ordenamiento accesible y estilo unificado de lotes. Respeta preferencias, permisos, límites de pestañas, tema e impresión. Documentado en docs/FARMI_DESIGN_SYSTEM.md.
- Base 15b1f55a: Vercel READY, SQL sintético y seguridad DB success, integración selectiva y rendimiento success, 699 pruebas unitarias aprobadas. La prueba de múltiples lotes en navegador falló durante arranque (estado Iniciando el sistema antes de llegar a Inventario); se ajustó a la espera de arranque compartida para revalidar. Se añadieron pruebas específicas de UX, autorización y móvil. Primer preview cd018a64 READY, 703 pruebas unitarias, integración selectiva, seguridad DB y rendimiento success. Los tres casos nuevos del navegador fallaron antes de cargar la interfaz: Vite preview se ejecutó sin VERCEL=1, a diferencia de la compilación. Se corrige la configuración común del job y se adelantan las pruebas específicas. Se conserva la geometría de viewport visible del diálogo al abrir teclado móvil. Preview 319de103 READY. El paso de navegador corregido ejecutó los tres casos: dos aprobados (múltiples lotes y permisos RRHH), uno falló exclusivamente en la búsqueda del plural «lotes» tras validar la navegación de escritorio, teclado, búsqueda acentuada, pestañas y modo oscuro. Se añade coincidencia singular/plural y prueba unitaria. Pendiente última revalidación. Producción intacta.

## Testing · Registro de múltiples lotes desde producto (19 diciembre 2026)

- Rama feat/qa-farmi-81-revalidation. Nuevo producto permite agregar y quitar filas de lote/vencimiento/cantidad, calcula existencia total, crea lotes de apertura y activa FEFO de forma atómica. Editar un producto legado concilia exclusivamente la existencia existente; para productos FEFO muestra lotes registrados de solo lectura y permite añadir entradas nuevas con motivo y ajuste auditado. No se cambian identidades históricas. El formulario conserva el flujo anterior cuando no se elige la carga múltiple. Compras conserva recepción como fuente de ingresos. Operación SQL versionada en supabase/operations/testing_product_lot_entries.sql; prueba SQL sintética con rollback superada en Testing. Pruebas unitarias y navegador agregadas; verificar CI y despliegue antes de promover. Producción intacta.

## Testing · Nombre de cliente ocasional en facturas (19 diciembre 2026)

- Rama feat/qa-farmi-81-revalidation. En Facturación estándar, escribir el nombre en Cliente lo guarda en el documento, aunque no se elija un registro; se añade la opción Usar nombre sin registrar. En Ventas/POS se hace visible esa opción y se cierra el selector al salir. No crea clientes automáticamente. El RTN se puede escribir en el campo existente. El nombre ocasional se limpia tras confirmar la factura estándar, y se conserva en el historial para reimpresión. Para el crédito nuevo estándar se conserva la selección de un cliente registrado; no se alteran los contratos de guardado, correlativos, inventario, impuestos ni permisos. Pruebas de navegador con nombres acentuados y RTN ficticio, cambio desde un cliente registrado, impresión ticket/carta, reimpresión y ausencia de escritura de clientes. Pendiente CI y preview. Producción intacta.

- Base anterior dfe10e04: preview READY y base Farmi-testing verificada; build 50551916895 (694 pruebas), seguridad PostgreSQL 50551916971 (incluido correlativo compartido bajo concurrencia), navegador 50551916919 (136 aprobadas y 16 omitidas en la suite general), integración selectiva 50551916879 y rendimiento 50551916866 completaron success.

---

## Testing · Correlativo compartido de Ventas y Facturación (19 diciembre 2026)

- Rama feat/qa-farmi-81-revalidation. La función instalada elegía una serie fija de diez dígitos para estándar. Se usa la configuración de factura y el registro común por serie para ambos módulos. El tipo sigue determinando permisos. El siguiente contador se valida al guardar con la revisión y el bloqueo compartido. En modo local se consulta el historial de ambos módulos.
- Cambio exclusivo de Farmi-testing en supabase/operations/testing_unified_invoice_sequence.sql. No renumerar registros, activar SAR ni promover a Producción. Base previa de Testing con 34 números registrados y sin CAI. Recargar pestañas antiguas tras desplegar. Aplicado y verificado en Farmi-testing. 34 números antes y después, cero duplicados. Preview 2ce737c READY https://difarmas-q2ink5ckp-melissaaltva-2389.vercel.app con URL de Testing comprobada, 694 unitarias y seguridad PostgreSQL aprobadas (50550642295 y 50550642337). Recorrido POS → estándar → POS aprobado en Chromium sintético. Se acotó el selector de O06 POS al diálogo de cobro. Etapa dirigida de POS aprobada en 50550889107. En la prueba de dos sesiones 50550889156 se observó la espera de bloqueo y el rechazo de la venta concurrente. Se corrige el delimitador SQL de la verificación posterior. En fb2e460 la compilación y la seguridad PostgreSQL (50551168868) pasaron, incluidas dos sesiones independientes con una sola venta aceptada y el siguiente número compartido. Pasaron también las pruebas dirigidas de Ventas y Facturación en Chromium. Se ajustó la expectativa de pestañas en la prueba general de Inventario para el flag de Pérdidas sin tocar la interfaz. Revisar la última ejecución general. Enlace estable de la rama https://difarmas-erp-git-feat-qa-farmi-81-reva-7db2d1-melissaaltva-2389.vercel.app. No se acredita emisión fiscal oficial ni prueba física en dos equipos.

---

## Pérdidas — diseño compacto alineado con Farmi (15 diciembre 2026)

- Usuario solicita mejorar página según captura del preview da5972b. Se sustituye barra heredada por FarmiFilterBar y FarmiFilterField, icono de limpiar, búsqueda separada alineada con exportaciones, cuatro indicadores compactos, tabla estándar con columnas ajustadas y estado vacío discreto. Aviso de simulación visible y compacto; formulario con búsqueda y selector de ancho completo. CSS exclusivamente acotado a la página y diálogo; tokens comunes de Farmi para ambos temas. Tabla de escritorio sin ancho mínimo heredado; móvil contiene desplazamiento en la tabla. Prueba de diseño sintética comprueba alineación, altura, filtros, no desbordamiento y capturas desktop/móvil. Pendiente validación CI y preview. No se altera lógica de baja, persistencia, permisos, bases ni producción.

---

## Pérdidas — búsqueda completa del catálogo (15 diciembre 2026)

- Preview 572f5f0 READY dpl_8d9Pe6k27cC8dhu3Hf5aXRuZc5cw. Usuario informa producto no aparece. Causa posible confirmada en código: límite de 100 coincidencias, búsqueda sensible a tildes y exclusión silenciosa de stock cero/archivados/servicios. Se elimina el truncamiento global mediante paginación de 50; búsqueda por términos, código, nombre, lote, presentación, laboratorio y otros campos, con explicación visible de impedimentos y sin permitir bajar stock cero. Se agregan pruebas unitarias y de navegador con más de 100 productos. Pendiente CI y nuevo preview. No se conoce el producto específico ni se ha accedido a sus datos.
- Se conserva simulación sin persistencia en Testing; el despliegue previo superó job losses-simulation 49603691479 y build 49603691535. Ninguna escritura a Supabase, ni cambio en Producción o Native.

---

## Pérdidas — validación de Testing sin escrituras (15 diciembre 2026)

- d5e417b se incorporó por avance directo a feat/qa-farmi-81-revalidation. Build 49603337424 success; ejecución 49603147065 etapa dirigida Inventory loss registration with synthetic data success (dos casos); suite general en ejecución. Vercel flag VITE_FARMI_INVENTORY_LOSSES=true exclusivamente preview de QA, URL pública de esa rama verificada hacia Farmi-testing. Solicitud anterior de despliegue rechazada por límite diario Vercel Hobby HTTP 402 api-deployments-free-per-day; no hay preview READY de d5e417b al consultar. No se repite una solicitud rechazada por cuota ni se altera plan o facturación.
- Se comparte guarda simulationOnly entre UI y hook: cualquier URL distinta de la ficticia farmi-e2e.invalid impide persistir; flag de simulación solamente restringe aún más. Se añade job de navegador aislado con backend ficticio que comprueba cálculo, rechazo de cantidad excesiva, ausencia de botón de autorización, aviso explícito y cero escrituras/estado intacto incluso tras recarga. Se mantiene prueba de persistencia ficticia también en rama QA. Nuevas pruebas pendientes de CI. No habilita escritura en Testing real, no migra base ni despliega producción. Pendiente autorización de servidor, protección transaccional, recuperación y contabilidad sin duplicar; revisar CI y publicar preview cuando Vercel permita despliegues.

---

## Pérdidas y bajas de inventario — rama independiente (15 diciembre 2026)

- Rama feat/inventory-losses-qa desde fase 91. Se mantiene la estabilización en feat/qa-farmi-81-revalidation. Pestaña de inventario, formulario de baja, motivos, filtros, exportación, totales al costo y registro por lote. Planificador valida cantidades, costo, vencimiento, conciliación FEFO, pedidos/traslados pendientes y operación repetida. Kardex registra salida mediante Ajuste y referencia de baja; stock, lotes y movimientos se envían juntos mediante confirmSaleSnapshot. Solo administrador activo en interfaz y hook; requiere inventario compartido, sincronización y flag VITE_FARMI_INVENTORY_LOSSES=true (desactivado por defecto).
- aa39f44 incorpora servicio, UI y cinco pruebas unitarias; a9e11d8 corrige signo de ajustes del Kardex. Se añaden casos de navegador para baja FEFO confirmada, cantidad excesiva, cancelación, recarga y usuario solo lectura. El flag se habilita exclusivamente en Browser smoke de esta rama con credenciales ficticias; no es una configuración de Vercel o Supabase. CI pendiente.
- Solicitud explícita de mostrar en Testing: se corrigen nombres accesibles de selectores tras fallo 49602159170; se limita el guardado al host ficticio farmi-e2e.invalid y se añade simulación sin persistencia para el preview de Testing. Build inicial 49602159083 y seguridad 49602159067 success, caso solo lectura aprobado; caso de registro pendiente de revalidación. No habilitar escrituras reales hasta autorizar el servidor y probar recuperación. El flag de interfaz puede habilitarse exclusivamente en preview de QA conectado a Farmi-testing. No se habilita en Producción. Pendiente comprobar permisos específicos en servidor, persistencia de metadatos de pérdida y lectura selectiva, concurrencia/idempotencia central, pérdida no confirmada tras recarga, pruebas de navegador y PostgreSQL desechable. La autorización del cliente no sustituye autorización en servidor. No generar Expense ni movimiento de caja; falta integración contable con débito pérdida/crédito inventario, no duplicar costo ni gasto. Pendientes reversión controlada, cuarentena y prevención. Sin migración, activación SAR ni despliegue manual; no modificar Producción, Testing ni Farmi Native.

---

## Fase 91 — factura confirmada ante rechazo de autorización QZ (15 diciembre 2026)

- Fase 89: seguridad 49600432564, build 49600432463 e integración selectiva 49600432437 success; Browser smoke 49600432448 etapa dirigida Operational POS acceptance on synthetic browser fixtures success (casos cierre de pestaña con venta persistida), suite general aún en ejecución en consulta inicial. Fase 90: build 49600674599 e integración selectiva 49600674603 success; navegador 49600674659 y seguridad 49600674733 en ejecución, no declarar aprobados los casos de venta no persistida.
- ce42355 incorpora dos pruebas O06 POS y estándar en e2e/farmi.pw.mjs: cola carta ficticia, endpoint local de certificado QZ interceptado con HTTP 401, guardado confirmado antes de informar fallo de impresión, sin fallback automático; historial permite seleccionar explícitamente ticket sin cola configurada y reimprimir por navegador simulado. Verifica mismo número, una solicitud de venta, stock 5→4, un movimiento y estado comercial inalterado. No se toca lógica productiva. CI nuevo pendiente de resultado.
- Límites: prueba de rechazo de autorización antes del envío QZ, no caída de websocket durante despacho ni papel físico. Reimpresión simulada mediante selección explícita de otro formato, no éxito QZ. Siguiente: validar CI de fases 90/91; cubrir rechazo de despacho QZ (evidencia unitaria existente y evaluar integración); diseñar identidad de operación, reconciliación e idempotencia central, sin migrar base activa. Cierre del proceso completo, servidor independiente, recuperación real, medio externo e impresión física pendientes. Sin activación SAR ni despliegue. Producción, Testing y Farmi Native permanecen intactos.

---

## Fase 90 — venta interrumpida no persistida y revisión durante solicitud pendiente (15 diciembre 2026)

- Fase 89: build 49600432463 e integración selectiva 49600432437 success. Browser smoke 49600432448 y seguridad 49600432564 en ejecución al consultar; no declarar aprobados los casos de cierre de pestaña.
- f2424d9 parametriza las pruebas O05 de cierre de página en POS y estándar para cuatro casos: escritura persistida (dos existentes) y solicitud que termina sin persistencia (dos nuevos). En los nuevos se reabre página del mismo contexto antes de liberar la solicitud, se revisa historial vacío, se cancela explícitamente el descarte y se comprueba bloqueo mientras la solicitud sigue en vuelo. Tras liberar el servidor sintético sin persistencia se verifica nuevamente historial y bloqueo, se acepta descarte, se comprueba habilitación del formulario nuevo, una sola solicitud y numeración, cero ventas y movimientos, stock original 5 y cero impresión. No se toca lógica productiva. Build nuevo 49600674599 en cola; CI navegador pendiente de resultado.
- Riesgo abierto: la ausencia de factura en el historial no prueba que una solicitud en vuelo haya fallado; el test cancela revisión por decisión del operador, no demuestra impedimento automático de un descarte prematuro. No hay idempotencia central ni confirmación transaccional del estado de operación. Siguiente: validar CI de fases 89/90, O06 fallo QZ tras guardado, diseñar reconciliación central con identidad estable por operación, rechazo de reutilización incompatible y confirmación verificable antes de desbloquear. Cierre del proceso completo, servidor real independiente, recuperación real, medio externo e impresión física pendientes. Sin activación SAR ni despliegue. Producción, Testing y Farmi Native permanecen intactos.

---

## Fase 89 — cierre de pestaña durante guardado de venta (15 diciembre 2026)

- Fase 88: build 49599926154 y seguridad 49599926046 success. Browser smoke 49599926057, etapa dirigida Operational POS acceptance on synthetic browser fixtures success; suite general todavía en ejecución al consultar. Evidencia sintética, no operación física ni servidor real.
- 5d2250b amplía exclusivamente e2e/farmi.pw.mjs: dos casos O05 (POS y estándar) cierran la página con solicitud de venta detenida en servidor simulado, liberan la solicitud para persistir una sola venta sin acuse, abren otra página del mismo contexto de navegador y revisan bloqueo, historial, cancelación/descarte explícito, una numeración, un movimiento, stock 5→4, ausencia de nueva escritura e impresión. Fixture de ruta por contexto opcional, sin alterar los casos existentes. CI navegador 49600432448 y seguridad 49600432564 en cola al consultar; no declarar aprobados los dos casos hasta resultados.
- Límites: cierre de pestaña con almacenamiento del mismo contexto, no cierre completo del proceso ni reinicio del equipo, no servidor real. No prueba respuesta tardía posterior al descarte si el servidor aún no ha confirmado, ni protección central entre módulos, pestañas o equipos. Siguiente: validar CI, cubrir cierre con venta no persistida y revisión con solicitud todavía en vuelo, revisar O06 fallo QZ posterior al guardado y diseñar reconciliación/idempotencia transaccional central. Recuperación real independiente, medio externo e impresión física pendientes. Sin activación SAR ni despliegue; no se modificaron Producción, Testing ni Farmi Native.

---

## Fase 88 — protección persistente en facturación estándar (15 diciembre 2026)

- Fase 87: build 49598498273 y seguridad 49598498332 completadas success; Browser smoke 49598498205 etapa dirigida POS success, suite general aún en ejecución en consulta inicial. Fase 86 navegador general 49597773927 success. Bloqueo local POS, recuperación desde historial y descarte revisado aprobados en pruebas sintéticas.
- afe41c3 comparte liberación del marcador únicamente para intento exacto; e41dd1e protege nueva factura estándar antes de onComplete con marcador separado por cuenta y módulo, bloquea emisión/guardado de pedido/edición mientras existe incertidumbre, conserva bloqueo ante fallo, y permite descarte explícito tras revisión con sincronización confirmada (o demo). 53cb8a7 limpia selección transitoria de pedido/cotización/lote de pedidos al descartar, sin modificar esos registros. No aplica marcador nuevo a edición de factura o pedido existente. 72f05a0 agrega caso O05 estándar con respuesta perdida, revisión avanzada, recarga, historial, cancelación y aceptación de descarte, sin nueva escritura ni impresión. dff47c7 comprueba liberación exacta estándar sin tocar borrador/guardia POS. Nuevo CI pendiente.
- Límites: protección por navegador/cuenta/módulo, no exclusión entre POS y estándar, pestañas o equipos ni idempotencia central. Rechazo de guardado de causa indeterminada exige revisión conservadora. La confirmación del operador no es verificación automatizada del historial. No se garantiza seguridad si se borra almacenamiento. Pendiente validar CI y revisar cierre del navegador durante petición, fallo de QZ posterior al guardado y estrategia de identificador transaccional central. Recuperación real independiente, medio externo e impresión física pendientes. Sin activación SAR ni despliegue. Producción, Testing y Farmi Native permanecen intactos.

---

## Fase 87 — protección local persistente de cobros POS inciertos (15 diciembre 2026)

- Fase 86: build 49597774463 y seguridad 49597774152 completadas success; Browser smoke 49597773927 etapa dirigida POS success, suite general aún en ejecución. O05 revisión remota avanzada y recuperación de factura tras recarga aprobados en navegador simulado; no garantizaba impedir el recobro manual del carrito restaurado.
- 7fd268e agrega posCheckoutGuard.ts con marcador local por cuenta, identificador de borrador e intento, sin datos de cliente, monto o correlativo, sin vencimiento automático. 27f04ad integra marcador antes de onComplete, bloquea nuevo cobro y pedido mientras exista incertidumbre, elimina el carrito persistido antes de liberar el marcador tras guardado confirmado; en fallo de almacenamiento conserva bloqueo, no cambia resultado confirmado ni impide imprimir factura guardada. Permite descartar únicamente el borrador activo correspondiente, con sesión sincronizada y confirmación explícita de revisión de historial. No anula ni repite venta. Un rechazo de onComplete sin distinción de causa también conserva marcador (decisión conservadora). Cambio de marcador en otra pestaña exige recarga. cc74f22 añade cuatro unitarias de persistencia, aislamiento por clave, orden de limpieza y fallo cerrado. ceec3f2 amplía O05 con bloqueo después de recarga, cancelación y aceptación de descarte, carrito vacío persistido y nuevo carrito permitido sin otra escritura. CI pendiente.
- Límites: protección local por navegador/cuenta, no es idempotencia transaccional del servidor ni exclusión atómica entre pestañas, equipos o borrado de almacenamiento. Marcador inválido o discrepancia de borrador requiere revisión; no eliminar localStorage para forzar cobro. No se extendió a facturación estándar; pendiente revisar estrategia central con identificador de operación y reconciliación fiable. Siguiente: validar build y O05, comprobar fallos de almacenamiento y cierre antes de respuesta; continuar O06 fallo QZ tras guardado y evaluar estándar. No ejecutar pruebas contra datos reales. Producción, Testing y Farmi Native permanecen intactos; sin activación SAR ni despliegue. Recuperación real y medio externo pendientes.

---

## Fase 86 — recuperación de respuesta perdida y revisión remota avanzada (15 diciembre 2026)

- Fase 85: build 49596523779 y seguridad 49596523824 completadas success; Browser smoke 49596523719 job 152727946432 etapa dirigida POS success, suite general aún en ejecución. O12 POS y estándar agotamiento de rango aprobados en navegador simulado. Fase 84 seguridad 49596072474 success.
- 5f4fd26 corrige fixture O05 para representar revisión remota avanzada tras persistir una venta con respuesta perdida; comprueba lectura de recuperación, bloqueo de confirmación, recarga y búsqueda de factura original, ninguna nueva escritura, numeración ni impresión. CI pendiente. No prueba bloqueo de recobro manual tras recargar: POS conserva borradores en localStorage y puede restaurar carrito sin confirmación. Riesgo pendiente de verificar y resolver con protección persistente de operación incierta, reconciliación explícita y sin inferir que una factura con datos parecidos es la misma venta. No declarar idempotencia integral.
- Siguiente: confirmar nueva prueba O05, abordar protección persistente del borrador incierto (también evaluar estándar), luego O06 fallo QZ tras guardado. Validación integral con servidor independiente y hardware, recuperación real y medio externo pendientes. Sin activación SAR ni despliegue. Producción, Testing y Farmi Native permanecen intactos.

---

## Fase 85 — resultados de ISV e impresora y bloqueo de correlativo agotado (15 diciembre 2026)

- Fase 84 build 49596072345 completado success; Browser smoke 49596072310 job 152726307510 etapa dirigida POS completada success, suite general aún en ejecución. O10 estándar gravado y O07 unitario de cola desaparecida tras precalentamiento aprobados. Seguridad 49596072474 en ejecución al consultar.
- 919aea9 añade dos casos O12 en navegador simulado: agotamiento de rango central en POS y estándar, sin escritura, cambio de inventario ni impresión; valida tipo de solicitud de numeración. CI 49596523719 navegador, 49596523779 build, 49596523824 seguridad pendientes. 22e2b21 actualiza matriz de 14 casos con evidencia confirmada y brechas operativas, sin aprobar pruebas físicas.
- Siguiente: validar O12, completar recuperación O05 tras respuesta perdida con revisión remota avanzada y recarga del historial; cubrir O06 fallo QZ tras guardado. Validación integral con servidor independiente y hardware, recuperación real y medio externo pendientes. Sin activación SAR ni despliegue. Producción, Testing y Farmi Native permanecen intactos.

---

## Fase 84 — facturación estándar gravada y revalidación de cola QZ (15 diciembre 2026)

- Fase 83: build 49595733782, seguridad 49595733720 e integración selectiva 49595733835 completadas success. Browser smoke 49595733774 job 152725068205 etapa dirigida POS completada success, suite general aún en ejecución. Transferencia, mixto, crédito, FEFO y rechazo de producto gravado POS aprobados en navegador simulado. No acredita operación física.
- cc4829c añade O10 estándar: dos unidades a 20, descuento 10% (4), base 36, ISV 15% (5.4), total 41.4, pago efectivo 50, stock 5→3, movimiento único, no impresión antes de confirmación y leyenda interna. 7912cd5 corrige reutilización de conexión QZ precalentada revalidando cola explícita antes de despacho. 357d331 agrega regresión O07 de desaparición de cola con websocket activo y reintento exclusivamente explícito. Revalidación de cola añade una consulta QZ al camino precalentado; no garantiza disponibilidad física posterior ni mejora de latencia. Nuevo CI 49596072310 navegador, 49596072345 build, 49596072474 seguridad pendientes.
- Siguiente: confirmar O10 y O07 nuevos, actualizar matriz de evidencia operativa, cubrir faltantes sin repetir casos aprobados. Entorno operativo independiente, impresión física, recuperación real y medio externo siguen pendientes; sin activación SAR ni despliegue. Producción, Testing y Farmi Native permanecen intactos.

---

## Fase 83 — corrección de pruebas de pago y cobertura FEFO/ISV POS (15 diciembre 2026)

- Fase 82 build 49595131437 y selective browser 49595131610 aprobados. Browser smoke 49595131449 job 152722907685 falló en etapa dirigida: transferencia y crédito no localizaron etiqueta exacta del selector; mixto guardó venta y verificó importes/stock, pero la aserción esperaba farmi_shared_inventory_commit y recibió farmi_save_catalog_delta. No considerar pagos aprobados. 2445087 corrige selector por rol y nombre y permite ambas rutas generales autorizadas, excluyendo delta POS simple para mixto/crédito. No se modifican reglas de negocio.
- a24fe70 agrega casos O11 (dos lotes, asignación de vencimiento más próximo, stock, kardex y preservación de apertura) y O10 parcial (producto gravado bloqueado en POS antes de escribir/imprimir). CI pendiente. Facturación estándar gravada integral todavía pendiente.
- Siguiente: comprobar reejecución de pagos y FEFO/ISV; completar prueba estándar gravada y desconexión de impresora tras precalentamiento. Entorno operativo independiente, impresión física, recuperación real y medio externo pendientes. Sin activación SAR ni despliegue. Producción, Testing y Farmi Native permanecen intactos.

---

## Fase 82 — aceptación de transferencia, crédito y pago combinado (15 diciembre 2026)

- Fase 81: build 49586080277 y seguridad 49586080409 completadas success; etapa dirigida de navegador 49586080412 job 152690299359 completada success (O08 incluido), ejecución general cancelada después de dicha etapa. O07 unitario aprobado; suite general anterior 49585235867 success.
- b36c120 incorpora tres casos O02/O14 en navegador simulado: transferencia con formato carta; pago combinado efectivo 12 + transferencia 10, cambio 2, neto 20 y referencia requerida; crédito con cliente seleccionado, vencimiento y cuenta por cobrar 20. Verifica una venta, stock y movimiento correctos, correlativo e impresión tras confirmación; mixto/crédito conservan ruta completa. a6a933a actualiza trazabilidad operativa. Nuevo CI pendiente, no se presume aprobación ni salida física.
- Siguiente: validar pruebas de pagos, revisar desconexión de impresora después de precalentamiento, cubrir FEFO/ISV en navegador y conservar evidencia. Entorno operativo con base independiente, impresión física, recuperación real y medio externo siguen pendientes; sin activación SAR ni despliegue. Producción, Testing y Farmi Native permanecen intactos.

---

## Fase 81 — trazabilidad operativa y nuevas pruebas de impresión (15 diciembre 2026)

- Fase 80: build 49585235881 y seguridad 49585235787 completadas success; Browser smoke 49585235867 job 152687268999 etapa Operational POS acceptance on synthetic browser fixtures completada success, suite general aún en ejecución en consulta inicial. Fase 78 navegador 49583644661 success.
- 2ebfe85 añade O07 unitario: impresora explícita ausente desde preparación, no usa predeterminada, no crea configuración ni envía, permite reintento explícito tras disponibilidad. 342e134 añade O08 de navegador: reimprime factura POS del historial, conserva documento, estado e inventario, cero escrituras. Nuevo CI pendiente. 27dceec documenta trazabilidad de los 14 casos O01–O14 en docs/FARMI_POS_VALIDACION_OPERATIVA.md, distinguiendo evidencia parcial, pruebas nuevas y pendientes operativos.
- Siguiente: validar O07/O08, cubrir venta transferencia y pago mixto/crédito en navegador, evaluar desconexión después de precalentamiento sin redirigir y preparar validación integral aislada. No se realizó impresión física ni entorno de servidor adicional; recuperación real y medio externo siguen pendientes. Sin activación SAR ni despliegue. Producción, Testing y Farmi Native permanecen intactos.

---

## Fase 80 — entorno de navegador aislado y aceptación POS automatizada (15 diciembre 2026)

- Fase 78 seguridad 49583644464 completada success; navegador 49583644661 en ejecución al consultar. Fase 77 navegador 49583216072 success. Se reutiliza el entorno CI local Chromium con URL ficticia farmi-e2e.invalid y rutas simuladas; no se ha creado un proyecto Supabase adicional ni un despliegue operativo físico.
- 2daf647 amplía fixture navegador con pérdida de acuse después de persistencia exclusivamente sintética. Añade casos O01/O03 (doble activación, un guardado, stock y movimiento únicos, diagnóstico, reimpresión explícita sin otra venta) y O05 (respuesta perdida tras venta simulada persistida, no impresión ni reenvío automático, interfaz bloqueada). 532a177 agrega etapa dirigida en Browser smoke junto con casos existentes de espera de confirmación y rechazo. CI pendiente. O05 no acredita recuperación tras recarga ni reconciliación con servidor real; O01/O03 no acreditan impresión física; no marcar los 14 casos como aprobados. Pruebas SQL en PostgreSQL desechable y pruebas unitarias QZ son evidencia complementaria, no prueba integral de red/QZ real.
- Siguiente: verificar resultados de la etapa dirigida, mapear casos a evidencias existentes y cubrir faltantes. Entorno operativo con base independiente y QZ físico, recuperación real y medio externo siguen pendientes. Sin activación SAR ni despliegue. Producción, Testing y Farmi Native permanecen intactos.

---

## Fase 79 — protocolo de aceptación operativa POS e impresión (15 diciembre 2026)

- Fase 78: build 49583644469 job 152681557169 completado success, compilación y npm test aprobados. Seguridad 49583644464 y navegador 49583644661 en ejecución al consultar; fase 77 seguridad 49583216171 success.
- 93be9fd agrega docs/FARMI_POS_VALIDACION_OPERATIVA.md: 14 casos O01–O14, aislamiento obligatorio, comparación de versiones bajo condiciones equivalentes, muestras frías/calientes, registro de medianas y fallos, separación de medición térmica concurrente y despacho QZ respecto a salida física. 048938b agrega docs/FARMI_POS_EVIDENCIA.csv vacío con 24 campos de evidencia. Documentación, no ejecución física ni aprobación de los casos; no se ha creado ni desplegado entorno adicional.
- Pendiente preparar entorno de QA independiente con datos exclusivamente ficticios y ejecutar las verificaciones automatizables, después validación por operador con impresora física. Si no se acredita aislamiento, no realizar pruebas de escritura ni emisión. Recuperación real independiente y almacenamiento externo siguen pendientes; no activar SAR. Producción, Testing y Farmi Native permanecen intactos.

---

## Fase 78 — diagnóstico local de impresión por etapas (15 diciembre 2026)

- Fase 77: build 49583216036 job 152680079149 completado success, incluidos npm test y compilación. Seguridad y navegador aún en ejecución en consulta inicial; fase 76 seguridad 49582839319 success.
- c226536 mide conexión/resolución de cola y autorización QZ, medición térmica concurrente y duración hasta resolución del envío; 997e740 propaga diagnóstico opcional y tiempo de generar HTML; b30e2b1 muestra cifras locales en POS únicamente tras resolución satisfactoria de QZ, sin telemetría ni almacenamiento de información comercial. Las duraciones concurrentes no son aditivas y la resolución QZ no confirma papel físico. Sin alterar la cola de ventas, diseño, copias, márgenes ni reintentos. 7626da1 y 2ee149f añaden pruebas simuladas de temporización, rechazo sin reenvío, medición concurrente y dimensiones. CI pendiente, sin cifras de impresora física ni mejora de latencia demostrada.
- Siguiente: validar CI y preparar protocolo de medición operativa con datos sintéticos, incluyendo cobro e impresión física en entorno independiente. Recuperación real y medio externo siguen pendientes; sin activación SAR ni despliegue. Producción, Testing y Farmi Native intactos.

---

## Fase 77 — cancelación y limpieza de preparación térmica (15 diciembre 2026)

- Fase 76: build 49582839326 job 152678699408 completado success, incluyendo npm test y compilación; seguridad y navegador aún en ejecución en consulta inicial. Fase 75 seguridad 49582398115 success.
- f3ab779 valida formato térmico antes de crear iframe, permite cancelación con AbortSignal y limpia temporizador, evento y documento incluso ante fallo de montaje. 765bbc6 cancela medición pendiente si falla conexión QZ; mantiene preparación y conexión en paralelo, medición real y espera de fuentes/imágenes. c583c2e añade cuatro pruebas simuladas de geometría, formato inválido/cancelación previa, cancelación durante decodificación y fallo de montaje. CI pendiente. No cambia papel, márgenes, impresora ni datos fiscales, no mide mejora de latencia exitosa ni prueba impresión física.
- Siguiente: validar CI y revisar diagnóstico de tiempos QZ, con recuperación real independiente, almacenamiento externo y pruebas operativas pendientes. Sin activación SAR ni despliegue. Producción, Testing y Farmi Native intactos.

---

## Fase 76 — coordinación de conexiones QZ Tray (15 diciembre 2026)

- Fase 75: build 49582397774 job 152677101247 completado success (compilación y pruebas unitarias). Seguridad y navegador aún en ejecución en consulta inicial; fase 74 seguridad 49582078479 success.
- 688e845 coordina únicamente el establecimiento de conexión QZ en curso para la misma instancia y token, compartido por precalentamiento, descubrimiento y envío. Conserva resolución de impresora seleccionada, firma por solicitud, camino sin certificado y no reintenta automáticamente un envío de impresión. Rechaza compartir una conexión en curso de otra sesión; no acredita toda la seguridad de transición de sesión ni tiempos de impresora física. 997d9a4 incorpora cuatro pruebas con QZ simulado: concurrencia, separación de sesión, fallo y reintento explícito, ausencia de certificado. CI pendiente, sin latencia medida.
- Siguiente: validar pruebas nuevas y revisar métricas de conexión, medición térmica y despacho, con impresión física aún pendiente. Recuperación real y almacenamiento externo siguen pendientes; sin activación SAR ni despliegue. Producción, Testing y Farmi Native intactos.

---

## Fase 75 — preparación eficiente de documentos POS y estándar (15 diciembre 2026)

- Fase 74: build 49582078339 job 152675947619 completado success, incluyendo npm test y compilación. Seguridad y navegador aún en ejecución en consulta inicial. Fase 73 selective browser 49581702676 completado success.
- ef93a0a reutiliza formateador monetario HNL y recorre catálogo una vez para obtener únicamente códigos solicitados en standardData, compartido por POS. Preserva primer producto coincidente, código vacío, productos faltantes, orden de líneas, valores históricos y formato. No cambia la autorización fiscal, cola de guardado, ruta QZ ni diseños. 73de8e5 añade regresión con 1754 productos más duplicados, líneas repetidas y ausentes, importes/descuento, ingredientes, cambio, tres formatos y leyenda de documento interno. CI pendiente; no se presume aceleración medida ni impresión física.
- Siguiente: validar pruebas, medir preparación de documentos con catálogo representativo, revisar tiempos QZ y seguridad de reimpresión sin repetir la venta. Recuperación real independiente y almacenamiento externo pendientes; sin activación SAR ni despliegue. Producción, Testing y Farmi Native intactos.

---

## Fase 74 — preparación de cobro POS y medición por etapas (15 diciembre 2026)

- Fase 73: build 49581702599 job 152674591902 completado success, incluyendo npm test y compilación. Seguridad y navegadores aún en ejecución en la consulta inicial. Optimización de planificador cliente aprobada por pruebas unitarias; no hay medición comparativa de su latencia.
- 268ce9c modifica POS.tsx en rama QA: localiza productos del carrito en un solo recorrido, preserva primera coincidencia y orden de validación de impuestos, pago y stock. Mide desde Confirmar cobro hasta preparación de los datos de factura, separando validación, guardado confirmado y formato, con tres decimales en segundos. Mantiene mediciones de preparación/impresión existentes; no imprime antes de confirmar guardado, no mide papel físico ni pintura de pantalla. No se atribuye mejora cuantitativa todavía. Nuevo CI pendiente.
- Siguiente: validar build y pruebas navegador, comprobar diagnóstico en sesión sintética y continuar revisión del flujo de guardado y preparación fiscal histórica. Recuperación real independiente y almacenamiento externo pendientes; sin activación SAR ni despliegue. Producción, Testing y Farmi Native intactos.

---

## Fase 73 — mediciones confirmadas y optimización del planificador POS (15 diciembre 2026)

- Fase 71 seguridad 49580942598 job 152671849484 completada success. Log FARMI_POS_BENCH_V1: catálogo 1754 productos y 255 imágenes adicionales; completo [30.731,30.041,30.288] ms (mediana 30.288), delta [14.743,13.459,14.718] ms (mediana 14.718); JSON 313468 frente a 804 bytes. Reducciones 51.41% y 99.74%, respectivamente. Solo procesamiento PostgreSQL sintético, tres muestras por ruta; sin red, navegador, commit físico ni impresión. No extrapolar a producción.
- 0e34e1c reutiliza planHistoryAddition para comprobar prefijos de ventas y movimientos sin construir/serializar arreglos históricos duplicados y comprueba pertenencia FEFO/lotes recorriendo cada historial una sola vez. Mantiene comparación de todos los campos restantes, fallback y reglas servidor. 0ce25f5 añade regresión con 1754 productos, 2000 ventas y 2000 movimientos sintéticos: copia estructurada, edición/omisión de historia, venta no coincidente/adicional, FEFO y lotes. Nuevo CI pendiente; no se atribuye mejora medida al cambio cliente todavía.
- Siguiente: validar build y pruebas cliente, medir planificador en catálogo/historial representativos, revisar ruta de cobro hasta impresión sin transacciones reales. Recuperación real y medio externo siguen pendientes; no activar SAR. Producción, Testing y Farmi Native sin cambios.

---

## Fase 72 — publicación verificable de resultados de rendimiento (15 diciembre 2026)

- Fase 70 seguridad 49580672916 completada success. Fase 71 build 49580943084 success y etapa Apply migrations and test access boundaries de 49580942598 (job 152671849484) completada success, incluyendo benchmark de 1754 productos. Suite restante en ejecución; descarga de log devolvió 404 BlobNotFound mientras el job seguía activo. No se registran tiempos inventados ni porcentaje de mejora.
- dad4da1 añade scripts/report_pos_benchmark.py: exige un único resultado, configuración esperada, tres muestras válidas, medianas coherentes y tamaños positivos; publica reducciones con signo y límites de alcance. 1b1d392 captura exclusivamente salida del fixture en CI y genera resumen tras éxito de SQL con pipefail. 3d87a70 añade tres pruebas unitarias de resumen, duplicados/ausencia y evidencia inválida; 346ac82 integra las pruebas en workflow. Nuevo CI pendiente. Siguiente: recuperar mediciones confirmadas, compararlas y localizar cuellos de botella restantes; no declarar ganancia de producción. 
- Sin despliegue, intervención de bases reales ni activación SAR. Recuperación real y medio externo siguen pendientes. Producción, Testing y Farmi Native intactos.

---

## Fase 71 — benchmark comparativo POS fiscal (15 diciembre 2026)

- Fase 70: build 49580673016 aprobado; etapa Apply migrations and test access boundaries de seguridad 49580672916 job 152670872711 completada success, incluyendo POS compacto, correlativo compartido y rango agotado; suite completa y navegador aún en ejecución al consultar. Fase 69 seguridad 49580354567 completada success.
- d35eef6 incorpora benchmark dentro del savepoint de rutas fiscales: catálogo exclusivamente sintético de 1754 productos y 255 imágenes adicionales de 8192 caracteres más prefijo; compara commit completo frente a delta POS con idéntico estado, misma venta y autorización. Una pasada de calentamiento por ruta, tres muestras medidas por ruta, orden alternado, mediana, tamaños JSON, controles de stock, imágenes, venta, movimientos, correlativo y enlace fiscal. Todas las operaciones y catálogo de benchmark revierten; conserva la prueba anterior. Etiqueta de logs FARMI_POS_BENCH_V1. Sin umbral de latencia arbitrario; no incluye red, navegador, impresión ni commit de transacción. CI pendiente, sin cifras todavía. No equivale a rendimiento de Testing real ni demuestra mejora antes de leer resultados.
- Pendiente recuperación real, almacenamiento externo, capacidad, conciliación de esquemas y verificación operativa. Producción, Testing y Farmi Native sin cambios.

---

## Fase 70 — POS rápido, imágenes compactas y correlativo fiscal común (15 diciembre 2026)

- Fase 69: build 49580354508 completado success; etapa Apply migrations and test access boundaries de seguridad 49580354567 aprobada, suite aún en ejecución al consultar. cd471cf amplía el fixture de rutas optimizadas con venta POS posterior a factura estándar y compra, utilizando la imagen compacta vigente y el segundo número de una serie ficticia compartida. Verifica rechazo de movimiento incorrecto, conservación de revisiones/estado y numeración, enlace fiscal, rechazo de repetición con revisión vencida, agotamiento de rango en ambos módulos y ausencia de nuevos activos de imagen. CI pendiente. No modifica la implementación de producción ni demuestra ganancia de velocidad.
- Pendiente recuperación real, medio externo independiente, capacidad y conciliación restante antes de activar SAR. Producción, Testing y Farmi Native sin cambios.

---

## Fase 69 — imágenes compactas en rutas comerciales fiscales (15 diciembre 2026)

- Fase 68: seguridad 49579908707 job 152668132502 y build 49579908716 success; navegador 49579908590 pendiente. Se confirma conservación de imágenes en respaldo y exportación V2 sintéticos y límites de acceso.
- b7f7e9e extiende fixture de rutas optimizadas con auxiliares de imágenes y normalización de productos después de bloquear revisiones, conservando el cuerpo prefiscal y wrapper fiscal, todo en savepoint de CI. Cubre venta estándar, rechazo de modificar imagen durante venta con reversión de activo y conservación del correlativo, actualización autorizada, acceso solo a imagen vigente y compra sin alterar imagen ni fiscal. CI 49580354567 en ejecución; candidato no probado todavía. No equivale a paridad de esquema ni mejora de rendimiento medida. Siguiente: validar, conciliar delta POS y optimizaciones restantes, continuar solo en entorno aislado.
- Recuperación real independiente, almacenamiento externo y capacidad siguen pendientes; no se cambia retención, ni se activa fiscal. Producción, Testing y Farmi Native permanecen intactos.

---

## Fase 68 — recuperación financiera aprobada y conciliación de imágenes compactas (15 diciembre 2026)

- Fase 67: seguridad 49578857510 job 152664367702 success, incluida recuperación V1 y huellas de informes financieros; build 49578857533 success; navegador 49578857534 en ejecución al consultar. Corrección del administrador sintético validada sin desactivar controles. Recuperación real y medio externo siguen pendientes.
- Testing solo SELECT: 1754 productos, 255 referencias compactas, 0 sin activo asociado y 257 activos; tabla privada con RLS y sin CRUD de los tres roles. Cinco funciones inspeccionadas, huellas y grants en docs/FISCAL_SCHEMA_RECONCILIATION.md. 4ece198 prueba auxiliares de imágenes y lectura compacta en CI, manteniendo los wrappers fiscales actuales; 6c9e6c4 integra validación de autorización, expansión en respaldo y exportación V2 y preservación de registros. CI pendiente. No equivale a paridad de migraciones ni recuperación real de imágenes/Auth/Storage. Pendiente revalidar y analizar optimización de escrituras sin sustituir el commit fiscal. Producción, Testing y Farmi Native permanecen intactos.

---

## Fase 67 — corrección de autenticación en recuperación contable (15 diciembre 2026)

- Fase 66: build 49576695175 y navegador 49576695168 completados success. Seguridad 49576695206 job 152656599219 falló en recuperación V1 al agregar asiento contable: ERROR Authentication required, private.farmi_current_erp_access llamado por private.farmi_guard_accounting durante UPDATE de ERP. No es fallo de producción ni se llegó a la comparación de huellas destino.
- 28d20d1 corrige exclusivamente el fixture aislado: exige administrador sintético activo preexistente, configura identidad de esa sesión de prueba y comprueba permiso contable; no altera el guard de producción ni deshabilita triggers. Conserva auditorías históricas exactas y exige que los nuevos eventos de recuperación, por encima de la secuencia histórica, correspondan al administrador de prueba. Nuevo CI pendiente. No se presupone aprobada la comparación financiera.
- Recuperación real y almacenamiento independiente pendientes de intervención del operador. No se avanzará activación fiscal sin resolver validación; Producción, Testing y Farmi Native sin cambios.

---

## Fase 66 — recuperación de once secciones V1 aprobada y conciliación financiera (15 diciembre 2026)

- Fase 65: build 49576320743 aprobado; etapa V1 de seguridad 49576320638 job 152655259831 completada success, incluyendo once secciones, preservación de auditoría histórica y reintento de cobro idempotente. Suite completa y navegador aún en ejecución al consultar. No se confunde recuperación del formato lógico con paridad del esquema real, Auth/Storage o recuperación operativa.
- ee4cc8b incorpora comparación de informes financieros de origen y destino, en transacciones de solo lectura y con permisos de administrador, mediante huella SHA-256 de resumen mensual, caja, contabilidad, mayor y cuenta por cobrar. Comprueba cobros sintéticos de 100 liquidados en dos recibos, asiento equilibrado de 12.35, y denegación de informes al vendedor. 5765a0a integra el asiento por la ruta ERP autorizada y compara huellas después de recuperación V1 cifrada. CI pendiente; coincidencia de informes preserva alertas existentes, no certifica que las cifras originales estén conciliadas. 
- Sigue bloqueada recuperación real por falta de confirmación de descarga y medio independiente. No se activa fiscal, no se cambian retención/cuotas ni datos reales. Producción, Testing y Farmi Native permanecen intactos.

---

## Fase 65 — recibos de cobro e historial de auditoría en recuperación V1 (15 diciembre 2026)

- Fase 64: build 49572393522, seguridad 49572393970 (job 152641163565, incluida recuperación V1 ampliada) y navegador 49572393379 completados success. Ocho de once secciones V1 probadas con datos sintéticos.
- c235bd6 amplía recuperación V1 en PostgreSQL desechable: preserva identidades y filas de auditoría original, avanza secuencias antes de reconstruir ERP sin desactivar triggers, distingue nuevos eventos de recuperación sin actor de eventos históricos, restaura recibos después de transacciones y comprueba su correspondencia, permisos y reintento idempotente sin duplicar cobros. 9f5f71f incorpora dos recibos de transferencia del fixture de cobro existente, persistidos solo en origen sintético; el test ordinario continúa con rollback. Cobertura candidata de once secciones; nuevo CI pendiente, no se presume aprobada. Historial comercial original se compara exactamente, eventos generados por restauración se distinguen, no se equipara la tabla completa con el origen.
- Sigue pendiente prueba real V1, descarga actualizada, medio independiente, compatibilidad del esquema Testing, Auth/Storage, automatización externa y capacidad. No se modificaron Producción, Testing ni Farmi Native, no se eliminaron respaldos reales.

---

## Fase 64 — recuperación V1 de espacios privados y RRHH (15 diciembre 2026)

- CI 49571831248 job 152639154639 confirma etapa específica Recover encrypted V1 commercial backup in separate disposable database aprobada; compilación, navegador y suite completa todavía en ejecución al consultar. f861441 y 821935a preparan datos sintéticos de empleado, asistencia, permiso y espacio social nuevo, conservando los espacios base. 440c45a restaura cuatro secciones adicionales por orden de dependencia, compara filas completas en ambas direcciones y comprueba acceso RRHH de administrador, denegación a vendedor y aislamiento de espacios privados incluso entre administradores y otros titulares. 9ae1baa integra escenario al flujo cifrado V1. Nuevo CI pendiente. Cobertura candidata: ocho de once secciones V1 (ERP, inventario, registro, roles, espacios, tres tablas RRHH); las tres pendientes son recibos de cobro, auditoría de inventario y auditoría comercial. La cobertura no equivale a recuperación real, total de Auth/Storage, ni recuperación del esquema Testing completo. Sigue pendiente confirmación de descarga actualizada, medio independiente y prueba real. Producción, Testing y Farmi Native sin cambios.

---

## Fase 63 — recuperación cifrada específica V1 (15 diciembre 2026)

- Fase 61 seguridad 49571068884 completada success; navegador 49571068666 todavía en ejecución al consultar. No se recibió confirmación de descarga real del operador; no se presume realizada. Se añade candidato de CI para V1 (formato actualmente usado en Testing), sin activar fiscal: 9f1d396 amplía puente sintético, 5b85471 recupera subconjunto ERP/inventario/correlativos/roles con guardas de destino y acceso, f242185 genera respaldo V1 desde baseline prefiscal con venta sintética gravada, 085d1e2 integra workflow. No se desactivan triggers. Compara estados completos del subconjunto y comprueba venta, stock y separación entre titulares. CI pendiente, no constituye restauración real ni recuperación de todas las once secciones, Auth o Storage. Pendiente descargar copia actualizada, verificar y custodiar fuera de la base, elegir medio y recuperar con esquema compatible. Sin modificaciones de Producción, Testing ni Farmi Native.

---

## Fase 62 — restauración cifrada sintética aprobada y puerta operativa real (15 diciembre 2026)

- Build 49571068813 aprobado; seguridad 49571068884 job 152636449643 confirmó recuperación integral cifrada en PostgreSQL desechable (etapa completada success), suite completa y navegador aún en ejecución al consultar. Testing solo lectura: última copia V1 15/12 12:00 UTC, 16036364 bytes, 24 correlativos, hash correcto; última descarga 14/12 00:21 UTC, anterior a esta copia, 0 exportaciones actuales. Capacidad permanece crítica. Se documenta puerta operativa en docs/FARMI_WEB_CUSTODIA.md. Requerida descarga actualizada por administrador, selección de destino independiente y recuperación real V1 con esquema compatible. No se acredita Auth/Storage, operación de usuarios ni automatización externa. No aplicar restauración de fixture a un entorno real. No se modifica retención, cuota, datos reales, Producción, Testing ni Farmi Native.

---

## Fase 61 — integración de custodia cifrada con recuperación comercial desechable (15 diciembre 2026)

- Fase 60: build 49570628112 aprobado; CI 49570628055 aprobó la etapa de revalidación cifrada offline; suite completa y navegador aún en ejecución al consultar. Se conserva restauración previa y escenario negativo de correlativo huérfano del monitor. 8d9630c expone bytes autenticados y verificados en memoria; 0d236d5 añade puente exclusivamente CI que deriva una variante sintética conciliada mediante tres anclajes exactos, cifra, copia a segunda carpeta, elimina únicamente el original sintético temporal, revalida y entrega CSV recuperado a PostgreSQL desechable. 2e497f0 y 5b46982 incorporan segundo origen/destino desechables al ensayo existente; guardas de nombre, hash, conteos, integridad, permisos y comprobaciones de estado permanecen. Nuevo CI pendiente; no se presume conciliación del fixture ni recuperación real hasta resultados. No se transfieren datos reales, no se cambian cuotas, retención, Testing, Producción ni Farmi Native. Sigue pendiente medio independiente, clave bajo custodia del operador y recuperación real con esquema compatible (Auth/Storage y operatividad no cubiertos por este ensayo).

---

## Fase 60 — revalidación independiente de custodia (15 diciembre 2026)

- Fase 59: build 49570222440 aprobado; job 152633414815 del CI 49570222240 aprobó cifrado/descifrado offline con pruebas sintéticas; suite completa y navegador aún en ejecución al consultar. 807d0d2 incorpora --recheck de solo lectura para copia cifrada y recibo, con SHA-256 de cifrado y payload obtenidos separadamente, conteo y clave fijados. 310bec8 prueba segunda carpeta, inmutabilidad, recibo manipulado, huella y conteo erróneos, truncamiento; 1c3fc41 documenta procedimiento. CI nuevo pendiente. No requiere JSON original para revalidar, no implica independencia física, autenticación del editor, restauración real ni recuperación de Auth/Storage. Pendiente elegir medio independiente y clave, verificar copia real y recuperar en entorno aislado; automatización y retención no autorizadas. No se modificaron Producción, Testing ni Farmi Native.

---

## Fase 59 — custodia cifrada independiente (15 diciembre 2026)

- Fase 58b: CI build 49569675721 y seguridad 49569675781 aprobados; navegador 49569675645 aún en ejecución al consultar. d3a96a6 añade scripts/custody_backup_export.py: validación SHA-256 y manifiesto con conteo esperado, cifrado GPG con huella exacta, descifrado comprobado y recibo de custodia sin payload, sin sobrescribir/eliminar el original ni transferir datos. 09d04d2 añade prueba sintética de cifrado/recuperación, huella errónea, corrupción, conteo y separación de ruta; 4a36611 documenta el flujo supervisado. CI nuevo pendiente. El recibo no acredita independencia física, firma, restauración real ni Auth/Storage. Pendiente aprobar destino independiente y clave de recuperación, verificar copia real localmente, restaurar en entorno independiente y diseñar automatización sin credenciales expuestas. No se contrató almacenamiento ni se cambió retención o cuotas. Producción, Testing y Farmi Native intactos.

---

## Fase 58b — diagnóstico del límite y pronóstico del siguiente respaldo (15 diciembre 2026)

- Farmi-testing solo SELECT: 307064574 bytes de 23 copias; base 401946291 bytes; último respaldo 16036364 bytes; 0 vencidos al observar. Definición efectiva private.farmi_make_backup confirma límites 314572800 y 419430400, respectivamente, limpieza automática de vencidos en la misma transacción; si falla, esa limpieza también revierte. Próxima ranura 18:00 UTC (12:00 Honduras), sin expiraciones previstas a esa hora; estimación excede límite de respaldos por 8528138 bytes, deja apenas 1447745 bytes bajo límite de base. A medianoche UTC se prevén 9655304 bytes vencidos; con tamaño constante dejaría 1127166 bytes de margen de respaldo, insuficiente para otro respaldo completo. No implica liberación física de disco ni garantía de creación.
- b57e851 actualiza diagnóstico candidato (solo CI) con proyección del siguiente horario de seis horas UTC y autorización de administrador de respaldos; 02d4f05 añade regresiones de agregados observados y casos de expiración, sin datos reales. Pruebas pendientes. No se aumenta cuota, no se modifica retención, no se borra ni exporta información. La descarga directa verificada existe en Testing y conserva solo metadatos de exportación, sin crear otra copia en la tabla de respaldos. Siguiente paso: usarla con administrador para custodiar archivo cifrado independiente y verificar SHA-256/manifiesto/correlativos con verificador offline; preparar recuperación aislada y decidir almacenamiento independiente antes de cambiar política. No enviar payload al chat o GitHub. Producción, Testing y Farmi Native intactos.

---

## Fase 58 — reanudación de Farmi web y verificación de respaldos (15 diciembre 2026)

- Base web 61a6f92835dfbf0bdde6e2d24ac41320f62b70a9, rama feat/qa-farmi-81-revalidation. CI build 49309234282, navegador 49309234162 y seguridad 49309234341 (job 151721967362) completados con éxito; fase 57 aprobada en CI sintética. No acredita paridad de esquema, impresión física, ni recuperación real.
- Consulta SELECT exclusiva de Farmi-testing: 23 copias, 307064574 bytes registrados, 0 exportaciones actuales; cron activo cada seis horas. Última copia automática 15/12 12:00 UTC (06:00 Honduras), 16036364 bytes, SHA-256 correcto al recalcular en servidor y 24 correlativos incluidos. Última ejecución exitosa; 6 de las últimas 12 ejecuciones fallaron con mensajes clasificados como capacidad/límite. No se extrajo payload ni se modificó retención. El límite preventivo de la migración fuente es 314572800 bytes; confirmar definición efectiva de Testing antes de proponer cambio. Prioridad: recuperación real independiente y estrategia de capacidad/almacenamiento externo, seguida por conciliación restante de esquema fiscal. No borrar copias ni aplicar migraciones reales. Versión Native separada (su actualización local no modifica la versión web).
- main comprobado en 0b74b46c5634a6d47c3b815d7bf5bb0d494e2342; sin promoción, sin cambios de Producción o Testing. Este registro documental puede generar nuevo Preview, no autorización de despliegue productivo.

---

## Fase 57 — rutas optimizadas comerciales con control fiscal (14 diciembre 2026)

- Base 204cf9e73aafcfc572b642cedc50aa8d852fc92f; rama feat/qa-farmi-81-revalidation. Build 49308578221 y seguridad 49308578213 aprobados; navegador 49308577784 en ejecución al consultar. Se revisan definiciones de Testing por lectura de metadatos: catálogo, compra y producto compartido delegan al commit público; delta POS conserva su wrapper. Cliente src/services/remoteErpState.ts usa Supabase con publishable key y sesión; api/admin-users.ts y api/store-catalog.ts usan credencial de servicio, sin referencia directa a RPC comerciales revisados en esos archivos; no se descarta dependencia indirecta/externa. Se incorporan cinco definiciones de esquema de Testing (huellas MD5 documentadas en fixture), únicamente en savepoint de CI, con permisos autenticados del fixture y rollback. Escenario: venta estándar por delta de catálogo, vínculo fiscal, rechazo de edición de venta vinculada, delta de producto y rechazo de revisión antigua, compra válida y rechazo de campo ventas, preservación de registros y siguiente número fiscal. Nuevo CI pendiente. No se reproduce aún toda la optimización de imágenes ni equivalencia de grants de Testing. Pendiente respaldo real independiente y resto de migraciones. Sin modificaciones de bases reales ni activación fiscal.

---

## Fase 56 — límites de acceso comercial y respaldos (14 diciembre 2026)

- Base bf7231ef3bdbbc5d2a55f563ac3915aaef54b996; rama feat/qa-farmi-81-revalidation. Testing solo lectura: 18 funciones inspeccionadas, ninguna ejecutable por anon; 8 tablas con RLS, 7 privadas sin SELECT/INSERT/UPDATE/DELETE autenticado; erp_state permite SELECT/INSERT/UPDATE autenticado bajo políticas de titularidad, actividad y rol (Solo lectura excluido de escritura), sin DELETE. Los cinco RPC públicos de respaldo consultados incluyen llamada al guard de administrador (comprobación textual, no prueba de ejecución). Los deltas de catálogo, compra y producto compartido referencian el commit público; delta POS usa otra ruta cubierta por wrapper propio. Testing concede EXECUTE a service_role en commit compartido y delta POS; candidato fiscal lo revoca y conserva authenticated. Se añade aserción de límites para ambos RPC y las dos exportaciones verificadas; no se cambia ningún grant real. Pendiente identificar dependencias legítimas de service_role y reproducir deltas de catálogo/compra en CI antes de habilitar fiscal. No se acredita paridad ni recuperación real. Producción y Testing sin intervención directa. Nuevo CI pendiente.

---

## Fase 55 — conciliación de historial de esquema (14 diciembre 2026)

- Base 2200df3f8cd27e6f6acfa772eff4b130eb378b7b; rama feat/qa-farmi-81-revalidation. Seguridad 49307546555 aprobada (job 151715984401, todas las etapas, incluida consolidación FEFO); build 49307546568 aprobado, navegador 49307546502 en ejecución al consultar. Testing solo lectura: 99 migraciones, 8 coincidencias por versión, 33 por nombre, 1 alias candidato, 1 fixture, 56 pendientes (34 con ruta candidata por nombre, 22 sin ruta por nombre). Se registra matriz completa y huellas de cinco funciones en docs/FISCAL_SCHEMA_RECONCILIATION.md. No se equipara nombre a contenido ni se presume paridad. Prioridad: transacciones comerciales, grants, respaldos. Pendiente recuperación real independiente. No se ejecutan migraciones ni se cambia Testing/producción ni se activa fiscal.

---

## Fase 54 — consolidación fiscal con reservas FEFO (14 diciembre 2026)

- Base 53a114fb3afac4fa84d20078e66f1e041b9dbe21; rama feat/qa-farmi-81-revalidation. Build 49306655589 y seguridad 49306655659 aprobados (job 151712804192, todas las etapas incluyendo consolidación sin FEFO y restauración sintética); navegador 49306655535 en ejecución al consultar; Vercel success. Se añade escenario aislado, conservando el anterior: dos pedidos de un producto reservados en dos lotes con fechas diferentes, saldo inicial 4 y final 2, rechazo de asignaciones faltantes/duplicadas/fecha inválida, cliente/RTN incorrecto y doble descuento; verifica saldo por lote, kardex, correlativo único y vínculo fiscal, con rollback. Nuevo CI pendiente; no se presume validación FEFO hasta resultado. Sigue pendiente paridad de esquema y recuperación real independiente. No se toca Testing ni producción, no se activa fiscal.

---

## Fase 53 — corrección de datos sintéticos de pedidos consolidados (14 diciembre 2026)

- Base 31c29247f64c62ae58b82c4699d1a0a7b982a831; rama feat/qa-farmi-81-revalidation. Build 49184890821 y navegador 49184890860 aprobados; seguridad 49184890876, job 151306115218, falló con `Invalid pending order` en `farmi_validate_order_transfer`: el fixture generaba siete dígitos tras PED- y el contrato exige seis. Se corrige únicamente el número sintético a PED-997191/PED-997192, sin modificar validadores, permisos ni datos reales. Nuevo CI pendiente; no se acredita aún la consolidación fiscal, FEFO consolidado ni la paridad de esquema. Continúa pendiente verificar y restaurar el respaldo real en entorno independiente. Producción y Testing sin intervención directa; no se activa fiscal.

---

## Auditoría — compatibilidad con pedidos consolidados del esquema Testing (13 diciembre 2026)

- Base 82c8540fb8ad8180a2df802aa5ec5422aacc4837; rama feat/qa-farmi-81-revalidation. Build 49184587867 aprobado; SQL/navegador en ejecución. La copia descargada permanece en el dispositivo del operador: no se ha verificado su archivo local ni restaurado datos reales. Consulta de metadatos de Testing confirma huellas de commit a25d5b5f94e9a103e8afd8e8910a02ea, delta 998d03cf392e3f7c79896a8cb04a7841, candidato 6605f4521926c1a13cba6dceced3b0f2 y respaldo 78b76e502b8b1b1e4a15ae0f8b23fb40 sin cambios. Comparación de historial detecta migraciones posteriores no reproducidas en CI, incluida 20261212172334 consolidate_pending_orders_into_one_invoice. Se recupera exclusivamente su definición de esquema (MD5 34279dcdc2dda8d39c2ca4955a2b27c2, tres reemplazos anclados; verificados contra fuentes base) y se incorpora como fixture CI antes de envolver el commit fiscal. Se añade prueba sintética de dos reservas convertidas en una factura estándar, rechazo de clientes/RTN distintos y doble descuento, un solo correlativo y snapshot. Nuevo CI pendiente; no se presume paridad total del esquema ni FEFO consolidado. No se toca Testing, producción ni datos reales. Pendiente recuperación independiente autorizada y conciliación del resto de migraciones.

---
## Recuperación — descarga de respaldo reciente confirmada (13 diciembre 2026)

- Base afa157a126a45886b51e849b865789fabe48a48e; rama feat/qa-farmi-81-revalidation. Operador confirma descarga. Consulta de solo lectura a Farmi-testing: respaldo del 14/12 00:00:00 UTC (13/12 18:00 Honduras), último acceso download 14/12 00:21:41 UTC (13/12 18:21 Honduras), corresponde al último respaldo, hash en servidor correcto, 24 correlativos incluidos. Exportaciones actuales bajo demanda 0 (se usó descarga histórica verificada); módulo fiscal ausente. No se extrajo payload. La evidencia de descarga no certifica que el archivo local se conservó íntegro, cifrado, ni que se restauró. Siguiente paso: verificar el archivo descargado por canal local con SHA-256 confiable y manifiesto (24 correlativos), custodiar cifrado y restaurar en entorno independiente autorizado. No adjuntar archivo al chat ni GitHub, no restaurar sobre Testing o producción. No se instala fiscal ni se modifica base de datos. Producción sin intervención.

---
## Recuperación — restauración sintética ampliada aprobada y punto real conciliado (13 diciembre 2026)

- Base 3138f2b3bcc2852fe329603850ddfdbbf007eae5; rama feat/qa-farmi-81-revalidation. Build 49183318617 y seguridad 49183318659 aprobados, incluida recuperación de estado comercial y lectura fiscal autorizada; navegador 49183318641 en ejecución al consultar. Preview dpl_Cddt7Vux2p7MLGa6sZguYtEt3YEW READY, https://difarmas-hy8khh414-melissaaltva-2389.vercel.app, SHA exacto. Producción comprobada READY dpl_4J1QDxCTPdYD2F5GjJSVDaiGFt1a, SHA 0b74b46c5634a6d47c3b815d7bf5bb0d494e2342, intacta. Testing SELECT: copia automática 14/12 00:00:00 UTC, hash correcto, 24 ventas y 24 correlativos en respaldo, cero huérfanos y diferencias bidireccionales frente a ventas actuales; estados ERP e inventario compartido expandido coinciden exactamente, 3 roles y 4 espacios respaldados. 25 copias (300069222 bytes), 0 exportaciones actuales, fiscal ausente. No implica recuperación real, custodia, restauración de Auth/Storage ni capacidad sostenida. Prioridad operador: descargar último respaldo verificado (18:00 Honduras), custodiar cifrado fuera del proyecto, comprobar recuperación en entorno independiente, registrar evidencia. No enviar payload al chat/GitHub. No se aplica migración fiscal ni modifica datos reales. Este cambio documental puede generar nuevo preview; enlace anterior corresponde al SHA probado.

---
## Recuperación — respaldo automático recuperado y orden de restauración (13 diciembre 2026)

- Base 862f74d238745f547ac4d2a0799175fcca256334; rama feat/qa-farmi-81-revalidation. Build 49182159800 y navegador 49182159798 aprobados; seguridad 49182159807 falló en restauración ampliada (job 151297378535): Original return lines required. El trigger de devoluciones requiere factura en OLD.sales y devoluciones previas; se restaura primero la venta y luego cada devolución en orden, conservando todos los triggers y comparación exacta del estado. CI nuevo pendiente; no se acredita restauración comercial ampliada aún. Testing SELECT: cron 14/12 00:00:00 UTC (13/12 18:00 Honduras) succeeded, nueva copia V1 con 24 correlativos y hash correcto; 25 copias conservadas por proceso automático, 0 exportaciones actuales, fiscal ausente. No se ejecutó eliminación manual ni cambio de retención. La copia reciente reemplaza la insuficiente del 12/12 como candidata a recuperación, pero falta descarga, custodia, restauración independiente y comprobar sostenibilidad de capacidad. Sin instalación fiscal ni cambios de datos reales por esta intervención. Producción intacta.

---
## Recuperación — restauración de estado comercial vinculado al fiscal (13 diciembre 2026)

- Base daefad57db6803e257fcdbf932c54276073bc817; rama feat/qa-farmi-81-revalidation. Build 49181753296 y seguridad 49181753254 aprobados (verificador de manifiesto incluido); navegador en curso. Testing SELECT: 0 exportaciones actuales, 27 respaldos históricos, 24 correlativos, fiscal ausente, último automático fallido. Se amplía restauración sintética V2 del subconjunto fiscal: reconstruye estados ERP, inventario compartido, roles de cuentas ficticias existentes y registro, compara filas exactas, verifica lectura histórica por cada titular y denegación cruzada tras restaurar. Conserva triggers de integridad; auditoría generada por recuperación no se equipara a historial restaurado. El fixture conserva un hueco deliberado del monitor. No restaura Auth real, Storage, auditoría completa ni acredita recuperación comercial real. CI nuevo pendiente. No aplica cambios a Testing/producción. Requerida descarga actualizada por administrador y restauración independiente real.

---
## Recuperación — verificación local de manifiesto y correlativos (13 diciembre 2026)

- Base 7ff9481dd8625d0ed5fc6d5b32a2aa1a2f57b86d; rama feat/qa-farmi-81-revalidation. Build 49181597782 aprobado; SQL job 151295545994 completó migraciones, exportación directa V2, seguridad y recuperación sintética; concurrencia/navegador aún en ejecución. Se amplía verificador offline con --check-manifest y --expected-invoice-count: conserva SHA-256 y precisión, comprueba secciones V1/V2, identidad única de ventas y correlativos, correspondencia bidireccional, y vínculos de documentos fiscales. Emite solo conteos, nunca datos. Pruebas sintéticas positivas y negativas; nuevo CI pendiente. Procedimiento voluntario de diagnóstico previo a restauración, no acredita Auth/Storage ni recuperación real; una inconsistencia exige conciliación, no eliminación. No se toca Testing/producción ni se activa módulo fiscal.

---
## Recuperación — exportación directa compatible con registros fiscales V2 (13 diciembre 2026)

- Base b90552c6b730d1dc40b3a9587376ce028a6ae677; rama feat/qa-farmi-81-revalidation. Build 49181442705 aprobado; job SQL 151295040338 aprobó etapa de migraciones/pruebas (devoluciones gravadas y notas de crédito incluidas), recuperación sintética y restauración V2 de subconjunto; concurrencia aún en curso al consultar. Se prepara actualización de exportación directa V2, que debe aplicarse en misma transacción que respaldo fiscal: mantiene auditoría V1, autorización, límites y bloqueo, incluye cinco secciones fiscales en una lectura y rechaza payload incompleto; cliente acepta V1/V2 sin reserializar. Prueba sintética compara exportación V2 poblada con respaldo guardado, SHA-256, metadatos y acceso, sin consumir historial. Nuevo CI pendiente. No aplica migración ni activa fiscal. Sigue pendiente descarga actual, custodia, restauración real y capacidad automática.

---
## Auditoría — corrección de datos sintéticos de devolución fiscal (13 diciembre 2026)

- Base f12b439d7778a358dde78de4a1a463256c51dd9f; rama feat/qa-farmi-81-revalidation. Build 49180778429 aprobado. Seguridad 49180778514, job 151292842154: se confirman pruebas anteriores de correlativos, cobros y pagos mixtos aprobadas; fixture nuevo falló antes de emitir por jsonb_build_object con número impar de argumentos (faltaba clave authorizedRangeEnd). Se corrige exclusivamente el dato sintético, sin debilitar ningún control. Nuevo CI pendiente; devoluciones gravadas y notas de crédito todavía no acreditadas. Testing: 0 exportaciones actuales, 27 respaldos, 24 correlativos, fiscal ausente; último automático fallido. Sin instalación fiscal ni cambios en datos reales; pendiente recuperación independiente y capacidad.

---
## Auditoría — devoluciones gravadas y notas de crédito internas (13 diciembre 2026)

- Base 21918874d0a9c15b962cb96ed3ee05446ba77d80; rama feat/qa-farmi-81-revalidation. Fase 43 build 49168908696, seguridad 49168908702 y navegador 49168908747 aprobados, incluidos nueve casos de distribución de pagos. Testing: 0 exportaciones actuales, 27 respaldos históricos, 24 correlativos, fiscal ausente; último automático fallido. Se añade fixture de factura estándar a crédito gravada 15%, dos devoluciones parciales sin reintegro de inventario ni salida de caja, reducción de CxC, rechazo de impuesto manipulado y devolución excesiva, notas de crédito simuladas con base/ISV/total y reintento idempotente, conservación de factura y snapshot. Nuevo CI pendiente. No prueba emisión oficial ni devoluciones físicas; no altera Testing ni producción. Continúa bloqueo por recuperación independiente real y capacidad.

---
## Auditoría — validación de distribución de pagos fiscales en servidor (13 diciembre 2026)

- Base b16d6a0a1c4dd887568feaf23d71ab0126c03ed3; rama feat/qa-farmi-81-revalidation. Build 49168745020 aprobado; SQL job 151254320903 aprobó etapa de migraciones/pruebas (crédito y mixto incluidos) y restauración sintética; concurrencia aún en curso al consultar. Se incorpora validación privada de pagos desglosados para documentos nuevos con CAI y runtime activo: centavos exactos, métodos activos y únicos, referencia exigida, tipo y rótulo, suma igual al total, cambio únicamente desde efectivo y en orden del cliente. Nueve casos negativos con rollback en fixture; CI nuevo pendiente. No cambia ruta histórica ni documentos sin CAI ni emisión electrónica; no se instala módulo en Testing/producción. Sigue pendiente copia actual independiente y restauración real.

---
## Auditoría — corrección de fixture de emisión POS fiscal (13 diciembre 2026)

- Base e018f801c85a946e28ecbff85de763efaead8014; rama feat/qa-farmi-81-revalidation. Build 49167401261 y navegador 49167401243 aprobados; seguridad 49167401284 falló en fixture nuevo: POS sequence must advance with the sale (job 151250033553). El commit completo exige settings.documentNumbering.factura.nextNumber igual al candidato + 1; la prueba omitía settings. Se corrige el fixture, no el motor: añade avance atómico, verifica rechazo explícito si falta, rollback y persistencia de correlativo, y exige error exacto de deuda incongruente (evita falsos positivos). Nuevo CI pendiente; no se acredita la emisión crédito/mixta ni recuperación en ejecución fallida. No se toca Testing ni producción. Sigue pendiente copia actual independiente y restauración real.

---
## Auditoría — emisión interna a crédito y pagos mixtos (13 diciembre 2026)

- Base acf598d5929a25ce3c1c430d65be3c5710314428; rama feat/qa-farmi-81-revalidation. Fase 40 job SQL 151249509819 completó pruebas de seguridad (incluidos cobros vinculados) y restauración sintética; concurrencia aún en curso. Testing SELECT: 0 exportaciones actuales, 27 respaldos históricos, 24 correlativos y fiscal ausente; último automático fallido. Se añade fixture de emisión POS interna a crédito con deuda y pago mixto inmediato, por commit completo; rechazo de delta restringido y deuda incongruente, comprobación de correlativo, inventario, cuenta por cobrar y snapshot. No valida toda la semántica de pagos mixtos de servidor ni autorización SAR; CI nuevo pendiente. Sin migración, activación ni escrituras en datos reales. Sigue necesario descargar copia actual y recuperar de forma independiente.

---
## Auditoría — compatibilidad de cobros con facturas vinculadas (13 diciembre 2026)

- Base 1a218d9b4402473008b9a3b53fa621cf3f4bef70; rama feat/qa-farmi-81-revalidation. Fase 39 build 49166451133 y seguridad 49166451177 aprobados; navegador aún en ejecución. Testing SELECT: 0 exportaciones actuales, 27 respaldos históricos, 24 correlativos y fiscal ausente; último automático fallido. Se añade fixture de crédito vinculado sintético, con cobro empresarial de transferencia real mediante RPC en CI, parcial y total, reintento idempotente, rechazo de sobrepago y referencia duplicada, comparación del documento, snapshot, inventario, recibos y mayor auxiliar. No demuestra emisión a crédito ni pagos mixtos, ni restaura respaldo real. Nuevo CI pendiente. Sin migración, activación ni cambios de datos reales. Sigue necesario descargar copia actual y recuperar de forma independiente.

---
## Auditoría — conciliación histórica y protección transversal de documentos (13 diciembre 2026)

- Base 69d35617fec244f99204596c0c6009170aee520e; rama feat/qa-farmi-81-revalidation. Testing SELECT: 24 ventas (20 minoristas, 4 estándar); 24 correlativos coinciden por número normalizado, cuenta y venta, cero duplicados, sin ventas huérfanas ni registros huérfanos. Aún 0 exportaciones actuales, 27 respaldos históricos, último automático fallido. Se confirman huellas de funciones críticas: commit a25d5b5f94e9a103e8afd8e8910a02ea; delta POS 998d03cf392e3f7c79896a8cb04a7841; candidato 6605f4521926c1a13cba6dceced3b0f2; respaldo 78b76e502b8b1b1e4a15ae0f8b23fb40; trigger registro 68232cfeb8de2689baec103131e28e46. Esas huellas no equivalen a compatibilidad integral: migraciones remotas posteriores no reproducidas por CI. Se detecta que el guard existente del wrapper no cubre eliminación de factura ni otras rutas de escritura; se añade guard de tabla para conservar JSON exacto de ventas enlazadas, cuenta y protección TRUNCATE solo con runtime activo. Pruebas sintéticas directas de edición/borrado y cambios no comerciales; CI pendiente. Faltan pruebas de cobro mixto/crédito, devoluciones, pedidos consolidados y restauración independiente real. No se aplica SQL fiscal en Testing ni producción; no promoción.

---
## Despliegues — exportación actual habilitada exclusivamente en Testing (13 diciembre 2026)

- Base c0be555014877f02dd277b99f2d6831fa381de83; rama feat/qa-farmi-81-revalidation. Build 49161432084 aprobado; job SQL 151231010682 completó pruebas de seguridad, recuperación sintética y concurrencia. Preflight Testing: payload coincide con definición vigente, 24 correlativos, 15,870,379 bytes de texto, respuesta estimada 16,013,356 bytes. Migración aditiva 20261213204542 testing_current_verified_backup_export aplicada a Farmi-testing (euqvcpoicbyzdhemzlwu). Comprobación: endpoint presente, authenticated sujeto a guarda admin, anon/service_role sin ejecución, helper y auditoría privados, 27 respaldos conservados y 24 correlativos, 0 exportaciones actuales, fiscal ausente. Flag VITE_FARMI_CURRENT_BACKUP_EXPORT=true creado solo preview rama de QA, no fiscal. Este cambio documental dispara preview nuevo; comprobar READY y descarga real. No se han extraído datos reales, eliminado copias ni alterado retención. Recuperación independiente y respaldo automático pendientes; migración fiscal bloqueada. No promover.

---
## Auditoría — descarga real registrada y copia actual requerida (13 diciembre 2026)

- Base a5921377c04ad5cfb8eaa56a47ff6bd8e6af3e09; rama feat/qa-farmi-81-revalidation. Fase 35 build 49160214458, seguridad 49160214305 y navegador 49160214262 aprobados; preview dpl_2YydQis1xr3xtCs4HHTDXzLSRRe8 READY. Descarga del usuario 13/12 20:41:23 UTC registrada, hash correcto en servidor. Manifiesto V1 histórico: 0 correlativos; Testing actual 24 ventas/24 correlativos. No se autoriza migración con ese punto de recuperación. Se prepara exportación actual sin ocupar historial, metadatos privados, guarda admin, rate limit, SHA-256, flag separado y bloqueo de V1 al existir fiscal. Pruebas/CI pendientes; no migración ni transferencia. Copia independiente cifrada/restaurada y capacidad siguen pendientes. Producción sin promoción.

---
## Diseño — descarga de respaldo accesible en móvil (13 diciembre 2026)

- Base ad25d7206366ac97fa5805dc1886b8f279381ba8; rama feat/qa-farmi-81-revalidation. Captura de Testing del usuario confirma texto de descarga verificable habilitado, filtro Desde 13/12 sin copias, último respaldo 12/12 y aviso de fallo automático. Consulta agregada Testing: 27 copias, 312213854 bytes, ninguna descarga registrada, fiscal ausente. Se agrega acción directa del último respaldo independiente de filtros, checksum visible y filas móviles sin desplazamiento horizontal; controles acotados, acceso a mostrar todas las copias. Nuevo CI y validación visual pendientes. No se ha descargado ni restaurado copia real, ni eliminado o modificado datos/retención. Producción sin promoción. Migración fiscal bloqueada por recuperación real.

---
## Despliegues — habilitación exclusiva de respaldo verificable en Testing (13 diciembre 2026)

- Base 751b44ceef5a0ffb0575b546b6a6a700d9b45bd8; rama feat/qa-farmi-81-revalidation. Fase 30 build 49159298587 y seguridad 49159298685 aprobados. Migración Testing 20261213202546 instalada y permisos comprobados, sin registro fiscal, 27 respaldos conservados. Flag VITE_FARMI_VERIFIED_BACKUPS creado solo preview de rama y comprobado; fiscal ausente. Producción dpl_4J1QDxCTPdYD2F5GjJSVDaiGFt1a/main 0b74b46c sin cambios. Se actualiza documentación para disparar preview; comprobar READY y prueba autenticada real. Advertencia advisor por RPC SECURITY DEFINER autenticado con guarda de administrador; revisar en contexto de auditoría. Pendiente copia independiente cifrada, restauración real, capacidad y migración fiscal. Sin promoción, eliminación ni transferencia de datos comerciales.

---
## Desarrollo — custodia cifrada y desacople del respaldo fiscal (13 diciembre 2026)

- Base fb00ae59cd3fdf10759317ab12acb631af103026; rama feat/qa-farmi-81-revalidation. Fase 28 seguridad 49158816103 aprobada; fase 29 build 49159020300 aprobado, job 151223246852 completó pruebas SQL y recuperación V2, concurrencia en curso. SELECT Testing confirma guarda administrativa de respaldos existente y exportación verificable/registro fiscal ausentes. Se desacopla RPC y flag de descarga del sistema fiscal, prepara verificación local por stdin para descifrado GPG y pruebas sintéticas. Nuevo CI pendiente. No se ha descargado copia real, creado almacenamiento externo ni restaurado datos reales. Siguiente: revalidar y liberar solo descarga verificable en Testing para que operador pueda custodiar y restaurar copia. Fiscal y producción deshabilitados/intactos.

---
## Desarrollo — exportación verificable de respaldo (13 diciembre 2026)

- Base 3f2608ef379f16f0c5656cdc8fb7407bf84f844b; rama feat/qa-farmi-81-revalidation. Fase 28 build 49158816027 aprobado; job SQL 151222608272 pasó pruebas y recuperación V2, concurrencia en curso. Testing SELECT sin nuevo respaldo: 27 copias, último 12 diciembre 14:55 UTC, cron fallido 13 diciembre 18:00 UTC. Se prepara descarga exacta de texto PostgreSQL, SHA-256 servidor/navegador, auditoría y verificador local independiente; SQL y cuatro pruebas unitarias; CI pendiente. No se transfiere información ni se configura almacenamiento externo. La exportación verificable requiere migración y flag; copia real cifrada/restaurada sigue pendiente. No borrar, no alterar retención, no activar fiscal ni producción.

---
## Desarrollo — panel preventivo de respaldos (13 diciembre 2026)

- Base e8d1c2a012a2f607a0a117f4221df3b76fb002ef; rama feat/qa-farmi-81-revalidation. Fase 27 build 49158567133 y seguridad 49158567136 aprobados, incluida recuperación V2 sintética. Se integra aviso en historial existente y diagnóstico avanzado de capacidad tras flag, con parser, sesión, cancelación y cinco pruebas. UI nueva pendiente CI/visual. Se documenta custodia externa; no hay destino externo verificado ni copia real restaurada, no se aprovisiona servicio ni se transfiere datos. Sin escrituras Supabase, borrado o cambios de retención. Migración fiscal sigue bloqueada; producción intacta. Siguiente: validar CI y obtener copia independiente real con operador autorizado.

---
## Auditoría — capacidad de respaldos y recuperación V2 (13 diciembre 2026)

- Base 045053602348c36d2bd6b51f88b7c20fc9e30fac; rama feat/qa-farmi-81-revalidation. Fase 26 build 49158251929 aprobado; job SQL 151220783326 completó recuperación lógica V2 poblada en base desechable y restauración pg_dump, concurrencia en ejecución. Testing SELECT: 26 automáticos/1 manual, 2 vencidos 18,786,012 bytes. Payload V1 puntual estimado 16,035,568 bytes; margen tras retención 5,109,390 bytes y límite base 46,316,125 bytes. Se agrega diagnóstico administrativo de capacidad sin payload ni escritura, estima según última copia, estados desconocido/bloqueado/bajo/ajuste estimado, antigüedad y permisos; prueba SQL nueva. Actualiza runbook. No se ha solucionado almacenamiento externo ni restauración real, no se borran copias ni aumenta límite; migración bloqueada. CI nuevo pendiente, interfaz pendiente. Sin escrituras Supabase ni producción. No promover ni activar emisión.

---
## Auditoría — recuperación fiscal V2 y fallo de respaldos automáticos (13 diciembre 2026)

- Base afbb04b9898fc508c8f173e141721e0347c16f10; rama feat/qa-farmi-81-revalidation. Fase 25 build 49158058506 aprobado; job SQL 151220145264 completó pruebas y restauración sintética pg_dump; concurrencia pendiente al consultar. Se incorpora recuperación de subconjunto lógico V2 poblado en dos bases CI desechables, validación checksum, orden FK, igualdad de contenido y permisos; CI nuevo pendiente. No prueba restauración completa ni real. SELECT Testing: cron activo cada seis horas, últimas 4 ejecuciones fallaron por límite preventivo; 312213854/314572800 bytes de respaldos, último 12 diciembre 14:55 UTC. No borrar ni subir límite sin copia independiente. Migración bloqueada por respaldo real/almacenamiento y reconciliación de esquema. Sin escrituras en Supabase ni producción. No promover ni activar emisión.

---
## Auditoría — respaldo fiscal v2 y preflight de Testing (13 diciembre 2026)

- Base c7b5488df7e034a5c08b10e3968635a8a8906a4b; rama feat/qa-farmi-81-revalidation. Fase 23 seguridad aprobada 49157513993; fase 24 build y seguridad aprobados 49157766164/187. Consulta de solo lectura Testing: 27 respaldos v1 con checksum correcto; último 12 diciembre 14:55 UTC. Función real incluye expansión de imágenes y no tablas fiscales. Se prepara extensión v2 con cinco secciones fiscales en el mismo snapshot y checksum; conserva campos existentes, prueba de respaldo poblado en CI con expansión de imágenes simulada. Nuevo CI pendiente. No equivale a restauración real; pendiente verificar cron y restaurar respaldo lógico fuera de Testing, comparar esquema/migraciones completas y preparar migración formal. Sin escrituras en Supabase ni producción. No promover ni activar emisión.

---
## Auditoría — barrera fiscal y preflight Testing (13 diciembre 2026)

- Base 5b43b5a8094dc926df49b0c68700d3e58772f56e; rama feat/qa-farmi-81-revalidation. Fase 23 build 49157513822 e integración selectiva 49157513848 aprobados; seguridad/navegador en ejecución al consultar. Supabase Farmi-testing verificado por SELECT: 2 espacios, 24 números registrados, 0 CAI configurados, funciones comerciales presentes, tablas fiscales/wrappers nuevos ausentes. Se detectó que flag frontend no protege lógica SQL. Se incorpora barrera privada desactivada por defecto, delegación a funciones originales, candidato preservado, timeout/work_mem conservados, activación no reversible por simple toggle. Pruebas CI de caminos apagados y activos en fixtures revertidos. Diferencias en historial de migraciones remoto/local y cambios posteriores a CI requieren reconciliar antes de aplicar. Nuevo CI pendiente. Ninguna escritura en Supabase ni despliegue de Producción. Siguiente: revalidar y reproducir esquema Testing completo antes de migrar. No promover ni activar emisión.

---
## Desarrollo — panel y notificaciones fiscales (13 diciembre 2026)

- Base 7bc491d082676b14e530e3dbcb43abfd0fa9110a; rama feat/qa-farmi-81-revalidation. Fase 21 seguridad 49156990663 e integración selectiva 49156990711 aprobadas; fase 22 build 49157163047 y seguridad 49157163171 aprobados. Se integra panel Configuración y alertas Sistema en Notificaciones, parser, sesión y paginación, cobertura de alertas primera página hasta 100 con aviso parcial/error; expiradas visibles en panel. Cinco pruebas nuevas; CI nuevo y revisión visual pendientes. Flag deshabilitado, sin migración aplicada ni emisión. Siguiente: cerrar brechas y preparar plan de migración/validación integral Testing, conciliación fiscal real. No promover.

---
## Desarrollo — control de rangos y vigencia SAR (13 diciembre 2026)

- Base 7fb201c476b4a35e17ffd755a369528c2d0a6891; rama feat/qa-farmi-81-revalidation. Fase 21 build 49156990822 aprobado, job SQL 151216738966 aprobó pruebas y restauración, concurrencia en ejecución. Se prepara consulta administrativa paginada de rangos 01 internos y 06/07 simulados, máximo central, huecos, no vinculados, vigencia y alertas. Pruebas SQL integradas, CI pendiente. Remanente orientativo no oficial; no reserva ni emite. UI y conciliación con datos reales pendientes. Sin migración, flag, cambios de Supabase ni main. No promover.

---
## Desarrollo — corrección SQL y pantalla ISV empresarial (13 diciembre 2026)

- Base 6a71368794d47b2f253272b699682dc2b9fbea51; rama feat/qa-farmi-81-revalidation. Fase 19 build, SQL e integración selectiva aprobados (49156518471/486/515). Fase 20 build aprobado, SQL 49156735433 falló: alias a ambiguo (job 151215954427), restauración/concurrencia omitidas. Se corrige alias y agrega pantalla detrás del flag fiscal, admin activo sincronizado, parser y controles de sesión, totales parciales explícitos y exportación. Seis pruebas unitarias. CI nuevo, pruebas visuales y rendimiento pendientes; no aplicar migración ni habilitar flag. Siguiente: revalidación SQL y control de vigencia/consumo CAI. No promover ni activar emisión.

---
## Desarrollo — consolidado empresarial ISV (13 diciembre 2026)

- Base ab72b43c823c98dbe0a8c5faa25ac3588bc65ac2; rama feat/qa-farmi-81-revalidation. Fase 18 seguridad 49156331695 aprobada; fase 19 build 49156518471 aprobado, job SQL 151215255577 completó pruebas y restauración, concurrencia en ejecución. Se prepara reporte agregado de todas las cuentas de la instalación, solo administrador activo, sin datos personales ni SIM/CxC. Conciliación estricta a centavos, deduplicación, control de devoluciones y faltantes; SQL y pruebas de dos cuentas solo CI. CI nuevo pendiente; interfaz, rendimiento y validación real pendientes. No migrar, no promover, no emitir.

---
## Desarrollo — control interno de ISV SAR (13 diciembre 2026)

- Base 6617635162e25825a0c2d9daaca9d49e356ed8eb; rama feat/qa-farmi-81-revalidation. Corrección 49156151217 aprobada; fase 18 build 49156331734 aprobado, job SQL 151214644072 completó pruebas y restauración, concurrencia en ejecución. Se agrega reporte de cuenta cargada por fecha/cliente/factura, bases 0/15/18, devoluciones y anulaciones, alertas, totales conciliados y descarga existente; cinco pruebas. No es declaración ni consolidado, no incluye notas SIM o CxC, faltantes no se tratan como tasa cero. CI nuevo y revisión visual pendientes; pendiente reporte empresarial autorizado, control CAI, conciliación y validación Testing. Sin cambios en Supabase ni main. No promover ni activar emisión.

---
## Desarrollo — registro de simulación de débito SAR (13 diciembre 2026)

- Base 37cc433381069fd51c83b2e278abdfe6a26b4c98; rama feat/qa-farmi-81-revalidation. Corrección previa build 49156151231 aprobado y job 151214057719 completó SQL y restauración; concurrencia aún en ejecución. Se agrega SQL privado para simulación de débito con serie 07, evidencia referenciada no verificada, ISV servidor, correlativo SIM e idempotencia. Pruebas de límites, permisos, inmutabilidad, cancelación y ausencia de cambios contables; CI nuevo pendiente. No migra ni habilita entorno real. Siguiente: revalidar y preparar reporte tributario diagnóstico, revisar brechas para Testing. No promover ni activar emisión.

---
## Auditoría — protección de historial y notas SAR (13 diciembre 2026)

- Base b4feb5467e1f6c10a1153892561f79ffeaf0e65c; rama feat/qa-farmi-81-revalidation. Fases 16 y 17 build aprobados (49155864846,49155986383), seguridad fallida (49155864858,49155986353). Log job 151213513979: TRUNCATE de snapshots rechazado por FK de nueva tabla de borradores, antes del trigger. Se separan comprobaciones de rechazo por FK y por trigger append-only (TRUNCATE conjunto e individual de borradores). Se mantienen restricciones y lógica de negocio intactas. Nuevo CI pendiente; restauración/concurrencia omitidas en intento fallido. No avanzar registro débito hasta revalidación. No se toca Supabase, main ni producción.

---
## Desarrollo — borrador de nota de débito SAR (13 diciembre 2026)

- Base d2f6d14b182f1b4a133d36346c40ebbd1021abe7; rama feat/qa-farmi-81-revalidation. Fase 15 build y seguridad aprobados (49155631898/49155631964); fase 16 seguridad 49155864858 aún en ejecución al consultar. Se prepara modelo puro de débito con cargo explícito, soporte y referencia de revisión tributaria, autorización propia 07, ISV en centavos y rechazo de facturas anuladas/devueltas totalmente. Seis casos de prueba añadidos. No se acredita procedencia legal, no se registra saldo ni nota oficial; falta verificación servidor y transacción de cargo. No se toca Supabase, main ni producción. CI nuevo pendiente. No promover.

---
## Desarrollo — borrador transaccional de nota de crédito SAR (13 diciembre 2026)

- Base d623ce3970930b3600f8f2794760f93f25a27d33; rama feat/qa-farmi-81-revalidation. Fase 14 build/SQL/integración selectiva aprobados (49155429977/30072/29968); fase 15 build 49155631898 aprobado y job SQL 151212384675 superó migraciones, pruebas y restauración; concurrencia en ejecución. Se añade registro privado inmutable de simulación SIM- para nota de crédito ligada a ajuste confirmado y autorización propia 06, reintento idempotente y conciliación. Prueba vía RPC de anulación y ausencia de cambios contables adicionales. Nuevo CI pendiente. Sin exposición pública, migración activa, cambios reales de base ni emisión oficial. Próximo: validar, pruebas de concurrencia específicas y flujo de débito/cargos. No promover.

---
## Desarrollo — autorizaciones separadas de notas SAR (13 diciembre 2026)

- Base 05a8986bc08d06c3019ea556ad6564b8cc5c3623; rama feat/qa-farmi-81-revalidation. Fase 13 build y SQL aprobados (49155203376/400); fase 14 build aprobado (49155429977), otras pruebas en ejecución al consultar. Se revisó texto consolidado SAR arts. 25/27 (06 crédito, 07 débito). Se amplía registro privado, manteniendo RPC de facturas limitado a 01, incorpora registro/listado privados por clase de nota y rechaza snapshot de factura con autorización de nota. Pruebas SQL sintéticas añadidas. No se asignan correlativos ni se emiten notas, no se modifica contabilidad ni se aplica migración. CI nuevo pendiente. Siguiente: registro transaccional de notas, conciliación de devoluciones y débitos, reportes. No promover ni activar emisión.

---
## Desarrollo — preparación de notas fiscales SAR (13 diciembre 2026)

- Base fe6c075f02899cebbb883534425cf9db17422158; rama feat/qa-farmi-81-revalidation. Fase 12 seguridad 49155005627 aprobada, fase 13 build 49155203376 aprobado, seguridad/navegador en ejecución al consultar. Se añade borrador puro de crédito derivado de devolución/anulación confirmada con vínculo original y conciliación de ISV e importes; se identifican claramente las notas CxC impresas como internas. Siete casos de prueba agregados. No se asigna correlativo fiscal, no se modifica guardado, saldos ni Supabase. Débito fiscal, registro transaccional de notas y autorización propia pendientes; CI nuevo pendiente. No promover ni activar emisión.

---
## Desarrollo — impresión inmediata SAR (13 diciembre 2026)

- Base a94a2786121bc7fa0f0b86b8224ca57c19954063; rama feat/qa-farmi-81-revalidation. Fase 12 build 49155005713 aprobado; job SQL 151210381538 confirmó pruebas y restauración, concurrencia en ejecución. Se comparte preparación de impresión tras venta confirmada entre POS, estándar e historial, con controles de sesión y snapshot esperado, reintento de impresión POS sin repetir cobro. Cinco pruebas unitarias agregadas. CI nuevo pendiente, no se habilita flag, no se aplica SQL a Supabase ni main. Siguiente: revalidar, notas fiscales y anulaciones, conciliación y validación física. No promover ni activar emisión.

---
## Desarrollo — lectura histórica y reimpresión SAR (13 diciembre 2026)

- Base f23bcd305e98ca65c22f3330e6c5b2ceb69ee039; rama feat/qa-farmi-81-revalidation. Fases 10 y 11 build, SQL y navegador aprobados (49153009601/745/661 y 49153209319/280/346). Se añade RPC de lectura para dueño de venta con permiso del módulo, parser y reimpresión en historial unificado detrás del flag; sin conexión se bloquea, no sustituye CAI actual. Pruebas SQL de lectura propia y ajena, identidad y parser. CI nuevo pendiente, impresión inmediata pendiente, migración formal/advisors y pruebas físicas pendientes. Sin modificación de Supabase, main o producción. No promover ni activar emisión.

---
## Desarrollo — preparación de impresión histórica SAR (13 diciembre 2026)

- Base d3f89c8b41a87fc995c8be6436dfbabedbbc6769; rama feat/qa-farmi-81-revalidation. Corrección fase 10: build 49153009601 aprobado; job SQL 151203989610, migraciones/pruebas SQL, preflight y restauración aprobados, concurrencia en ejecución. Se añade adaptador de renderizado histórico interno para ticket/carta/estándar y cinco casos de prueba; sin conectar a impresión real ni usar CAI actual en documentos previos. CI nuevo pendiente. Falta lectura remota autorizada, datos completos del emisor al emitir, validación física y migración formal. Sin cambios en Supabase ni main. No promover ni activar emisión.

---
## Auditoría — corrección SQL correlativos compartidos (13 diciembre 2026)

- Base 46fa1d954b6f08909c9d95b0326ff24f345a3f85; rama feat/qa-farmi-81-revalidation. Fase 9 build, seguridad y navegador aprobados (49143168673, 49143168652, 49143168672). Fase 10 build y navegador aprobados (49143340236, 49143340175), seguridad fallida (49143340296, job 151173124012: psql línea 176, delimitador SQL $ incorrecto). Inspección adicional detectó patrón de serie mal cerrado y segmento duplicado en candidato, causado por sustitución de texto. Se reconstruye desde candidato original y se utiliza delimitador explícito en wrapper POS. Se comprueba estáticamente definición única y patrón completo. Nuevo CI pendiente; no avanzar emisión/impresión hasta revalidación. No se toca Supabase, main ni producción.

---
## Desarrollo — correlativos compartidos SAR (13 diciembre 2026)

- Base a15b4f9cde7d38bccf80d5801dd7b55e2874b9dd; rama feat/qa-farmi-81-revalidation. Revalidación POS 49142978369 aprobada; build desglose ISV 49143168673 aprobado; seguridad del último commit en ejecución al consultar. Se prepara candidato común POS/estándar con CAI y asociación de estándar en SQL exclusivo CI; conserva documentos sin CAI y bloquea edición de documentos vinculados. Prueba sintética de dos cuentas, rango compartido y agotamiento añadida. CI pendiente, sin migración formal ni datos reales. Pendiente revalidar, comprobar crédito/FEFO/mixto, conciliación de numeración y formato SAR, impresión histórica. No promover ni activar emisión.

---
## Desarrollo — desglose ISV de factura estándar (13 diciembre 2026)

- Base 5bad7d16a27419d24869f8cc8b3b4818b4dcad1b; rama feat/qa-farmi-81-revalidation. Build de corrección POS aprobado (49142978344); seguridad 49142978369 y navegador en ejecución al consultar. Se avanza en una función independiente sin activar emisión: desglose ISV interno en factura estándar con base neta 0/15/18, ISV separado, tasas no clasificadas e inconsistencias; cuatro pruebas unitarias. No cambia cálculos comerciales ni impresión. CI nuevo pendiente; revalidación de POS sigue bloqueante para integrar emisión estándar. Sin cambios en Supabase ni main. No promover.

---
## Auditoría — corrección de prueba POS SAR (13 diciembre 2026)

- Base fa835a4abb2617648e52ebe8991a43f88c8900c8; rama feat/qa-farmi-81-revalidation. Fase 7 build y seguridad aprobados (49142542060). Fase 8 build aprobado (49142751313), seguridad fallida (49142751373, job 151171234850): psql línea 37, referencia ambigua r en has_function_privilege. Se corrige con alias calificados y se añade verificación de rollback de registro/snapshot. Restauración y concurrencia no ejecutadas en el intento fallido. Nuevo CI pendiente; no avanzar emisión estándar hasta revalidación. No se toca Supabase, main ni producción.

---
## Desarrollo — integración POS SAR aislada (13 diciembre 2026)

- Base 1b4cfb557386a39ac5e29fbb6018ce3eac2f08d8; rama feat/qa-farmi-81-revalidation. Build fase 7 (49142542107) aprobado, seguridad 49142542060 y navegador en ejecución al consultar. Se agrega integración de las rutas POS completa/delta en SQL de preparación y prueba transaccional sintética (rollback ante CAI ausente, venta/stock y snapshot); incorpora delta existente en CI. No se modifica migración existente ni se aplica en Supabase. CI pendiente, no se presume aprobación. Pendiente factura estándar, crédito/mixto/FEFO, concurrencia, impresión y migración formal. No promover ni activar emisión.

---
## Desarrollo — asociación fiscal POS (13 diciembre 2026)

- Base 42b652c25a34b13212e4ebafccef8b367c65dce3; rama feat/qa-farmi-81-revalidation. Fase 6: build 49142037629 y seguridad 49142037690 aprobados, Vercel success; navegador 49142037666 en ejecución al consultar. Se añade helper privado de asociación al registro global y pruebas sintéticas de coincidencia, reintento, aislamiento de cuenta, fecha y rollback. No se enlaza aún a las rutas de guardado comercial ni se cambia numeración estándar; CI pendiente. Sin migración activa ni cambios a Supabase, main o producción. Siguiente paso: verificar SQL y conectar en entorno aislado las rutas POS delta y completa, y diseñar numeración fiscal para factura estándar sin alterar históricos. No promover.

---
## Desarrollo — interfaz de autorizaciones SAR (13 diciembre 2026)

- Base b87ef9aee2166ee102de39c5e482762856199d01; rama feat/qa-farmi-81-revalidation. Build fase 5 (49141745841) y seguridad aislada (49141745748) aprobados, navegador en ejecución. Se agrega interfaz de registro/historial no verificado en Configuración > Empresa, parser, flag desactivado por defecto y fachada RPC únicamente en SQL de preparación; pruebas de roles y parser. CI nuevo pendiente. No se aplicó migración, no se configuró flag, no se modificó Supabase ni main. Próximo: validar CI, generar migración formal y probar en entorno aislado con advisors y permisos reales; no promover ni habilitar emisión. 

---
## Desarrollo — administración privada SAR (13 diciembre 2026)

- Base ca8f9c0a11a52cfbbc5a54c5c1e866d6f6def250; rama feat/qa-farmi-81-revalidation. Build fase 4 (49141331961) y seguridad SQL aislada (49141331925) aprobados; navegador aún en ejecución al consultar. Se amplía contrato SQL de preparación con registro/listado privados, administrador activo, actor y fecha de servidor, idempotencia, paginación y pruebas de acceso. Sin RPC público ni interfaz conectada, sin migración activa; no se modificaron proyectos Supabase, main ni producción. CI nuevo pendiente. Siguiente paso: verificar SQL, preparar migración formal y transporte administrativo autorizado, conectar interfaz y luego vincular emisión transaccional. No promover.

---
## Desarrollo — esquema privado SAR (13 diciembre 2026)

- Base 98da4b60758a154b3c987adc0cfa937f21d0f95c; rama feat/qa-farmi-81-revalidation. Build fase 3 aprobado (49141148120); seguridad y navegador en ejecución al consultar. Se agrega SQL de preparación fuera de migrations, CI PostgreSQL desechable y fingerprint de restauración. Protege versiones no verificadas y vínculo inmutable a registro interno, sin RPC ni modificación de proyectos Supabase. CLI local no disponible, migración formal y validación SQL/advisors pendientes. CI nuevo pendiente; no promover ni activar emisión. Próximo paso: verificar pruebas, crear migración formal en entorno aislado, diseñar acceso administrativo y transacción fiscal. Archivos: supabase/operations/staged_fiscal_registry.sql, supabase/tests/staged_fiscal_registry.sql, workflow database-security y restore_fingerprint.

---
## Desarrollo — versiones de autorización SAR (13 diciembre 2026)

- Base 7ae14f43e6bd5718e96afafafdddaa053b6d5043; rama feat/qa-farmi-81-revalidation. Build fase 2 (49140406298) y seguridad (49140406312) aprobados, navegador en ejecución al consultar. Se detectó discrepancia: el RPC y POS concatenan serie y número sin guion adicional. Se corrige la comprobación y pruebas, sin renumerar. Se añade modelo puro de autorizaciones no verificadas y snapshot de documento interno, cuatro casos unitarios; no se persiste ni se conecta a emisión. Pendiente CI, modelo empresarial privado y confirmación transaccional, impresión histórica y conciliación con formato oficial. Sin cambios en base de datos, main ni promoción.

---

## Desarrollo — control central SAR (13 diciembre 2026)

- Base dfe59e38ad8a4fc6ffb65953334c0d805eec24aa; rama feat/qa-farmi-81-revalidation. Build de fase anterior aprobado (Actions 49140229623); navegador y seguridad en ejecución al consultar. Verificado en código registro global y RPC de candidato POS/estándar existentes; se reutiliza RPC para consulta de solo lectura en Configuración > Empresa, con coincidencia de datos guardados, flag compartido y validación de serie/rango/fecha; muestra capacidad desde candidato y alerta de 50 o menos. Se añaden tres casos unitarios; CI pendiente. No reserva números, no modifica bases, configuración real, registros históricos ni main. El candidato sigue sujeto a confirmación transaccional; falta autorización empresarial versionada y snapshot fiscal inmutable antes de emisión oficial. Coordinar con QA #81. No promover.

---

## Desarrollo — facturación SAR (13 diciembre 2026)

- Base ed537cd6b042d347d358bb2444157cfe6f69f897; rama feat/qa-farmi-81-revalidation. Se reutilizan los controles existentes de CAI, RTN, fecha y rango de POS; facturación estándar conserva serie comercial. Se agrega diagnóstico de configuración y vencimiento, pruebas unitarias, y requisitos de transición CAEE (Acuerdo 739-2026, 7 diciembre). No se crea un correlativo fiscal, no se conecta al SAR ni se altera numeración, impuestos, inventario o datos históricos. Continúan bloqueadas la emisión oficial y promoción a producción. CI de este cambio pendiente; pruebas operativas y autorización real pendientes. Archivos: src/services/fiscalService.ts, src/services/fiscalService.test.ts, src/components/Settings.tsx, docs/FISCAL_READINESS_HN.md. Siguiente paso: modelo empresarial de autorizaciones, registro fiscal atómico y snapshot histórico, después integración de formatos y notas; coordinar QA #81.

---

## Protocolo de continuidad entre chats — 13 diciembre 2026

Este archivo es el punto de entrada técnico; consultar primero el bloque vigente y después solo las secciones necesarias. No copiar todo el historial a cada chat. Separar conversaciones por área:

| Área | Alcance |
| --- | --- |
| Desarrollo | Funcionalidades y reglas de negocio |
| Diseño | Componentes compartidos, accesibilidad y experiencia visual |
| Auditoría | Regresiones, pruebas, evidencias y pendientes |
| Rendimiento | Medición, navegación, tiempos y optimizaciones |
| Base de datos | Seguridad, sincronización, inventario compartido y respaldos |
| Despliegues | CI, previews, Testing y promoción autorizada |

**Al iniciar:** verificar rama y commit vigentes, issue pertinente, estado de CI y entorno; no asumir que el último chat es el más reciente. Leer únicamente los archivos necesarios. Evitar ramas paralelas con cambios incompatibles y consultar los cambios existentes antes de editar.

**Al terminar cada cambio:** registrar fecha, área, rama, commit de aplicación, archivos afectados, pruebas aprobadas/fallidas/omitidas con enlaces de evidencia, estado del despliegue y siguiente acción. Diferenciar pruebas automatizadas de comprobación operativa. Mantener un resumen breve al principio y conservar el historial previo; no duplicar información ni registrar credenciales o datos comerciales.

**Regla de seguridad:** no escribir en main, producción ni bases de datos reales ni promover despliegues sin autorización expresa. Ejecutar validaciones en entornos aislados. No declarar resuelto un fallo sin evidencia. Un cambio exclusivamente documental no constituye una nueva validación de la aplicación.

**Reanudación en otro chat:** «Continúa Farmi desde FARMI_CONTINUIDAD.md en la rama vigente de trabajo; confirma el último commit y las pruebas antes de actuar. Trabaja únicamente en el área indicada, actualiza el registro y mantén producción intacta».

---

## Despliegues — punto de reanudación (13 diciembre 2026)

- Rama vigente `feat/qa-farmi-81-revalidation`, referencia desplegada `e51ecf7876bda215a3ea113631e722ee2d3c8435`. [Preview READY](https://difarmas-kn13hdj5c-melissaaltva-2389.vercel.app), [Vercel](https://vercel.com/melissaaltva-2389/difarmas-erp/sYhZakevqwTFoT3ymB6AWYHxoreb). Comparación con `2359e0689ad153cd6892ac55834ea66e4d8b1365`: seis commits, únicamente FARMI_CONTINUIDAD.md; no repetir despliegues manualmente por cambios documentales.
- CI comprobado para 2359e06: [build](https://github.com/melissaaltva-stack/difarmas-erp/actions/runs/49128324903), [navegador](https://github.com/melissaaltva-stack/difarmas-erp/actions/runs/49128324893), [seguridad](https://github.com/melissaaltva-stack/difarmas-erp/actions/runs/49128324912), [integración selectiva](https://github.com/melissaaltva-stack/difarmas-erp/actions/runs/49128324927) y [rendimiento](https://github.com/melissaaltva-stack/difarmas-erp/actions/runs/49128325999) exitosos. Para e51ecf7: [build](https://github.com/melissaaltva-stack/difarmas-erp/actions/runs/49131452549) aprobado, [seguridad](https://github.com/melissaaltva-stack/difarmas-erp/actions/runs/49131452566) y [navegador](https://github.com/melissaaltva-stack/difarmas-erp/actions/runs/49131452644) en ejecución al consultar; Vercel success. READY no equivale a aprobación operativa.
- Producción comprobada en Vercel: [dpl_4J1QDxCTPdYD2F5GjJSVDaiGFt1a](https://vercel.com/melissaaltva-2389/difarmas-erp/4J1QDxCTPdYD2F5GjJSVDaiGFt1a), main `0b74b46c5634a6d47c3b815d7bf5bb0d494e2342`, READY, coincide con referencia histórica. No promover ni modificar producción.
- Próximo paso: confirmar CI del HEAD y destino/flags del preview con Base de datos, validar acceso y operación con usuarios de ensayo autorizados en Farmi-testing. Coordinar con Auditoría #81 las pruebas omitidas, ventas concurrentes e impresión física, y con Base de datos la restauración independiente. No declarar aprobadas pruebas no ejecutadas; exigir evidencia antes de recomendar promoción, que requiere autorización expresa.
- Intervención de consulta y registro únicamente: sin cambios de código de aplicación, bases de datos, main, configuración Vercel ni despliegue manual. El commit documental puede activar CI y Preview automáticos. No se validó sesión interactiva ni destino efectivo de la base del preview.

---

## Base de datos — punto de reanudación (13 diciembre 2026)

- Rama vigente `feat/qa-farmi-81-revalidation`; referencia consultada `3311e23c0b24528379d3db3fca805c64ce983c5f` (solo documentación); issue [#81](https://github.com/melissaaltva-stack/difarmas-erp/issues/81) abierto, coordinado con Auditoría. No abrir rama paralela ni duplicar pruebas de rendimiento.
- Evidencia directa: [seguridad SQL 49131125805](https://github.com/melissaaltva-stack/difarmas-erp/actions/runs/49131125805) exitosa, incluidos límites de acceso, preflight comercial, restauración en base desechable y concurrencia con sesiones PostgreSQL independientes. Para la referencia consultada, [build 49131301667](https://github.com/melissaaltva-stack/difarmas-erp/actions/runs/49131301667) aprobado; [seguridad 49131301534](https://github.com/melissaaltva-stack/difarmas-erp/actions/runs/49131301534) y [navegador 49131301461](https://github.com/melissaaltva-stack/difarmas-erp/actions/runs/49131301461) en ejecución al consultar.
- Farmi-testing activo y saludable: consultas SELECT confirman RLS habilitado en las cinco tablas públicas, políticas autenticadas de lectura/inserción/actualización en erp_state y farmi_account_workspaces, existencia de RPC de inventario compartido, registro central inicializado y respaldos vigentes. No equivale a comprobar permisos efectivos por rol, correcta configuración del preview ni restauración real. No se extrajeron contenidos de respaldos ni datos comerciales.
- Prioridad: comprobar flags de inventario compartido y destino del preview vigente, contrastar permisos efectivos y sincronización de dos sesiones autorizadas con datos sintéticos aislados; verificar conflictos, reintentos y ausencia de ventas duplicadas o pérdida de existencias. Después, comprobar integridad y restauración de un respaldo en entorno independiente, sin sobrescribir Testing ni producción. Coordinar con Auditoría las pruebas concurrentes; conservar evidencias y no repetir SQL ya aprobado sin cambios.
- Esta intervención es documental y de lectura: no se modificaron datos, esquema, código de aplicación, main, ni se promovieron despliegues. CI puede activarse automáticamente. No se dispone de una validación interactiva de dos dispositivos ni de restauración real autorizada; ambas siguen pendientes.

---

## Rendimiento — punto de reanudación (13 diciembre 2026)

- Rama vigente `feat/qa-farmi-81-revalidation`; issue [#81](https://github.com/melissaaltva-stack/difarmas-erp/issues/81) coordinado con Auditoría. La comparación contra a913354b11c8b24f94a98efc111b40722e5d3d7f mostró un commit adicional exclusivamente documental. No abrir rama paralela.
- Verificado directamente: [rendimiento 49126743238](https://github.com/melissaaltva-stack/difarmas-erp/actions/runs/49126743238), tres variantes baseline, optimized y optimized-incremental completadas con éxito, y [integración selectiva 49126743068](https://github.com/melissaaltva-stack/difarmas-erp/actions/runs/49126743068) aprobada; corresponden al commit de aplicación 8a6a0dc según registro previo. [Build y unitarias 49131125850](https://github.com/melissaaltva-stack/difarmas-erp/actions/runs/49131125850) aprobados; navegador 49131125814 y seguridad 49131125805 seguían en ejecución al consultar. No repetir estas pruebas sin un cambio o una hipótesis nueva.
- No duplicar lectura selectiva, paginación indexada, caché de catálogo/logo, compra incremental, montaje diferido y optimización de ordenamiento. Referencias históricas controladas: compra con historial grande 1953→149 ms; cargas posteriores 931→236 ms; ordenamiento de 10000 filas 553→22 ms. No son mediciones de operación real; no está demostrada una mejora uniforme de cobros.
- Siguiente paso: medir carga fría/caliente, navegación, cobro POS/facturación estándar, guardado de producto y recepción de compra con sesión autorizada de Farmi-testing y datos de ensayo aislados, registrando mediana, p95, bytes, solicitudes y tiempo hasta confirmación visible. Priorizar cuellos de botella comprobados; conservar integridad de inventario, FEFO, correlativos, permisos y confirmación remota. Coordinar con Base de datos la configuración del inventario compartido y con Auditoría las pruebas concurrentes, sin duplicarlas.
- Revisión exclusivamente documental: no se ejecutaron nuevas pruebas ni se modificó código de aplicación, bases de datos, main o despliegues. CI puede activarse automáticamente. Falta validar tiempos en una sesión real de Testing; no se ha verificado un nuevo preview en esta intervención.

---

## Auditoría — punto de reanudación (13 diciembre 2026)

- Área responsable de regresiones, corrección de fallos y revalidación; issue [#81](https://github.com/melissaaltva-stack/difarmas-erp/issues/81) abierto. Rama vigente `feat/qa-farmi-81-revalidation`; HEAD consultado `a913354b11c8b24f94a98efc111b40722e5d3d7f` (solo FARMI_CONTINUIDAD.md). No abrir rama paralela ni duplicar tareas de Diseño/Desarrollo.
- Último resultado general documentado: b9a1b2f, 110 aprobadas, 0 fallidas, 18 omitidas; [ejecución 49126882970](https://github.com/melissaaltva-stack/difarmas-erp/actions/runs/49126882970) comprobada: suite y dos casos visuales focalizados con éxito. No equivale al reporte histórico de 43 casos ni a comprobación operativa. Para ecadb163: [build](https://github.com/melissaaltva-stack/difarmas-erp/actions/runs/49131009421) y [seguridad](https://github.com/melissaaltva-stack/difarmas-erp/actions/runs/49131009430) exitosos; [navegador](https://github.com/melissaaltva-stack/difarmas-erp/actions/runs/49131009451) en ejecución. En HEAD consultado, [build](https://github.com/melissaaltva-stack/difarmas-erp/actions/runs/49131125850), [seguridad](https://github.com/melissaaltva-stack/difarmas-erp/actions/runs/49131125805) y [navegador](https://github.com/melissaaltva-stack/difarmas-erp/actions/runs/49131125814) aún en ejecución.
- Próximo paso: confirmar los resultados vigentes antes de repetir; reconciliar las 18 omisiones con las 15 pendientes operativas y las tres pruebas sustitutas de la interfaz retirada, sin reactivar dicho módulo ni declarar aprobaciones sin evidencia. Priorizar cobros, compras, inventario y facturación. Coordinar con Base de datos la configuración del inventario compartido, y comprobar ventas concurrentes desde dos dispositivos, impresión física y restauración en entorno independiente con datos de ensayo autorizados.
- Actualización exclusivamente documental: no se ejecutaron nuevas pruebas deliberadamente ni se corrigió código de aplicación, no se modificaron bases de datos ni main, ni se promovieron despliegues. CI puede activarse automáticamente por el commit documental. No cerrar #81 hasta recuperar/reconciliar evidencia histórica y validar pendientes.

---

## Diseño — punto de reanudación (13 diciembre 2026)

- Actualización Diseño (13 diciembre): HEAD base `b5b0a03df90a9ed5fc2635401466138b985461c1`, solo documentación frente a 2359e06. [Navegador 49131552705](https://github.com/melissaaltva-stack/difarmas-erp/actions/runs/49131552705): 113 aprobadas, 0 fallidas, 15 omitidas, tres pruebas focalizadas de compras aprobadas; build y seguridad también aprobados. Métricas sintéticas en 390/768/1024/1280/1440 px: sin desbordamientos de documento ni acciones registrados. Se identificaron botones de acciones comerciales de 40 px en móvil por regla común de sales-document.css. Se eleva únicamente su mínimo a 44 px (hasta 650 px); se preservan escritorio, iconos de filas, lógica e impresión. Se añade aserción a las dos variantes móviles existentes para factura estándar, pedidos y cotizaciones. Archivos: src/sales-document.css, e2e/farmi.pw.mjs. Validación nueva pendiente de CI de este cambio; no se inspeccionaron manualmente las capturas, ni se modificaron datos, main o producción. No promover. Próximo paso: confirmar aserciones y geometría de los tres documentos en ambos temas.

- Chat dedicado a componentes compartidos, accesibilidad y experiencia visual. Rama vigente `feat/qa-farmi-81-revalidation`; revisión de referencia `ecadb16351f061f59be00b40e454c2fa220820ca`. No abrir una rama paralela ni cambiar lógica comercial. Issue #81 se gestiona desde Auditoría.
- No duplicar: tablas y tipografía compartidas, calendario, desplegables, ventanas movibles/redimensionables, tarjetas superiores, menú configurable, CRM integrado y corrección de buscadores de directorio. Conservar logotipo original, diseño compacto y tokens existentes (36 px escritorio, 44 px móvil para buscadores). No reactivar interfaz retirada de órdenes de compra.
- Evidencia registrada: b9a1b2f, 110 pruebas generales de navegador aprobadas, 0 fallidas, 18 omitidas; dos casos visuales focalizados aprobados. No equivale a validación física/operativa. En la revisión de referencia: [build aprobado](https://github.com/melissaaltva-stack/difarmas-erp/actions/runs/49131009421), [Browser smoke en ejecución](https://github.com/melissaaltva-stack/difarmas-erp/actions/runs/49131009451), [seguridad en ejecución](https://github.com/melissaaltva-stack/difarmas-erp/actions/runs/49131009430); estado Vercel success.
- Próximo paso de Diseño: revisar resultado visual vigente y comparar componentes en escritorio/móvil y claro/oscuro; priorizar inconsistencias demostradas de tablas, filtros, acciones, diálogos y estados de foco. Coordinar con Auditoría para no repetir casos; comprobar vista previa de impresión sin declarar validada impresión física. Solo corregir diferencias reproducibles, sin relajar pruebas.
- Actualización exclusivamente documental: no se ejecutaron nuevas pruebas, no se modificó código de aplicación, bases de datos ni main, ni se promovieron despliegues.

---

## Desarrollo — punto de reanudación (13 diciembre 2026)

- Chat dedicado a funcionalidades y reglas de negocio. Base revisada: `15f8183521e4f241c35df4fc132a8a48f6640cc0` (protocolo documental); rama `feat/qa-farmi-81-revalidation`. Issue #81 sigue abierto y se gestiona desde Auditoría.
- No duplicar: CRM integrado en Clientes, historial unificado de documentos, correlativo confirmado de pedidos, demanda agrupada, desactivación/reactivación de productos y compras inteligentes con demanda histórica ya están registrados como implementados; no implica validación operativa completa.
- Próximo candidato de desarrollo, sujeto a comprobar código y pruebas vigentes: completar reglas de demanda operativa y conciliación de fuentes históricas, conservando separación fiscal de documentos y sin sumar colisiones ni asignar identidades ambiguas. Priorizar necesidades nuevas del usuario y no reactivar la interfaz retirada de órdenes de compra.
- Evidencia consultada al inicio: [build aprobado](https://github.com/melissaaltva-stack/difarmas-erp/actions/runs/49130570279), [seguridad aprobada](https://github.com/melissaaltva-stack/difarmas-erp/actions/runs/49130570286), [Browser smoke en ejecución](https://github.com/melissaaltva-stack/difarmas-erp/actions/runs/49130570278); estado Vercel success. No se ejecutaron pruebas nuevas en esta revisión documental ni se modificó código, base de datos o producción.

---

# Revalidación QA — pruebas omitidas (13 diciembre)
- Commit b9a1b2f: 110 pruebas generales de navegador aprobadas, 0 fallidas, 18 omitidas; los dos casos visuales focalizados también aprobaron. Actions 49126882970.
- 9 pruebas selectivas aprobadas en Actions 49126743068 y 6 casos de rendimiento (30 ejecuciones incremental, 25 baseline y 25 optimized) en Actions 49126743238 del commit de aplicación 8a6a0dc. Las diferencias del commit b9a1b2f solo son CI y documentación.
- Las otras tres omisiones corresponden a la interfaz de compras retirada. Se reemplazan por tres pruebas activas en Nueva compra y su historial: comparación de dos proveedores, alta en inventario con stock cero, vinculación y recepción parcial/final de una sola factura, y dos pruebas visuales claro/oscuro de escritorio/móvil con filtros, conservación de borrador, geometría de diálogos y cero escrituras. No reactivar módulo retirado. Pendiente ejecución focalizada y general.
- La validación directa con usuarios de Farmi-testing, impresoras físicas y respaldo/restauración real permanece pendiente. No se modifica producción.

# Revalidación QA — corrección de CI (13 diciembre)
- Ejecución 49126743078 del commit 8a6a0dc: compilación aprobada, pero el paso focalizado no ejecutó Playwright debido a una comilla incompleta en el comando grep y bloques duplicados en el YAML. No constituye evidencia de fallo de la interfaz.
- Restaurar workflow a partir de la versión anterior válida y agregar el paso focalizado mediante reemplazo literal; conservar toda la suite general y los artefactos. Sin cambios adicionales a la aplicación. Pendiente resultado de ambas pruebas y suite completa. Producción intacta.

# Revalidación QA — tercera ronda (13 diciembre)
- Ejecución be985fc: 108 pruebas de navegador aprobadas, 2 fallidas, 18 omitidas; 595 unitarias, compilación, seguridad, integración y rendimiento aprobados. Evidencia Actions 49125635810.
- Ambos fallos corresponden al buscador de clientes/CRM: 48,296875 px medidos, frente a los tokens de 36 px escritorio y 44 px móvil. Ajustar el buscador compartido de directorios (clientes y proveedores) al token existente, preservar el grid y evitar desbordamiento del input; no cambiar tolerancias ni eliminar pruebas.
- CI: ejecutar los dos casos visuales afectados primero en la rama QA; solamente si aprueban, repetir la suite completa. Las pruebas omitidas y la validación real en Farmi-testing siguen pendientes. Sin promoción a producción.

# Revalidación QA — segunda ronda (13 diciembre)
- Ejecución 84f572a: 94 aprobadas, 16 fallidas, 18 omitidas; 594 unitarias, compilación, seguridad, integración y rendimiento aprobados. Evidencia: Actions 49124734018.
- Navegación: la auditoría debe cerrar explícitamente una pestaña inactiva al alcanzar el límite configurado, sin alterar el límite ni descartar borradores reales. Selectores de prioridad, geometría, impresión y tablas deben operar en el panel o diálogo activo. Conservar todas las verificaciones y añadir diagnóstico de estilos.
- Inteligencia 360: error de aplicación confirmado por captura de Playwright (toLocaleLowerCase sobre undefined); resolver nombre de línea histórica desde nombre legado, catálogo o ID, preservando importes; prueba de regresión unitaria y defensa en búsqueda. Inventario: restaurar confirmación flotante únicamente tras asignación confirmada.
- Pendiente nueva ejecución y evidencia de pruebas reales en Farmi-testing. Sin cambios en main ni promoción.

# Revalidación QA — corrección de contrato de pruebas (13 diciembre)
- Ejecución f545950: 61 aprobadas, 49 fallidas, 18 omitidas; 594 unitarias y seguridad SQL aprobadas. La auditoría no se cierra.
- Causa común observada: React Activity conserva paneles ocultos, mientras el helper elegía el primer .content; el layout ahora contiene un panel por módulo. Actualizar selectores a panel activo y conservar las comprobaciones de geometría, accesibilidad y flujos. Adaptar CRM a listado integrado, confirmar título real de clientes, verificar notificaciones flotantes y arrancar la prueba de calendario antes de navegar. No se eliminan escenarios ni se marcan aprobados por anticipado.
- Corregir ausencia de confirmación flotante al guardar una orden/solicitud confirmada; no cambiar lógica de inventario, caja ni persistencia. Repetir CI aislado y revisar fallos restantes; sin merge ni promoción.

# Revalidación QA issue #81 — 13 diciembre
- Rama aislada `feat/qa-farmi-81-revalidation` basada en `76dc42a`. Evidencia previa: Browser smoke 48900427516, 95 aprobadas, 11 fallidas, 18 omitidas; build 49068346089, 594 unitarias aprobadas en base. No corresponde al reporte original de 43 casos, aún no localizado.
- Cambios candidatos: código de cliente en borrador web desde su creación y evitar escrituras cuando el editor no cambia datos; mantener aserción de una sola escritura. Alinear acciones documentales, nombre accesible de encabezados filtrables y secciones 360, limitar altura inicial de devolución con scroll interno. Ajustar pruebas para abrir menú móvil real y seleccionar la factura concreta por número, sin omitir aserciones. Habilitar Browser smoke en rama de diseño. No se declaran resueltos los fallos sin nueva ejecución; quedan por diagnosticar geometría de inventario, tipografía de listados y cualquier fallo residual de Inteligencia 360/editores móviles.
- Segunda revisión: se retiran tamaños y espaciados de tabla que ignoraban los tokens compartidos de FarmiTable, sin alterar columnas ni filtros de clientes; se preservan las preferencias y se fijan explícitamente los anchos de Ubicación/Vencimiento. Verificar de nuevo geometría y uniformidad sin relajar las aserciones.
- CI sintético y PostgreSQL desechable; no tocar producción, migraciones reales, correlativos ni datos comerciales. Sin promoción ni merge. Pendiente conciliación del Preview original y pruebas autenticadas en Farmi-testing.

## 12 diciembre — rendimiento de inventario y tablas
- Búsqueda local de productos independiente de vencimientos y etiquetas. Admite tildes omitidas, botón de limpieza y Esc. Filtros de columnas con selección de coincidencias y orden natural con comparador reutilizable.
- Node, 10 000 filas simuladas, orden por nombre 553 ms antes y 22 ms después, mismos resultados en cinco casos. Pendiente comprobar interfaz con sesión y suite completa.
 
## 12 diciembre — calendario común aprobado
- Selector de fechas unificado con meses y años, navegación, semana desde lunes, fecha seleccionada, hoy y limpiar. Conserva el input date original, valor ISO, validaciones min/max/step/required y eventos de React; entrada manual nativa y respaldo nativo en navegadores sin Popover. Se integra globalmente, incluidos campos dinámicos; sin cambios de datos ni producción. Pruebas unitarias y de navegador añadidas; resultado pendiente de verificar.

## 12 diciembre — botones superiores de Factura estándar, Pedidos y Cotizaciones
- Se aplica la misma cuadrícula y estilos de tarjetas de Inventario e Inteligencia 360 a los accesos superiores de los tres documentos de venta. Se conservan iconos, textos, contadores, estados deshabilitados, permisos y acciones de apertura. Se unifica el estado expandido con el resaltado activo y se retiran reglas de tamaño específicas de documentos. CI/preview y validación visual pendientes; producción intacta.

## 12 diciembre — accesos superiores de Inteligencia 360
- Se reutiliza el diseño de las tarjetas de secciones de Inventario (mismas clases y regla compartida de cuadrícula 4/2/1 columnas, iconos, descripción, estado seleccionado y tema). Se retiran los estilos propios de los botones de navegación de Inteligencia 360. Se conservan las secciones condicionales, selección, filtros y montaje diferido. CI/preview y comprobación visual pendientes; producción intacta.

## 12 diciembre — encabezados uniformes en el listado de clientes
- Se aplica una única tipografía de 11 px a encabezados con y sin filtro, con la misma altura de línea y peso; contenido 12 px y metadatos 10 px. Se acortan etiquetas visibles manteniendo nombres completos de filtros y exportaciones; se compactan celdas y acciones, sin recuperar el ancho mínimo forzado. El componente compartido permite alias opcionales de encabezado sin alterar los demás módulos. Validación visual pendiente; producción intacta.

## 12 diciembre — compactación del registro integrado de clientes
- Se elimina el ancho mínimo forzado de 1450 px del CRM y de 1060 px del listado normal. Distribución porcentual fija, encabezados y textos con ajuste de línea, acciones compactas con salto de línea; disposición adaptable en pantallas estrechas. Se conservan las columnas, filtros, exportación y datos. Validación visual pendiente; producción intacta.

## 12 diciembre — corrección definitiva de la comparación de rutas del CRM
- El preview c415997 falló de nuevo con TS2367. El diagnóstico apunta a la comparación de nav.find dentro de la última rama del render: tras descartar los módulos renderizados, TypeScript infería únicamente la ruta antigua crm_comercial, que no existe en nav. Se sustituye esa búsqueda por workspaceLabel(requested), fuera de la reducción de tipos de la rama; canonicalWorkspace devuelve Exclude<Module,'crm_comercial'>. Sin cambiar datos ni permisos. CI/preview pendientes de confirmación.

## 12 diciembre — corrección de compilación CRM integrado
- El preview 476fc1b falló con TS2367 en App.tsx (comparación con la antigua ruta crm_comercial). Se centraliza el alias de navegación en canonicalWorkspace, con tipo Module explícito y resolución previa al renderizado; se elimina la etiqueta separada y se añade prueba de alias sin duplicación de pestañas. Se mantiene la comprobación de permisos CRM original, sin alterar registros ni producción. CI/preview pendientes de confirmación.

## 12 diciembre — CRM integrado en Registros de clientes
- Se elimina la vista/pestaña separada del CRM: el registro de clientes conserva un único buscador, filtros, tabla, paginación y exportación. Se añaden filtros de segmento/vendedor, resumen de contactos/recompra, columnas comerciales opcionales, exportación de datos comerciales y acción por fila para historial y nuevo seguimiento. Reutiliza el cálculo y formulario del CRM por ID; permanece limitado a administradores autorizados no demo, sin cambiar permisos ni datos. Registros inactivos conservados sin seguimiento activo. CI/preview y validación visual pendientes. Producción y base de datos intactas.

## 12 diciembre — margen interior del editor de productos
- El cuerpo desplazable de Nuevo/Editar producto tenía 0 px de relleno izquierdo y recortaba los bordes/indicadores de enfoque. Se añade espacio interior simétrico, reserva para la barra de desplazamiento y límites de ancho de los campos, también al redimensionar. En móvil se conserva un margen compacto. Sin modificar dimensiones predeterminadas de la ventana ni lógica de productos. Validación visual pendiente; producción intacta.

## 12 diciembre — corrección de compilación de listas desplegables
- Los despliegues f8c7f3a y 5269604 fallaron en compilación. Vercel confirmó TS2322: HTMLElement.hidden admite boolean o 'until-found'; se normaliza explícitamente a boolean para DropdownOption. Se conserva el diseño aprobado. CI y nuevo preview pendientes de comprobación; producción intacta.

## 12 diciembre — listas desplegables unificadas (diseño aprobado)
- Estilo común de selectores nativos, menú emergente de escritorio en navegadores con Popover API, búsqueda sin acentos en listas de más de siete opciones, grupos existentes, selección resaltada, desplazamiento y navegación por teclado. Conserva control nativo, valores, validación, opciones deshabilitadas y eventos; móvil, multiselección nativa y navegadores sin soporte mantienen su selector nativo. Buscadores actuales de clientes/proveedores comparten tokens visuales. No se convierte una selección simple a múltiple ni se altera la lógica transaccional. Seis pruebas de modelo/posición añadidas; CI/preview y prueba visual pendientes. Producción y base de datos intactas.

## 12 diciembre — ventanas desplazables y redimensionables
- Se amplía el servicio compartido dialogDragging para arrastre por encabezado y redimensionamiento por los cuatro bordes/esquinas con mouse en escritorio, dentro de los límites de pantalla. Doble clic en encabezado o Alt+Mayús+R restaura el tamaño y posición predeterminados; no modifica valores de formularios, permisos, impresión ni persistencia. Se conservan las reglas de dispositivos móviles; no se aplica a popovers no modales. Se agregan seis pruebas geométricas; CI, despliegue y validación visual pendientes. Producción y base de datos intactas.

## 12 diciembre — personalización integral, fase 1
- Apariencia: densidad, tamaño de texto y filas alternas de tablas compartidas, tema personal, cantidad de registros en listados locales comunes e inventario de productos/vencimientos; no cambia páginas de consultas remotas ni documentos fiscales. Navegación: ordenar/priorizar módulos autorizados y elegir 3/5/7 pestañas sin cerrar borradores existentes. Dashboard: mostrar/ocultar ocho bloques y gráfica 7/14 días. Importar/exportar JSON de preferencias personales, restaurar valores originales, almacenamiento por usuario/navegador sin datos ni permisos. Acceso desde Apariencia y control personal para roles sin Configuración. Pruebas añadidas; CI/preview y revisión visual pendientes. Próxima fase: columnas por listado, reglas operativas de compras/ventas/inventario, perfiles empresariales y por rol, persistencia segura central y respaldos de configuración. Producción y base de datos intactas.

## 12 diciembre — restaurar logotipo original
- Se recupera exactamente el marcado original de Farmi y su tipografía, sin dividir las letras del nombre. El lateral compacto utiliza una marca independiente F. solo cuando está contraído. Los tres diseños de menú permanecen disponibles. Validación visual pendiente; producción intacta.

## 12 diciembre — tres diseños personales de menú
- Configuración → Apariencia → Diseño del menú: lateral actual (predeterminado), horizontal superior y lateral compacto por iconos. Se reutilizan los botones, permisos, submenús y navegación de pestañas existentes. El compacto se amplía temporalmente al abrir un grupo; el horizontal admite filas y submenús anclados; móviles usan menú desplegable. Preferencia local por usuario/navegador sin escrituras al ERP; los usuarios sin Configuración disponen de Apariencia en el menú. Cuatro pruebas unitarias añadidas; CI, despliegue y validación visual pendientes. Sin cambios en producción ni base de datos.

## 12 diciembre — alertas de alta rotación y riesgo de agotamiento
- Campana, Centro de notificaciones y avisos flotantes usan la demanda neta de ventas operativas de Compras inteligentes (60 días; alta rotación según política existente, plazo histórico o 14 días, seguridad 7 días). Agotado es crítico incluso sin mínimo; cobertura inferior al plazo/seguridad o mínimo es alta. Se indican pedidos pendientes (sin sumarlos al stock); se excluyen servicios, archivados, insumos y datos insuficientes. Una alerta por producto sustituye la genérica; se renueva al escalar o resolverse y reaparecer, no con cada venta. Acceso con permisos de compras, o inventario más ventas/facturación; pedidos pendientes solo con compras. Sin cambios de datos ni producción. Diez pruebas unitarias añadidas; CI, preview y validación de interfaz pendientes.

## 12 diciembre — cierre directo de pestañas
- Se elimina la confirmación genérica del navegador al cerrar módulos mediante X. Se mantiene la protección durante el guardado en curso y la navegación de retorno al Dashboard o a otro módulo autorizado. Cerrar puede descartar formularios sin guardar; no altera documentos registrados. Sin cambios de datos ni producción. Validación de CI y navegador pendiente.

## 12 diciembre — pestañas internas compactas y Dashboard sin pestaña
- Dashboard es inicio, no consume un espacio del máximo de cinco módulos y se abre desde el menú sin cerrar los borradores. La barra se oculta si no hay módulos abiertos; el cierre del último vuelve al Dashboard si está autorizado. Para usuarios sin ese permiso se conserva el último módulo. Estilo conectado al encabezado, indicador activo, iconos y cierres uniformes, contador y desplazamiento horizontal móvil. Ocho pruebas unitarias de navegación; CI y revisión visual pendientes. Sin cambios de datos ni producción.

## 12 diciembre — pestañas internas de módulos (preview)
- Hasta cinco módulos en una sola sesión; navegación por el menú existente, barra de pestañas con cierre individual y confirmación de posibles cambios sin guardar. Los paneles conservan estado de React durante el cambio y suspenden efectos al ocultarse mediante Activity; no hay una segunda sesión ni escrituras independientes. POS y factura estándar tienen pago separado; se evita volver a cargar una cotización ya abierta al reactivar factura. Proveedores tiene panel independiente y las cuentas por cobrar/pagar comparten una ruta cada una. Se conserva el acceso por rol y no se cambian datos, reglas de guardado ni producción. Las pestañas son de sesión, no un respaldo al recargar la página. Cinco pruebas unitarias añadidas; compilación, despliegue y verificación de borradores y regresiones de navegador pendientes de evidencia.

## 12 diciembre — historial unificado de documentos
- POS y factura estándar comparten DocumentHistory: facturas POS, estándar y pedidos pendientes/facturados; fechas, buscador, paginación, detalles y reimpresión con su formato. El listado combinado usa el snapshot operativo ya autorizado; el filtro POS conserva la consulta paginada al servidor. Ventas históricas separadas. Sin cambios de datos ni producción. Pruebas nuevas pendientes de ejecución.

## 12 diciembre — imprimir pedidos con correlativo confirmado
- Pedidos y POS guardan el pedido y su reserva de inventario mediante el contrato CAS antes de abrir la impresión. Se imprime el registro confirmado, se conserva su número al reimprimir, y se limpia el borrador solo después de confirmar. Cancelar la impresión de un pedido ya guardado no cancela la reserva. Se actualizaron pruebas de navegador; ejecución final pendiente. No se modificaron datos ni producción.

## 12 diciembre — confirmaciones exclusivamente flotantes
- Se retiran confirmaciones de éxito en línea de formatos, ajustes, inventario, compras, facturación, pedidos, finanzas, RRHH, respaldos y acciones directas revisadas. Se conserva la confirmación remota del hook ERP, los errores de validación y las acciones para reimprimir recibos. Los eventos directos se muestran en el mismo sistema flotante. Las ventanas nativas reciben el único contenedor de alertas mediante portal para evitar que queden detrás del diálogo. Se priorizan las confirmaciones nuevas sin duplicarlas. Pruebas actualizadas, validación final de CI y navegador pendiente. Sin cambios de datos ni producción.

## 12 diciembre — propuesta visual de Farmi
- Rama independiente `design/farmi-visual-preview`, basada en `feat/orders-page-multidrafts` (4d21d23). Panel con avance mensual único, gráfica de siete días consultable por teclado y toque, alertas de inventario y ventas recientes con importes identificados. Encabezado común y avisos compactos. Inventario con accesos alineados, exportación junto al título en escritorio y ajustes de columnas. Se conservan los permisos, la configuración y las operaciones.
- Validación local con datos ficticios y servicios simulados. Compilación correcta, 531 pruebas unitarias y 15 pruebas seleccionadas en Chromium aprobadas, incluidas seis configuraciones visuales. Tras el fallo inicial de ancho en Ubicación se restauraron las medidas previstas y se repitió la prueba con éxito. Pendiente de revisión con sesión autorizada en la vista previa. Sin cambios en producción.

## 11 diciembre — configuración centralizada, fase inicial
- Nueva pestaña Preferencias del sistema: interruptor y tipos de avisos no críticos, posición, duración, máximo simultáneo, días laborales del Dashboard. Metas, gastos fijos y margen disponibles también aquí reutilizando el editor existente. Preferencias por cuenta, guardado confirmado con permisos y sincronización existentes. Errores críticos siguen activos. Cuatro pruebas nuevas de normalización y límites; validación visual y despliegue pendientes. No se modifican datos fiscales, permisos, producción ni parámetros aún no parametrizados.

## 11 diciembre — alertas flotantes globales
- Diseño aprobado: avisos de éxito, advertencia, error e información, esquina superior derecha, cierre manual, adaptación móvil/oscura e impresión excluida. Reutiliza alertas con permisos existentes; agrupa la carga inicial, deduplica por versión y limita a cuatro. Cerrar no marca leída ni resuelve la alerta. Éxito solo después de guardado remoto confirmado (operaciones de snapshot, producto, cotización y autosave); error de sincronización permanece hasta cierre o recuperación. Cinco pruebas unitarias añadidas; verificación de compilación y navegación pendiente. Sin escrituras de datos ni producción.

## 11 diciembre — encabezados de inventario en una línea
- Tipografía de 10 px solo en encabezados del listado de productos, sin corte de palabras, con espacio reservado para filtros y anchos ajustados de costo/precios, stock, ubicación y vencimiento. Mantiene desplazamiento horizontal móvil, datos y acciones existentes. Validación visual pendiente; producción intacta.

## 11 diciembre — encabezado compacto de inventario
- Título y conteo a la izquierda, exportación PDF/Excel a la derecha en la misma fila cuando hay espacio, sin icono decorativo aislado. Paginación superior junto al encabezado y adaptación móvil. Se conservan acciones, exportaciones, datos y tabla. Validación visual pendiente; producción intacta.

## 11 diciembre — usuario conectado en barra superior
- La cabecera muestra nombre de la sesión autenticada (nombre completo, nombre, usuario o correo como respaldo) y rol verificado de app_metadata junto a Cerrar sesión. Estilo compacto y responsive, sin solicitudes de red ni modificación de permisos/datos. Tres pruebas unitarias añadidas; validación del despliegue y visual pendiente. Producción sin cambios.

## 11 diciembre — punto de equilibrio sin ventas
- Dashboard usa margen bruto estimado configurable (30% por defecto, no modifica meta ni gastos) cuando no existe margen real positivo; distingue el cálculo estimado del real. Mantiene 26 días de trabajo. Campo persistido en settings de cada cuenta con guardas de sincronización existentes. Cinco pruebas unitarias añadidas; compilación, despliegue y validación autenticada pendientes. Producción sin cambios.

## 11 diciembre — simplificar reporte de productos solicitados
- Se retira la columna Nota del reporte de demanda, impresión, descarga y búsqueda por nombre; se conservan las notas originales en la base de datos. Siete columnas con títulos breves, anchos proporcionados, estilos de FarmiTable, filtros de columna, paginación y edición individual de estados. Sin cambios de datos. Validación visual autenticada pendiente.

## 11 diciembre — tabla de productos solicitados
- Ajuste de tabla de demanda tras carga de 589 solicitudes: ocho columnas con anchos explícitos, nombres amplios, encabezados sin corte de palabras, scroll horizontal móvil y notas desplegables. Los textos completos permanecen en impresión, filtros y descargas. Sin escrituras de datos ni producción. Validación visual autenticada pendiente.

## 11 diciembre — integración de consultas históricas (primera fase)
- Auditoría de Farmi-testing: 6,884 facturas y 12,210 líneas; sin faltantes entre cabecera/detalle, sin diferencias superiores a L 0.02; 1,157 enlaces válidos, 144 pendientes. Cuatro números históricos también existen en el registro operativo de pruebas con fechas/importes diferentes. 364 líneas con costo cero. Clientes históricos anonimizados.
- Dashboard, Finanzas y Reportes incorporan evolución mensual en una tabla con columnas independientes para ventas/utilidad anteriores de empresa y actuales de cuenta, sin sumarlas mientras no se concilie el alcance y las colisiones. POS y Factura estándar consultan las facturas anteriores desde el mismo historial mediante selector de origen; tabla compartida, paginación doble, sin acciones fiscales sobre documentos históricos. Finanzas ventas incluye consulta anterior. Compras inteligentes incorpora selector de demanda histórica con simulación existente, sin crear pedidos. Se conserva el acceso de administrador activo exclusivamente en Farmi-testing y no se modifica el backend.
- Pruebas unitarias añadidas para comparación de fuentes, ajustes, fecha Honduras y respuesta duplicada/inválida. No se asignan identidades ni productos ambiguos ni se cambian correlativos. Queda pendiente integración en una sola consulta paginada, conciliación fiscal y CRM, exportaciones combinadas, demanda operativa y validación autenticada. CI/preview pendientes, producción intacta.

## 11 diciembre — limpieza de encabezado de reportes
- Se retiran del encabezado visible las líneas Alcance y Periodo. Se conservan el título, fecha de generación, moneda, filtros de fecha y cálculos; los metadatos de alcance/período de las descargas siguen intactos. CI/preview pendientes, producción intacta.

## 11 diciembre — unificar demanda y seguimiento de compras
- Reportes → Productos más solicitados: una sola tabla por producto/presentación, con veces solicitado, unidades, última fecha, pendientes, notas y estado. Solicitudes únicas editables directamente, grupos múltiples desplegables con estado individual y resumen mixto cuando corresponde. Sin borrar registros ni alterar el flujo de compras. Filtros de columna, paginación, métricas y exportación coherentes; exportación única con detalle textual por solicitud, e impresión de todos los grupos filtrados. Pruebas unitarias de agrupación y regresión de navegador agregadas; CI/preview pendientes, producción intacta.

## 11 diciembre — extensión de filtros de columna
- Filtros en detalle de cuentas por cobrar/pagar, movimientos y pagos, publicación de tienda y cantidades del Kardex FEFO. Los documentos contables/estados de cuenta siguen completos por diseño; sus totales no se redefinen con filtros visuales. Los historiales remotos aún requieren conexión completa y validada; no se filtran páginas parciales. CI/preview pendientes, producción intacta.

## 11 diciembre — filtros en encabezados de tablas (primera integración)
- Componente reutilizable FarmiTable/useColumnFilters: menú compacto, búsqueda de valores, selección múltiple, orden ascendente/descendente, filtros combinados y limpieza individual/global; usa datos completos antes de paginar y exportar. Integrado en Inventario, Vencimientos, contenedores, historial de costos, lotes/Kardex, traslados, clientes, proveedores, cotizaciones, pedidos pendientes y notificaciones. Se conservan acciones y editores. No se simulan filtros sobre páginas remotas: compras, movimientos e historial POS requieren integración adicional con consultas de servidor; otras tablas aún pendientes. Pruebas unitarias y de navegador agregadas, CI/preview pendientes. Producción intacta.

## 11 diciembre — alinear filas de cuentas registradas
- Ajuste visual exclusivo de Configuración → Usuarios y permisos: identidad a la izquierda, columnas comunes para Rol, Acceso activo, Editar permisos y contraseña; controles de igual altura alineados por su base, checkbox junto a su texto, separación vertical compacta. Diseño de dos columnas en pantallas estrechas, sin modificar permisos ni lógica Auth. Regresión geométrica con cuentas sintéticas de usuario/correo en 1440, 1280, 768, 390 y 320 px. CI/preview pendientes, producción intacta.

## 11 diciembre — productos desactivados en la tabla principal
- A petición del usuario se elimina el listado separado de inactivos. La tabla principal conserva las filas de productos con archiveReason='inactive', con fondo gris suave y borde lateral (incluye modo oscuro); el mismo botón alterna Desactivar/Reactivar. Búsqueda exclusiva de Inventario incluye inactivos; búsquedas comerciales mantienen exclusión original. Se conserva stock, costos, lotes e historial. Eliminar un producto inactivo ahora cambia realmente su motivo de archivo y lo retira de la tabla. Se deshabilita fraccionamiento de inactivos. Sin migraciones. Se añaden pruebas unitarias y se actualiza la regresión de navegador. CI/preview pendientes, producción intacta.

## 11 diciembre — desactivar y reactivar productos en Inventario
- Nueva acción independiente con icono Power, confirmación y guardado confirmado. Desactivación utiliza la exclusión existente archivedAt y distingue archiveReason='inactive' de eliminación histórica; sección Productos inactivos con buscador, paginación y Reactivar, separada de Productos eliminados. Conserva stock, lotes, costos y documentos; no crea movimientos ni realiza migraciones. Se amplía la columna de acciones para cuatro botones de 34px sin superposición. La reactivación limpia los dos campos de exclusión. Las reservas existentes y devoluciones históricas conservan los flujos previos. CI/preview pendientes, producción intacta. Prueba sintética de exclusión POS, reactivación y conservación de stock/historial, y geometría de cuatro botones.

## 11 diciembre — limpieza de Control de vencimientos
- Se elimina únicamente el párrafo explicativo bajo el encabezado Control de vencimientos, conservando el título, icono, filtros, indicadores, tablas y cálculos FEFO. CI/preview pendientes. Producción intacta.

## 11 diciembre — POS Devoluciones y Notificaciones
- Aviso de usuario sin captura específica de estos dos errores. Revisión estática: Devoluciones se renderizaba dentro del checkout sticky (contexto de apilamiento); se mueve al nivel de las demás ventanas POS, sin cambiar lógica de ajuste ni permisos. Se muestran ventas recientes al abrir, se limpia selección antigua al editar búsqueda, se conserva confirmación de guardado y se muestra aviso incluso después de limpiar selección. Cierre bloqueado durante guardado; Escape y botón devuelven foco. Scroll del cuerpo y tabla en móvil, campos adaptados.
- Notificaciones elimina botón invisible de pantalla completa, sustituido por cierre con pointerdown fuera del panel, sin bloquear la acción de otros controles. Panel anclado al botón y limitado al área visible, cierre y campana táctiles, sin modificar conteos/estado de lectura ni alertas. Se añade regresión sintética conjunta escritorio y 390/320 px/paisaje: abrir campana, abrir devolución con un clic, buscar y seleccionar factura, cancelar, cerrar, reabrir campana sin escrituras. CI/preview pendientes. No se reprodujo en dispositivo real ni se ejecutaron devoluciones reales. Producción intacta.

## 10 diciembre — corregir espacios vacíos en Editar producto móvil
- Captura iPhone del usuario: tipo de producto y SKU aparecen separados por un gran espacio, resto del formulario queda fuera del área visible. Causa identificada: estilos inline de flex-basis 300/600px diseñados para filas de escritorio se convierten en alturas en el diseño móvil con flex-direction:column. Se usan filas de grid intrínsecas en código/tipo/nombre y campos principales exclusivamente en pantallas móviles, se eliminan anchos fijos, se respetan los selectores de catálogo con botón +, se mantiene scroll del cuerpo y se permite scroll horizontal en tabla de precios. No se toca lógica, tamaño de escritorio ni datos.
- Se añade regresión de geometría con separación máxima 16px entre campos y botones, altura acotada de etiquetas, acceso al nombre y ubicación, sin desbordamiento ni escrituras. Tamaños 390×844, 320×568, 844×390 y 390×420. CI y preview pendientes; comprobar en iPhone real antes de declarar corregido. Producción intacta.

## 10 diciembre — ventanas adaptables a teléfonos
- Nueva hoja transversal src/mobile-dialog.css e instalación de visualViewport (sin deshabilitar zoom): dimensiones máximas ajustadas al área visible y zonas seguras, límites de altura/ancho también en paisaje, desplazamiento interior, formularios de una columna en pantallas estrechas, campos de 16 px para evitar zoom automático iOS, acciones y cierre táctiles, tablas con scroll local y conservación de la ventana superior al abrir otra. Se mantienen los estilos de escritorio y de impresión, controles y flujos existentes; no hay cambios de datos ni permisos.
- Se añade prueba sintética de edición de producto, alta rápida anidada de proveedor, historial POS y retorno de borrador, tamaños 390×844, 320×568, 844×390 y 390×420. CI y preview de esta modificación pendientes; altura reducida simula espacio disponible pero no certifica el teclado real de iOS/Android. Verificar además cobros, CxC/CxP, compras, RRHH, impresión y demás ventanas manualmente antes de declarar cobertura completa. Producción intacta; únicamente rama feat/orders-page-multidrafts.

## 10 diciembre — auditoría y corrección de regresiones de navegador (16:03 Honduras)
- Base de aplicación b62419943a58e61f078d4974c065e07e31a8a701; preview READY https://difarmas-py33rd0i6-melissaaltva-2389.vercel.app. Build 48654176476, seguridad DB 48654176625, integración selectiva 48654176442 y rendimiento 48654176557: success. Browser smoke 48654176664: 89 aprobadas y 10 fallidas; pruebas del nuevo catálogo y proveedor no figuran entre los fallos. Evidencia: https://github.com/melissaaltva-stack/difarmas-erp/actions/runs/48654176664.
- Se actualizan tres pruebas de historial POS para verificar ambos paginadores por nombre accesible y la prueba de movimientos para comprobar el resumen real «Mostrando …» en ambos controles. Se mantiene la comprobación de filas, solicitudes acotadas y exportación completa. Geometría documental admite los valores equivalentes de alineación inicial y conserva la medición de posición real; ubicación verifica ausencia de movimientos tanto si el delta omite el campo como si envía una lista vacía. Se corrige el cierre del diálogo de productos solicitados POS para cerrar antes de desmontar y devolver el foco al botón que lo abrió; se añade comprobación de foco al cancelar.
- Pendientes de diagnóstico: Inteligencia 360 no encuentra la sección de detalle; recuperación de pedido web registra una segunda escritura de workspace al incorporar customerCode, aunque conserva el mismo ID. No se relajan las aserciones de idempotencia. Repetir auditoría de navegador del nuevo commit y revisar cualquier fallo residual antes de declarar corregido. No se ha realizado validación manual ni medición real autenticada. Producción confirmada READY en main 0b74b46c5634a6d47c3b815d7bf5bb0d494e2342, dpl_4J1QDxCTPdYD2F5GjJSVDaiGFt1a; sin migraciones, promociones ni modificaciones de datos.

## 10 diciembre — paginación del catálogo de productos
- En Reportes e impresión > Catálogo de productos se agregan controles compartidos superior e inferior, 24 productos por página, sincronizados y reiniciados al cambiar búsqueda/configuración. En orden por laboratorio se conserva el orden de los grupos y se repite el encabezado si continúa en otra página. Descarga conserva todos los productos filtrados; impresión directa expande el catálogo durante beforeprint y restaura la página tras afterprint. Se amplía useListPagination con tamaño opcional, manteniendo 25 por defecto en otros listados. Catálogo de tienda y Farmi Móvil ya tenían paginación doble. Regresión de búsqueda, navegación, grupos, descarga completa e impresión añadida; CI y preview pendientes. Producción intacta.

## 10 diciembre — selector de proveedor idéntico a los catálogos
- Tras revisar el video del usuario, se reemplaza el selector especial de proveedor por el mismo select nativo, estructura, dimensiones y botón + de Categoría/Laboratorio/Presentación. La lista no ocupa espacio dentro del formulario y no desplaza Ubicación física. Se mantienen los proveedores activos ordenados y el nombre histórico asignado, así como el alta rápida. Se elimina la búsqueda personalizada por RTN/teléfono/código en este campo para respetar el diseño aprobado; el select admite la navegación/búsqueda por teclado nativa. Se conserva el cuerpo desplazable y pie fijo independiente. Regresión de geometría y selección actualizada. CI y preview pendientes; producción intacta.

## 10 diciembre — corregir ventana de producto y proveedor
- Se separa la cabecera/pestañas, el cuerpo desplazable y pie de acciones fijo fuera del scroll; se conserva tamaño del modal, evitando que Guardar/Cancelar/Eliminar tapen Ubicación física o Principios activos. Se sustituye datalist nativo de proveedores por selector de búsqueda con lista interna compacta, iconos, coincidencia por nombre/código/RTN/teléfono, selección explícita, teclado, exclusión de proveedores inactivos y conservación del proveedor histórico. Nuevo proveedor mantiene su diálogo y selección tras registro. No se guarda texto de búsqueda como proveedor ni se cambia esquema. Se agrega regresión escritorio/móvil, scroll y selector; CI y preview pendientes. Producción intacta.

## 10 diciembre — campo Código de cliente en documentos y POS
- Se agrega campo de solo lectura Código de cliente en Factura estándar, Pedidos, Cotizaciones y Ventas/POS, respetando los campos de cada diseño. Muestra código del cliente seleccionado/registrado, se limpia al cambiar búsqueda o consumidor final y conserva el código en borradores POS y Pedidos. En documentos anteriores sin identificador se consulta una coincidencia inequívoca; no se asigna código por nombre ambiguo. Se compacta fila de datos documentales para cinco campos. No se altera correlativo, registro de clientes, formato de impresión ni esquema de documentos guardados; código histórico no se captura como campo adicional en transacciones. Prueba unitaria añadida; CI y preview pendientes. Producción intacta.

## 10 diciembre — paginación superior e inferior
- Se duplican los controles de los listados ya paginados, con un único estado por listado, misma cantidad de registros, etiquetas accesibles diferenciadas, botones y contador sincronizados y estilo compacto común. Se incluyen Inventario (productos, ubicaciones, vencimientos, movimientos, costos, lotes, Kardex, traslados, conteos y prioridades), clientes, proveedores, compras, órdenes, pedidos, cotizaciones, facturas, finanzas, contabilidad, RRHH, CRM, auditoría, notificaciones, tienda, redes sociales y Farmi Móvil. Se preserva el flujo de consultas remotas y se deshabilita navegación de compras mientras carga. No se añaden páginas a tablas que no estaban paginadas. Pruebas existentes adaptadas a dos controles y regresión de sincronización superior/inferior, límites y búsqueda añadida. CI y preview pendientes. Producción intacta.

## 10 diciembre — filtros predeterminados compactos
- Se crea FarmiFilterBar y FarmiFilterField, con iconos, etiqueta y control alineados, banda de fondo suave y altura común. En Inventario se agrupan Vista, Contenedor, Sin ubicación, Asignar ubicación y Cargar desde Excel encima del buscador, con conteo filtrado debajo. Se adopta la misma estructura en Clientes, Proveedores, Lista de compras, Compras recibidas, Órdenes de compra, Historial de facturas, Auditoría y CRM. Se conservan filtros y acciones originales; otros módulos aún requieren adopción específica. Se adapta prueba de geometría anterior y se añade regresión de orden, tamaños y filtros de inventario. CI y preview pendientes; producción intacta.

## 10 diciembre — ajuste entre Ubicación y Vencimiento
- Se compacta Ubicación (132 → 112 px) y Vencimiento (112 → 104 px), alineando ambos encabezados y contenidos a la izquierda; se recuperan 28 px para Producto. Acciones conserva 132 px, botones 34 × 34 y separación. Prueba geométrica reforzada: columnas contiguas y alineación. Se corrige además referencia a helper inexistente synced() en la prueba de ubicación, sin modificar lógica comercial. Validación anterior ad9057c: preview READY, build, seguridad, integración y rendimiento aprobados; Browser smoke con cinco fallos (dos geometría documental, Inteligencia 360, foco POS y helper synced). Los cuatro primeros quedan pendientes, el último requiere repetición. Producción intacta. CI/preview de esta revisión pendientes.

## 10 diciembre — tabla predeterminada de Farmi
- Se crea FarmiTable (tabla HTML semántica con clases centrales) y farmi-list.css con tokens de cabecera, tipografía, espaciado compacto, filas alternas, hover, iconos y paginación; compatible con tema claro/oscuro. Se aplica a 70 tablas operativas en 25 componentes (inventario, clientes, proveedores, compras, pedidos, cotizaciones, facturación, POS, finanzas, contabilidad, RRHH, gestión, auditoría, tienda y otros). Los formularios de documentos, recibos, catálogo imprimible y plantillas de impresión conservan su propio diseño. Se conservan columnas, filtros, selección, orden, permisos y acciones existentes. Los nuevos listados deben usar FarmiTable y los componentes compartidos ListPagination/ListExportActions cuando correspondan. Regresión visual multi-módulo añadida; CI y preview pendientes. Producción intacta.

## 10 diciembre — compactar columnas de inventario
- Ancho mínimo de tabla de 1188 a 1020 px. Selección 32, precios 88 cada uno, stock 72, ubicación 132, vencimiento 112, acciones 132; producto conserva ancho flexible. Se reduce padding a 7×6 px, sin reducir botones 34×34 ni tipografía general. Desplazamiento horizontal local en pantallas estrechas. Se refuerza regresión de geometría para exigir tabla sin recorte en viewport 1440. CI y preview pendientes. Producción intacta.

## 10 diciembre — columna Ubicación en inventario
- Nueva columna independiente entre Stock y Vencimiento, con contenedor, nivel, compartimento y múltiples ubicaciones, o Sin asignar. Se elimina el duplicado debajo del producto. Se conserva filtro, exportación y datos. Ancho de tabla y desplazamiento horizontal ajustados, sin alterar los anchos de Vencimiento y Acciones; regresión geométrica actualizada a selectores semánticos y nueva prueba de ubicaciones. CI y preview pendientes; producción intacta.

## 10 diciembre — Ubicaciones exclusivamente para contenedores
- Se elimina de Ubicaciones el listado de productos, los indicadores de productos y las herramientas de asignación/filtro de productos. Queda el listado paginado de contenedores (registrados y utilizados), búsqueda y registro en ventana. Se conserva asignación masiva mediante botón en listado de productos del inventario y selección existente, con ventana compacta; filtros y exportación de productos permanecen en Inventario. No se eliminan ubicaciones ni se alteran existencias. CI y preview pendientes.

## 10 diciembre — rediseño de Ubicaciones físicas
- Diseño aprobado aplicado: encabezado compacto y registro de contenedores en ventana, cuatro indicadores calculados a partir de productos activos y contenedores registrados/en uso, herramientas separadas de asignación y filtros, buscador por producto/código/laboratorio/ubicación, tabla y exportación PDF/Excel del resultado filtrado. Se conserva asignación masiva confirmada y permisos. Se evita duplicar acciones e importar datos sin un flujo validado; no se añade botón de importación ilustrativo. No se modifica stock ni producción. Pruebas y preview pendientes.

## 10 diciembre — diseño uniforme en ficha de producto
- Se aplica la propuesta visual aprobada exclusivamente a Ubicación física y Principios activos: encabezado suave, icono a la izquierda, título y descripción apilados, botones verdes de igual tamaño, mismos campos, bordes y estados vacíos. Reutiliza clases existentes y tokens de tema, con adaptación móvil. No cambia tamaño del modal, asistente farmacológico ni lógica de guardado. CI y preview pendientes.

## POS — Imprimir pedido junto a Guardar pedido
- Se agrega botón contiguo en la zona de cobro, con el diálogo de formatos compartido de Pedidos (formato habitual o ticket). Imprime el carrito actual como Borrador, con descuentos, cliente, RTN y total mostrado en POS; no guarda, no consume correlativo, no vacía carrito ni reserva existencias. Se conserva Guardar pedido y Cobrar. Se añade regresión de alineación, impresión, cancelación y ausencia de escrituras. CI y preview pendientes; producción intacta.

## Ubicaciones físicas — asignación múltiple y validación
- Se añade selección por página y asignación masiva aditiva de contenedor/nivel/compartimento (hasta 500 productos seleccionados y 20 ubicaciones por producto), con validación integral y confirmación de snapshot antes de publicar cambios. Solo administrador desde la interfaz, no se modifica stock, lotes ni movimientos. Registro de contenedores mediante guardado confirmado de configuración. Se agregan pruebas unitarias y de navegador con backend simulado; pendientes CI y revisión de preview. Producción intacta.

## Ubicaciones físicas de productos — primera integración
- Campos opcionales por producto (contenedor, nivel, compartimento, múltiples asignaciones), normalización y deduplicación, sugerencias de contenedores, registro administrativo desde Inventario > Ubicaciones, filtro y exportación de productos por ubicación, consulta en ficha, POS, facturación, pedidos y cotizaciones. Se reutilizan guardado de producto y configuración existentes; no se asigna cantidad por ubicación ni se crea movimiento. No se aplica migración ni se modifica producción. Pendiente comprobar persistencia real, CI, preview y asignación masiva atómica (no incluida en esta revisión). Pruebas unitarias añadidas.

## 9 diciembre — validación de Compras recibidas
- Preview del commit 1a7999021f6b768d5118bdf6d896efdbc5a8dba1 READY: https://difarmas-c3ipcnx62-melissaaltva-2389.vercel.app. Build, integración selectiva, seguridad DB y comparación de rendimiento aprobados. Browser smoke https://github.com/melissaaltva-stack/difarmas-erp/actions/runs/48422329694 falló en cinco pruebas: dos de geometría de documentos (flow-start vs flex-start), Inteligencia 360, foco al cerrar modal POS y selector de pago en Compras recibidas. La prueba nueva pasó las comprobaciones de paginación, búsqueda y disponibilidad de exportación antes del fallo del selector. Se añaden nombres accesibles explícitos a proveedor, pago y fechas; repetir CI antes de declarar corregido. No se modifican las otras cuatro pruebas ni lógica comercial. Producción intacta.

## 9 diciembre — diseño de Compras recibidas en Finanzas
- Se sustituye el listado simple por indicadores compactos de compras filtradas (cantidad, total, efectivo y crédito), buscador por proveedor/factura/nota sin distinguir acentos, filtros de proveedor, pago y fechas de recepción de Honduras, tabla con factura y total alineado a la derecha, paginación de 25 y exportaciones del conjunto filtrado mediante los componentes compartidos. Se ordena por recepción reciente; no se crean movimientos, se modifican compras ni se cambian permisos. Se añade regresión de filtros, paginación, exportaciones disponibles, móvil y ausencia de escrituras. CI y preview pendientes; producción intacta.

## 9 diciembre 2026 — comprobación de continuidad (16:35 Honduras)
- Revisión de aplicación comprobada: bca99979eecff0b50485b0b3ca4e7a3cb8b5c38e; Vercel READY del mismo SHA: https://difarmas-6roh218fm-melissaaltva-2389.vercel.app (dpl_BsudsANjKBnVVbLQeJ5mMgHWcsf7, preview). La variable pública VITE_SUPABASE_URL específica de esta rama tiene como destino Farmi-testing (euqvcpoicbyzdhemzlwu), no producción. No se cambiaron variables ni se realizaron escrituras de prueba.
- Compilación y 501 pruebas unitarias de 48 archivos aprobadas; auditoría npm reporta 0 vulnerabilidades. Estado de las cinco ejecuciones del SHA consultado:
- Build DIFARMÁS ERP: success — https://github.com/melissaaltva-stack/difarmas-erp/actions/runs/48421608918
- Farmi performance comparison: in_progress — https://github.com/melissaaltva-stack/difarmas-erp/actions/runs/48421608945
- Browser smoke: in_progress — https://github.com/melissaaltva-stack/difarmas-erp/actions/runs/48421608943
- Selective browser integration: success — https://github.com/melissaaltva-stack/difarmas-erp/actions/runs/48421609006
- Database security: success — https://github.com/melissaaltva-stack/difarmas-erp/actions/runs/48421609455
- Main confirmado 0b74b46c5634a6d47c3b815d7bf5bb0d494e2342; Vercel producción READY dpl_4J1QDxCTPdYD2F5GjJSVDaiGFt1a, sin cambios. No se fusionó, promovió ni aplicó migración alguna.
- Próximo: consultar conclusión de Browser smoke y comparación de rendimiento del SHA anterior; revisar logs si fallan y corregir solamente problemas comprobados. Medir carga, cobro, guardado y recepción con datos aislados cuando exista sesión autenticada autorizada de Farmi-testing; inspección visual manual aún pendiente. No se declaran verificadas las pruebas que siguen en ejecución ni los flujos reales. Esta intervención es exclusivamente documental y de verificación, no modifica código comercial.

## 9 diciembre — accesos rápidos del resumen financiero
- Reembolsos a clientes y Reporte financiero histórico sustituidos por botones compactos debajo de indicadores, usando el diseño compartido de Nueva compra. Reembolsos abre diálogo nativo conservando validaciones, referencia, confirmación y guardado; se impide cerrar durante guardado. Reporte histórico mantiene la navegación original a Reportes y su restricción de acceso. Sin cambios en datos ni permisos. Prueba de apertura/cierre añadida; CI y preview pendientes.

## 9 diciembre — limpieza de Recursos Humanos
- Se retiran el título duplicado Recursos Humanos dentro del módulo y el distintivo Información interna. Se mantienen el encabezado principal, la etiqueta Gestión del personal y todas las funciones. Se añade verificación de ausencia de los elementos retirados; CI y preview pendientes. Producción intacta.

## 9 diciembre — carga de productos solicitados en orden de compra
- Se añade selección individual/múltiple de solicitudes pendientes desde Nueva compra > Productos solicitados. El botón Agregar a la orden cambia el tipo de documento a Orden de compra, conserva el carrito existente y carga nombre, presentación, cantidad y observaciones como líneas sin vínculo de catálogo y costo por cotizar. Se evita repetir el mismo registro dentro del documento; no se cambia el estado de la solicitud, inventario ni saldos. Se conserva Buscar. Se agregan pruebas unitarias y de navegador. CI y preview pendientes; producción intacta.

## 9 diciembre — corrección de compilación Gestión y análisis
- Vercel y CI detectaron TS2322 en App.tsx: el tipo de la sección financiera incluía `gestion`, valor no aceptado por Finance. Se restituye la exclusión explícita en la propiedad `section`; Gestión y análisis conserva su ruta independiente y no monta el resumen financiero. No se modifican funciones ni cálculos. Validación del nuevo preview pendiente.

## 9 diciembre — Gestión y análisis separada por herramientas
- Se elimina la duplicación del resumen financiero dentro de Gestión y análisis (permanece en su sección propia). Se organizan las seis herramientas existentes en pestañas internas, con Reportes gerenciales como inicio y montaje exclusivo del contenido activo. Se pagina Rentabilidad y CRM (25 registros), se añade búsqueda CRM y se evita recorrer todas las ventas por cada cliente. Se mantienen los cálculos, las funciones de clientes y el alcance de datos; al cambiar de pestaña se reinician filtros y simulaciones locales no guardados. Se añade prueba de navegación y diseño móvil. CI y preview pendientes; producción intacta.

## 9 diciembre — Cuentas por pagar con diseño de Cuentas por cobrar
- Finanzas > Cuentas por pagar abre el módulo completo existente, con los mismos contenedores, indicadores, buscador, exportación PDF/Excel, ficha por proveedor, facturas, pagos, estado de cuenta imprimible y modal Nuevo pago. Se conserva el guardado financiero, se bloquean pagos duplicados durante el guardado y se valida el saldo; no se modifican registros reales. Se comparte CSS con Cuentas por cobrar y se agrega prueba de navegación, filtros, modal y cancelación sin movimientos. CI y preview pendientes; producción intacta.

## 9 diciembre — Cuentas por cobrar unificadas
- El acceso Finanzas > Cuentas por cobrar utiliza el módulo completo existente, también accesible desde notificaciones. Se conservan permisos y guardado financiero; se restituyen buscador, facturas, abonos, notas, recibos, estados de cuenta e historial, con exportación PDF/Excel de todas las cuentas. Se unifica el diseño con tarjetas compartidas y controles de altura estándar, sin modificación de datos ni de cuentas por pagar. Se añade prueba de navegación y apertura de abono sin registrar movimientos. CI y preview pendientes; producción intacta.

## 9 diciembre — limpieza de Notificaciones
- Se elimina exclusivamente el párrafo explicativo al pie del centro de notificaciones. Se conservan las alertas, filtros, permisos, paginación y estado de lectura local. Se añade verificación de ausencia del texto. Pendiente comprobar CI y preview; producción intacta.

## 9 diciembre — productos no registrados para cotizar desde Nueva compra
- En Tipo de documento = Orden de compra, Agregar producto no registrado abre el formulario de cotización (nombre, concentración, presentación, laboratorio, unidad, cantidad, costo opcional y observaciones). Precarga la búsqueda y permite editar o quitar líneas sin crear productos ni existencias. Si hay líneas manuales, el documento se guarda como solicitud pendiente, combinada con el carrito normal; proveedor opcional y, si seleccionado, oferta inicial sin precios ni disponibilidad confirmados. Total queda pendiente, nunca se presenta costo desconocido como cero. Historial permite consultar, imprimir, registrar ofertas y convertir a orden; recepción exige vincular productos activos. Cambiar a compra directa exige confirmar descarte de líneas manuales; compra directa sigue igual. Se añaden pruebas unitarias y de navegador. Preview anterior c78bf4b READY, build/seguridad/integración/rendimiento aprobados, browser smoke cancelado. Nueva revisión pendiente de CI y preview. Producción intacta.

## 9 diciembre — tipo de documento integrado en Nueva compra
- Compra directa por defecto y Orden de compra en el mismo formulario, sin reintroducir la página del menú. Proveedor activo, fecha prevista, carrito y precios; número OC automático al guardar, sin factura, lotes obligatorios, deuda ni movimiento de inventario antes de recibir. Se crea una orden interna con los precios indicados usando la estructura de procurement existente, cantidades en unidades base, ISV explícito y total con impuesto; líneas repetidas requieren costo base e ISV iguales. Historial accesible desde Nueva compra y Lista de compras, reutilizando el editor de registros y la recepción existente; se imprime desde el historial, se permite recepción parcial/total y cancelación conforme a las validaciones anteriores. No se modifica la compra directa ni el backend. Se corrige el orden visual del editor histórico. Se agregan pruebas unitarias y de navegador del flujo integrado; pendiente CI y preview. Producción intacta.

## 9 diciembre — retiro de Órdenes de compra de la interfaz
- Por solicitud del usuario se retira la página y el acceso del menú Compras, incluida la acción Cotizar carrito que llevaba a ese módulo. Se mantienen Nueva compra, Lista de compras, Registros de proveedores, impresión desde Nueva compra y las funciones de recepción habituales. No se eliminan registros, servicios, tipos, historial de órdenes, ni se alteran inventario, permisos o base de datos. El componente se conserva en el repositorio para posible reactivación. Se excluyen explícitamente tres pruebas de navegador de la interfaz retirada (flujo y visual claro/oscuro), manteniendo pruebas de servicios y añadiendo comprobación del menú y Nueva compra. Pendiente CI y preview. Producción intacta.

## 9 diciembre — Órdenes de compra con la estructura real de Nueva compra
- Se reutilizan las clases y selectores existentes de Nueva compra para datos y buscador dentro de una tarjeta, detalle con botón de agregar, estado vacío y pie de conteo, y resumen vertical inferior. Accesos de historial/ofertas permanecen arriba; observaciones al final. Los campos conservan datos reales de solicitud/orden; proveedor solo se confirma mediante oferta, el resumen distingue estimación de oferta confirmada y no simula impuestos ni facturas. Se preservan validaciones, conversión, impresión y recepción, sin cambios de servicios o base de datos. Se adapta la regresión visual. Pendiente CI y preview. Producción intacta.

## 9 diciembre — accesos superiores de Órdenes de compra
- Se trasladan Historial de órdenes y Ofertas de proveedores encima del formulario principal. Se reutilizan exactamente las clases de acceso rápido de Nueva compra (`page-intro standard-invoice-shortcuts`, `orders-pending-shortcut`, icono y texto compartidos), alineación izquierda y ajuste móvil. Se elimina la fila inferior; no se modifican diálogos, borradores ni lógica comercial. Se actualiza la regresión de posición y estilos. Pendiente comprobar CI y preview; producción intacta.

## 9 diciembre — simplificación de Órdenes de compra
- Formulario principal sin panel de ofertas permanente. Accesos inferiores Historial de órdenes y Ofertas de proveedores con los botones de Nueva compra. Ambos abren diálogos; consultar o cerrar no descarta el borrador, seleccionar otro registro o iniciar nueva solicitud conserva confirmación de descarte. Se reutilizan filtros, paginación, comparación y recepción existentes. Al convertir oferta correctamente se cierra el diálogo. Se amplían pruebas de conservación del borrador y flujo de compras. Pendiente CI y preview; producción intacta.

## 9 diciembre — diseño integrado de Órdenes de compra
- Se sustituye la presentación propia de estados por los indicadores compactos compartidos (tarjetas de 64px mínimo, iconos semánticos, cifras y etiquetas estándar), conservando el filtro interactivo. Se usa el patrón de filtros, tarjetas y títulos de Farmi; acciones del editor y ofertas a la izquierda, separación y alturas de controles con variables comunes, tablas contenidas y ofertas con la misma superficie de tarjetas. Se conserva el editor en la página principal, historial, cotización, ofertas, impresión, WhatsApp y recepción. Pruebas visuales ampliadas para indicadores, filtro y alineación en temas claro/oscuro; pendiente ejecución y revisión del preview. Producción intacta.

## 9 diciembre — iconos uniformes de notificaciones
- Se corrige la compresión de los SVG en el desplegable causada por filas flexibles con descripciones de distintas longitudes. Cada alerta tiene una columna de 18px, SVG fijo de 14px y texto que puede envolver sin reducir el icono; el punto de lectura ocupa una columna estable. En el centro de notificaciones se preservan botones de 34px e iconos de acción de 16px. Se conservan colores, prioridades, acciones, conteos y estado de lectura. Se añade regresión de geometría con descripciones largas, escritorio/móvil y alertas leídas. Pendiente comprobar CI y preview. Producción intacta.

## 9 diciembre — un solo desplazamiento vertical en Inventario
- Se elimina la altura fija y el scroll vertical interno de la tabla de productos. La página es el único desplazamiento vertical del contenido; se conserva el horizontal cuando la tabla supera el ancho disponible y la paginación de 25 productos. Al cambiar página se lleva el documento al inicio de la tabla; la altura se adapta a las filas, incluso en la última página. Se reemplaza la regresión del viewport fijo por comprobaciones de ausencia de desbordamiento vertical interno, navegación y scroll horizontal móvil. Sin cambios de inventario, datos ni permisos. Pendiente CI y preview; producción intacta.

## 9 diciembre — alineación de cliente y forma de pago
- Se unifica la fila de cliente en Facturación estándar, Pedidos y Cotizaciones. Buscador, icono de registro y selector de pago de 34px, sin márgenes verticales heredados, alineación de etiquetas y controles. En móvil se conserva cliente e icono juntos y pago debajo a ancho completo. El buscador de otros módulos no recibe los estilos específicos ni la etiqueta opcional. Se añade verificación de geometría en escritorio y móvil oscuro. Sin cambios de lógica, datos ni impresión; pendiente CI y preview. Producción intacta.

## 9 diciembre — limpieza de texto en Dashboard
- Se elimina exclusivamente el texto «Inventario compartido · No son totales consolidados de la empresa.» del encabezado. Se conserva «Resumen de esta cuenta», sus métricas y alcance real; sin cambios de datos, permisos ni cálculos. Regresión de ausencia del texto añadida. Pendiente comprobar CI y preview. Producción intacta.

## 9 diciembre — alineación izquierda en documentos de venta
- Facturación estándar, Pedidos y Cotizaciones: accesos superiores y botones de acción del documento alineados a la izquierda mediante sales-document.css compartido. Se conserva el orden, tamaños, ajuste móvil, totales a la derecha, impresión y lógica comercial. Se añade verificación de posición del primer botón en ambos grupos para escritorio y móvil oscuro. Pendiente comprobar CI y preview. Producción intacta.

## 9 diciembre — reanudación de banda al cerrar configuración
- Causa identificada: la regla CSS :focus-within sobre toda la banda mantenía la animación pausada porque el diálogo nativo devuelve el foco al botón de configuración al cerrarse. Además, el hover del contenedor completo incluía los controles. Se limita la pausa por foco a los productos con foco visible y el hover a la zona móvil de productos. La pausa mientras la configuración está abierta, navegación por teclado, avance manual y preferencia de movimiento reducido se conservan. No se fuerza la pérdida de foco ni se cambian datos.
- Se amplía la regresión existente: guardar, cancelar, cerrar con X y Escape, con foco devuelto al botón y comprobación del avance real de la animación sin clic externo; también hover habilitado/deshabilitado. Pendiente comprobar CI de esta revisión.
- Preview anterior 28747f5 confirmado READY; build, seguridad DB e integración selectiva aprobados. Browser smoke y rendimiento estaban en ejecución al consultar. No se altera producción.

## 9 diciembre — configuración de banda de vencimientos
- Se sustituye el botón Pausar por un icono de configuración común a los cuatro documentos. Preferencias locales por usuario/navegador: mostrar productos, rango 30/60/90/120 días (límite vigente de vencimientos verificables), velocidad 35/65/100 px/s, orden por fecha/existencia/nombre y pausa al pasar el cursor. Se conserva pausa por foco y movimiento reducido, avance manual, búsqueda y recordatorio completo. Cuando está desactivada o vacía queda el acceso de configuración para reactivarla. Guardar/Cancelar/Restablecer; sin cambios de ERP, inventario ni Supabase.
- Pruebas de navegador actualizadas para guardar, filtrar, navegación, recarga y reactivación, con cero escrituras comerciales. Pendiente comprobar CI y preview.
- CI anterior de 90f1c423: build, seguridad DB, integración y rendimiento aprobados; Browser smoke 48332410235: 81 aprobadas, 15 omitidas, 1 fallo pendiente de Inteligencia 360 (panel Rentabilidad no encontrado). No considerarlo resuelto ni mezclarlo con esta intervención. Producción intacta.

## 9 diciembre — revalidación de Dashboard, CRM e Inteligencia 360
- HEAD consultado: 15775c57e0dc5174c68f78c9365faaa4214b1078. Vercel Preview READY del mismo SHA: https://difarmas-jemwmn4ld-melissaaltva-2389.vercel.app (dpl_oaUgURz2weTRsACV9ThGL5Rrfk77). Main y despliegue de producción confirmados sin cambios: 0b74b46c5634a6d47c3b815d7bf5bb0d494e2342, dpl_4J1QDxCTPdYD2F5GjJSVDaiGFt1a, READY. No se modificó Supabase ni se promovió un despliegue.
- En ese SHA se verificaron build y 496 pruebas unitarias (48 archivos) [48331528038](https://github.com/melissaaltva-stack/difarmas-erp/actions/runs/48331528038), integración selectiva [48331528090](https://github.com/melissaaltva-stack/difarmas-erp/actions/runs/48331528090), seguridad DB [48331527921](https://github.com/melissaaltva-stack/difarmas-erp/actions/runs/48331527921) y rendimiento [48331527836](https://github.com/melissaaltva-stack/difarmas-erp/actions/runs/48331527836), todos exitosos. Browser smoke [48331527846](https://github.com/melissaaltva-stack/difarmas-erp/actions/runs/48331527846) aún en progreso al consultar.
- La ejecución previa [48330822170](https://github.com/melissaaltva-stack/difarmas-erp/actions/runs/48330822170) tuvo 79 aprobadas, 15 omitidas, 3 fallidas: región Rentabilidad, mínimo de tarjeta Dashboard 76px vs 64px, selector Segmento. Se corrige el mínimo CSS usando el token compartido (altura natural si el contenido requiere más), se asocia el título visible al panel de Inteligencia 360, se etiqueta explícitamente el combobox CRM y se refuerzan las pruebas de encabezado, panel visible, asociación de título y filtro accesible. No se cambian permisos, cálculos, filtrado ni escrituras. Repetir CI del nuevo commit; no marcar resueltas hasta observar resultados.
- Medianas de cinco muestras por variante con backend simulado (base / lectura optimizada / incremental): cobro POS 130/96/124 ms; compra historial vacío 113/103/116 ms; compra historial grande 1999/1924/153 ms. JSON de compra grande 1,895,263/1,895,263/1,389 bytes. La reducción del tiempo de compra grande base a incremental es 92.3%; no es medición real ni prueba de mejora uniforme en cobros.
- Pendiente: verificar CI y preview del nuevo commit, confirmar destino Farmi-testing antes de ensayos, medir sesión autenticada con datos aislados y revisar visualmente. No se dispone aquí de una sesión interactiva de prueba autorizada, por lo que las mediciones reales y la inspección manual siguen abiertas. Mantener producción intacta.

## Dashboard — retirar acceso a historial importado
- Eliminado únicamente el contenedor Historial importado y su botón de acceso desde Dashboard. No se eliminan registros, importaciones ni los reportes históricos; se conserva el acceso a través de Reportes e impresión y el acceso financiero existente. Se amplía la regresión del Dashboard para comprobar que la tarjeta ya no se muestra. Pendiente CI y preview. Producción intacta.

## Dashboard — organización de contenedores
- Se retira el encabezado visible Metas y punto de equilibrio y su texto redundante. Se conserva la región accesible, las cuatro tarjetas, sus fórmulas y las hipótesis de cálculo (26 días y margen del mes) en sus descripciones. Se elimina el contenedor exterior de esa fila para alinear sus cuatro columnas con los indicadores principales. Espacio uniforme entre secciones, títulos/descripciones de ventas y alertas alineados a la izquierda; importes a la derecha. Se añadió regresión de geometría y móvil. Pendiente comprobar CI y preview; producción intacta.

## CRM comercial — retirar filtros duplicados
- Se eliminaron las cinco tarjetas/botones de segmentación sobre el buscador. El desplegable Segmento conserva las seis opciones existentes y la lógica de filtrado; siguen disponibles búsqueda, vendedor, Limpiar, exportaciones, paginación y seguimiento. Se ajustó la prueba visual de tarjetas y se añadió regresión de filtro/restablecimiento. Pendiente comprobar CI y preview. Producción intacta.

## Clientes — unificación de registros y CRM comercial
- Se mantiene una sola entrada de registros en el menú Clientes y se añade navegación interna Registros de clientes / CRM comercial, con título superior Clientes. Se conservan las pantallas especializadas, datos compartidos, filtros, exportaciones y permisos existentes (CRM solo administrador activo, sin demo). Se añade acceso directo a Seguimiento comercial desde la ficha de cliente activo, por ID, sin duplicar registros. Cuentas por cobrar queda en su ubicación actual. Se actualiza la navegación de auditoría visual y añade regresión de acceso por ficha. Pendiente comprobar CI y preview; producción intacta.

## Iconos semánticos en tarjetas de indicadores
- Se sustituyó el icono estadístico repetido en metas del Dashboard por Target, CalendarDays, Scale y Calculator. Se añadió SummaryIndicatorIcon con selección por etiqueta, aplicado en indicadores de Finanzas, Contabilidad, CRM, Notificaciones, Gestión y análisis, Comisiones, consolidado e históricos. Inventario usa iconos específicos de existencia, vencimiento y margen. Se conserva el estilo compacto, iconos propios ya existentes y datos. Se mantiene una opción genérica solo cuando no hay clasificación específica. Regresión de cuatro formas distintas en metas; pendiente CI y preview. Producción intacta.

## Diseño compartido — tarjetas de indicadores compactas
- Referencia visual: tarjetas de Clientes (64 px mínimo, icono 18 px a la izquierda, cifra 14 px destacada y detalle 11 px). Se añade contrato CSS común para grupos de métricas, alertas, RRHH, contabilidad, cierre de caja y CRM, sin transformar formularios, documentos de impresión ni gráficas. Iconos existentes conservados; métricas sin icono tienen uno estadístico decorativo. Se preservan estados de riesgo y selección, colores del tema y contenido; en móvil se permite una columna para evitar recortes. Regresión de navegador con diez módulos, pendiente comprobar CI y preview. Producción intacta.

## Farmi Móvil — cliente y RTN
- Se reemplazaron los dos controles de búsqueda/selección por CustomerSearchInput (mismo buscador de Facturación y Pedidos) con sugerencias por nombre, código o RTN, sin alta de clientes desde móvil. El campo RTN es de solo lectura y refleja el registro seleccionado. Si se edita el nombre se limpia la selección y el RTN para impedir transferir un pedido a un cliente incorrecto. Se conserva la lista de precios asignada, el borrador y las guardas. Se actualizan regresiones de geometría, búsqueda por RTN, invalidación y transferencia. Pendiente comprobar CI y preview; producción intacta.

## Farmi Móvil — detalle de pedido y motivo de bloqueo
- Captura: no hay cliente seleccionado y el botón está deshabilitado. Se mantuvieron los requisitos de cliente activo, productos válidos y workspace sincronizado; ahora se muestra el motivo exacto junto al botón y se permite reintentar una carga fallida. Se conserva la selección del cliente entre resultados del buscador. Detalle con nombres/presentaciones alineados a la izquierda, importes y acciones organizados en columnas y totales compactos; adaptación móvil. Regresión de navegador con cliente simulado, bloqueo sin cliente, habilitación y transferencia de borrador, sin escritura comercial. Pendiente comprobar CI y preview; producción intacta.

## Farmi Móvil — cabecera y filtros compactos
- Se ordenaron el encabezado y el botón Pedidos en una línea, el buscador de cliente, selección y precios en tres columnas para escritorio y apilados para móvil, y los filtros de catálogo con icono integrado, etiquetas a la izquierda y altura compartida. Se conservan los estados, filtrado, precios, paginación y transferencia de pedidos. Se añadió regresión de geometría escritorio/móvil y navegación de pestañas sin escrituras. Pendiente comprobar CI y preview; producción intacta.

## Usuarios — diagnóstico de alta de vendedores
- Farmi-testing: consultas de solo lectura confirman RPC de bloqueo disponibles a service_role, cero bloqueos vigentes y una cuenta Ventas con identificador sintético existente. Logs recientes muestran GET administrativos, no POST de creación. No hay evidencia suficiente del error específico del usuario. No se creó ni modificó ninguna cuenta real.
- Se mejoró el alta: validación junto al botón, detección local de usuario ya registrado, respuesta de Auth como confirmación independiente del refresco de lista y copia local; se muestran errores de duplicado, contraseña débil, identificador rechazado y límites por código seguro, sin exponer claves ni errores internos. Se conserva el mínimo de 12 caracteres, bloqueo administrativo, permisos y dominio de login existente. Pruebas unitarias y de navegador con backend simulado; pendientes CI/preview y reproducción real.

## Dashboard — edición de metas sin actualización por tecla
- Meta mensual y gastos fijos se mantienen en campos de borrador locales, sin modificar indicadores, estado ERP ni persistencia mientras se escribe. Guardar cambios aplica ambos importes en un único evento React, con la guarda de sincronización/roles existente; Cancelar restablece los valores actuales. Se rechazan importes vacíos, negativos o no finitos. Se añadió prueba de escritura lenta, cancelación, único commit de ambos valores y persistencia tras recarga. Pendiente comprobar CI y preview; producción intacta.

## Ajuste solicitado — Gestión empresarial sin submenú
- Restaurado exactamente CompanySummary.tsx del commit 61f8860, con las siete tarjetas en la cuadrícula original, sin botones de navegación internos. Se conserva la ubicación en Inteligencia 360 y los permisos introducidos en a5e2ebb/30eff40. Se quita únicamente el CSS de los paneles ocultos, manteniendo el estilo original. Se actualiza la regresión de navegador para comprobar las siete tarjetas visibles y ausencia del submenú. Pendiente validar CI y preview; producción intacta.

# Farmi — registro de continuidad
Actualizado: 2026-12-08 (America/Tegucigalpa).
Este archivo es el punto de partida para continuar Farmi desde cualquier chat. Consultar el HEAD de la rama y la evidencia actual antes de modificar código: el registro puede quedar desactualizado. Actualizar este mismo archivo al finalizar cada bloque de trabajo.

## Gestión empresarial en Inteligencia 360
- CI 48178150500 detectó TS2367 por repetir la comprobación Administrador dentro de una rama JSX ya acotada a otros roles. Se calculó el permiso de caja una sola vez antes de la bifurcación, manteniendo exactamente la condición anterior. Pendiente revalidar compilación y navegador.
- Traslado de CompanySummary (consolidado, conciliación de cajas, operaciones, cobros por transferencia, pagos, reembolsos, cobros en efectivo) desde Dashboard a Inteligencia 360; el Dashboard conserva sus métricas y configuración de metas. No se toca Gestión y análisis de Finanzas, que es otra funcionalidad.
- Los administradores ven el nuevo botón Gestión empresarial; los supervisores/finanzas que ya tenían permiso empresarial acceden a Inteligencia 360 únicamente para gestión empresarial, sin ampliar su acceso a los demás análisis. Se conserva la autorización de cobros en efectivo y los RPC. Los paneles permanecen montados tras abrir la sección para conservar formularios y operaciones pendientes al cambiar botones.
- Se añadió regresión de navegación/visibilidad de las siete operaciones, se actualizó la auditoría de Dashboard y se añadió role=region explícito a los análisis para resolver el fallo de localización de Rentabilidad del navegador 48173772921. Pendiente comprobar todas las pruebas, sin declarar corrección verificada aún. Producción sin cambios.

## Inteligencia 360 — navegación compacta
- Se separó el contenido en botones Resumen, Rentabilidad, Rotación, Vencimientos, Márgenes, Clientes inactivos, Comisiones y Rotación histórica (solo entorno de pruebas autorizado). Solo la sección activa es visible. Resumen conserva indicadores, gráfica y recomendaciones que navegan a su análisis. Comisiones conserva parámetros al cambiar de sección; la simulación histórica no consulta datos hasta abrirla. Se mantienen cálculos, alcance, permisos y exportaciones existentes. CSS compacto adaptable al estilo Farmi.
- Se actualizó la prueba de comisiones para navegar por su botón y se añadió una prueba de navegación, exclusividad de vistas, conservación de parámetros y geometría móvil. Pendiente comprobar CI y preview. Sin modificaciones comerciales ni de producción.

## Primera carga de Pedidos y Redes sociales
- Se detectó que ambos módulos iniciaban una consulta independiente de farmi_account_workspaces únicamente al entrar; la importación anticipada del módulo no calentaba los datos. Se inicia la lectura autorizada de ambos espacios y la importación de sus módulos al expandir Facturación, después de la sincronización principal. La intención se conserva por sesión para reutilizar peticiones; no se añade tráfico al inicio de sesión.
- Se preservan permisos, validación de revisión, recuperación de errores y cola de escritura. La precarga no crea registros faltantes ni escribe borradores: la inicialización permanece condicionada al editor activo. No se modifica la base de datos.
- Se agregaron pruebas con 900ms de latencia simulada: lectura única de cada espacio, cero escrituras al expandir el menú incluso cuando faltan registros y primera navegación sin nueva petición. Se actualizó el caso de continuidad de borradores. Pendiente comprobar resultados de CI, preview y latencia real.
- Inventario e8db091: cinco workflows aprobados (Browser smoke 48163963057, build 48163963066, integración 48163962988, DB 48163963091, rendimiento 48163962974). Preview solicitado https://difarmas-7b8y8pin1-melissaaltva-2389.vercel.app. No promover producción.

## Inventario — paginación estable
- Se mantiene una altura adaptable constante del área de tabla cuando hay más de una página, incluido el último grupo de menos de 25 registros. Scroll interno, encabezado en flujo normal (sin fijarlo, a petición del usuario), espacio de scrollbar estable, sin cambios de posición del documento ni scroll horizontal; al paginar se reinicia únicamente el scroll vertical interno. Se ajusta también la página solicitada cuando disminuye el total de resultados. Los listados de una sola página conservan su altura natural.
- Prueba E2E añadida con 51 productos, descripciones de diferente longitud, páginas de 25/25/1, escritorio y móvil; compara posición de tabla, paginador, scroll de documento e interno y ausencia de escrituras. Pendiente comprobar CI. No se toca inventario ni reglas comerciales ni producción.
- Historial POS 81cd2f7: los cinco workflows aprobaron (Browser smoke 48157520074, build 48157519961, integración 48157519914, DB 48157519989, rendimiento 48157519890). Preview solicitado dpl_3xB4oUj6JCg8Q3HmrUwd6xWR4KX9 https://difarmas-lxkcz37tz-melissaaltva-2389.vercel.app. Falta confirmar READY.

## Historial POS — carga y estabilidad visual
- Grabación 08.12.2026_14.44.15_REC.mp4: al reabrir el historial aparece pequeño con Consultando y luego se expande bruscamente al cargar facturas. Se detectó una espera fija de 150 ms aplicada a toda consulta, incluso primera carga y paginación.
- Implementada consulta inmediata salvo escritura de búsqueda, precarga del módulo al pasar el cursor/enfocar, deduplicación de peticiones y caché en memoria por instancia POS/cuenta/revisión/filtros (6 páginas, 60 s); las filas reutilizadas no permiten acciones hasta confirmar la respuesta nueva del servidor. Se conserva paginación de 25 y validación de revisión. Altura estable de la ventana de listado, scroll interno y acciones con iconos. No se toca base de datos ni facturación estándar.
- Añadida prueba con latencia artificial de 1200 ms: altura estable, reapertura con filas visibles no interactivas hasta confirmación, paginación y ausencia de escrituras. Pendiente comprobar CI del nuevo commit y medir con sesión real autorizada.
- Arrastre 65222879ad0d20481ff85ad231bd59a9e06a7d0b: build 48154991759, navegador 48154991776, seguridad 48154991797, integración 48154991786 y rendimiento 48154992057 aprobados.

## Ventanas desplazables — 8 diciembre
- Nuevo comportamiento compartido de arrastre con clic izquierdo sobre encabezados de ventanas emergentes. Implementación delegada en src/services/dialogDragging.ts, instalada desde main.tsx; CSS de pantalla en business-design.css. Mantiene tamaños, foco, botones y acciones; limita desplazamiento al área visible y restablece posición al cerrar diálogos nativos o recrear ventanas, y al redimensionar. No cambia scroll táctil ni usa arrastre en controles.
- Prueba E2E nueva: historial estándar y compras inteligentes (diálogo nativo), movimiento, límites, dimensiones, edición de campo, cierre, reapertura y Escape sin escrituras. Pendiente comprobar nueva compilación y navegador; la cobertura de otros encabezados debe revisarse visualmente, no declarar validación universal todavía. Producción sin cambios.

## Continuidad visual del 8 de diciembre
- Work implementó el marco común de páginas, márgenes y estilos de tarjetas, campos, tablas y botones en 0766b80c364316af308699b8caa3a8b5fc5eb715. Build 48146634130, seguridad DB 48146634401, integración selectiva 48146634294 y rendimiento 48146634286 aprobados. Browser smoke 48146634229 aprobado. No confundir el preview anterior con el nuevo código.
- Se detectó una incompatibilidad de CSS entre el campo de búsqueda compuesto de Compras/CRM (altura fija 34px) y el mínimo adaptable de su input (36/44px). Se ajustó exclusivamente la capa visual compartida para igualar las alturas, impedir que el input sobresalga y conservar una cuadrícula móvil legible en CRM. Se añadieron comprobaciones de geometría, ausencia del encabezado duplicado y limpieza del filtro en la auditoría E2E existente. Commit 2a8556d2bae29d68ae0f296e1b8f06081e6a61d8: [Browser smoke](https://github.com/melissaaltva-stack/difarmas-erp/actions/runs/48147489042) aprobado (66 pruebas, 15 omitidas por modos específicos); build 48147489232, integración selectiva 48147488805, seguridad 48147488913 y rendimiento 48147488940 aprobados. Pruebas sintéticas de escritorio y móvil, no una inspección manual del preview.
- Último preview READY consultado antes de este cambio: https://difarmas-5t8v32lyy-melissaaltva-2389.vercel.app (785ff415, anterior a 0766b80). Main comprobado sin cambios: 0b74b46c5634a6d47c3b815d7bf5bb0d494e2342. No modificar producción, ni reglas comerciales, ni tamaños de impresión.
- Preview del commit 2a8556d2 solicitado y aceptado: https://difarmas-cpqkuf9v9-melissaaltva-2389.vercel.app (dpl_EpfBpgGng7sruYgFNuoivjHYM5Ke, INITIALIZING al solicitar). Confirmar READY y destino Farmi-testing antes de validación real. Siguiente: revisar visualmente el preview y medir compras/cobros con sesión de prueba autorizada y datos aislados. No promover producción.

## Continuación del 8 de diciembre — compras, cobros y validación

- Rama `feat/orders-page-multidrafts`. La revisión `52daa71cd5ea80a9af5e1d153e2ee34c7f616b4e` amplía las pruebas y las mediciones. La revisión `7f282f24734c329aa2e3fa72aaef8c36df370748` corrige una colisión entre los identificadores sintéticos de ventas y compras detectada en la primera ejecución de CI. El código de la aplicación corresponde a `07e19b08ef4f1e96a4d0aab1cc55bc7f5c30a892`, que incluye el ajuste de filtros de CRM y los botones de acción con icono.
- Se corrigió la prueba que fallaba desde `7870eb0`. En Facturación estándar, la prueba abre **Asistente IA** y comprueba el contenido del diálogo. En Ventas / POS comprueba que los dos asistentes estén ausentes al entrar y al volver desde Facturación. El fallo anterior se puede consultar en [Browser smoke de 07e19b0](https://github.com/melissaaltva-stack/difarmas-erp/actions/runs/48138032563).
- El contrato de compra FEFO ejecuta el mismo RPC incremental experimental en PostgreSQL desechable. Comprueba el rechazo de una recepción sin movimiento de Kardex y la ausencia de cambios tras ese rechazo. Dos conexiones con el mismo número de factura y la misma revisión compiten por el inventario. La segunda espera el bloqueo y recibe `40001`. Se comprueban una factura, una cuenta por pagar, un registro de costo, un movimiento de compra y la conciliación de existencias con los lotes. El lote recibido vence en 30 días y se usa el contrato vigente de Nueva compra.
- El preview [Farmi](https://difarmas-j23wzzmi9-melissaaltva-2389.vercel.app) está `READY`. Tanto la portada como su archivo JavaScript principal respondieron HTTP 200. Se comprobó que el código desplegado apunta a Farmi-testing. En Farmi-testing se confirmó por consulta de solo lectura que están instalados el RPC incremental, el de caché de catálogo y la regla de vencimiento vigente para Nueva compra. Falta medir el flujo completo con una sesión de prueba autorizada y datos aislados. Las mediciones siguientes se realizaron con datos sintéticos.
- Producción conserva el despliegue `dpl_4J1QDxCTPdYD2F5GjJSVDaiGFt1a` de `main` en `0b74b46c5634a6d47c3b815d7bf5bb0d494e2342`.
- Aprobadas en GitHub Actions la compilación con [495 pruebas unitarias](https://github.com/melissaaltva-stack/difarmas-erp/actions/runs/48144449180), la [integración selectiva con 9 pruebas](https://github.com/melissaaltva-stack/difarmas-erp/actions/runs/48144019593) y la [seguridad DB con las cuatro pruebas de concurrencia y restauración](https://github.com/melissaaltva-stack/difarmas-erp/actions/runs/48144449151).
- La [prueba de navegador repetida](https://github.com/melissaaltva-stack/difarmas-erp/actions/runs/48144019820) aprobó 66 casos. Los 15 casos omitidos corresponden a modos que tienen sus propias ejecuciones. El asistente de Facturación y su ausencia en POS quedaron comprobados en la nueva corrida.

### Medición de cobro y recepción

Cinco ejecuciones independientes por variante con 1,754 productos y el mismo servidor simulado a 35 ms de latencia de escritura y 10 Mbps. El tiempo de operación empieza en el clic real y termina cuando Playwright observa la confirmación. La espera de Playwright hasta el clic, el tiempo del clic a la solicitud, la escritura simulada y la espera posterior a preparar la respuesta se registran por separado. Para aislar la escritura con historial grande, la prueba entrega los historiales completos al iniciar. El historial grande contiene 2,500 compras, 2,500 registros de costo y 5,000 movimientos de inventario.

Mediana en milisegundos, con mínimo y máximo entre paréntesis. [Resultados de las tres variantes en GitHub Actions](https://github.com/melissaaltva-stack/difarmas-erp/actions/runs/48144019603).

| Operación | Base | Lectura optimizada | Lectura optimizada y compra incremental |
|---|---:|---:|---:|
| Cobro POS | 108 (108–111) | 119 (114–130) | 125 (122–138) |
| Compra con historial vacío | 100 (96–101) | 115 (114–117) | 117 (112–127) |
| Compra con historial grande | 1,953 (1,951–1,957) | 1,980 (1,976–1,993) | 149 (145–156) |

| JSON de la solicitud | Base | Lectura optimizada | Lectura optimizada y compra incremental |
|---|---:|---:|---:|
| Cobro POS | 995 B | 995 B | 995 B |
| Compra con historial vacío | 1,373 B | 1,373 B | 1,389 B |
| Compra con historial grande | 1,895,263 B | 1,895,263 B | 1,389 B |

En la compra incremental con historial vacío, la espera mediana hasta el clic real fue de 260 ms. Desde el clic hasta el envío transcurrieron 20 ms. Esa espera de automatización explica buena parte de los tiempos iniciales de recepción. Con historial grande, la mediana de escritura simulada pasó de 1,558 a 53 ms de base a incremental. El efecto se concentra en el tamaño de la escritura de compras. La medición de cobro usó el mismo RPC y volumen en las tres variantes.

## Intervención del 8 diciembre: validación y auditoría repetida
- HEAD de código comprobado: 7870eb08f2971e0fe7497ca220d452f3f8c1e60f. Build, seguridad DB, integración selectiva y comparación de rendimiento anterior exitosos (runs 48123380037, 48123379614, 48123380041, 48123379737). Browser smoke 48123379691 aún en ejecución al consultar; comprobar resultado. Menú 0915218: todos los workflows reportan success, incluido Browser smoke 48121777791. Formulario principal: Browser smoke 48104854819 completado con success.
- Preview confirmado READY del commit 7870eb08: https://difarmas-dg18twfmn-melissaaltva-2389.vercel.app (dpl_gHoJweSCmvEn3BdLH3oVisKzvjCs, target preview). El bloqueo histórico de cuota ya no impidió este despliegue. Producción READY sigue en main 0b74b46c5634a6d47c3b815d7bf5bb0d494e2342, dpl_4J1QDxCTPdYD2F5GjJSVDaiGFt1a. No tocar producción ni cambiar variables/planes.
- Se amplió exclusivamente la infraestructura de pruebas de rendimiento: 5 ejecuciones independientes por variante (base, lectura optimizada y lectura + compra incremental), un worker, latencia simulada de escritura 35 ms + transferencia 10 Mbps, bytes JSON reales de la solicitud, tiempo antes de interceptación, hasta respuesta lista y posterior hasta confirmación visible. No equivalen a tiempo puro CPU ni a latencia real. CI publica mediana/mínimo/máximo y exige 5 muestras válidas. Fixture sintético de 1754 productos y sin historial grande. Mock incremental reconstruye adiciones de historial, comprueba revisión inicial y rechaza duplicados; prueba conflicto sin reintento, stock, compra, movimiento, costo y deuda únicos. No se modificó código comercial ni DB.
- La ejecución de `b2cea0f` aprobó [compilación](https://github.com/melissaaltva-stack/difarmas-erp/actions/runs/48123980946), [seguridad DB](https://github.com/melissaaltva-stack/difarmas-erp/actions/runs/48123980638), [integración selectiva](https://github.com/melissaaltva-stack/difarmas-erp/actions/runs/48123980645) y [rendimiento](https://github.com/melissaaltva-stack/difarmas-erp/actions/runs/48123980731). Su prueba de navegador falló por la apertura del asistente descrita en la continuación. Sus tiempos empezaban antes del clic real.

## Última intervención: retirar asistentes IA de Ventas / POS
- Se retiró la tarjeta PharmacyAssistant (consultas OpenAI) de POS y se excluyó Ventas / POS del asistente administrativo flotante de App. Se conservan las fichas farmacológicas de referencia (openFDA/datos registrados, no IA), los asistentes de Facturación estándar y el módulo Asistentes IA.
- Añadida prueba de navegador para ausencia de ambos asistentes IA en POS, conservación en Facturación y navegación. La continuación registra la corrección de esta prueba y su repetición.

## Intervención anterior: orden del menú lateral
- Prioridad solicitada: Dashboard, Notificaciones, Ventas / POS, Facturación, Inventario, Clientes, Compras. Los demás módulos conservan su orden relativo, los nombres existentes y sus permisos/submenús. Cambio limitado a src/App.tsx y prueba de menú en e2e/farmi.pw.mjs.
- Verificar build, prueba de orden en escritorio/móvil y preview READY. Mantener producción intacta.
- El despliegue anterior del formulario principal fue aceptado por Vercel (dpl_G8jDkbzxPKVuhaeJTceRibPuzP3q); no confundirlo con el nuevo cambio de menú.

## Intervención anterior: formulario de orden como pantalla principal
- Implementado en f567a8420a739f68e4a6770be67da06b8fd860bb: entrar a Compras > Órdenes de compra muestra el formulario nuevo directamente, sin pasar por listado. Botón Historial de órdenes abre el listado con filtros; Nueva solicitud permite volver al formulario. Los cambios no guardados o una recepción preparada requieren confirmación antes de descartarse. Un formulario vacío no genera escrituras ni pide confirmación.
- Compilación aprobada: https://github.com/melissaaltva-stack/difarmas-erp/actions/runs/48104854758. Prueba funcional/visual actual pendiente de conclusión: https://github.com/melissaaltva-stack/difarmas-erp/actions/runs/48104854819.
- La corrección visual anterior (alineación de proveedor, buscador, observaciones, estados vacíos, iconos) aprobó 64 pruebas de navegador, incluyendo geometría específica y modos claro/oscuro: https://github.com/melissaaltva-stack/difarmas-erp/actions/runs/48104314499.
- BLOQUEO VERCEL: intento de crear preview de f567a84 rechazado HTTP 402, cuota gratuita api-deployments-free-per-day (más de 100 despliegues en el día, retryAfter 86400). No cambiar el plan ni facturación. No compartir URL antigua como nueva; no intentar evadir el límite. Cuando Vercel permita crear otro preview, desplegar exclusivamente la rama feat/orders-page-multidrafts, confirmar estado READY y que apunte a Farmi-testing. Consolidar próximos cambios para evitar tantos despliegues.
- Producción intacta; último preview disponible conocido 27bae4857bede34842e490553535e86be4dcc798, no incluye estos últimos ajustes.

## Intervención anterior: ajuste fino de la pantalla de solicitud (captura 8 diciembre 10:17)
- Corrección visual 5892dffeeb388070200ac50b38985a11f72dc3a2: selector de proveedor y botones alineados a 36px escritorio/44px móvil, buscadores de una sola altura, observaciones compactas y redimensionables, estados vacíos de 40px, columnas definidas y acciones icono de 34px. Sin cambio en reglas comerciales.
- Pruebas específicas de geometría incorporadas en c10b4a74b50abb2d39957db7fb5cdfb2f71ea126. Validación pendiente: https://github.com/melissaaltva-stack/difarmas-erp/actions/runs/48104314499. Comprobar preview READY del commit antes de compartir enlace actualizado.
- La auditoría anterior de 749866f601eed85500edcc59ee09cd743f8247d6 aprobó 64 pruebas de navegador, incluyendo ambas modalidades visuales claro/oscuro y escritorio/móvil: https://github.com/melissaaltva-stack/difarmas-erp/actions/runs/48102814490. Es evidencia de la versión anterior, no de la nueva corrección.
- Producción verificada sin cambios.
 
## Intervención anterior: unificación visual de Órdenes de compra
- Diseño implementado en src/components/PurchaseOrders.tsx y purchase-orders.css con controles, buscadores, botones, tablas, estados, tipografía y diálogos compartidos de Farmi; sin modificar las reglas comerciales.
- Preview verificado READY: https://difarmas-koh341490-melissaaltva-2389.vercel.app (27bae4857bede34842e490553535e86be4dcc798). Build y seguridad DB aprobados: https://github.com/melissaaltva-stack/difarmas-erp/actions/runs/48102447179 y https://github.com/melissaaltva-stack/difarmas-erp/actions/runs/48102447128.
- Se añadió cobertura visual con datos sintéticos, modo claro/oscuro y escritorio/móvil, capturas y verificación de desbordamientos, en 749866f601eed85500edcc59ee09cd743f8247d6. Verificar resultado de Browser smoke de este commit; no marcar pruebas visuales como aprobadas hasta comprobar evidencia. Si falla, corregir solamente lo visual y volver a probar.
- Las pruebas funcionales anteriores de solicitud de producto desconocido, comparación de proveedores, registro con stock cero, recepción parcial/final y una única compra/deuda fueron aprobadas: https://github.com/melissaaltva-stack/difarmas-erp/actions/runs/48100629530 (62 pruebas de navegador) y https://github.com/melissaaltva-stack/difarmas-erp/actions/runs/48100629489 (contrato PostgreSQL).
- Producción permanece intacta: main 0b74b46c5634a6d47c3b815d7bf5bb0d494e2342, READY, dpl_4J1QDxCTPdYD2F5GjJSVDaiGFt1a.
- Siguiente: consultar pruebas visuales y, si aprueban, confirmar último preview. Retomar después optimización de tiempos de compras/cobros.

## Intervención anterior: órdenes de compra
- Preview READY: https://difarmas-8s5n6pjuz-melissaaltva-2389.vercel.app (dpl_CCpGGWFKDoDvCaBVL9mBBYoyNYzG, commit 69c48df252580367448c18897a91359accf133ed). No se promovió a producción.
- Implementada sección Compras > Órdenes de compra, solicitudes RFQ con líneas de productos no registrados (sin IDs de catálogo), búsqueda por código, nombre, principio activo, presentación y laboratorio, cotizaciones de varios proveedores con cantidades disponibles y costos unitarios, selección de oferta completa, impresión y WhatsApp (abre el mensaje, no lo envía automáticamente), registro nuevo precargado con stock cero, vinculación explícita, recepción parcial/total y cancelación sin borrar historial. Nueva compra > Cotizar carrito reutiliza recomendaciones, convierte cantidades a unidades base y conserva el carrito si el guardado falla.
- Archivos principales: src/components/PurchaseOrders.tsx, purchase-orders.css, src/services/procurement.ts, procurement.test.ts, src/domain/types.ts, src/App.tsx, src/hooks/useErpState.ts, src/components/Purchases.tsx, src/components/Inventory.tsx, src/services/purchasePlanner.ts, src/services/printLayout.ts. Reutiliza purchaseLogistics con metadata procurement; no hay migración nueva ni cambio de producción. Los registros pertenecen al ámbito de cuenta existente. Una orden admite una factura; recepción parcial con factura registra una sola deuda por el total de la factura, sin duplicarla en la entrega final. Selección de una oferta completa por orden; pedidos divididos entre varios proveedores o múltiples facturas son ampliaciones futuras.
- Recepción existente refactorizada para confirmar todo el snapshot antes de publicar stock, movimientos, costos, lotes, compra, deuda y estado de orden. Usa el contrato de compra/logística existente; no relajar integridad. No aplicar en producción sin pruebas.
- Compilación y 495 pruebas unitarias aprobadas, incluidas 7 nuevas: https://github.com/melissaaltva-stack/difarmas-erp/actions/runs/48100629476
- Prueba SQL específica falló inicialmente por expresión JSONB ambigua (no es error de aplicación); se corrigió en 69c48df. Nueva ejecución pendiente de verificar: https://github.com/melissaaltva-stack/difarmas-erp/actions/runs/48100629489
- Prueba E2E específica de solicitud con producto desconocido, comparación, registro, vinculación y dos recepciones: https://github.com/melissaaltva-stack/difarmas-erp/actions/runs/48100629530 (pendiente de resultado). Si falla, inspeccionar contexto y corregir sin marcarla aprobada.
- Siguiente: validar SQL y navegador, repetir si fallan; comprobar visualmente en preview y confirmar permisos, FEFO y rechazo de recepción duplicada; mantener producción intacta. Luego retomar pendiente de velocidad de compra/cobro descrito abajo.

## Límites obligatorios
- Repositorio: `melissaaltva-stack/difarmas-erp`. Rama de trabajo: `feat/orders-page-multidrafts`. No fusionar a main, promover despliegues ni aplicar migraciones en producción sin autorización explícita.
- Supabase de prueba: Farmi-testing (euqvcpoicbyzdhemzlwu). Producción: difarmas-erp (nreumomoqiwgqbtnhbdy). No modificar la base de producción. No borrar datos ni usar ventas reales para ensayos.
- Vercel proyecto difarmas-erp; las variables experimentales deben estar limitadas a preview de la rama de trabajo y apuntar a Farmi-testing. Confirmar destino antes de cualquier cambio. No incluir credenciales en este registro.
- No declarar una corrección verificada sin evidencia de la nueva ejecución. Distinguir SQL, navegador simulado y mediciones reales. El usuario quiere implementación y validación, no solo planes.
- Conservar diseño, formatos de impresión, nitidez, correlativos, seguridad de acceso y flujos comerciales.

## Punto de acceso
- Preview verificado READY: https://difarmas-j23wzzmi9-melissaaltva-2389.vercel.app (despliegue dpl_4DU8XZ1ncFJhQBjccKtF1DkhKwKV, commit 7f282f24734c329aa2e3fa72aaef8c36df370748).
- Última revisión de aplicación: `07e19b08ef4f1e96a4d0aab1cc55bc7f5c30a892`. La revisión del preview incluye las pruebas actualizadas. El commit de este registro es documental.
- Producción verificada sin cambios: despliegue dpl_4J1QDxCTPdYD2F5GjJSVDaiGFt1a, main 0b74b46c5634a6d47c3b815d7bf5bb0d494e2342, READY.

## Implementaciones realizadas
- Separación de historiales con proyecciones privadas indexadas, paginación con revisión de inventario y personal, máximo cuatro solicitudes paralelas; diferimiento de contabilidad y costos de compra en historiales grandes. En historiales pequeños se usa bootstrap adaptativo compacto (una sola consulta).
- Consultas de reportes por período (cinco ámbitos) y optimización de cálculo de eventos de ventas; no toda la descarga de historiales queda eliminada.
- Delta incremental de compras experimental: adiciones identificadas, revisión y validaciones atómicas, fallback solo ante RPC inexistente; faltan comprobaciones integrales con FEFO y concurrencia antes de considerar madurez para producción.
- Caché de logo y catálogo mediante confirmación SHA-256 del servidor. Reconstrucción exacta antes de habilitar escrituras; si cambian stock, precio, costos, vencimiento o catálogo, se reciben los datos actuales. Sin reducir nitidez ni quitar campos del estado autorizado. La primera descarga del catálogo usa JSON normal; caché local acotada y por cuenta.
- Archivos principales: src/services/{selectiveSnapshot,remoteErpState,catalogCache,companyLogo,reportPeriod,historyDelta}.ts; src/hooks/{useErpState,useReportPeriod}.ts; supabase/experimental/; supabase/tests/; e2e/farmi.pw.mjs; .github/workflows/performance-browser.yml.
- Variables habilitadas exclusivamente en preview de la rama: VITE_FARMI_SELECTIVE_READ, VITE_FARMI_DEFER_ACCOUNTING, VITE_FARMI_DEFER_PURCHASE_COSTS, VITE_FARMI_PARALLEL_HISTORY, VITE_FARMI_PERIOD_REPORTS, VITE_FARMI_INCREMENTAL_PURCHASE, VITE_FARMI_ADAPTIVE_HISTORY, VITE_FARMI_CACHE_COMPANY_LOGO, VITE_FARMI_CACHE_CATALOG. Los paquetes SQL experimentales se aplicaron en Farmi-testing, no en producción.

## Evidencia comprobada
- Compilación y 488 pruebas unitarias aprobadas: https://github.com/melissaaltva-stack/difarmas-erp/actions/runs/48092355532
- 9 pruebas de integración selectiva aprobadas (incluye caché logo y catálogo, invalidación y stock): https://github.com/melissaaltva-stack/difarmas-erp/actions/runs/48093185003
- Contrato SQL de catálogo con transporte corregido: https://github.com/melissaaltva-stack/difarmas-erp/actions/runs/48092179759
- Seguridad DB, browser smoke, build y comparación de rendimiento del commit 6266f83 completados con éxito: https://github.com/melissaaltva-stack/difarmas-erp/actions/runs/48094906486 ; https://github.com/melissaaltva-stack/difarmas-erp/actions/runs/48094906517 ; https://github.com/melissaaltva-stack/difarmas-erp/actions/runs/48094906529
- SQL en Farmi-testing: 1,754 productos; respuesta JSON sin caché 1,053,223 bytes, con caché de logo y catálogo 89,355 bytes; reducción 91.5%, estado reconstruido idéntico. Son bytes JSON, no tráfico comprimido medido.
- Contrato proyectado: 10,000 movimientos simulados, 40 páginas SQL 1048.461 ms anteriores frente a 19.870 ms indexadas: https://github.com/melissaaltva-stack/difarmas-erp/actions/runs/48080943875. No equivale al inicio completo.

## Última auditoría de velocidad (8 diciembre 2026)
Ambas configuraciones pasaron 4/4 pruebas cada una. Evidencia: https://github.com/melissaaltva-stack/difarmas-erp/actions/runs/48094906524
Mismo fixture de 1,754 productos, servidor simulado, latencia 35 ms y ancho de banda simulado 10 Mbps para respuesta de inicio; no es sesión real de Farmi-testing ni comparación con el binario de producción. Mismo código con flags de lectura deshabilitados/habilitados; el flag incremental de compra no se activa en este workflow. Operaciones comerciales tienen backend simulado, sin latencia real de escritura. Cada operación comercial se midió una sola vez por configuración.

| Operación | Base | Optimizada |
|---|---:|---:|
| Primera carga | 1063 ms | 1086 ms |
| Cargas posteriores, mediana de 3 | 931 ms | 236 ms |
| Bytes respuesta con caché (fixture) | 892617 | 603 |
| Navegación Inventario | 203 ms | 206 ms |
| Guardado producto | 129 ms | 129 ms |
| Confirmación POS | 115 ms | 131 ms |
| Recepción compra | 74 ms | 304 ms |

Muestras inicio base: 1063, 933, 931, 923 ms. Optimizada: 1086, 236, 261, 194 ms. Primera respuesta optimizada: 892717 bytes. Carga posterior aproximadamente 74.7% menor tiempo en la simulación. No afirmar mejora global: cobro y compra tienen tiempos mayores en esta única observación; hay que repetir y aislar las causas.

## Próxima tarea exacta

1. Cuando haya una sesión autorizada de Farmi-testing con datos de ensayo aislados, medir carga fría y caliente, navegación, cobro, guardado de producto y recepción de compra con historiales pequeños y grandes. Registrar latencia y transferencia observadas, junto con el tiempo hasta confirmación visible.
2. Comparar dichas muestras con la auditoría simulada y verificar la paginación de historiales grandes durante una sesión real. Mantener el RPC incremental limitado al preview experimental hasta una revisión explícita de producción.

## Cómo continuar
En un chat nuevo: «Continúa Farmi desde el archivo FARMI_CONTINUIDAD.md de la rama feat/orders-page-multidrafts en GitHub. Comprueba los resultados más recientes, ejecuta el siguiente pendiente y actualiza el registro. Producción intacta».

- 2026-12-09: POS — Registro de producto solicitado y producto no disponible abren el mismo diálogo modal nativo compacto, conservando campos, guardado y aviso. Cierre por X, Cancelar o Escape; se agregó prueba de escritorio/móvil y guardado sin modificar inventario. Validación CI y preview pendientes.

- 2026-12-09: Configuración de banda — selectores con altura y bordes de los campos Farmi, encabezado arrastrable con mouse o toque, límites del área visible y recentrado al abrir; sin cambios en guardado, pausa o preferencias. Se amplió prueba de navegador; CI y preview pendientes.


## 2026-12-20 — Fase 8: auditoría de identidad visual (Farmi Testing)
Rama: feat/qa-farmi-81-revalidation. Base de auditoría: 235a93262592e66682c1c253e0cef4102dd90021. CI previo: 155 pruebas de navegador aprobadas y 16 omitidas, 211 capturas/mediciones sin desbordamiento global ni acciones fuera de grupo (run 50629462539).
Se encontraron diferencias de tamaño de texto/altura de filtros y de paginación, radio de campos en formularios y geometría de búsquedas entre módulos. Se unificaron estilos de los componentes compartidos usando los tokens existentes, conservando escáner POS, cobro, iconos de fila, estados semánticos, impresión y toda lógica de negocio. Se amplió el recorrido de navegador con comprobaciones de estilos computados de búsquedas y filtros; el grupo prioritario ejecuta escritorio claro y móvil oscuro. Ver docs/FARMI_DESIGN_SYSTEM.md. Validación del nuevo commit y preview pendientes. No se modificó main ni la base de datos.

- Primera verificación del commit 982ef83: Vercel READY y build/integración selectiva aprobados; nueva prueba visual detectó buscador de Facturación estándar todavía en 34 px (en escritorio debía ser 36; en móvil 44). Se corrigió esa regla de sales-document y la altura fija de los buscadores de CxC/CxP, utilizando el mismo token adaptable. Repetición de CI pendiente; no promover a producción.


## 2026-12-20 — Fase 9: homogeneidad de superficies y encabezados (Testing)
Base: dc816d5358498f460e63dad67c6fbdc5b13f89fe. Validación fase 8 completa: Build, Database security y Browser smoke correctos; 155 pruebas de navegador aprobadas, 16 omitidas, 281 mediciones sin desbordamiento global ni de grupos de acciones; 26 prioritarias aprobadas. Evidencia: https://github.com/melissaaltva-stack/difarmas-erp/actions/runs/50658825941
Detectadas tarjetas/diálogos equivalentes con dos superficies oscuras (RGB 21,33,31 y 27,42,39) y radio de historial 10 px frente a 12 px de diálogos. Se agregó contrato de tarjetas ordinarias, títulos de sección, superficie/título/radio de diálogos y encabezados de tablas heredadas. Se mantiene geometría/foco, jerarquía semántica, impresión y reglas de negocio. Pruebas de estilos computados agregadas a recorridos y ventanas secundarias; priorización escritorio claro/oscuro y móvil claro/oscuro. Pendiente CI y preview del nuevo commit. Main y datos reales intactos.

- Fase 9, primera ejecución d7adb84: Build/Database security/Selective browser integration correctos. 24 casos prioritarios aprobados, cuatro recorridos fallaron por comparador de tamaño de fuente (el elemento de prueba recibió la regla global de 14 px); 286 controles de superficie medidos, valores reales de títulos y encabezados 15/12 px y colores correctos. Historial aún con radio 10 px por pertenecer además a tarjetas de página. Se excluyeron ventanas de las tarjetas y se corrigió el radio de historial; el comparador lee directamente los tokens CSS computados. CI de revalidación pendiente.


## 2026-12-20 — Fase 10: iconos, ritmo y alineación de acciones (Testing)
Base 875579accc4935f6f2584e5460946db45cdfb2c6. Fase 9: los cinco workflows correctos, 155 pruebas de navegador aprobadas/16 omitidas (28 prioritarias), 301 mediciones sin desbordamiento, 918 comprobaciones de superficies y 48 de diálogos sin discrepancias. Evidencia: https://github.com/melissaaltva-stack/difarmas-erp/actions/runs/50661147501
Se corrigieron controles de registro equivalentes de 24/25/30/34 px; misma geometría y tamaño de glifo, ajuste de línea dentro de celdas y separación compartida. La acción de desactivar en RRHH ya no usa papelera; Inventario coincide con Clientes/Proveedores. Se normalizaron iconos de guardar y los grupos de acciones de cabecera/pie con sus excepciones. Sin cambios en lógica, rutas, impresión ni datos. Dos pruebas de regresión sintéticas agregadas a CI; pendiente nueva validación y preview. Producción intacta.

- Nota de prueba: el directorio de Clientes integra CRM comercial; el caso de cliente con venta asociada debe verificar las tres acciones (seguimiento, edición y desactivación) en ambos accesos, no dos. Se ajustó esa expectativa antes de la revalidación.

- Primer CI 715d839: los 28 escenarios prioritarios anteriores pasaron; los dos nuevos casos se detuvieron por la serialización de Chromium `flow-end` equivalente a `flex-end`. Las medidas de filas de Inventario y RRHH previamente verificadas fueron 34/16 px y separación 6 px. Se aceptan las serializaciones equivalentes sin relajar tamaño, geometría y semántica; revalidación pendiente.

## Testing · Cola de mejoras solicitada 22–25 diciembre 2026

- Base `885b01b`, rama `feat/qa-farmi-81-revalidation`. Producción/main intactos. Se conserva el diseño original restaurado.
- Compras: guardar lote/fecha en historial de costo y movimientos de recepción, consultable desde el detalle de factura de compra incluso sin FEFO; FEFO continúa sujeto a reconciliación existente. Selector de proveedor activo, términos normalizados, vencimiento recalculado al cambiar fecha (excepto override manual), y campo Lote alineado.
- Cierre diario: conteo por billetes/monedas con subtotales y diferencia; se conserva entrada manual y cierre histórico; metadatos del conteo en el cierre.
- Formatos: editor reinicia al cambiar de cuenta, persiste mediante el snapshot existente por usuario; pruebas aisladas de configuración e impresión.
- Atajos configurables: preferencia por usuario en Configuración > Apariencia, Ctrl+K, F2 y Alt+Mayús+1–9; sin acciones comerciales automáticas. Filtros se activan desde el control, paginador segmentado con estabilidad de encabezados/última página.
- Clientes: directorio de vendedores activos con acceso acotado a nombre e identificador, preserva asignación histórica. Niveles de precios del catálogo visibles; minorista/mayoreo se aplican en nuevos documentos. **Pendiente:** habilitar niveles adicionales de modo seguro en contratos SQL y todas las rutas de venta; actualmente no se pueden elegir nuevos niveles adicionales no soportados. No se alteran precios históricos.
- Validación local sintética: build y 743 pruebas unitarias aprobados; contrato de diseño aprobado. Chromium no arrancó por ejecutable del entorno ausente, descarga del navegador bloqueada (HTTP 403); se incorporaron casos de navegador para CI, pendientes de ejecución. Sin aceptación en sesión real, impresora o base de datos real; no promover a producción.
- Revalidación de `35b8ddb` (25 dic, 19:40 Honduras): Vercel READY en https://difarmas-iv64n0xrv-melissaaltva-2389.vercel.app/; build, seguridad, integración y rendimiento correctos. Chromium CI 32 casos prioritarios aprobados y tres fallidos; el resto de la suite no se ejecutó. Gutter de diseño restaurado (12 px), nombre accesible de proveedor y geometría móvil en revisión. Se reprodujo localmente la oscilación de 1 px en Nuevo colaborador al alternar hover; se eliminó la traslación de botones Farmi solo en móvil sin cambiar colores o funciones. Prueba secundaria móvil superada tras el arreglo.
- Chromium local recuperado con binario temporal (no añadido al repositorio). En build anterior, casos de cierre por denominaciones, compra con lote y términos, atajos por usuario y directorio de proveedores con doble clic pasaron con datos sintéticos.
- Niveles adicionales: preparado contrato SQL solo Testing para comprobar nivel único por producto, precio, presentación e ISV; validación del helper en PostgreSQL desechable (casos nuevos y anteriores aprobados). Build sintético con bandera y 746 pruebas unitarias aprobados, diseño compartido aprobado. CI amplía validación RPC y navegador. La bandera permanece desactivada por defecto hasta verificar operación SQL y habilitar exclusivamente el entorno Testing; no ejecutar scripts sobre datos reales ni producción. Ver docs/TESTING_CUSTOMER_PRICE_LEVELS.md. No se ha aplicado el SQL a la base conectada.
- 25 dic 19:50 Honduras: `19ab35e` READY, build/integración y seguridad CI correctos. PostgreSQL desechable confirmó precio adicional en delta y snapshot; pruebas POS sintéticas con L25 + L3.75 ISV confirmaron nivel, importe y total L28.75. Se corrigió precedencia de reglas de paginación móvil dentro del design system: prueba de 103 clientes y tamaños 1366/768/360/320 aprobada, incluso encabezados de última página, sin salto desde el paginador inferior. Directorio de vendedores y lista de precios desde catálogo aprobados en registro sintético con API simulada y guardado de ID. Visual móvil oscuro, RRHH móvil, filtros por teclado/etiquetas y formatos aprobados localmente.
- Se confirmó rama preview apuntando a proyecto aislado Farmi-testing. Validador anterior comparado con `testing_pos_isv.sql` (idéntico); operación específica `testing_customer_price_levels_validated` aplicada solo en Testing con guardia de hash y tests sintéticos. Revalidación posterior: soporte adicional activo, función no ejecutable por authenticated; se conservaron los controles de ISV. Bandera no secreta `VITE_FARMI_ADDITIONAL_PRICING=1` creada exclusivamente para preview de rama Testing. Sin escrituras de datos comerciales reales; producción main intacto. Pendiente nueva revisión del despliegue con bandera habilitada y aceptación de usuario.
- 25 dic 20:05 Honduras: commit `165ad67` READY; build (746 pruebas / 92 archivos), seguridad PostgreSQL incluyendo delta y commit de precio adicional, integración selectiva (9), rendimiento y todos los grupos prioritarios aprobados. Browser smoke 172 aprobadas, 17 omitidas y 4 fallidas (run 51879999584): geometría de los tres documentos comerciales en dos perfiles por discrepancia de altura del control de pago, selector ambiguo en detalle de historial por diálogo de correo cerrado, e Inventario por regla min-height importante que anulaba la reserva de altura de la última página. Se ajustan a la altura común de escritorio/móvil los tres controles del cliente, se acota el selector al elemento visible y se preserva altura del paginador incluso en Inventario. Se agregan comprobaciones de alineación de Lote y casos sintéticos de precio adicional en Facturación estándar, Cotizaciones y Pedidos. Build y 746 pruebas locales aprobados; revalidación CI pendiente. No tocar producción ni repetir operación SQL de Testing.
- 25 dic 20:07 Honduras: Chromium local con build sintético y bandera habilitada: 8/8 aprobadas. Reseñadas las cuatro regresiones corregidas, incluida altura estable en Inventario de 51 productos (1280 y 390 px); comprobados Lote/Vencimiento/Costo/ISV alineados y registro después de recargar; Factura estándar, Cotización y Pedido guardan nivel Especial y precio L25; venta y pedido totalizan L28.75 con ISV. La cotización no descontó inventario y el pedido descontó una sola unidad. Sin sesión ni datos comerciales reales. CI y preview exactos del nuevo commit pendientes.
- Cierre de cola 25 dic 20:25: `fd9bcec3e558c8c4676f3a7e81fb4051fd67ff66` READY (https://difarmas-jy43nqtmr-melissaaltva-2389.vercel.app/), cinco workflows aprobados, 746 unitarias, navegador 176 aprobadas/20 omitidas, cinco casos adicionales con flag activo aprobados, cero fallos. Implementación de las 11 tareas validada con datos ficticios; sesión real, impresión física y aceptación operativa son otra etapa.
- 25 dic 20:30 — Melissa eligió A Petróleo ejecutivo como claro principal, C Oscuro profesional como nocturno, B Claro minimalista como alternativa. Configuración > Apariencia > Tema; conserva la última variante clara al alternar el modo nocturno, persistencia por cuenta y export/import v1. Paletas de pantalla, marca Farmi existente, pestañas, jerarquía de cifras del Dashboard y alertas. Mantiene navegación, menús, densidad, cálculos, impresión y todos los datos/contratos. Sin cambios SQL ni nuevos permisos. Build sintético y 747 unitarias, check:design aprobados; Chromium de la versión final: cuatro casos dirigidos aprobados (tres temas, persistencia, retorno de oscuro a B, ancho móvil, alineación de metas e indicador principal, dos geometrías de documentos), con cero escrituras reales. Auditoría visual amplia de paletas base desktop claro y móvil oscuro y controles compartidos/contraste aprobados; CI exacto queda pendiente. Solo Testing.
- 25 dic 20:31: `8f19d0a` READY en https://difarmas-bpvq5p4dg-melissaaltva-2389.vercel.app/. A, B y C seleccionables en Configuración > Apariencia > Tema, conservando la variante clara preferida. Compilación, integración selectiva, seguridad PostgreSQL y rendimiento CI correctos; Browser smoke en curso.
- 25 dic 20:45: auditoría profesional de diseño solicitada. 34 rutas x 3 perfiles = 102 vistas analizadas, 5,395 mediciones iniciales; 204 grupos repetidos de contraste insuficiente y 21 casos repetidos de nombres ausentes. Causas: estilos legados de modo claro en etiquetas, totales y compra; etiquetas de pedidos sin asociación e IDs duplicados por borrador; gastos sin nombres explícitos; búsquedas de cliente sin flechas. Se centraliza legibilidad en CSS de pantalla, conserva semántica de estados e impresión, mejora objetivos de filtros/banda y teclado en POS y componente compartido. Segunda revisión: 5,394 mediciones, cero grupos de contraste bajo y cero controles sin nombre en el diagnóstico; 70 textos sobre fondo no sólido no medidos automáticamente, tres inputs interiores de búsqueda POS compactos. No es certificación de accesibilidad. Pruebas visuales B desktop/móvil y C móvil (34 rutas cada una) aprobadas, diez ventanas B móvil y diez C escritorio aprobadas tras repetir captura local que agotó el tiempo; regresión diez casos base y ocho finales (incluidos ambos buscadores de clientes en modo oscuro y precios) aprobadas. Compilación, 749 unitarias/93 archivos y contrato de diseño aprobados. Sin datos reales ni cambios SQL, comerciales o producción. Informe: docs/FARMI_DESIGN_AUDIT_2026-12-25.md. CI y preview del nuevo commit pendientes.
- 25 dic 20:47: auditoría `e53df23` READY https://difarmas-1edksujq5-melissaaltva-2389.vercel.app/. Alias estable Testing verificado y entregado a Melissa: https://difarmas-erp-git-feat-qa-farmi-81-reva-7db2d1-melissaaltva-2389.vercel.app/. Tema anterior `8f19d0a` CI general: 176 aprobadas, 20 omitidas, un fallo por prueba de indicadores que aún exigía 64 px, 10 px de padding y letra 14 px también para Dashboard (contrato compacto anterior, contradice el diseño aprobado). Cinco pruebas adicionales aprobadas. En el nuevo diseño se mantiene estricto el contrato compacto en todos los demás módulos y se explicita jerarquía Dashboard: KPI min-height 112 px/padding 14 px/cifra 21.12 px a 1280, etiqueta antes de cifra; se corrige la precedencia CSS (antes mínimo efectivo 96 px). Revalidación Chromium 3/3: indicadores de nueve módulos, columnas de metas, tres temas y móvil aprobadas, cero escrituras. CI exacto nuevo pendiente. Producción main 0b74b46 READY e intacta.
- 25 dic 21:03 Honduras — Calendario dinámico solicitado por Melissa, base Testing `9d7f32e1e742b0665e564b97b67f352b1c0e009d`. Componente compartido de fecha: vistas Días/Meses/Años, navegación contextual y décadas, Hoy/Limpiar/cierre, flechas/Home/End/PageUp/Down (Mayús para años), foco recuperado, apertura táctil, posicionamiento adaptado a pantalla/diálogo y tres paletas A/B/C. Se conservan input nativo, ISO, min/max/step/required, eventos y fallback; navegar no cambia el valor hasta elegir día/Hoy/Limpiar. Build sintético final aprobado, 751 unitarias/93 archivos y check:design aprobados. Chromium local: 6 casos iniciales (incluyen calendario previo, fechas/compra y geometría documentos) aprobados; 4/4 dirigidos finales aprobados (salto de mes/año y teclado, 390/320, tres temas, límites/step y eventos exactos, toque móvil y diálogo Nuevo colaborador). El fallo táctil inicial se reprodujo y corrigió aplazando apertura a click tras touch, para no mover el popup bajo el punto de contacto; el test original pasó. Capturas visuales reales de fixture revisadas. Sin cambios de lógica comercial, esquema, registros reales o producción. CI/preview del nuevo commit pendientes; prioridad de prueba calendario añadida al workflow Browser smoke.
- 25 dic 21:19 Honduras — Calendario 7eb8debeda1235244e33cc8229a2df7d41900bf3 Vercel READY (https://difarmas-kxphu1uv4-melissaaltva-2389.vercel.app/); alias de Testing actualizado, producción main 0b74b46 intacta. Build, DB, integración y rendimiento CI correctos, browser general en curso al verificar. Melissa solicitó factura digital por WhatsApp igual que por correo: en POS/Factura estándar → Historial de documentos → Ver detalle → Enviar por WhatsApp. Copia PDF informativa local reutilizando invoicePdf, teléfono de factura o cliente activo inequívoco, normalización Honduras +504 / internacional explícito, revisión de destinatario. Descarga PDF y apertura de chat con texto genérico (adjuntar manualmente); dispositivo compatible puede compartir PDF y elegir WhatsApp/contacto. Sin publicación de facturas, API, envío automático, credenciales, confirmación falsa, permisos o cambios comerciales/SQL. 757 unitarias/94 archivos, build, check:design aprobados. Chromium fixture: correo en ambos historiales, WhatsApp PDF válido/URL exacta/cliente/validación/diálogo adaptable 360 px en ambos historiales, compartir nativo simulado y cancelación, cero escrituras; las capturas incidentales del browser local se agotaron inicialmente, sustituidas por comprobaciones DOM de geometría (sin relajar funcionalidad); pruebas funcionales revalidadas. Pendiente despliegue exacto y CI general de este nuevo commit; no probar mensajes a clientes reales. Ver docs/facturas-whatsapp.md.
- 26 dic 08:15 Honduras — Base Testing c179f98: cinco workflows CI correctos (757 unitarias, 189 Chromium general, 23 omitidas, cinco casos adicionales, cero fallos); READY, producción 0b74b46 intacta. Melissa confirmó Enter para acción principal. Se agrega atajo opcional por cuenta a ventanas con destino primario explícito de registros, ajustes y borradores; botones enfocados mantienen Enter nativo. Solo diálogo visible no cubierto, ignora teclas modificadas/repetidas/composición, campos/listas y calendario; no ejecuta cobros, devoluciones/anulaciones, recepciones, cierre, eliminación o envíos por defecto. Campo de formulario con submit explícito marcado no guarda al escribir Enter. Clic en título de ventana selecciona su acción principal; se respeta autofocus, se restaura foco en cierres aplicables. Guía Configuración > Apariencia. 758 unitarias, check:design, build sintético y casos dirigidos: directorios, navegación/opt-out, calendario RRHH, registro mediante Enter y desactivación/native Enter, protección cobro y ventana cubierta. Los primeros fallos de clic en título se corrigieron respetando el handle de arrastre; el contador de dos guardados ficticios se verificó sin ventas ni transacciones. Solo Testing; sin cambios de datos reales ni permisos.
- 26 dic 08:18 Honduras — Ventana POS Devoluciones y anulaciones: búsqueda se oculta tras elegir factura; banda de referencia compacta, productos y ajustes en dos columnas de escritorio, fichas móviles sin scroll horizontal, una sola región desplazable, total y Cancelar/Registrar siempre visibles; advertencia fiscal visible junto a acciones para Anulación. Se conserva validación, cálculo, permisos, estado de inventario y movimientos, historial y controles. Enter no registra operaciones de devolución/anulación salvo foco explícito del botón. 758 unitarias/94 archivos y contrato de diseño aprobados en conjunto; build sintético aprobado, última revisión de legibilidad CSS de helpers. Chromium dirigido en escenario de 14 productos y 5 tamaños (1440x900, 1024x768, 390x844, 320x568, 844x390) aprobado, total estable, sin desborde, aviso fiscal en horizontal y cero escrituras; captura sintética escritorio revisada. La prueba preexistente de notificaciones y devolución no alcanzó a abrir la ventana en el entorno local por el panel de notificaciones superpuesto interceptando clic en Abrir devoluciones; c179f98 había aprobado CI y se debe comprobar en nuevo CI. Sin uso de datos reales ni tocar producción.
- 26 dic 08:30 Honduras — Melissa reportó Enter retenido en banda de próximos vencimientos. Reproducido en Chromium base c4bc2b8: Localizar rellena código, pero el input no recibe foco. Se devuelve foco al buscador de la instancia activa en POS/Factura estándar/Cotizaciones/Pedidos; recordatorio cierra antes de enfocar, Guardar cambios por teclado devuelve foco y Escape desde banda libera foco, sin modificar clics ni Escape del diálogo. Enter sostenido no procesa el producto repetidamente; siguiente Enter deliberado de POS mantiene escaneo existente. Se corrige pausa residual tras cerrar configuración: se reanuda hasta movimiento intencional del puntero sobre banda, conserva ajuste de pausa por hover y foco de producto. Sin modificación de importes, inventario, pago o mensajes. Prueba red/green reproducida; tres Chromium dirigidos finales aprobados (rotación, configuración, 120 días, foco en cuatro módulos, Enter sostenido y no cobro), 758 unitarias y check:design aprobados, build sintético correcto. Base c4bc2b8 READY con build, DB, integración y rendimiento CI correctos; browser completo aún en curso. Nuevo CI prioritario del ticker agregado. Solo Testing, producción main intacta.
- 26 dic 08:42 Honduras — Melissa aclaró el flujo Enter: tras agregar un producto, siguiente Enter abre Cobrar en POS; aplicar a procesos similares. En buscador vacío con atajos habilitados y productos presentes, POS y Factura estándar (sin edición directa) invocan misma acción primaria habilitada para abrir cobro, nunca confirmar. Si acción es guardado directo (edición, cotización, pedido, solicitud/orden de compra, recepción), mueve foco al botón habilitado, nueva presión deliberada confirma según validaciones existentes. Selección de producto devuelve foco a búsqueda; código no vacío conserva escaneo POS; entrada inválida, modal bloqueante, modificadores y atajos desactivados no avanzan. Enter sostenido no acciona botones repetidamente, en especial al transferir foco. Modal de pago enfoca campo de monto/raíz segura; POS restaura búsqueda al cerrar. 758 unitarias/94 archivos, contrato diseño y build sintético integrado aprobados. Chromium final 5/5: espera confirmación POS e impresión simulada, documentos (estándar/cotización/pedido/solicitud/orden/recepción), Enter seguro y ventana cubierta, ticker 4 módulos, POS escaneo/clic y Enter para abrir, opt-out. Repetición sobre botones de guardado/recepción sin escrituras. Todas las operaciones de prueba aisladas; sin cambios comerciales, permisos ni datos reales. c60ddd4 READY base (4 workflows success, browser en curso); nuevo CI pendiente, producción intacta.
- 26 dic 10:16 Honduras — Melissa pidió trasladar el lenguaje visual de Modular a Farmi Testing. Base exacta f3218ce; Modular v13 (943b7b8) fue la referencia. Se adaptó la tipografía Inter/DM Sans local con licencias OFL, radios 10/14/16, elevación suave, navegación marcada, pestañas, paginación, jerarquía de títulos y margen de escritorio amplio; A petróleo, B minimal, C oscuro se conservan. Encabezados de inventario de palabra completa con filtro separado, sin alterar ancho fijo/orden ni comportamiento. Solo CSS de pantalla, sin lógica de negocios, esquema, registros, impresión ni cambios a Modular/producción. Build sintético y 758 unitarias/94 archivos, check:design correctos. Pruebas Chromium dirigidas: 8/8 (geometría de los tres documentos escritorio/móvil oscuro, devoluciones compactas, controles cinco anchos, contraste, navegación, paletas y nuevo estilo); revisión adicional de 34 vistas escritorio claro, 34 vistas móvil oscuro y diálogos escritorio oscuro aprobada tras actualizar expectativa explícita del margen de 16 a 20px para >=1280. Nuevo caso reprodujo nombre de columna partido (Minorista), corregido y revalidado junto a paginación 2/2. Capturas de dashboard, inventario, editor producto, móvil y tres temas revisadas con fixture; sin escrituras reales. Pendiente CI del commit nuevo y despliegue exacto.
- 26 dic 10:23 Honduras — Melissa pidió conservar el logotipo de Farmi como estaba. Base d7ce6f8 READY. Se excluyó la marca del estilo tipográfico Modular: wordmark, punto, símbolo compacto y leyenda recuperan familia original Inter/sistema, síntesis y espaciado previos; el icono SVG, colores, tamaño y composición no se modifican. Prueba Chromium red/green confirmó la corrección y que títulos siguen DM Sans, tres temas y resto de diseño se preservan. 758 unitarias (94 archivos), check:design, build sintético y dos casos de navegador aprobados. Solo Testing; producción y datos intactos.

## Testing · Mayor fidelidad a Modular y adaptación de procesos (26/12/2026)

- Base Testing `377a9f5c50fb4f102206b4591322c3cad7eb6b63`; Modular v0.17, publicación 18 `43bcddf`, como referencia visual y funcional. Producción `main` permanece en `0b74b46`.
- Variante A clara: barra lateral blanca, fondo neutro, superficie y tarjetas claras con acento petróleo de Farmi. Menú agrupado en Principal, Gestión y Sistema, respetando el orden de módulos y la personalización manual. Contexto de empresa, avatar circular, búsqueda visible y estado «Al día». Las variantes B y C, marca original (icono SVG, familia y proporciones), pestañas, accesibilidad, diseños de impresión y reglas comerciales se mantienen. Navegación de Inventario e Inteligencia 360 en segmentos compactos con opción de restaurar descripciones; encabezados de tabla tipo título.
- Búsqueda global Ctrl+K / botón Buscar en Farmi: módulos autorizados, productos por nombre, código, presentación y laboratorio, y clientes por nombre, código o identificación/teléfono; 12 resultados de registros como máximo, sin registros en la apertura vacía. Seleccionar abre la ficha de información existente respetando el límite de pestañas y permisos; ninguna escritura ni cambio de datos. No se indexan productos eliminados; los inactivos se distinguen.
- Inteligencia 360 → Rentabilidad: mes seleccionable, perspectiva de 3/6/12 meses, ventas netas, costo histórico, utilidad, margen y variación contra el mes anterior comparable (mismo día para mes parcial). Desglose por producto, devoluciones por fecha del movimiento, advertencias y diferencia de conciliación si falta detalle. El alcance sigue siendo ventas disponibles de la cuenta, no consolidado ni reconstrucción del historial.
- Validación local: 767 pruebas unitarias (95 archivos), build sintético con endpoint ficticio, verificador de diseño (101 módulos), doce pruebas Playwright dirigidas aprobadas, incluidas búsquedas producto/cliente sin escrituras, selección de mes/horizonte, accesibilidad, tres temas y tablas en cinco anchos. Capturas inspeccionadas; regresión de navegación personalizada, contraste claro/oscuro y geometría POS/clientes aprobada. Pendiente confirmación del despliegue y CI general exactos.
- Diferir presupuestos compartidos y rotación media histórica a fases separadas: la primera requiere persistencia/roles y la segunda exige conciliación entre inventario compartido e historial de ventas. No se copia el modelo de Modular sobre facturación SAR, FEFO, compras, datos ni usuarios.

## Testing · Presentación de ventas al estilo Modular (26/12/2026)

- Referencia Modular v0.17, publicación 18 (43bcddf), listado de Ventas: movimiento con icono, identificador secundario, contacto, fecha, método, estado, monto y acceso por fila. Adaptado a la ventana compartida Historial de documentos (POS y Factura estándar), sin sustituir el flujo de cobro ni retirar pedidos o consulta histórica.
- Factura POS, estándar y Pedido conservan el tipo y correlativo originales en una columna; se separan cliente, fecha/hora, pago, estado y monto. Fila abre detalle de lectura; reimpresión, correo, WhatsApp, filtros, paginación de 25 y acceso histórico existentes se preservan. Atajo de fecha Hoy, además de mes y todo historial. Escritorio usa encabezados estables; móvil reorganiza filas como tarjetas con etiquetas sin scroll horizontal. Respeta paletas y tokens de Farmi.
- No se alteran saldos, estados de factura, cálculos, permisos, ventas, pedidos, impresión, consultas RPC, base de datos, Modular ni producción. La lista no infiere un estado de cobro ni suma pedidos a ventas. Prueba SSR nueva reproduce agrupación ausente y pasa tras el cambio; 768 pruebas unitarias, build TypeScript/Vite sintético y check:design aprobados.
- Navegador sintético: nuevo listado (POS, estándar, pedido, detalle por fila, 360px, filtros y cero escrituras), paginación RPC de 61 facturas, carga lenta/revalidación de caché y arrastre de diálogos aprobados. El primer arrastre agotó el tiempo del runner local y pasó al repetirlo con tiempo suficiente. CI general y aceptación en sesión real pendientes.

## Testing · Vista previa de documentos emitidos como ticket Modular (26/12/2026)

- Base exacta remota `f8def23b96b74715b5d1438a4fe750ed80b5a355`. Melissa compartió una captura de Modular Ventas con ticket centrado y acciones inferiores. El Historial de documentos compartido por POS y Factura estándar ahora mantiene el listado detrás, desenfocado/inactivo, y abre una vista compacta de facturas POS, estándar y pedidos. Encabezado, empresa, correlativo, fecha, cliente, vendedor y datos guardados; líneas con cantidad, precio, descuento/ISV cuando constan, subtotal conciliable y total original; pagos mixtos, recibido/cambio cuando registrados. No se infiere ISV o descuento faltante ni saldo actual.
- En POS, Anular y Devolver solo abren el formulario existente de revisión con la factura y operación seleccionadas, sin guardar ni modificar inventario. En cualquier historial se mantienen reimpresión, formato, correo, WhatsApp, vínculo pedido/factura, acceso histórico y filtros/paginación. Cierre/lista con foco restaurado; acciones inferiores fijas, cuerpo con scroll propio, móvil sin scroll horizontal y paletas existentes. No se altera el diseño de impresión/PDF ni se emite un nuevo documento.
- Validación sintética: caso nuevo rojo por ausencia de ticket y verde después de implementar; incluye importes L100.00, descuento L4.00, ISV L14.40, total L110.40, dos medios de pago, apertura de anulación sin escrituras, estándar y pedido en móvil. Tres pruebas SSR de registros nuevos/legado/pedido; 771 unitarias, build TypeScript/Vite y check:design aprobados; paginación RPC y vista principal de ticket aprobadas. Capturas de escritorio y móvil inspeccionadas y compactación móvil final. Sin base de datos real, cambio de permisos, producción ni Modular. Pendiente CI general y aceptación de Melissa.

## Testing · Impresión térmica con la misma presentación de la vista previa (26/12/2026)

- Base remota `86f527ec046f7e39806fb92c534be0bb67a242d0`. Melissa pide que los formatos tipo ticket impresos físicamente se vean como la nueva vista previa. El renderizador compartido de impresión térmica y diseñador aplica un recibo apilado de 80 mm: encabezado centrado por defecto, nombre/unidad, cantidad × precio, importe a la derecha, separadores discontinuos, subtotal/descuento/ISV/total y distribución de pagos guardados. El mismo HTML se envía al navegador y a QZ Tray; se mantiene el cálculo de longitud dinámica, selección de impresora, autorización/confirmación y número de copias.
- Todos los formatos configurados como ticket usan distribución Recibo por defecto. El Diseñador de documentos permite elegir por formato «Tipo recibo (como vista previa)» o «Tabla clásica»; conserva orden, etiquetas, visibilidad de columnas, márgenes, fuente, logotipo y preferencias del usuario. Los anchos de columnas pertenecen a tabla clásica. Se conservan campos fiscales requeridos y leyenda SAR sin inferir datos faltantes; los importes fiscales originales conocidos del recibo se mantienen visibles. Carta/A4/A5 no cambian de distribución. Sin migraciones, escrituras comerciales ni alteración de layouts almacenados.
- El total original, subtotal, descuento e ISV de ventas nuevas se toman del registro guardado; la vista de consulta comparte la función de cálculo. Los registros antiguos sin desglose no inventan impuestos ni descuentos. Se preservan formas de pago múltiples, recibido/cambio, campos propios de cada formato y leyenda de documento interno. Pruebas de regresión: 774 unitarias, build sintético y check:design aprobados; nuevo caso de navegador verifica HTML de impresión de facturas POS/estándar y pedidos. PDF sintético del ticket de 80 mm en una página inspeccionado, productos, importes y pagos alineados. No hay impresora física conectada; la salida real de papel y el controlador térmico quedan para aceptación de Melissa en su equipo.

## Testing · Tipografía más marcada y contraste de lectura (26/12/2026)

- Base remota `cdef663bcfb7591e69d31d8dbd809b3f0d379612`. Melissa pide letra más negrita porque no se nota. Se incorporan Inter Medium 500 y SemiBold 600 reales (Fontsource Inter 6.0.0, subconjunto latino con tildes/ñ, licencia SIL OFL idéntica a la incluida), sin sustituir fuentes 400/700 ni la identidad original. Texto general 500; navegación, datos de tabla, entradas y búsqueda 600; etiquetas y acciones principales 700. Textos secundarios con contraste reforzado, encabezados y tamaños existentes, tres paletas A/B/C, densidad/ajustes del usuario y marca Farmi intactos. Reglas solo de pantalla; no afectan ticket, PDF, carta ni documentos fiscales.
- El navegador de la revisión `86f527e` detectó contraste transitorio de 3.61:1 en el enlace «Ventas / POS» durante el cambio de paleta. Se excluyen interpolaciones de color/fondo de la animación del menú: ambos cambian simultáneamente conservando movimiento/elevación. Prueba nueva reproduce buscador 400 antes del cambio y aprueba 600, navegación, tabla, tema claro/oscuro/alternativo, carga real de las fuentes, marca y 390px sin desbordamiento. Capturas sintéticas inspeccionadas; contraste semántico y geometría navegación/POS/clientes aprobados.
- 774 unitarias (97 archivos), verificación de diseño y build sintético; ni datos, ni permisos, ni impresión, ni Modular/producción fueron modificados. Pendiente CI general del despliegue exacto.

## Testing · Vista de reimpresión sincronizada con el formato (26/12/2026)

- Base remota `0bf71c5334983fcc19635243cde68f7eafdabf1b`. Melissa pide que al cambiar el formato para reimprimir se cambie también la vista. Historial compartido POS/Factura estándar conserva el detalle compacto original, pero al seleccionar Ticket (80 mm) o Carta muestra el HTML real del diseño guardado, con dimensión/relación de aspecto del papel y orientación correctas. La ventana se ensancha para carta y el papel se ajusta proporcionalmente en celular; botón «Detalle original» permite regresar a los importes del documento. En pedidos, el diálogo de impresión previsualiza el formato habitual o el ticket de pedido antes de imprimir.
- La previsualización usa exactamente `renderLayoutHtml`, `layoutFor` y `standardInvoiceLayout` que utiliza la impresión. Los datos fiscales históricos se consultan en modo lectura con la misma validación de sesión que la impresión; una selección rápida descarta respuestas anteriores. Cambiar formato no guarda preferencias, no imprime, no altera datos comerciales ni asigna correlativos. Los diseños por usuario, acciones, plantilla base y comprobante guardado se preservan.
- Prueba nueva rojo por inexistencia de la vista Carta; verde compara HTML real del comprobante con el enviado al navegador para POS personalizado Ticket/Carta, Facturación estándar en ambos papeles y pedido ticket (360 px). Cinco reimpresiones simuladas, cero escrituras y cero impresión automática al seleccionar. 774 unitarias, build sintético, check:design y capturas de Ticket/Carta inspeccionadas. Producción intacta; CI general pendiente.

## Testing · Calendarios de Facturación estándar, Pedidos y Cotizaciones (26/12/2026)

- Base remota de integración `c6a9486d1c0a41d841e81f4f2fb5be8a0421c08a`. Melissa avisó que estaban malos los campos calendario en los tres documentos. En escritorio el espacio anterior de 135 px recortaba fecha e icono con la tipografía nueva; además, el indicador nativo podía quedar fuera de los últimos 32 px utilizados para abrir el calendario dinámico.
- Se amplían las pistas de fecha de escritorio (170–184 px) y se alinea el indicador de calendario realmente visible a la derecha, dejando espacio para los segmentos de fecha. Mantiene alturas, grid adaptable, fechas ISO, min/max/solo lectura deliberada y controles nativos de respaldo. Los tres módulos comparten la regla, sin escrituras, cambio fiscal o datos.
- Prueba de geometría rojo/verde y clic real en centro del indicador obtenido por Chromium CDP: tres módulos × siete anchos (1440/1280/1201/1024/768/390/320), fecha completa, popover, selección ISO, restauración de foco y límites. Cinco pruebas dirigidas de calendario aprobadas en checkout aislado; build Vite aprobado. Capturas inspeccionadas. También se actualiza prueba del diseñador térmico para exigir renglones apilados en Ticket y tabla en Carta (nueva presentación solicitada); la prueba corregida pasó localmente. No se cambia el motor de impresión ni la vista de reimpresión desplegada.

### 2026-12-26 · Sucursales (fase 1)
- Usuario aprobó DIFARMÁS como sede principal, conservando stock existente; las nuevas sedes comienzan en cero. Referencia Modular: administración central, contexto por sucursal, permisos, stock/traslados y reportes.
- Testing exclusivamente (euqvcpoicbyzdhemzlwu): aplicada `supabase/experimental/branch_directory.sql` (directorio privado, funciones autorizadas, sin operaciones de stock). El inventario y la revisión permanecieron idénticos: 1.765 productos, 15.451 unidades, 2 lotes, 3 cuentas activas. Ninguna sede nueva ficticia en la base real. Principal asignada por referencia al singleton existente, no por duplicación.
- Interfaz central desde cabecera/Configuración: nombre, código, ubicación, nueva/editar, estado En uso o En preparación; solo administrador administra. El resto recibe únicamente la sede principal y no recibe métricas de inventario mediante este RPC. Los registros anteriores de almacén conservan su funcionalidad.
- Esta entrega NO habilita operar otras sucursales ni trasladar existencias entre ellas: todavía faltan ledger por sucursal, contexto transaccional y permisos por sede, venta/compra/pedido/FEFO/caja y consolidación. No activar selector operacional antes de validar todos los RPCs, preservando correlativos y permisos. Especificación y plan en docs/superpowers.
- Verificación local: 788 unitarias, 108 módulos diseño, build, 3 Chromium (perfil y dos casos sucursales) y PostgreSQL aislado PGlite: stock intacto, duplicados, mínimo privilegio, revocación. CI añadida para la candidata SQL. Producción intacta.

### 2026-12-26 · Configuración por módulo (referencia Odoo)
- Solicitud Melissa: configurar y editar cada módulo desde Configuración, tomando como referencia Odoo. Se consultaron la documentación oficial de ajustes generales, POS y contabilidad; se reutiliza el patrón de índice de aplicaciones y alcance explícito, no la identidad visual ni reglas de Odoo.
- Configuración abre Módulos: índice buscable agrupado, solo módulos autorizados, editor por aplicación con densidad, tamaño de texto, alternancia, descripciones y paginación compatible. Preferencias personales por cuenta/navegador conservan herencia del ajuste general, exportación y restablecimiento. Se aplican al contexto operativo activo sin alterar cálculos o registros. La pantalla de Ajustes generales existente sigue accesible.
- Dashboard permite editar los días laborales y metas mediante las rutas reales; Notificaciones muestra sus ajustes existentes; Inventario permite agregar, editar y quitar opciones de catálogos sin tocar productos registrados, con confirmación de guardado. Ventas POS, factura estándar, pedido, cotización y compra abren el formato exacto en el diseñador por cuenta; otras opciones llevan a editores ya existentes de pagos, impresión, datos fiscales, usuarios y sucursales. El catálogo se guarda por el contrato ERP existente, no se presume global por empresa. No se agregaron switches sin conexión real, cambios de permisos ni reglas nuevas de facturación/stock.
- Prueba sintética: meta L6.000, 20→24 días cambia L300→L250; inventario 50 filas y densidad independiente de POS, persistencia tras recarga, catálogo guardado con un solo cambio, formato Cotización previsto, módulo no autorizado invisible y catálogo bloqueado a no administrador. Las pruebas de borrador y formatos existentes conservan su comportamiento. No se alteró la base real ni producción.

### 2026-12-26 · Auditoría de separación de botones
- Melissa pidió corregir botones pegados. La medición real encontró 0 px entre Guardar/Imprimir pedido y Cobrar en POS, y entre Imprimir orden de compra y Recibir mercancía: los resúmenes eran contenedores de bloque, por lo que gap no separaba sus acciones.
- Se aplica el token compartido de 8 px a las acciones de ambos resúmenes, incluida la última factura del POS. Se conservan los controles compuestos intencionales (descarga y flecha, calendarios, listas, pestañas y paginación segmentada) y la separación compacta de iconos.
- Regresión Chromium con datos ficticios: 43 vistas/ventanas en escritorio (204 pares) y 43 en móvil (261 pares), sin acciones independientes pegadas. Pruebas de botones universales y guardar/imprimir pedido aprobadas (4 Chromium); 789 unitarias, comprobación de diseño y compilación correctas. Sin cambios funcionales, de datos o de producción.

### 27 dic 16:23 HN — inicio y pantalla de carga (Testing)
- Melissa pidió mejorar pantalla de carga al iniciar Farmi. Primera pintura HTML, comprobación sesión y primera lectura segura ahora comparten wordmark original (verde oscuro/ blanco en modo noche, punto menta), tarjeta minimalista y pista indeterminada, texto real de cada fase, responsive y reduced motion estático; no porcentaje ni tiempo artificial. Tema guardado efectivo del dispositivo para primera pintura, tema por usuario en lectura. Sin cambio de logotipo/login ni permisos. Sin mostrar módulos vacíos en primera carga; al error se conserva estado y Reconectar original; lecturas posteriores no desmontan workspace. CSS sin dependencia externa, animación de módulos preservada. Sin DB cambios; candidato privado de sucursales no integrado.
- Build y check:design, 789 unitarias, Chromium 7 casos locales dirigidos (arranque HTML→sesión→lectura, desktop oscuro/móvil claro/reduced motion y error, tres paletas, logotipo y cambio usuario seguro). Capturas locales inspeccionadas. Publicación exclusiva de rama Testing, no producción.

### 28 dic — margen POS entre banda de vencimientos y solicitud

- Solicitud visual de Melissa: la banda y "Registrar producto solicitado" estaban pegados al ocultar las descripciones. Regresión Chromium 1440 reprodujo separación 0 px.
- Se reemplaza el estilo inline del contenedor por la clase específica, con 8 px arriba y 10 px abajo, preservando alineación derecha, botón y texto opcional. No se modifica la banda, el foco, el formulario, el inventario ni la base de datos.
- Verificado en Chromium 1440/1066/390 con descripciones ocultas: separación mínima 8 px con banda y carrito, botón abre diálogo sin escrituras. Dos pruebas existentes de banda/Enter aprobadas; total 5 navegador local, 789 unitarias, check:design y build. CI remota pendiente. Exclusivamente Testing.

### 28 dic — buscador de inventario por relevancia

- Solicitud Melissa: aceptar varias palabras en cualquier orden y buscar simultáneamente en nombre, código, categoría, laboratorio, presentación y ubicación. Antes sólo encontraba una frase literal contigua dentro de un campo.
- Índice memoizado existente, cada término obligatorio puede coincidir en cualquier campo; prioridad código exacto, nombre exacto, prefijos, frase y otras coincidencias. Ties conservan orden original; búsqueda vacía no reordena; filtros por columnas, ubicación, vencimiento y orden explícito mantienen precedencia. No corregir nombres/códigos por similitud tipográfica; conserva ñ, tildes agudas normalizadas, códigos y espacios. Aplica a Productos y Control de vencimientos, sin cambio de datos/stock ni POS.
- RED 3 pruebas del nuevo criterio; GREEN 792 unitarias, diseño y build, 3 Chromium local: código exacto primero, términos invertidos/cruzados, combinación con ubicación, reset/Esc, control vencimientos, regresión filtro y FEFO. No escrituras reales. Exclusivo Testing, CI remota pendiente.

### 28 dic — Inventario como menú lateral desplegable

- Solicitud confirmada de Melissa: trasladar las nueve secciones de Inventario que estaban en botones internos al menú lateral, como Facturación/Compras. Se conserva cada página: sección de inventario (Productos/Lotes/Kardex), vencimientos, movimientos, traslados, catálogos, impulso de ventas, inventario físico, pérdidas/bajas bajo flag existente y ubicaciones. Se mantienen acciones de nuevo producto y etiquetas como acciones operativas, no destinos de navegación.
- Submenú con iconos y flecha, aria-expanded/current, una sola pestaña de Inventario y título activo; sección controlada por App, filtros y permisos existentes, búsqueda de registros vuelve a Productos, paleta de comandos y atajo conservados. Cambiar subsección no crea otro workspace; móvil cierra el cajón, compacto/horizontal respetan el patrón del menú. Cero cambios de datos/DB.
- RED reprodujo falta de aria-expanded. GREEN 8 Chromium local: navegación de las nueve páginas, teclado, móvil, pestaña y selección actuales; iconos/menús en cuatro variantes, regresión buscador, exportación y buscador global. Primer lote de pruebas tenía flag de pérdidas ausente en proceso de Playwright pero presente en build; repetido con mismo flag, cinco casos aprobados. Capturas escritorio/móvil inspeccionadas. 792 unitarias, diseño y build aprobados. Exclusivo Testing, CI remota pendiente.

### 28 dic — Acciones de Productos junto a Descargar PDF

- Melissa precisó que Imprimir etiquetas y Nuevo producto deben estar al lado de Descargar PDF en el encabezado del listado de Productos. Se retiran únicamente de la barra superior de esa vista; otras secciones conservan las acciones existentes. El grupo comparte separación y altura de controles, se ajusta sin desbordar a pantallas estrechas y conserva PDF/Excel, selección y apertura de diálogos.
- RED confirmó que las acciones no estaban en el encabezado. GREEN: 4 pruebas Chromium (1440/1280/768/390/320, separación mínima 6 px en escritorio, etiquetas habilitadas tras selección, editor y regresiones menú/buscador); 792 unitarias, check:design y build aprobados. Sin escrituras ni cambios en inventario/DB. Exclusivo Testing.

### 28 dic — Inventario > Productos

- Solicitud Melissa: reemplazar «Sección de inventario» por «Productos» en el menú lateral. Se mantiene la misma ruta, icono, estado activo y título de módulo Inventario, permisos y navegación; no se alteran datos ni procesos.
- RED: prueba del menú no encontró Productos en el build previo. GREEN: 4 Chromium (nueve subsecciones, escritorio/móvil, acciones junto a PDF, búsqueda y prioridades de venta) y 792 unitarias, diseño/build aprobados. CI 4ffb9c5 Browser smoke falló por un selector de encabezado «Impulso de ventas» ambiguo (título superior e interior); se acotó la prueba al contenido, flujo de prioridad aprobado localmente. Exclusivo Testing.

### 28 dic — Acciones exclusivas de la vista Productos

- Melissa precisó que Imprimir etiquetas y Nuevo producto deben aparecer únicamente en Productos, junto a Descargar PDF. Se eliminó la barra residual de otras páginas y de las vistas Lotes/Kardex; se mantienen sus propias acciones, controles y navegación.
- RED confirmó que Nuevo producto se mostraba al elegir Lotes. GREEN: cuatro Chromium, comprobación de las nueve subsecciones y tres vistas, regreso a Productos con único grupo, selección/etiquetas/registro por diálogo, búsqueda y prioridad; 792 unitarias, diseño/build aprobados. Sin cambios de datos. Exclusivo Testing.
