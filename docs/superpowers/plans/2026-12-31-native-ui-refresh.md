# Actualización compatible de Farmi Native

**Objetivo:** primer candidato de interfaz offline que adapta las mejoras de Testing compatibles con el piloto actual, sin habilitar cobros, facturación fiscal ni modificar PostgreSQL.

**Base exacta:** c9782c7dc5aa9fab2025c8a516e044f0f670ac09; referencia web 91f17b541dd52a9e6b4dc5b6486bd8e0a21eca00 (solo diseño; no fusionar backends). El ejecutable sirve native/ui/{index.html,ui.css,ui.js}; no sirve el React de Testing. El mecanismo de actualización UI-only verifica el plan SQL idéntico, firma y respaldo, activa de forma reversible.

- [x] Reproducir en Chromium aislado que POS no consulta la caja al entrar. Probar cancelación, bloqueo de simulación, apertura ficticia, reconsulta, historial separado y expiración de sesión.
- [x] Reutilizar el diálogo de caja y endpoint local autenticado /erp/cash/current, validar respuesta y comprobar turno antes de simular; no cambiar las restricciones comerciales ni exponer nuevas rutas. Conserva idempotencia de apertura y confirmación ficticia.
- [x] Aplicar estilo compacto ejecutivo verde, controles comunes, catálogo POS de filas compactas y foco visible sin tocar formatos impresos, identidad ni flujos.
- [x] Asegurar compatibilidad de plan, verificar JavaScript, pruebas unitarias y recorrido dirigido; adaptar el CI Windows al nuevo flujo, y publicar exclusivamente rama candidata para revisión.
- [x] No generar una clave operativa de firma, paquete no autorizado, migrar datos reales ni modificar la rama Native histórica. Para liberar: CI Windows verde sobre revisión exacta, firma/custodia autorizada, respaldo/restauración verificados e instalación supervisada en PC.

**Límites:** la integración transaccional de ventas reales, turnos por vendedor, caja real, sucursales, fiscal y toda funcionalidad exclusiva del servicio Supabase requieren portabilidad y pruebas backend separadas; no se habilitan en este candidato. Este cambio no transforma el piloto Native en ERP comercial.

**Incluido:** alertas reales de existencias locales (agotados/bajos), agrupadas con contadores y enlace al filtro correspondiente; no se inventan alertas de caducidad, fiscalidad ni lectura global. Recuento de billetes y monedas en arqueo, que envía únicamente el total validado por la API existente.

**Evidencia local:** 29 pruebas de Node verdes; navegador Chromium con API ficticia, cero solicitudes externas, apertura/esc/cash check, conservación de borrador, cierre por billetes calculado y rechazo de fracciones, navegación de alertas. Se generó y verificó efímeramente un paquete de los tres archivos contra el plan SQL de la base exacta: 77f9d75d7c07052700ab50bf94bfbf40fe0ab41ec81ee8f50522c321175fdbbe. No se distribuye la firma de ensayo.

**Siguiente puerta:** CI Windows completo, revisión de las pruebas y compatibilidad con la instalación real; comprobación de clave pública de firma/custodia y versión instalada. La PC Windows no está conectada. No reemplazar archivos manualmente ni usar firma de ensayo.
