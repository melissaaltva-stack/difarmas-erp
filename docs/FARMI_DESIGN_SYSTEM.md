# Farmi — sistema de diseño y experiencia de usuario

## Principios
- Una sola identidad Farmi para toda la operación: conservar marca, acento configurado, modo oscuro, tamaños de tabla y preferencias personales.
- Priorizar claridad de tareas, confirmación real de guardado y conservación de borradores por pestañas.
- Interfaz de trabajo compacta en escritorio y objetivos táctiles accesibles en pantallas pequeñas.
- No modificar numeración fiscal, descuentos, inventario, permisos ni formatos de impresión por cambios visuales.

## Capas existentes y contrato
- `ui-system.css`: tokens de tipografía (base 14 px), espacio (4, 8, 12, 16, 20), controles, bordes, sombras y superficies.
- `business-design.css`: marca, navegación, superficies y patrón de páginas.
- `farmi-list.css` + `FarmiTable` + `FarmiFilterBar`: tablas, filtros y estados de ordenamiento. Mantener densidad y opciones de usuario.
- `mobile-dialog.css`: geometría adaptativa y acciones visibles.
- `farmi-ux.css`: estados semánticos, foco de teclado, buscador de módulos, accesos del Dashboard y refinamiento de formularios. Solo pantalla. No duplicar tokens de las capas anteriores; usar sus variables.

## Patrones y revisión inicial
| Área | Observación | Fase 1 |
|---|---|---|
| Navegación | Muchos módulos y submenús, selección del grupo inconsistente | Búsqueda por nombre/sinónimos y Ctrl+K, solo destinos autorizados; conservar pestañas y límite de borradores. Estado actual semántico. |
| Dashboard | Acceso a operaciones frecuentes requiere salir al menú | Accesos visibles a los módulos permitidos según rol. |
| Estado | Dependencia de un punto de color en la barra | Estados semánticos con texto existente y contraste en modo claro/oscuro. |
| Listados | Filtros activos y ordenamiento difíciles de distinguir | Indicador persistente de filtro y aria-sort para lector de pantalla. |
| Formularios | Nuevos componentes de lote deben compartir estilos | Lotes usan superficies y estados del sistema, sin alterar validación. |
| Accesibilidad | Navegación por teclado requiere señales claras | Foco visible, salto a contenido, diálogo nativo con Escape, búsqueda sin tildes y navegación por flechas. |
| Móvil | Espacio de pantalla variable | Accesos compactos, diálogo contenido al viewport, controles táctiles y respeto a movimiento reducido. |

## Validación
- Verificar permisos de cada rol y que buscar/abrir módulos no produzca escrituras.
- Verificar claro/oscuro y ancho móvil, teclado y filtro sin coincidencias.
- Mantener pruebas de navegación, tablas, facturación, inventario y dialogs existentes.
- No promover Testing a producción hasta revisión del usuario.

## Próxima etapa
Auditoría visual con evidencia de los módulos de ventas, facturación, inventario, compras, finanzas, clientes/proveedores, reportes y configuración. Ajustar componentes especializados que permanezcan fuera del contrato sin cambiar reglas operativas. Medir tiempos y clics con usuarios de DIFARMÁS antes de ampliar cambios de flujo.

## Fase 2 — Operación diaria (Testing)
- Búsqueda operacional compartida: F2 enfoca la búsqueda del módulo visible, Esc borra solo la consulta. El botón limpiar recupera el foco y los diálogos conservan control de teclado. Enter en POS conserva el escaneo exacto.
- POS: etiquetas accesibles en cantidades y quitar, aviso previo al bloqueo existente de productos con ISV. No cambia el cálculo.
- Facturación estándar: indicador FEFO para lotes activos, en resultados y detalle. Evita mostrar la fecha heredada.
- Inventario: restablece búsqueda, contenedor, sin ubicación, vencimientos y columnas; vuelve a página 1 sin cambiar stock ni selección.
- Estilos únicamente de pantalla, con tokens existentes. Pruebas sintéticas de teclado, borrador, ISV, FEFO y ancho móvil.
- Próxima fase: clientes, proveedores y compras.

### Corrección posterior: ISV en POS
El resumen, cobro e impresión de ventas POS muestran el impuesto calculado sobre la base neta con la tasa vigente del producto. Se conserva un aviso únicamente para precios marcados con impuesto incluido o tasas inválidas. Los recibos nuevos de ventas gravadas muestran subtotal, descuento e ISV sin alterar el diseño almacenado.

## Fase 3 — Clientes, proveedores y compras (Testing)
- Directorios con la misma barra de búsqueda, contador accesible y acción de alta; F2/Esc/limpiar. Búsqueda de clientes y proveedores por palabras sin tildes, código, documento y contacto. Identidad y validación de duplicados no cambian.
- Formularios de proveedores usan la estructura visual de clientes (identificación, contacto, notas, estado, pago, acciones). El alta rápida conserva su diálogo nativo y confirmación de guardado. Filas accesibles con teclado.
- Compras: búsqueda de catálogo e historial con controles compartidos, coincidencias del proveedor sin tildes, reinicio de paginación y resumen alineado; las búsquedas no modifican el carrito. No cambia la búsqueda RPC de historial, reglas de compras, lotes ni cálculo de ISV.
- Próxima fase propuesta: Finanzas (CxC, CxP, caja y reportes financieros) con especial atención a estados y acciones irreversibles.

## Fase 4 — Finanzas y caja (Testing)
- Cuentas por cobrar y pagar: buscador compartido F2/Esc, coincidencia de palabras sin tildes para descubrimiento (no modifica asociación de cuentas); estados y filtro de facturas, saldo estimado antes del registro y referencia de transferencia obligatoria señalada donde ya era exigida. Mantener acciones de impresión y confirmación reales.
- Historiales de gastos, ventas, cobros/pagos, movimientos y cierres con búsqueda y paginación; exportaciones de listas filtran los mismos registros. Cada sección conserva su consulta. No afecta importes, operaciones ni datos de formularios.
- Compras recibidas y reportes comparten controles de búsqueda. Reporte de resumen indica explícitamente que el texto solo afecta saldos por cobrar/pagar; limpiar filtros conserva tipo de reporte y configuración de catálogo. Cierres permiten buscar fecha/observación.
- Caja: un cierre confirmado se consulta con saldos, conteo y diferencia guardados; no se recalcula ni se confunde con el conteo de caja abierto. Otros movimientos netos se muestran juntos porque el registro no conserva entradas/salidas manuales por separado. Impresión y persistencia permanecen iguales.
- Próxima fase propuesta: Reportes especializados, Contabilidad y Configuración; auditoría visual de formatos y preferencias, sin cambiar reglas fiscales ni contables.


## Fase 5 — Contabilidad y Configuración (Testing)
- Navegación de subsecciones compartida, estado activo accesible y controles adaptables. Período contable con filtros comunes, restablecimiento y aviso de fechas inválidas.
- Diario, mayor y catálogo: búsqueda independiente sin tildes, F2/Esc y paginación. La búsqueda solo afecta la vista; los saldos e informes impresos conservan la totalidad de su ámbito original. Las tablas consolidadas conservan consultas y paginación del servidor.
- Borrador: indicador del cuadre de importes en centavos, etiquetas de línea y disposición móvil. La validación y persistencia del asiento no cambian.
- Configuración: búsqueda, filtros de rol/estado en cuentas registradas conservando ediciones abiertas; no cambian permisos o identidad. El diseñador advierte antes de abandonar un formato sin guardar hacia otra subsección y bloquea el cambio mientras guarda o carga imagen. Preferencias muestran estado de edición. Sin cambios de autorización fiscal, datos, plantillas de impresión, SQL ni producción.
- Siguiente fase propuesta: Reportes especializados, RRHH, Redes sociales, Notificaciones y revisión visual transversal, priorizando controles existentes.

## Fase 6 — Reportes especializados, RRHH, Redes sociales y Notificaciones (Testing)
- Reportes de tablas: paginación superior e inferior, búsqueda tolerante en las vistas existentes; impresión y CSV/Excel conservan todos los registros filtrados. Inventario y directorios actuales ya no presentan fechas que no afectan datos; exportación identifica consulta actual. Control fiscal conserva su motor. El catálogo y demanda mantienen sus paginadores específicos.
- RRHH: búsqueda F2/Esc independiente en personal, asistencia y permisos; filtros de estado, contadores y reinicio de página. No altera registros, roles ni autorización de escritura.
- Redes sociales: búsqueda de bandeja, etapa y canal, alta siempre disponible, selección conservada al filtrar; búsqueda del catálogo disponible completo y de clientes registrados. No agrega nuevos mecanismos de integración ni cambia estados, mensajes o inventario por filtrar.
- Notificaciones: buscador y filtros comunes, contador y alcance explícito de marcar todas. Estado de lectura y reglas de generación permanecen iguales.
- Estilos de pantalla compartidos; pruebas sintéticas del flujo y de descarga completa. Siguiente fase: auditoría transversal, accesibilidad, impresión física y pruebas operativas pendientes.


## Fase 7 — Auditoría UX transversal (Testing)
- Auditoría de geometría automatizada de la fase 6: 211 mediciones, sin exceso de ancho global ni acciones fuera de pantalla en los escenarios medidos. No sustituye la revisión en equipos reales.
- Paginadores compartidos: cambio de criterio o tamaño vuelve a página 1; si solo cambia la cantidad de registros, conservar página válida o ajustar a última. Anuncio de página únicamente arriba, botones de 44 px en pantallas pequeñas/táctiles.
- Filtros de columnas: entrada de búsqueda enfocada, coincidencias tolerantes a tildes y orden de palabras; Escape, aplicar y limpiar devuelven el foco sin desplazar la página. Cierre al salir de contexto, panel acotado al viewport visible y áreas táctiles ampliadas. F2 no desplaza foco desde menús y diálogos activos. No alterar reglas de datos, selección exacta de valores, orden ni impresión.
- Dos casos de regresión específicos, complementarios a los escenarios de navegador de fases anteriores. Pendientes de CI y de aceptación física.


## Fase 8 — Contrato visual transversal (Testing)
- Mantener los tokens de marca y tema actuales: papel/campo, tinta y borde, tipografía de controles 14 px, radio de control 7 px y altura estándar de 36 px (44 px en modo móvil).
- Búsqueda operativa: mismo campo compuesto, borde, radio, tipografía y estado de foco en las pantallas y diálogos. Mantener tamaño del escáner POS y las acciones especiales de cobro.
- Filtros: mismo tamaño de texto de controles que formularios, altura y radio compartidos; etiquetas y metadatos conservan jerarquía. Paginación compartida: altura y tipografía de control ordinario; iconos de fila conservan densidad.
- Campos de formulario etiquetados: mismo radio, fuente y altura mínima; sin alterar texto de etiquetas, indicadores de error, edición de tabla, selectores especiales ni formatos impresos.
- Regresión: contrato de búsquedas y filtros en las seis configuraciones del recorrido visual de navegador. Escritorio claro y móvil oscuro se incluyen además en el grupo prioritario de CI.
- Pendiente validar el nuevo commit y registrar el resultado. Producción intacta.


## Fase 9 — Superficies, encabezados y diálogos (Testing)
- Auditoría posterior a la fase 8: 281 mediciones sin desbordamiento global o de grupos de acciones; 155 pruebas completas aprobadas y 16 omitidas (run 50658825941). Diez diálogos examinados en escritorio oscuro y móvil claro: historial con radio de 10 px frente a 12 px del resto; superficies oscuras 21/33/31 y 27/42/39 en diálogos y tarjetas equivalentes.
- Tarjetas de operación ordinarias: papel de tema, radio 10 px y borde de tema; tarjetas semánticas, métricas, contenedores internos, menús emergentes y documentos de impresión conservan su diseño.
- Encabezados ordinarios de sección: 15 px, peso y tinta compartidos; metadatos 12 px. Diálogos: superficie común, radio 12 px, título 18 px (16 px móvil), descripción 12 px y cierre con radio de control común. No alterar sus dimensiones, scroll, foco ni comportamiento.
- Tablas: tokens de encabezados existentes de FarmiTable también en tablas ordinarias heredadas, sin cambiar geometría de columnas, importes ni documentos.
- Pruebas: contrato computado de superficies y encabezados en recorrido de seis tamaños/temas; contrato de ventanas secundarias de escritorio oscuro y móvil claro. Regresión prioritaria en CI; validación pendiente del nuevo commit.


## Fase 10 — Iconografía y distribución de acciones (Testing)
- Fase 9 validada: 155 pruebas completas aprobadas (16 omitidas), 301 mediciones sin desbordamientos globales/de acciones, 918 comprobaciones de superficies/títulos/encabezados y 48 de diálogos sin discrepancias; run 50661147501.
- Acciones de registro: cuadrado de 34 px y glifo de 16 px, centrados; radio 7 px y separación 6 px. Los directorios permiten salto de fila dentro de su celda para mantener los iconos y evitar solapamiento. No se altera la cuadrícula de cuatro acciones del inventario.
- Semántica: lápiz para editar, prohibición para desactivar (no papelera), confirmación para reactivar; guardar usa disquete en formularios equivalentes. La papelera conserva el significado de eliminar. Se mantienen nombres accesibles, estados deshabilitados y todas las reglas de negocio.
- Grupos de acciones de cabecera: alineación final, separación 8 px, ajuste de línea; iconos de 16 px y altura ordinaria 36/44 px. Acciones al pie de formulario mantienen el orden y las excepciones de la edición de producto, el escaneo, cierre, cambios de cantidad, impresión y pestañas.
- Pruebas específicas con inventario, clientes/CRM, proveedores y empleados con registros sintéticos, a distintos anchos; CI y preview pendientes.


## Fase 11 — Legibilidad personalizada y navegación (Testing)
- Inventario: la columna de cuatro acciones deriva su anchura del tamaño y separación de iconos compartidos, con espacio para padding y borde; 30/34/38 px según densidad. La tipografía de producto y metadatos sigue las preferencias de tabla. Se conserva el scroll local y la columna de vencimiento.
- Pestañas: título de control ordinario, indicador activo con color de foco contrastado, glifos de 16 px y contadores de 12 px. En móvil, objetivos táctiles de 44 px y submenús legibles. Al seleccionar un módulo o redimensionar el espacio de trabajo, la pestaña activa se revela exclusivamente mediante scroll horizontal de la tira, sin cambiar el foco ni desplazar el contenido principal.
- Regresión fase 10: el pie especializado de producto debe conservar su propia altura táctil incluso en móvil apaisado; se excluye del mínimo de altura de acciones ordinarias y se incluye la prueba completa de diálogo móvil en CI prioritaria.
- Pruebas con preferencias locales del usuario sintético y navegación móvil, incluida transición a 320 px y retorno a escritorio. No alteran registros ni permisos. Validación CI pendiente.


## Fase 12 — Botón universal (Testing)
- `FarmiButton` es el componente de acciones ordinarias: primario, secundario, contorno y peligro, en tamaños control e icono. Conserva las propiedades nativas de `button`, incluyendo el tipo de envío, accesibilidad, ref, manejadores y estados deshabilitados. El icono sin texto exige nombre accesible del consumidor.
- La variante de control usa tipografía de 14 px, radio de control, altura mínima 36 px (44 px en móvil, pantalla baja o puntero táctil); dentro de registros usa la densidad personal. Iconos de 16 px y botones cuadrados de 30/34/38 px según preferencia. Colores derivados del tema, foco visible, hover y deshabilitado compartidos, sin alterar documentos impresos.
- Migración de 440 instancias en 69 componentes, incluidos directorios, ventas/facturas, compras, pedidos, finanzas, reportes, RRHH, ajustes, modales, paginación y exportación. Se conservan clases heredadas de ubicación y estilos de impresión. Controles con función de escáner, selector de pago, pestaña, navegación, cantidad, cierre de ventana o equivalentes permanecen especializados y no se fuerzan al estilo de acción ordinaria. La capa de declaraciones importantes se limita a componentes explícitamente migrados, evitando una escalada de especificidad con estilos antiguos.
- Nueva comprobación de geometría, paleta, centrado, glifos y estados en 10 recorridos, claro/escritorio y oscuro/móvil, y editor de producto. La primera validación detectó los controles de descarga con iconos a ambos lados aún sin migrar; se incorporan junto a la búsqueda de imagen y recepción de transferencia. Nueva validación pendiente; no modificar producción.

- Revalidación inicial de 10 módulos de escritorio y catálogo aprobada; la comprobación del editor encontró un color intermedio en el botón anterior al abrir diálogo. Se unifican transiciones de color (150 ms y respeto de movimiento reducido); la prueba espera sus estados finales y mide únicamente controles dentro de la ventana. Nueva CI pendiente.
