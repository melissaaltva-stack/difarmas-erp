# Farmi — registro de continuidad
Actualizado: 2026-12-08 (America/Tegucigalpa).
Este archivo es el punto de partida para continuar Farmi desde cualquier chat. Consultar el HEAD de la rama y la evidencia actual antes de modificar código: el registro puede quedar desactualizado. Actualizar este mismo archivo al finalizar cada bloque de trabajo.

## Intervención del 8 diciembre: validación y auditoría repetida
- HEAD de código comprobado: 7870eb08f2971e0fe7497ca220d452f3f8c1e60f. Build, seguridad DB, integración selectiva y comparación de rendimiento anterior exitosos (runs 48123380037, 48123379614, 48123380041, 48123379737). Browser smoke 48123379691 aún en ejecución al consultar; comprobar resultado. Menú 0915218: todos los workflows reportan success, incluido Browser smoke 48121777791. Formulario principal: Browser smoke 48104854819 completado con success.
- Preview confirmado READY del commit 7870eb08: https://difarmas-dg18twfmn-melissaaltva-2389.vercel.app (dpl_gHoJweSCmvEn3BdLH3oVisKzvjCs, target preview). El bloqueo histórico de cuota ya no impidió este despliegue. Producción READY sigue en main 0b74b46c5634a6d47c3b815d7bf5bb0d494e2342, dpl_4J1QDxCTPdYD2F5GjJSVDaiGFt1a. No tocar producción ni cambiar variables/planes.
- Se amplió exclusivamente la infraestructura de pruebas de rendimiento: 5 ejecuciones independientes por variante (base, lectura optimizada y lectura + compra incremental), un worker, latencia simulada de escritura 35 ms + transferencia 10 Mbps, bytes JSON reales de la solicitud, tiempo antes de interceptación, hasta respuesta lista y posterior hasta confirmación visible. No equivalen a tiempo puro CPU ni a latencia real. CI publica mediana/mínimo/máximo y exige 5 muestras válidas. Fixture sintético de 1754 productos y sin historial grande. Mock incremental reconstruye adiciones de historial, comprueba revisión inicial y rechaza duplicados; prueba conflicto sin reintento, stock, compra, movimiento, costo y deuda únicos. No se modificó código comercial ni DB.
- PENDIENTE: consultar ejecución del nuevo commit (performance, browser, build, DB, integración), corregir cualquier fallo antes de declarar éxito. El mock no sustituye pruebas de contrato SQL; faltan comparación con historiales grandes, FEFO/concurrencia incremental y sesiones reales autorizadas en Farmi-testing. No afirmar aceleración hasta obtener muestras y evidencia. Actualizar registro con resultados.

## Última intervención: retirar asistentes IA de Ventas / POS
- Se retiró la tarjeta PharmacyAssistant (consultas OpenAI) de POS y se excluyó Ventas / POS del asistente administrativo flotante de App. Se conservan las fichas farmacológicas de referencia (openFDA/datos registrados, no IA), los asistentes de Facturación estándar y el módulo Asistentes IA.
- Añadida prueba de navegador para ausencia de ambos asistentes IA en POS, conservación en Facturación y navegación. Confirmar compilación, ejecución E2E y preview READY. Producción intacta.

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
- Preview verificado READY: https://difarmas-80xv0ltfq-melissaaltva-2389.vercel.app (despliegue dpl_H37eAsXxnP47o8Jpzfo5t4tokyKW, commit 1c48f8bd164417062b7fbbc217fcb8176dfae72a).
- Último commit de código/pruebas conocido: 6266f835e2df8d7544efd7f0ad5c63e029177d5b (corrección de instalación en auditoría). El commit de este registro es documental.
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
1. Investigar recepción de compras (74→304 ms) y cobros (115→131 ms), sin alterar producción. Repetir mediciones con varias muestras independientes en condiciones equivalentes; medir mediana y dispersión, fases (cálculo cliente, solicitud/confirmación, render) y bytes de solicitudes de escritura. Añadir latencia de escritura controlada y verificar que no se duplican transacciones.
2. Ampliar el backend simulado para soportar el RPC incremental de compras y activar ese flag únicamente en la prueba optimizada correspondiente. Comparar por separado efecto de lectura y escritura incremental; validar lotes FEFO, conflictos de revisión, pago a crédito y conciliación de existencias, sin relajar validaciones. Revisar si la discrepancia se explica por esperas de Playwright o rehidratación, no asumir causa.
3. Medir sesiones reales de Farmi-testing cuando se disponga de acceso de prueba autorizado (sin pedir credenciales sensibles en el chat); evaluar carga fría/caliente, navegación, cobro, guardado y compras. No etiquetar los tiempos simulados como reales.
4. Si todo se valida, conservar un enlace preview READY y entregar evidencia; solicitar aprobación explícita antes de cualquier cambio en producción. Actualizar este registro.

## Cómo continuar
En un chat nuevo: «Continúa Farmi desde el archivo FARMI_CONTINUIDAD.md de la rama feat/orders-page-multidrafts en GitHub. Comprueba los resultados más recientes, ejecuta el siguiente pendiente y actualiza el registro. Producción intacta».
