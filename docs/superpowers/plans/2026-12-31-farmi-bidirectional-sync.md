# Farmi sincronización bidireccional — plan de implementación

> **For agentic workers:** Execute each step independently; validate each failure scenario before integration.

**Goal:** Farmi Testing y Farmi Local comparten datos sin duplicar ni perder operaciones; local puede trabajar durante una desconexión autorizada.

**Architecture:** El servidor central arbitra las operaciones concurrentes conectadas. Una concesión explícita y sin vencimiento automático transfiere temporalmente la autoridad de escritura comercial a un único equipo local, previa conciliación y confirmación; mientras existe esa concesión, las demás escrituras sobre los mismos recursos se bloquean. Cada cambio local aceptado se registra atómicamente en una cola persistente; la nube confirma una secuencia contigua de operaciones identificadas por UUID, huella, actor y época de autoridad. La autoridad regresa a la nube solo después de sellar y reconciliar la cola.

**Tech Stack:** React/Vite, PostgreSQL 17/Supabase, Node 22+, Docker. Borradores offline si no existe concesión; no facturación fiscal offline hasta autorización y validación separadas.

## Global constraints

- No usar las bases reales ni ramas operativas para ensayos; producción intacta. Candidato deshabilitado.
- No replicar contraseñas, tokens, secretos, sesiones, clave de servicio o configuración de integraciones externas.
- No sobrescribir snapshots ni enviar saldos calculados por el cliente como autoridad. Aplicar comandos de negocio con validación de permisos y revisión; el UUID y contenido canónico deben coincidir en cada reintento.
- Concesión previa a la desconexión, sin caducidad que permita dos escritores. Un fallo de conectividad sin concesión solo permite borradores. El cierre del lote de operaciones congela nuevas escrituras locales; la nube solo vuelve a escribir cuando haya conciliado la última secuencia y las huellas. Recuperación de un equipo perdido exige reconciliación/manual, nunca una reapertura automática.
- Mantener bloqueo CAI local; sin aprobación fiscal ni correlativos asignados no emitir comprobante fiscal offline. Ante una venta rechazada por stock, precio, rol o turno, mantener pendiente y permitir resolución explícita, no borrar.
- Una copia inicial debe tomar una vista consistente de datos y versión, preservar 3 relaciones de usuarios (identidades mapeadas con credenciales locales nuevas), historial, imágenes y lotes, movimientos, turnos, registros de facturas, y no instalar datos hasta restaurar un respaldo aislado. Copia actual V1 omite turnos/auditorías y otros registros privados: no basta para certificar cobertura.
- Conexión TLS a Testing, dispositivo autenticado y revocable, mínimo privilegio, sin guardar claves privilegiadas en navegador; proteger puertos Docker antes de importar datos reales.

## Fases
1. [x] Contrato de concesión/época, cierre de lote, orden e idempotencia. Prueba SQL sintética aislada; ninguna función ERP conectada.
2. [ ] Inventario de rutas de escritura y cobertura de exportación. Incluir relaciones de identidad, caja, facturas, inventario y auditoría; comparar conteos y hashes de una vista consistente. Exportación cifrada en el equipo; restauración en instancia aislada, con revisión fiscal y sin credenciales originales.
3. [ ] Integración de guardas de autoridad en todas las rutas ERP (incluyendo commit de snapshot, delta POS, compra incremental, lote, ajustes, anulaciones, notas, cobros y turnos); prohibir paths directos a tablas; pruebas negativas bajo usuario sin permisos.
4. [ ] Outbox PostgreSQL en la misma transacción de negocio. Inbox transaccional cloud, reintentos por pérdida de respuesta, orden causal, resolución explícita, cursor de cambios y reconciliación por cantidades, lotes, correlativos, saldos y caja. No aceptar cambios por mera comparación de fecha.
5. [ ] Interfaz de estado (Al día / Trabajando local / Pendiente / Requiere revisión), concesión explícita, transferencia de retorno, cierre y bloqueo. Reinicio y fallos de red simulados en dos instancias reales PostgreSQL/Docker con navegadores.
6. [ ] Revisión de seguridad, restauración independiente, conteos actuales, autorización de reglas fiscales y aceptación del usuario. Instalar/activar por separado únicamente en Testing y Local.

## Contrato inicial
El modelo SQL del candidato prueba control de autoridad, generación monotónica y aceptación idempotente de un diario genérico. No es una ruta de venta ni una implementación de sincronización en producción. El siguiente diseño debe integrar los comandos del ERP y asegurar que efectos y aceptación sean una sola transacción; registrar una operación sin aplicar sus efectos no equivale a sincronizar.

## Evidencia inicial
- 4 pruebas de PostgreSQL WASM (PGlite 0.4.1): concesión exclusiva, reintento idempotente con efecto de inventario atómico sintético, cierre y reconciliación, roles API denegados.
- 2 pruebas Node de clasificación de las 41 tablas públicas/privadas observadas en Testing: tablas nuevas o faltantes bloquean el proceso. No se leyó ni copió contenido comercial. El control no está conectado a los RPC ERP.

## Avance etapa 2 — 12:19 HN
- Se reprodujeron las 116 migraciones exactas en PostgreSQL WASM aislado (pgcrypto real, cron simulado).
- Exportador candidato con una vista consistente, 41 tablas clasificadas, datos de negocio y manifiesto de proyecciones, identidades explícitamente saneadas, sin sesión/contraseña/token. Una tabla no clasificada bloquea toda exportación. Solo ejecutable por dueño SQL en esta etapa; no hay ruta pública ni se aplicó a Testing.
- Verificador comprueba SHA-256 esperado independiente, SHA por sección, conteos, identidades de cuentas, correlativos, turnos y sumas; correlativo histórico sin venta visible se conserva y exige revisión. Cifrado AES-256-GCM + PBKDF2-SHA256 600,000 iteraciones, frase no registrada. Cinco pruebas adicionales aprobadas (11 acumuladas). Ningún dato real fue leído/exportado/copiado.
- Pendiente: restauración de las secciones en tablas reales de una segunda instancia descartable con relaciones, auditoría, proyecciones, caja y permisos preservados. La prueba de descifrado no demuestra recuperación de base de datos. No activar exportador ni importador real aún.

## Avance restauración sintética — 12:24 HN
- Ensayo con dos bases descartables PGlite, cada una con 116 migraciones, usando la ruta POS real para crear una venta sintética gravada, descontar stock 4→3, cerrar caja L120.70, preservar correlativo y volver a leer con administrador. La instancia destino se reconstruyó mediante las tablas y triggers ERP, no solo mediante una copia JSON. La cuenta Ventas no accedió al historial del administrador usando role authenticated. Próximo correlativo FAC-00000002 y stock 3; caja habilitada con una sola entrada y diferencia 0.
- Se reclasificaron los activos de imágenes como fuente autoritativa: un activo histórico no referenciado también se conserva, aun cuando la proyección de la imagen vigente se reconstruye. Los hashes coinciden en todas las tablas de negocio y las siete proyecciones derivadas. Auditoría original intacta; nuevos eventos de recuperación separados por secuencia/actor; credenciales destino permanecen locales.
- 12 pruebas acumuladas aprobadas. El restaurador es deliberadamente un arnés que solo admite instancias in-process creadas por replaySchema, no un importador de usuario. Se debe validar compra, devolución, abonos, lotes, cierres y permisos de todas las rutas reales, y diseñar un instalador de restauración en una nueva instancia local con aprobación y respaldo; no se autoriza migrar todavía.

## Avance etapa 3 — guarda de escrituras cloud
- Candidato privado instala, deshabilitado por defecto, una guarda BEFORE STATEMENT sobre las 36 tablas clasificadas de negocio/proyección/política (excluye seguridad/respaldos). Comparte el mutex de la concesión; sin bypass de replay. Ensayo con migraciones reales PGlite: POS delta, commit de clientes, alta de sucursal, DML directo y TRUNCATE bloqueados mientras el equipo local posee la autoridad; lectura habilitada; revisión, stock, correlativo y caja sin cambios al rechazar; al sellar/reconciliar cero pendientes, nube vuelve a aceptar POS. Ruta probada bajo rol authenticated y DML del dueño SQL. 13 pruebas correctas acumuladas.
- No concluye sincronización: falta el journal local atómico, implementación segura de receptor de comandos, autenticación de dispositivo, autorización de actores (incluida revocación de cuenta), pruebas de compra/FEFO/nota/abono, control de todos los RPC especiales, concurrencia PostgreSQL real y recuperación ante caída. La guarda sola bloquearía el cloud durante concesión; jamás se debe instalar antes de contar con transporte y recuperación.

## Avance transporte — 12:33 HN
- Candidato interno con tabla outbox y recibos inbox, UUID de operación y secuencia contigua, validación de actor activo y comando explícito únicamente POS no fiscal y crear cliente. La operación local y su diario son una transacción; si falla la venta no se crea registro. En la nube una operación/replay/recibo también son atómicos, con digest de estado, stock, correlativos y caja antes/después. Contexto interno privado de transacción/backend/dispositivo/actor, no GUC, no SQL libre ni grants a roles API.
- Dos instancias PGlite con esquema ERP real: venta local en turno previamente abierto, creación de cliente local, envío fuera de orden rechazado, actor/dispositivo incorrectos rechazados, pérdida de confirmación y reintento no duplicaron stock/venta/caja, recibo falso rechazado, hash post-mutación inválido revierte todo. Saldos, productos, clientes y ventas en ambas instancias coinciden. El cierre de concesión requiere todos los recibos en Local, hash ordenado y estados reconciliados; respuesta de liberación idempotente. Una vez devuelto el control a cloud, Local queda bloqueado para nuevas escrituras directas. 14 pruebas acumuladas.
- Límite: el transporte todavía es una interfaz SQL de prueba sin autenticación de dispositivo por red. La recepción usa el actor actual autorizado en la instancia sintética; no se permite simular credenciales en un servicio real. Falta registro de dispositivos/claves, delegación/revocación de actor, captura de cambios cloud→local, tiempos históricos de apertura/cierre/asientos (la venta usa su fecha original, pero posted_at/registered_at de servidor se generan en replay; los digests semánticos los excluyen), otras operaciones, concurrencia real, UI y controles de instalación. No instalar ni activar este candidato en Testing/Local.

## Avance espejo cloud→local — 12:55 HN
- Mismo vocabulario cerrado no fiscal, outbox/inbox de ambos sentidos con dirección y época, confirmación exacta. En modo de diario online (deshabilitado por defecto) las rutas directas del cloud se bloquean; Local sin concesión solo acepta replay privado de equipo emparejado. La transferencia de autoridad al equipo se rechaza mientras falte cualquier ACK online.
- Prueba con dos instancias de 116 migraciones: POS y cliente cloud→local en orden, actor incorrecto, respuesta perdida, hash posterior falso y operación fuera de orden rechazados/rollback; concesión bloqueada sin catch-up; después de confirmaciones, cliente Local→cloud, sellado, liberación e inicio de nueva época cloud→local, ambos estados coinciden. UUID cruzado entre direcciones rechazado. 15 pruebas acumuladas.
- Aún son funciones SQL internas, sin dispositivo autenticado sobre red o integración de las pantallas. Falta cubrir compra, devoluciones, cobros, lotes, cambios de permisos y cash shift open/close preservando fecha de negocio; validar concurrencia real. La prueba entrega la concesión in-process deliberadamente. No habilitar en usuarios reales.

## Avance firma de transporte — 12:57 HN
- Marcos de protocolo firmados Ed25519 con huella pública fijada fuera del mensaje, contexto de emisor/destinatario/dirección/tipo, JSON canónico, límites y rechazo de campos adicionales. No se envían claves privadas. Operaciones y recibos de la prueba espejo (real SQL sintético) ahora pasan por firma/verificación.
- 3 pruebas adicionales: clave incorrecta, huella incorrecta, destinatario incorrecto, mutación de actor/sec/cuerpo, rechazo de firma malformada, tipo de marco y datos inseguros. 18 pruebas acumuladas. Falta todavía identidad/enrolamiento del dispositivo y protección de la clave Windows, TLS real, autorización ligada a actor y revocación verificada por servidor, no solo la firma del equipo. Los comandos SQL siguen sin grants.
