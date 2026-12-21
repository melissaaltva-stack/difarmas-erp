# Farmi Testing · Sistema visual de operaciones

## Alcance y supuestos

Farmi es un ERP web en React, TypeScript y CSS para farmacia. Se priorizan caja, revisión de existencias y gestión de clientes y proveedores. Se supone que el personal alterna entre teclado, ratón y pantallas táctiles. No se dispone de mediciones de tiempo por tarea ni entrevistas. La simulación usa datos locales ficticios. Se mantienen los permisos, el orden personal de navegación, las preferencias de densidad y la impresión.

## Cinco hallazgos de la revisión del código

1. El borde de campo y la línea divisoria compartían color. En oscuro, #344840 sobre #101b19 apenas delimitaba la entrada. Ahora los controles tienen un token de contraste propio.
2. La carga diferida en App.tsx usaba un icono y estilo en línea. Tras 200 ms se muestran tres líneas de reserva con nombre accesible, sin destellos de texto.
3. El listado de clientes usaba las clases de existencias para representar clientes activos e inactivos. Ahora el estado tiene texto y tono propio. Inactivo es neutro.
4. La tabla compartida delegaba todos los resultados vacíos y errores a cada vista. El contrato opcional conserva las cabeceras y distingue espera, ausencia y fallo.
5. Los botones no tenían una propiedad de carga ni indicador común de pulsación. Ahora loading impide dobles envíos, mantiene la etiqueta y expone aria-busy. La pulsación añade un contorno interior.

## Composición

La plantilla mantiene navegación, título y sincronización arriba. El contenido sigue el orden título de tarea, acción primaria, filtros, resultados y paginación. En Clientes se conserva la búsqueda, se nombra la tabla y se separa el estado del límite de crédito. Alinear cantidades a la derecha con data-numeric, conservar ceros iniciales en códigos y permitir copiar registros completos. Para logs, usar pre con scroll local, sin elipsis sobre el diagnóstico.

En Configuración → Apariencia → Estados de inventario, «Simular consulta de inventario» abre un diálogo de prueba. Las opciones cambian la presentación, sin llamadas de negocio. «Sin coincidencias» propone cambiar el código. «No se pudo consultar» indica un fallo y evita presentar cero unidades como resultado.

| Nivel | Componentes y API |
|---|---|
| Átomos | FarmiInput, FarmiSelect y FarmiTextarea conservan tipos, ref y atributos HTML. FarmiButton admite primary, secondary, outline y danger, tamaños control o icon y loading. FarmiBadge admite neutral, info, success, warning y error. |
| Moléculas | FarmiFieldGroup une label, error y descripción por ID. FarmiFeedback recibe state y message. FarmiLoading admite showLabel. |
| Organismos | FarmiTable acepta feedback y columns para cubrir el ancho del cuerpo. Pasar thead directo y conservar los filtros al recuperar los datos. FarmiStatusPreview usa dialog nativo con showModal, título, Escape y cierre explícito. |
| Plantillas | App conserva navegación, permisos y espacios de trabajo. PersonalPreferences agrupa controles, muestra de diseño, simulación y organización del menú. |

## Tokens

Fuente de valores en [farmi-design-system.css](../src/farmi-design-system.css). El prefijo de la tabla es --farmi-. Los colores de marca parten del acento elegido. Usar los pares de fondo y tinta juntos.

| Función | Variables |
|---|---|
| Primario | ui-action, ui-action-hover, on-action, ux-focus |
| Neutros | ui-paper, ui-field, ui-ink, ui-caption, ui-line, control-line |
| Éxito, advertencia, error e información | ux-success, ux-pending, ux-error, ux-info con sufijos -ink y -bg |
| Tipo modular aproximado ×1,125 | ui-meta 12, list-cell-font 13, ui-font 14, ui-section 16, ui-heading 18 px |
| Lectura | weight-body 400, weight-label 600, weight-title 700, leading-tight 1,3 y leading-body 1,5, numbers para cifras tabulares |
| Ritmo | space-1 a space-6 para 4, 8, 12, 16, 20 y 24 px |
| Superficies | control-radius, card-radius, modal-radius, stroke, ui-shadow, ui-dialog-shadow, scrim |
| Movimiento | motion de 150 ms. El botón respeta la reducción de movimiento. Los esqueletos son estáticos. |

## Contrato de estados

Los estados de interacción se aplican al control operable. Un contenedor de lectura o un badge informativo no recibe tabulación, cursor de enlace ni efectos de pulsación. Esta matriz guía la migración de pantallas heredadas.

| Estado | Campo | Tabla | Botón | Modal | Badge |
|---|---|---|---|---|---|
| default | Etiqueta persistente | Cabeceras y unidades | Verbo concreto | Título y salida | Texto e icono según tono |
| hover | Borde destacado | Resaltar fila | Fondo de variante | Solo controles internos | Estático |
| active | Cursor y selección nativa | Selección explícita si aplica | Contorno interior | Acción pulsada | Estático |
| focus-visible | Anillo y etiqueta | Foco en filtro o acción | Anillo de 2 px | Foco interno y retorno al abrir/cerrar | Sin foco propio |
| disabled | disabled nativo | Deshabilitar acciones, conservar lectura | disabled | Mantener salida disponible | Tono neutro y motivo |
| loading | Reservar sitio con FarmiLoading o bloquear durante la consulta | aria-busy y esqueleto | loading y verbo en curso | Esqueleto en el cuerpo, título estable | Sustituir por reserva, nunca éxito anticipado |
| empty | Campo vacío con etiqueta | Explicar filtro o primer registro | Ocultar si no aplica, nunca sin nombre | Proponer siguiente paso | «Sin estado» si se desconoce |
| error | aria-invalid y aria-describedby | Mensaje recuperable en cuerpo | Conservar acción y explicar fallo | Mantener borrador y cierre | Texto explícito, icono y tono error |

## Adaptación y gobierno

- Desde 1025 px usar separación amplia. Entre 761 y 1024 px reducir márgenes. Hasta 760 px o con puntero grueso, controles comunes de 44 px. A 480 px o menos, apilar las acciones finales del diálogo. El menú conserva sus límites de 560 y 760 px según modalidad.
- No añadir colores literales fuera de tokens ni tamaños en línea. Reutilizar componentes y modificar el contrato común antes de crear una variante. No añadir dependencias para resolver un ajuste de CSS.
- Una acción primaria por tarea. Evitar usar danger para cualquier alerta. Nombrar los iconos accionables, asociar errores y mantener Escape, Tab, Mayús+Tab y retorno del foco. Evitar insertar controles interactivos dentro de badges.
- No reemplazar datos ausentes por cero, ocultar identificadores ni usar color como único indicador. No sobrescribir los estilos de impresión o la densidad elegida.
- Antes de integrar, ejecutar npm run check:design, npm run build y las pruebas de navegador de diseño sobre el entorno sintético. Revisar temas, zoom al 200 %, teclado y lectura asistida. Exigir 4,5:1 para texto normal y 3:1 para límites esenciales. Las pruebas automáticas de contraste cubren una muestra y no certifican la aplicación completa.
