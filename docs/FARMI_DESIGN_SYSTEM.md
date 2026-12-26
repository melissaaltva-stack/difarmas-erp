# Sistema de diseño Farmi

Fuente única de tokens de superficie, color, tipografía, espaciado, radio, acciones, campos y densidad: `src/farmi-design-system.css`. Las preferencias de color, tema, densidad, tamaño de tablas y descripciones se mantienen.

- Usar FarmiButton para acciones primarias (guardar, confirmar), secundarias (consultar, cancelar), peligrosas e iconos accesibles.
- Usar FarmiInput, FarmiSelect y FarmiTextarea para campos editables. No introducen nodos extra y mantienen semántica, refs, validación, teclado, autocomplete y selectores.
- Usar FarmiTable, FarmiFilters y SectionNavigation para listados y navegación. Mantener acciones principales claramente diferenciadas de filtros y pestañas.
- No duplicar reglas globales en CSS de módulos. Los estilos operativos específicos conservan la geometría de POS, escaneo, editores de líneas, documentos, impresión y navegación. Excepciones deben documentarse.
- Pantallas estrechas: campos y acciones de altura 44 px, texto de entrada 16 px, filtros flexibles, casillas de 20 px; tablas conservan su densidad individual. No recortar contenido ni esconder operaciones esenciales.
- Descripciones de páginas y ventanas son opcionales; etiquetas, errores, avisos de seguridad y datos nunca deben ocultarse.
- Configuración > Apariencia > Vista previa del diseño contiene controles de demostración sin conexión a datos.
- Ejecutar npm run check:design y npm run test:browser antes de promover una versión. La prueba de diseño cubre cinco anchos de pantalla, dos temas, interacción local y cero guardados de datos comerciales.

## Lenguaje visual Modular (Testing, 26 dic 2026)
Se adapta el diseño SaaS de Modular sin sustituir la marca de Farmi: Inter local para operación y DM Sans para títulos e indicadores, radios comunes 10/14/16 px (control/tarjeta/diálogo), relieve suave, navegación con selección marcada, pestañas y paginación con superficies coherentes, mayor jerarquía y márgenes en escritorio amplio. Se respetan las tres paletas aprobadas A petróleo, B minimal y C profesional oscuro, sus colores semánticos y preferencias por usuario. Las fuentes se entregan localmente con sus licencias OFL, sin terceros. Los cambios se limitan a estilos de pantalla; no se modifica el esquema, información, cálculos, documentos impresos ni comportamiento de los controles.
