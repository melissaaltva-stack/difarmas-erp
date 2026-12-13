# FARMI — Auditoría fiscal Honduras

Estado: control interno de facturación, no autorización fiscal. No se han cambiado datos de DIFARMÁS, precios, inventario ni documentos históricos.

## Fuentes oficiales
- SAR: https://www.sar.gob.hn/facturacion/
- Reglamento Acuerdo 481-2017 y reformas: https://www.sar.gob.hn/download-category/leyes-de-facturacion/
- Preguntas frecuentes ISV: https://www.sar.gob.hn/faqs/
- Oficina Virtual, validador fiscal: https://oficinavirtual.sar.gob.hn/

## Controles de esta fase
- Se exige fecha límite válida y no vencida, formato de CAI y RTN emisor de 14 dígitos cuando se usa numeración POS con CAI configurado.
- El control se ejecuta en cliente y en el candidato central del servidor, con fecha de Honduras.
- Los formatos POS y estándar deben mostrar una advertencia fija de documento interno. La configuración no es prueba de autorización.
- No se cambia el correlativo histórico ni se certifica el esquema actual de numeración.

## Bloqueantes para emitir documentos fiscales oficiales
1. Confirmar con el contador y el SAR el RTN, CAI real, modalidad de emisión, establecimiento, punto de emisión, tipo de documento, rango y fecha límite. Validar externamente el comprobante.
2. Conciliar la numeración de documentos internos vs. fiscales, incluidos correlativos históricos y rangos por establecimiento/punto de emisión; no renumerar registros emitidos.
3. Diseñar una autorización fiscal empresarial versionada y conservar en cada documento su configuración al emitir, sin usar datos actuales para reimpresiones históricas.
4. Revisar clasificación legal de cada producto farmacéutico o no farmacéutico, tarifas, bases imponibles, exentos/exonerados y descuentos efectivos. No alterar ISV del catálogo sin respaldo.
5. Validar requisitos completos de impresión, emisión, copias, anulaciones y notas de crédito/débito con autorización y referencia al documento original. Los ajustes comerciales internos no sustituyen estos documentos.
6. Verificar declaraciones y conciliación con contabilidad y registros fiscales. Aprobación del contador y pruebas de impresión antes de producción.

## Actualización 13 diciembre 2026 — Acuerdo 739-2026
Fuente oficial: https://www.sar.gob.hn/download/acuerdo-no-739-2026/ (La Gaceta 37,314, 7 diciembre de 2026). El art. 4 establece vigencia dentro de los 30 días calendario siguientes a la publicación. Los arts. 57 y 58 prevén incorporación gradual y protocolos técnicos aprobados por acuerdo. No asumir incorporación de DIFARMÁS ni inventar CAEE, firma, esquema o endpoint.
- Fase inicial: diagnóstico local del CAI en Configuración > Empresa; datos faltantes, inválidos o próximos a vencer (umbral interno de 30 días), capacidad total inclusiva del rango. No representa disponibilidad central ni aprobación del SAR. Conserva la marca de documento interno.
- Fase CAI oficial pendiente: autorización empresarial real verificada, correlativos atómicos por establecimiento/punto/tipo y conciliación con registro existente; snapshot fiscal inmutable; clasificación ISV documentada; reimpresión idéntica; anulaciones/notas y reportes conciliados. Unificar POS y factura estándar solo tras validar estos controles.
- Fase electrónica pendiente: obtener protocolos oficiales y alcance de incorporación, registrar sistema, firma electrónica avanzada, JSON/esquema, CAEE, transmisión y respuesta oficial, URL/representación gráfica según protocolo, anulaciones y auditoría. Persistir solicitudes y respuestas con idempotencia; no considerar válido un documento electrónico sin recepción y procesamiento del SAR. Plazo según protocolo, máximo 24 horas desde emisión según art. 54 reformado; confirmar texto y reglas aplicables en revisión tributaria.
- No activar emisión real ni modificar configuración de producción; pruebas de autorización SAR y aprobación del contador pendientes.

## Consulta del correlativo central (fase 2, interna)
Reutiliza RPC farmi_next_invoice_number('pos') y registro global existentes; no asigna ni reserva. La UI exige flag de inventario compartido, datos guardados coincidentes, formato vigente y permiso efectivo del RPC; los errores no caen a numeración local. Capacidad desde candidato = límite superior - candidato + 1 (no garantiza ausencia de consumos simultáneos). Alerta interna de 50 o menos. La consulta puede estar desactualizada y no habilita emisión oficial. El motor fiscal empresarial versionado, snapshot inmutable y transacción fiscal POS/estándar siguen pendientes; no crear un segundo registro ni usar el candidato como número confirmado.

## Fase 3: modelo de versiones (preparación, sin persistencia)
Se añade un modelo de autorizaciones no verificadas y copia histórica inmutable en memoria para documentos internos; rechaza identificadores duplicados, superposición de rangos del mismo RTN y serie, fechas inválidas y numeración inconsistente. No se asignan números ni se guardan autorizaciones reales. Se corrige el diagnóstico de fase 2 para respetar la concatenación de serie y correlativo sin separador adicional que utiliza el RPC existente. No se adopta esa concatenación como formato fiscal oficial; deberá conciliarse con la autorización SAR y los documentos internos. Pendiente persistencia privada con control de permisos, transacción atómica y reimpresión desde snapshot de servidor. No modificar facturas históricas.

## Fase 4: esquema privado en preparación (solo CI)
SQL de preparación en supabase/operations/staged_fiscal_registry.sql, no migración activa. Tablas privadas con RLS y sin permisos de clientes ni service_role; versiones no verificadas, exclusión GiST de rangos superpuestos por RTN/serie, bloqueo de actualización/borrado/truncate y snapshots internos enlazados al registro existente. Las pruebas sintéticas verifican superposición, asociación, fecha, inmutabilidad y permisos; las filas de ensayo se revierten. El fingerprint de restauración incluye las tablas (vacías después de revertir fixtures). No hay RPC, activación ni persistencia en Testing o producción. CLI Supabase no disponible en esta sesión; generar migración formal y ejecutar pruebas/advisors aislados antes de integrar a Supabase. Sigue pendiente emisión atómica, permisos administrativos y lectura autorizada para reimpresión.

## Fase 5: contrato administrativo privado (solo CI)
Registro y listado paginado de versiones mediante funciones privadas, sin grant de ejecución a clientes ni service_role. Comprobación de administrador activo con metadata de servidor; fecha empresarial del servidor, actor de registro, validación de formato, reintento idempotente y exclusión de rangos. Pruebas sintéticas verifican acceso denegado a vendedor y administrador inactivo, registro, reintento, auditoría, paginación y permisos. Sin interfaz conectada, RPC público ni migración activa. Antes de exposición diseñar transporte autorizado y revisar advisors; no abrir esquema privado a la Data API. Sin activación fiscal.

## Fase 6: interfaz y fachada RPC en preparación
Se incorpora historial en Configuración > Empresa y registro explícito del borrador, exclusivamente no verificado. El cliente no permite operaciones si VITE_FARMI_STAGED_FISCAL_REGISTRY no es true (no se cambian variables de entorno). RPC de preparación en SQL fuera de migrations, grants a authenticated y verificación del administrador activo en función privada; sin acceso directo a tablas ni exposición de esquema privado. Pruebas SQL de permisos y parser de respuesta. No se aplica a Supabase, no se activa emisión ni se modifica el correlativo. Antes de habilitar en Testing: migración formal, advisors, verificar destino, permiso efectivo y pruebas de navegador; la interfaz no equivale a habilitación fiscal.

## Fase 7: contrato privado de asociación de facturas POS
Se prepara helper privado que requiere actor activo con permiso POS, identidad de venta del registro global, configuración leída por la futura transacción del servidor, coincidencia exacta con una versión no verificada, fecha y rango. Reintento idempotente; rechaza asociación retrospectiva (guardia temporal de registro) y accesos cruzados. Pruebas SQL sintéticas de asociación y rollback del registro en subtransacción; todavía no prueban una venta real ni movimientos de inventario. No se conecta automáticamente al guardado POS ni factura estándar: faltan integración de todas las rutas de venta, numeración fiscal separada y conciliación oficial. Sin migración activa, cambios reales de base ni emisión.

## Fase 8: integración POS aislada
Se preparan envoltorios de las dos rutas comerciales existentes (commit completo y delta POS) únicamente en CI, conservando sus validaciones y bloqueos. Leen configuración previa bajo los bloqueos de inventario y cuenta, ejecutan la operación comercial y asocian el snapshot dentro de la misma transacción; si falla, se revierte. No exponen los núcleos privados. La prueba sintética usa dos ventas de un producto no gravado y comprueba rollback de delta ante CAI no registrado, venta/stock y snapshot de ambas rutas. No acredita pagos mixtos, crédito, FEFO ni factura estándar, ni clasificación tributaria. Las pruebas nuevas están pendientes; no es una migración activa, ni cambia el entorno Testing o producción.

### Revalidación de fase 8
CI 49142751373: falló en la última comprobación de permisos por ambigüedad entre variable PL/pgSQL r y alias SQL r. Se califican explícitamente ambos alias y se agrega comprobación de ausencia de filas de registro y snapshot tras rechazo de CAI. La ejecución previa no acredita restauración ni concurrencia: ambas etapas quedaron omitidas por el fallo. Revalidación nueva pendiente. Sin cambios de lógica comercial ni base activa.

## Preparación factura estándar — desglose interno de ISV
Mientras se revalida integración POS se incorpora diagnóstico no bloqueante en el detalle de factura estándar: agrupa las bases netas e ISV por tasa registrada 0/15/18, indica otras tasas e inconsistencias, no clasifica 0% como exento/exonerado. No altera precios, impuestos guardados, impresión, correlativos ni transacción. Cuatro pruebas unitarias añadidas; CI nuevo pendiente. La emisión estándar sigue interna y el registro fiscal de factura estándar no se conecta hasta revalidación POS y conciliación de numeración.

## Fase 10: correlativo compartido POS y estándar (solo CI)
Se prepara candidato común en el registro comercial existente cuando CAI está configurado; no se asigna número oficial. Se mantiene numeración anterior para documentos sin CAI. Se bloquea contador local adelantado para conciliación, se respetan permisos de cada módulo y se asocia versión no verificada en venta estándar dentro del commit. Se bloquea edición posterior de documentos asociados. Pruebas sintéticas: estándar desde cuenta con permiso estándar únicamente, POS desde administrador, continuidad de rango de dos números y agotamiento. No modifica históricos, no aplica migración ni habilita Testing; pendiente CI y conciliación real de números y emisión. El formato interno no es certificación SAR.

### Revalidación de fase 10
Build y navegador aprobados. SQL 49143340296 falló en delimitador de la función de compatibilidad POS. Se corrige delimitador con etiqueta explícita, y se reconstruye el candidato central desde la migración original corrigiendo patrón de serie y bloque duplicado detectados durante la inspección. Verificación estática realizada; validación PostgreSQL, restauración y concurrencia pendientes en el nuevo CI. Ninguna migración aplicada a proyectos reales.

## Fase 11: preparación de impresión histórica interna
Se incorpora un adaptador de renderizado para ticket/carta y estándar que recibe explícitamente snapshot histórico, valida identidad y rango, conserva CAI, RTN, serie, fecha y rango del registro y elimina leyenda fiscal actual. El bloque no depende del diseñador; mantiene advertencia fija de documento interno. Sin snapshot no se añade CAI actual. Pruebas unitarias de formatos y rechazo de snapshot ajeno. No se conecta a impresión normal ni a lectura remota todavía; no afirma reimpresión idéntica integral (logo, dirección y otros datos aún dependen de configuración actual). Pendiente acceso de lectura autorizado desde servidor, pruebas físicas, CI nuevo, migración y aprobación SAR.

## Fase 12: consulta histórica y reimpresión controlada
RPC de preparación de solo lectura, verifica cuenta activa, propiedad de la venta e identidad número/ID, y permiso del módulo correspondiente. Devuelve únicamente snapshot original o null para documento propio sin vínculo; deniega cruces de cuenta. Parser rechaza documento distinto y datos inconsistentes. Se conecta reimpresión desde historial unificado cuando el flag fiscal se habilite; sin conexión o ante fallo se detiene impresión, sin sustituir el CAI original. No se conecta aún impresión inmediata POS/estándar. SQL solo CI, flag desactivado, no se aplica migración ni se habilita emisión. Pruebas SQL y unitarias añadidas; CI pendiente.

## Fase 13: impresión tras confirmar la venta
Se comparte preparación de impresión fiscal interna entre POS, estándar e historial detrás del flag. Tras guardar la venta se consulta el snapshot, comprueba sesión antes/después, bloquea si falta el snapshot esperado por CAI o falla consulta. El error no repite el cobro: POS conserva el documento para reintentar impresión y estándar remite al historial. Históricos propios sin vínculo mantienen leyenda interna sin CAI. Flag desactivado: camino anterior sin consultas adicionales. Cinco pruebas unitarias; pendiente CI y pruebas de impresora física. No se aplica migración ni se habilita el flag.

## Fase 14: preparación de notas fiscales y separación de ajustes de CxC
Se distingue de forma fija en impresión y preview de notas de crédito/débito de CxC que son ajustes internos, no notas autorizadas. Se prepara modelo puro de borrador de nota de crédito vinculado a devolución/anulación confirmada, identidad histórica y desglose neto/ISV, con límites acumulados y sin correlativo propio ni CAI de nota. No es emisión, no se conecta a guardado ni cambia contabilidad. Débito fiscal requiere flujo separado (concepto, base, ISV y autorización propia); no convertir movimientos de CxC en notas fiscales. Pruebas unitarias añadidas; CI pendiente.

## Fase 15: autorizaciones de notas por tipo documental
Se reutiliza el registro privado versionado para facturas (01), notas de crédito (06) y débito (07), con aislamiento de rangos por serie/RTN, idempotencia, fecha y administrador activo. Los códigos 06/07 constan en arts. 25/27 del texto consolidado publicado por SAR (Acuerdo 481-2017 y reformas, https://www.sar.gob.hn/facturacion/; revisar transición Acuerdo 739-2026 antes de emisión). El RPC existente continúa limitado a facturas, y sus snapshots rechazan autorizaciones de notas. Las funciones nuevas son privadas, sin UI ni API pública, sin reserva o emisión de correlativos, y sin alteración de saldos. Pruebas SQL sintéticas de aislamiento, superposición, roles y no asociación a factura. CI pendiente; no se aplica a proyecto Supabase. Falta registro transaccional de notas y numeración propia, y confirmación de régimen aplicable.

## Fase 16: registro transaccional de simulación de nota de crédito
Se añade tabla privada inmutable y función de preparación de borrador desde ajuste confirmado de la cuenta del administrador (no permite notas de terceros). Lee venta y devolución persistidas bajo bloqueo, exige snapshot original y autorización 06 del mismo RTN, concilia importes e ISV y evita doble borrador por ajuste. Numeración exclusivamente de simulación SIM-, con rango separado y serialización; no reserva correlativos oficiales ni cambia caja, inventario, saldos o facturas. Prueba sintética con anulación vía RPC, rechazo de autorización incorrecta/ajuste inexistente, reintento y comparación del estado comercial. SQL solo CI, sin API pública, sin migración aplicada. CI nuevo pendiente; concurrencia específica de borradores y restauración con datos de notas requieren pruebas adicionales. Débito requiere flujo de cargos e ISV propio.
