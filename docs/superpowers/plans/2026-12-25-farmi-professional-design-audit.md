# Auditoría de diseño/ingeniería solicitada por Melissa

**Alcance:** seguridad de la experiencia de uso, consistencia de componentes, contraste y legibilidad, navegación/teclado, geometría móvil/desktop, formularios, filtros/tablas, estados y modales; temas A/B/C. Base 8f19d0a de Testing ya READY. No cambiar datos, fiscalidad, permisos, reglas comerciales, ni producción. Preservar tema elegido y preferencias independientes por usuario.

1. Reusar contrato visual probado en A escritorio y C móvil para visitar todas las rutas principales y subpáginas en B escritorio/móvil. Comprobar superficies, controles, encabezados, geometría de documentos, ventanas y ancho del documento.
2. Inspeccionar texto visible y controles de las pantallas operativas con datos ficticios (ventas, facturas, pedidos, inventario, clientes, compras, proveedores, finanzas) en tres temas. Medir contraste de texto con fondo sólido efectivo, detectar etiquetas sin nombre y objetivos diminutos (diagnóstico, no declarar incumplimiento sin revisar excepciones); confirmar problemas reproducibles visualmente.
3. Corregir desde el componente compartido o área específica, sin cambios masivos de geometría ni alteración de cálculos. Añadir regresión para cada problema, auditoría de estilos y pruebas de interacción.
4. Documentar evidencia y priorización. Desplegar únicamente rama Testing después de compilar, unitarias y pruebas sintéticas. Verificar CI, preview y producción intacta; indicar límites de aceptación en sesiones reales e impresión física.
