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


## Fase 81 — trazabilidad de evidencia automatizada (15 diciembre 2026)

Revisión base 532a177: [compilación y pruebas unitarias](https://github.com/melissaaltva-stack/difarmas-erp/actions/runs/49585235881) y [seguridad PostgreSQL](https://github.com/melissaaltva-stack/difarmas-erp/actions/runs/49585235787) completadas con éxito. [Etapa dirigida POS](https://github.com/melissaaltva-stack/difarmas-erp/actions/runs/49585235867) completada con éxito; suite general de navegador en ejecución al consultar. La matriz inicial conserva sus estados de aceptación operativa: ninguna prueba física se ejecutó. No confundir cobertura parcial con aceptación integral.

| ID | Evidencia automatizada | Pendiente operativo |
|---|---|---|
| O01 | Navegador simulado: venta única, stock, impresión interceptada; SQL POS fiscal sintético | Impresión y servidor real aislado |
| O02 | Formato carta y reimpresión en navegador; formato unitario | Venta por transferencia y salida física |
| O03 | Navegador: doble activación con confirmación retenida, un único guardado y movimiento | Concurrencia real de cliente y servidor |
| O04 | Navegador: rechazo de escritura sin imprimir, bloqueo de confirmación | Interrupción real de red y recuperación |
| O05 | Navegador: persistencia simulada con respuesta 503, sin imprimir ni reenviar; prueba unitaria de revisión incierta | Recarga y reconciliación operativa |
| O06 | QZ unitario: fallo de conexión o respuesta incierta sin reenvío | Fallo QZ en flujo completo tras venta real aislada |
| O07 | Nueva prueba 2ebfe85: cola ausente desde preparación, no usa predeterminada ni envía; CI pendiente | Desconexión tras precalentamiento, hardware |
| O08 | Nueva prueba 342e134: reimpresión de factura POS existente desde historial sin escrituras; CI pendiente | Impresión física y autorización histórica integral |
| O09 | Unitarias de fiscalPrintPreparation: cambio de usuario antes y después de consulta | Transición real de sesión hasta despacho |
| O10 | SQL sale_pricing_integrity: validación de importes/impuestos y venta válida; diseño unitario | Flujo completo estándar gravado |
| O11 | SQL fefo_integrity y planificador POS unitario: control de lotes y exclusión delta simple | Flujo completo FEFO en navegador con servidor real |
| O12 | SQL staged_fiscal_optimized_routes: rango compartido agotado en ambas rutas, datos sintéticos | Validación de mensajes y bloqueo en ambos módulos con servidor real |
| O13 | Unitarias de thermalPage y printLayout: geometría, imágenes y formato | Papel físico con texto largo y logo |
| O14 | Unitarias mixedPaymentService: pagos y cambio, rechazo de asignación inválida | Venta mixta y crédito completas, cuenta por cobrar y stock |

El registro de mediciones permanece vacío; ninguna latencia física se presume. Las pruebas nuevas O07/O08 no se consideran aprobadas hasta comprobar CI. No se autoriza liberación ni emisión fiscal.


## Fase 82 — formas de pago y revalidación de impresión

- Revisión 342e134: build [49586080277](https://github.com/melissaaltva-stack/difarmas-erp/actions/runs/49586080277) y seguridad [49586080409](https://github.com/melissaaltva-stack/difarmas-erp/actions/runs/49586080409) aprobados. O07 unitario aprobado. Etapa dirigida [49586080412](https://github.com/melissaaltva-stack/difarmas-erp/actions/runs/49586080412) aprobada, incluido O08; ejecución general cancelada después de dicha etapa. Suite general anterior 49585235867 aprobada.
- b36c120 incorpora tres pruebas de navegador simulado para O02/O14: transferencia con formato carta, pago combinado (L 12 efectivo + L 10 transferencia, L 2 cambio, L 20 neto, referencia requerida), crédito con cliente seleccionado y cuenta por cobrar por L 20. Comprueba venta única, stock, kardex, correlativo e impresión únicamente tras confirmación. Crédito y mixto deben conservar ruta completa, no delta simple. CI pendiente.
- No se modifica la lógica de pago único por transferencia ni se verifica transferencia bancaria real. No se acredita servidor integral, impresora física ni autorización SAR.


## Fase 85 — resultados confirmados y cierre de brechas automatizadas

Evidencia confirmada: etapa dirigida POS [49595733774](https://github.com/melissaaltva-stack/difarmas-erp/actions/runs/49595733774) y [49596072310](https://github.com/melissaaltva-stack/difarmas-erp/actions/runs/49596072310) completadas success; build [49596072345](https://github.com/melissaaltva-stack/difarmas-erp/actions/runs/49596072345) success. La ejecución general del navegador y seguridad de la revisión 357d331 siguen pendientes al consultar.

| Caso | Evidencia actualizada | Pendiente |
|---|---|---|
| O01 | Venta efectiva, stock, movimiento, correlativo e impresión simulada aprobados | Salida física, servidor aislado integral |
| O02 | Transferencia y formato carta aprobados en navegador simulado | Salida física |
| O03 | Doble activación sin venta duplicada aprobada | Dos dispositivos con servidor integral |
| O04 | Rechazo de guardado y bloqueo de impresión aprobados | Desconexión real y recuperación |
| O05 | Persistencia simulada con respuesta perdida, sin reenvío ni impresión aprobada | Verificar revisión posterior y recarga del historial |
| O06 | Rechazo QZ sin reenvío en unitarias aprobado | Flujo completo con fallo de QZ tras guardado |
| O07 | Cola ausente y desaparición después de precalentamiento, sin redirección, unitarias aprobadas | Hardware |
| O08 | Reimpresión de factura POS desde historial, cero escrituras, aprobada | Salida física y autorización histórica integral |
| O09 | Cambio de sesión durante consulta fiscal, unitarias aprobadas | Cambio de sesión hasta despacho |
| O10 | Bloqueo ISV en POS y estándar gravada (subtotal 40, descuento 4, ISV 5.4, total 41.4), navegador aprobado | Servidor integral y salida física |
| O11 | FEFO, kardex, inventario y ruta sin delta simple, navegador aprobado | Servidor integral |
| O12 | SQL de agotamiento de rango compartido aprobado; 919aea9 añade dos pruebas de interfaz con error central simulado, sin escrituras ni impresión | CI nuevo y servidor integral |
| O13 | Dimensiones y cancelación térmica, pruebas unitarias aprobadas | Ticket físico largo con logo |
| O14 | Pago mixto y crédito con cuenta por cobrar, navegador aprobado | Servidor integral |

La aprobación parcial automatizada no cambia el estado de aceptación física de los 14 casos. No se ha ejecutado un ensayo con impresora física ni recuperado un respaldo comercial real. No se autoriza liberación.
