# Farmi web — Validación operativa del POS e impresión

Fase 79 · 15 diciembre 2026 · Rama feat/qa-farmi-81-revalidation

## Alcance y puerta de inicio

Pendiente de ejecución física. No equivale a aprobación de Producción, Testing ni de emisión fiscal SAR. El ensayo requiere un despliegue aislado de la revisión candidata y una base desechable exclusivamente sintética, con cuentas de prueba y acceso restringido. No usar la conexión de Producción ni la de Farmi Testing. Verificar el identificador de proyecto de destino y las variables de conexión sin copiar claves al registro. Si no se puede demostrar el aislamiento, detener el ensayo.

Usar autorización ficticia, documentos internos con su leyenda de no autorización SAR y una impresora de prueba asignada explícitamente. No utilizar CAI, RTN, clientes, inventario ni documentos reales. No publicar ni transmitir los comprobantes. La fase anterior conserva el flujo: confirmar guardado antes de imprimir, sin reintento automático de venta o envío ambiguo.

## Condiciones comparables

- Registrar revisión Git, fecha/hora local, navegador, versión de QZ Tray, clase de impresora, formato, tipo de conexión, número de líneas y estado frío/caliente.
- Usar 1754 productos sintéticos, 255 imágenes adicionales, historial sintético de 2000 ventas y 2000 movimientos cuando la carga se haya preparado y validado. Si el entorno contiene otra cantidad, anotarla; no mezclar resultados.
- Comparar revisión anterior y candidata solamente si ambas están disponibles en entornos aislados equivalentes. Mantener equipo, impresora, datos iniciales, configuración, tamaño de carrito y conectividad. No reutilizar un correlativo de una venta ya confirmada.
- Tres carritos de 1, 5 y 20 líneas simples sin FEFO ni ISV; probar también las rutas de crédito, mixto, FEFO e ISV según sus reglas (no considerar estas rutas equivalentes al delta simple).
- Para cada combinación comparada: 1 calentamiento y 5 muestras calientes por versión; registrar por separado 3 arranques fríos si son operativamente posibles. Alternar versiones o bloques de mediciones cuando sea posible. No mezclar rutas de impresión directa y navegador.
- No desactivar validaciones ni rebajar seguridad del certificado para obtener mejores tiempos. No medir con una venta repetida como si fuera una nueva operación.

## Matriz de aceptación

| ID | Caso | Resultado exigido | Estado inicial |
|---|---|---|---|
| O01 | POS efectivo, ticket térmico | Una venta confirmada, un correlativo, stock y movimiento correctos; una salida física por copia configurada | Pendiente |
| O02 | POS transferencia, carta | Misma consistencia, papel y márgenes configurados | Pendiente |
| O03 | Doble clic en Confirmar cobro durante petición | Una venta, sin duplicar movimientos ni correlativos | Pendiente |
| O04 | Desconectar antes de confirmar guardado | No imprimir factura no confirmada; conservar posibilidad de verificar historial | Pendiente |
| O05 | Respuesta de guardado perdida o ambigua | Verificar historial y revisión antes de repetir; no reenvío automático | Pendiente |
| O06 | QZ Tray desconectado después del guardado | Venta permanece guardada; mensaje de fallo de impresión; no volver a cobrar | Pendiente |
| O07 | Impresora seleccionada no disponible | No redirigir a otra cola automáticamente | Pendiente |
| O08 | Reimpresión explícita desde historial | Mismo documento, sin otra venta, correlativo ni descuento de stock | Pendiente |
| O09 | Cambio de sesión durante preparación fiscal | Rechazo de documento de otra cuenta según controles vigentes | Pendiente |
| O10 | Facturación estándar gravada | ISV, descuentos, total, número y documento interno correctos | Pendiente |
| O11 | POS con producto FEFO | Lote autorizado, kardex y stock consistentes; no forzar ruta delta simple | Pendiente |
| O12 | Agotamiento de rango ficticio compartido | POS y estándar impiden nuevo número; sin alteración comercial | Pendiente |
| O13 | Ticket con varias líneas, logo y texto largo | Altura correcta, sin cortes, pie completo ni alimentación artificial excesiva | Pendiente |
| O14 | Pago mixto y crédito | Importes, cambio o saldo por cobrar correctos, sin duplicados | Pendiente |

## Evidencia y tiempos

Para cada intento registrar identificador de caso, revisión, condición, formato, líneas, muestra, fecha/hora, validación, guardado, formato de factura, tiempo hasta preparación de factura, conexión/autorización QZ, generación HTML, medición térmica, envío QZ, proceso total de impresión, tiempo externo desde confirmar hasta salida física, resultado funcional y observación. Todas las duraciones en ms; convertir los segundos mostrados en pantalla multiplicando por 1000. No asignar cero a datos no disponibles: dejar vacío. El tiempo externo puede tomarse con cronómetro; no equivale a una medición interna precisa.

La preparación térmica y la conexión son concurrentes: no sumarlas. La duración de envío QZ no confirma impresión física; el tiempo del diálogo del navegador puede incluir interacción humana. El diagnóstico QZ detallado existe tras resolución satisfactoria, no atribuirlo a intentos fallidos. No registrar tokens, certificados, credenciales, CAI real, nombres de pacientes/clientes ni contenido de documentos reales.

Para comparar, usar la mediana de muestras calientes exitosas por ruta, versión y tamaño de carrito. Registrar mínimo y máximo, recuento de fallos y datos faltantes. No eliminar muestras lentas por conveniencia; informar interrupciones externas por separado. Reducción porcentual = 100 × (mediana anterior - mediana candidata) / mediana anterior. Si falta una de las versiones, reportar medición descriptiva, no mejora.

## Criterios de liberación

Todos los casos funcionales aplicables deben tener evidencia y aprobación; cualquier duplicado, pérdida de inventario, impresión sin confirmación o cruce de sesión bloquea promoción. Umbral de velocidad pendiente de acordar tras mediciones; no aprobar por una cifra inventada. No activar fiscal SAR por superar estas pruebas. La recuperación de respaldo real independiente y las demás puertas de seguridad siguen siendo requisitos separados.

El operador conserva localmente las evidencias. Solo compartir tiempos agregados, revisión, resultado y errores no sensibles. No adjuntar respaldos comerciales ni capturas con información real. 
