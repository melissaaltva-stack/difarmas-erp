# Farmi Testing — auditoría profesional de diseño y usabilidad
**Fecha:** 25 de diciembre de 2026 (Honduras). **Base:** 8f19d0a, tres temas A Petróleo ejecutivo, B Claro minimalista y C Oscuro profesional. Sin cambios en producción ni datos comerciales.

## Alcance y método
- Inspección de 34 rutas principales/subpáginas en A escritorio (1440 px), B tableta (768 px), C móvil (390 px). Todo con backend y datos sintéticos, cero escrituras comerciales.
- Auditoría del sistema de diseño existente: controles, botones, superficies, tablas, paginación, formularios, navegación, adaptación de viewport y modales. B se recorrió adicionalmente en escritorio y móvil.
- Contraste calculado para texto DOM visible sobre fondos sólidos efectivos: 4.5:1 texto ordinario y 3:1 texto grande. Se excluyeron fondos de imagen/gradiente no evaluables automáticamente y controles deshabilitados. Es diagnóstico dirigido, no certificación de accesibilidad.
- Se revisaron nombres de controles por DOM como diagnóstico y se comprobaron nombres accesibles reales de las formas corregidas con Playwright. Los tamaños internos de los campos compuestos requieren interpretar su contenedor y el espacio circundante.

## Hallazgos y corrección
| Prioridad | Hallazgo | Solución |
|---|---|---|
| Alta | En modo oscuro, etiquetas de facturación, pedidos y cotizaciones tenían contraste de 1.83–2.34:1; total POS/Compras 2.69:1, encabezado de compra 1.24:1. | Estados y etiquetas ahora dependen de los tokens accesibles de la paleta. Se mantiene la semántica fiscal y contable. |
| Alta | Pedido tenía etiquetas visuales sin asociación; múltiples borradores duplicaban el identificador de cliente. Gasto tenía campos sin nombre explícito. | IDs únicos por editor, etiquetas asociadas, nombres accesibles de gasto y categoría. Sin cambios en guardado. |
| Alta | El buscador compartido de clientes y el de POS no admitían flechas ni indicador de opción activa. | Flechas y Enter para selección explícita en POS, facturación, pedidos, cotizaciones y Farmi Móvil; Escape cierra sin seleccionar, foco permanece en campo, opción activa anunciada y visible. Se conservan reglas de cliente ocasional, precios y permisos. |
| Media | Texto auxiliar demasiado tenue en estados vacíos, filtros, filas, cierres, advertencias de facturación y contabilidad. | Capa común screen-only de contraste/legibilidad. Mantiene avisos, jerarquía y colores semánticos. |
| Media | Controles de filtros de columnas y banda de vencimientos tenían área visual reducida. | Objetivos mínimos de 24 px, ampliación móvil de filtros; la etiqueta de columna no abre el desplegable. |
| Media | La alternativa B debía validarse fuera del Dashboard. | Contratos visuales extendidos al tema B en las 34 vistas de escritorio y móvil; regresiones de ventanas secundarias. |

## Medición comparativa
| Perfil | Rutas | Texto medido antes | Grupos de contraste bajo antes | Después |
|---|---:|---:|---:|---:|
| A escritorio | 34 | 2821 | 70 | 0 |
| B tableta | 34 | 1277 | 71 | 0 |
| C móvil | 34 | 1297 | 63 | 0 |
| **Total** | **102** | **5395** | **204** | **0** |

La reevaluación midió 5394 fragmentos; 70 no pudieron evaluarse automáticamente por fondo no sólido. Los 21 hallazgos de nombre de campo en tres perfiles bajaron a 0 en el diagnóstico. Se redujeron los objetivos pequeños identificados de 19 a 3, correspondientes únicamente al input interior compuesto de búsqueda POS en los tres perfiles; su ancho y espaciado no se modificaron para conservar la geometría de escaneo. Los hallazgos son agrupaciones repetidas por pantalla/perfil, no 204 defectos independientes.

**Pruebas después del cambio:** build sintético, 749 unitarias, contrato de diseño, 10 recorridos dirigidos (compra y lote, paginador, precio POS/estándar/cotización/pedido, registro cliente, tres temas, etiquetas y contraste, flechas de cliente), y tres barridos completos de diagnóstico. Todas aprobadas. Tras unificar también la selección POS, la compilación final y 749 unitarias pasaron; ocho recorridos finales, incluidos POS y facturación con opciones de cliente en modo oscuro, selección por flechas, precios y etiquetas, aprobaron sin escrituras comerciales reales. Además, geometría de 34 rutas en B escritorio/móvil y C móvil, diez diálogos secundarios B móvil y C escritorio aprobados; la primera captura C escritorio agotó el tiempo de captura local, superada al repetir sin otros trabajos concurrentes. No se cambió lógica comercial, SQL, permisos, correlativos, fiscalidad, historial ni impresión.

**Pendientes de aceptación:** revisión con usuarios reales, pantallas físicas, impresión real y preferencias de cada operario. Las capturas y datos de esta auditoría son ficticios. Verificar CI del commit de auditoría antes de concluir liberación. No promover a producción.

### Reproducir
`npm run test:browser -- --grep 'professional design audit -|visual system desktop-minimal|visual system mobile-minimal|secondary windows mobile-minimal'`. Para barrido diagnósticos: `FARMI_DESIGN_AUDIT=1 npm run test:browser -- --grep 'professional design audit diagnostics'`, siempre con build Vercel sintético y sin credenciales reales.
