# FARMI — Visual consistency review

Scope: existing ERP, original branch, screens only. No database or business changes.
A legacy stylesheet contains more than 1,300 important overrides and duplicate component rules. The shared screen-only stylesheet establishes a reviewable common layer while preserving module-specific field widths and printing.

| Primitive | Contract |
|---|---|
| Typography | 14px body/controls; 12px metadata and table headers; 16px sections; 18px headings; 22px key amounts |
| Spacing | 4/8/12/16/20px; consistent page gutters, form gaps, action gaps |
| Cards | 12px corners, restrained border/shadow |
| Controls | 36px standard minimum; icon button 34px and centered 16px icon; mobile 40–44px actions |
| Windows | 14px corners, viewport-bounded; preserve specialized widths (including invoice and collection windows) |
| Color | configured FARMI accent, semantic warning/destructive states, dedicated dark surface/field tokens |
| Search | one visible outline; transparent inner input |

Playwright tests collect computed measurements and screenshots for 17 routes, light/dark desktop and light mobile, plus product modal. Synthetic data only. Initial audit is pending CI and rendered review; do not claim physical printers or every individual modal verified. Keep previously requested invoice field dimensions and responsive behavior; prioritize findings from captured screens before adding more exceptions.

## Visual findings and corrective iteration
CI 5d506a5: 10/10 tests (7 functional + 3 visual route runs), 54 screenshots/measurements; no page-level horizontal overflow. Actual images showed Dashboard company cards touching page edges, dark inventory shortcut backgrounds remained pale due to impossible selectors, mobile header title clipped, and product editor actions partially cropped with hidden scrollbars. Corrective iteration moves operational Dashboard before grouped company controls; adds 12px grid gap, stacked responsive filter labels, dark shortcut/notification colors, a two-row mobile header and visible/sticky product editor actions. Additional visual assertions cover these issues. Revalidation pending. No data or business changes.

## Ventanas secundarias
62b6c0e: 4/4 checks y 10/10 browser aprobados; capturas revisadas confirman correcciones de Dashboard, accesos oscuros, título móvil y footer del editor de producto. Nueva iteración normaliza bordes, títulos, separación de campos, contraste y límites de viewport en clientes, proveedores, devolución de venta/compra, CxC, caja, historial y RRHH. Se conserva el tamaño solicitado 840×556 del acceso CxC en escritorio, se elimina zoom interno .88 para conservar escala de texto. Pruebas nuevas con datos ficticios abren/cierran 9 ventanas en escritorio oscuro y móvil; pendientes de CI. No se registra ninguna operación comercial.

## Tablas, buscadores y ventanas móviles
fa944b8: compilación y PostgreSQL aprobados; 11/12 browser. Nueve ventanas de escritorio oscuro abiertas/cerradas, 2 medidas en móvil. Fallo real: la cabecera interceptaba clic de cierre de proveedor en móvil. Capturas mostraron devolución vacía demasiado alta, texto centrado/negrita en campos y tarjetas CxC pegadas. Se ajustó capa de modales, altura de devolución, alineación de campos, buscadores, filtros, paginación y acciones. La captura de cierre de caja anterior fue de Suspense, no de formulario cargado: se añade espera de contenido real y selección de cliente ficticio CxC. Revalidación pendiente.

## Revalidación 7d2dd82
11/12 browser, compilación y PostgreSQL aprobados. Las 9 ventanas móviles completaron apertura/cierre sin escrituras; el cierre de proveedor ya no queda bajo la cabecera. La prueba de escritorio oscuro se detuvo en devolución: altura 868 px frente a objetivo 760 px por mayor especificidad del selector genérico de diálogos. Se corrige especificidad, se añade comprobación del contenido de cierre y se ajusta contraste de métricas de caja, capa de asistente flotante y métrica impar CxC móvil. Nueva validación pendiente.

## Validación integral 63b61ac
4/4 checks aprobados, 12/12 Chromium, 72 capturas/mediciones (17 rutas en 3 configuraciones, 3 editores de producto, 18 ventanas secundarias), ninguna salida horizontal de página. 18 ventanas secundarias abiertas/cerradas; CxC 840×556 escritorio, cierre de caja con contenido cargado. Revisión de capturas: devolución sin factura todavía muestra espacio innecesario debido a align-self:stretch !important heredado. Ajuste final: centrado real, altura según contenido, métricas de caja y encabezados alineados. Se añade comprobación de devolución vacía <=400px y detalle de factura seleccionada en escritorio oscuro y móvil sin registrar operación. Pendiente de CI de este último ajuste. No se modifica base de datos, precios, inventario ni producción.

## Corrección por observación del usuario: superposición en inventario
La última columna de productos tenía posición sticky y ancho máximo 116px pese a tres botones con tamaños mayores; al desplazarse cubría vencimiento. Se sustituye por una columna real de 144px sin superposición, vencimiento independiente 144px, acciones en una cuadrícula de tres iconos 34px con separación 6px, tabla dentro de su propia región desplazable y encabezado/paginación fuera del scroll. Se conserva la acción Fraccionar con etiqueta accesible y tooltip. Lotes/Kardex tienen sus propios contenedores desplazables y fechas con ancho mínimo. Nueva prueba con filas largas y cifras grandes en 1440/1280/1024/768/390px, geometría antes/después de desplazarse y apertura/cierre de edición; fixtures de lotes/Kardex en 1280/390. No se guarda ninguna operación. Pendiente CI; no extrapolar aprobación al resto de tablas sin probarlas.
