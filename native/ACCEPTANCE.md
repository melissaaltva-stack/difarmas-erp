> **N03.17a: nuevo candidato .NET 10 LTS en revalidación.** Las aprobaciones de esta matriz corresponden al candidato histórico .NET 8, que no debe instalarse en equipos nuevos. No trasladar aprobaciones al candidato nuevo hasta CI verde.

# Auditoría de aceptación Farmi Native — N03.15a

Fecha de corte: 14 diciembre 2026. Rama desktop/farmi-native-windows. Exclusivamente piloto, sin datos reales. **No autorizado para operación ni distribución final.**

| Caso | Criterio de aceptación | Evidencia a la fecha | Estado |
|---|---|---|---|
| A01 | PostgreSQL 17 local, esquema identificado y controles de permisos | CI 49405236344: inicialización, SQL, reinicio y permisos | Aprobado en CI |
| A02 | Interfaz, autenticación e inventario en Edge sin solicitudes externas | CI 49405236344: HTTP y Edge aprobados | Aprobado en CI |
| A03 | Respaldo, cifrado, importación y restauración aislada | CI 49405236344: respaldo lógico, cifrado, restauración; pruebas unitarias aprobadas | Aprobado en CI |
| A04 | Actualización firmada, reinicio, recuperación y rechazo de contenido alterado | CI 49400827521 y 49405236344: actualización y recuperación UI firmada de ensayo | Aprobado en CI (UI piloto) |
| A05 | Compilar ejecutable, construir ZIP, instalar sin sustituir programa | CI 49405236344: compilación, instalación, rechazo de duplicado y ZIP | Aprobado en CI |
| A06 | Inicio con Windows: clave temporal, alta/baja y rechazo de conflicto | CI 49405236344: autoprueba temporal HKCU | Aprobado en CI; logon físico pendiente |
| A07 | Extraer ZIP, verificar integridad y rechazar archivo alterado | CI 49405236344: ZIP extraído, rechazo de alteración, extras y metadatos inesperados | Aprobado en CI |
| A08 | Instalación nueva, administrador único y acceso | CI 49405236344: first-run-ci, instalación nueva y administrador único | Aprobado en CI |
| A09 | Crear producto, cerrar HTTP y PostgreSQL, reiniciar y conservar registro | CI 49405236344: producto persistente tras cierre y reinicio | Aprobado en CI |
| A10 | Inicio de sesión en Edge con solicitudes externas bloqueadas | CI 49405236344: acceso en Edge con solicitudes externas bloqueadas | Aprobado en CI; desconexión física pendiente |
| A11 | Respaldo desde instalación nueva | CI 49405236344: respaldo de instalación nueva verificado | Aprobado en CI |
| A12 | Cierre HTTP seguro y arranque con puerto ocupado | CI 49405236344: cierre HTTP y rechazo de puerto ocupado | Aprobado en CI |
| A13 | Tarea de respaldo Windows realmente registrada, ejecutada y retirada | XML y ejecución manual aprobados; no registra tarea real CI | Pendiente en PC piloto |
| A14 | Reinicio físico Windows, icono, asistente y apertura/impresión física | Sin evidencia de PC real | Pendiente |
| A15 | Distribución privada, firma de código, origen verificable | No se publica ZIP ni artefactos en repositorio público | Bloqueado hasta definir canal y firma |
| A16 | Datos reales, fiscal SAR, pagos y caja operativos | Módulos piloto/sintéticos, no certificación fiscal | Fuera de alcance de este piloto; bloquea producción |

Regla de cierre: exigir CI verde sobre el mismo commit candidato, revisar pruebas fallidas, completar casos manuales con datos ficticios en un PC independiente, no usar credenciales reales, registrar versión/resultado y evidencia. SHA-256 del paquete no sustituye firma Authenticode. No se afirma que el equipo esté sin internet: A10 limita y observa solicitudes del navegador local; comprobar desconexión física en PC. La primera instalación no instala PostgreSQL ni .NET. No tocar producción, Testing o Docker.

## N03.15b — revisión de pruebas y alcance de paquete

CI 49404231202 y 49404598706 en curso al consultar; pasos de sintaxis y unitarios aprobados en ambos, no hay resultado final. Se corrige el selector de login de first-run-ci para usar el botón existente Entrar a FARMI, se añade logout y prueba de colisión HTTP (listener ajeno no se reemplaza, no emite señal listo). El constructor y verificador comparten lista exacta de archivos permitidos y plan, rechazan extras incluso si se regeneran hashes, metadatos inesperados o archivos faltantes. Prueba negativa en copia temporal del ZIP extraído, sin datos reales. Sigue pendiente evidencia del candidato completo y PC físico. Esta lista de archivos no sustituye firma de código ni garantiza seguridad frente a un paquete malicioso que modifique el propio verificador.

## N03.15c — preparación reproducible del candidato

CI 49404231202, 49404598706 y 49404928612 en curso al consultar; ninguna concluyó instalación completa. Sin nuevos fallos finales confirmados. Se añade build-pilot.ps1 (build-only, revisión exacta, checkout limpio, destino nuevo separado, ZIP verificado tras extracción y recibo SHA-256 sin afirmar firma/CI), y PC_PILOT_CHECKLIST.md con 13 casos manuales y reglas de aceptación. No se ejecutó el script en Windows ni se distribuyó ZIP. La aprobación exige CI verde y prueba física; no confundir construcción con autorización operativa.

## N03.16a — candidato automatizado aprobado y congelado

Candidato exacto: `a992c51735cc0f138c217d1bfe3e4ab2b5e3b710`. CI [49405236344](https://github.com/melissaaltva-stack/difarmas-erp/actions/runs/49405236344), éxito, 29/29 unitarias y 21 etapas exitosas (diagnóstico de fallo omitido por condición). CI 49404928612 también exitosa, sobre revisión previa. Logs confirman: puerto ajeno respetado, cierre HTTP conserva PostgreSQL, manifiesto/archivo extra rechazados, instalación nueva, persistencia, acceso local en Edge y respaldo verificado. A01–A12 con evidencia automatizada; A13–A15 conservan bloqueos manuales/de distribución y A16 no operativo. La prueba física y autorización de piloto no se sustituyen por CI.

La revisión aprobada permanece congelada por SHA. Se agrega un workflow independiente de construcción local (sin DB, instalación o publicación), checkout explícito del SHA aprobado y comprobación de recibo y hash del ZIP. Pendiente resultado de esa construcción. Repositorio público: no se cargan artefactos, paquetes ni claves. El ZIP de CI anterior fue temporal, no existe descarga privada. SHA-256 verifica integridad, no firma de autor.

## N03.16b — construcción local aprobada

CI [49407212497](https://github.com/melissaaltva-stack/difarmas-erp/actions/runs/49407212497), job 152072513388, success. Checkout del candidato exacto a992c51735cc0f138c217d1bfe3e4ab2b5e3b710. Logs confirman Preview sin escritura, compilación ZIP, extracción, integridad, recibo con SHA-256 y rechazo de sobrescritura; sin programa instalado, base creada ni publicación de artefactos. El hash del ZIP temporal de CI fue 38d04885773ec98756caa430ccd2eb14fffa3adb22964bee7f7bcc21918e1f02; no usarlo como hash de otro build ni tratarlo como paquete descargable. Se añade guía CONSTRUIR_PILOTO.md; no modifica código ni candidato. Pendientes: construcción en PC/VM de ensayo, firma, autorización y 13 pruebas manuales. Sin acceso a PC física ni a un destino privado para binarios, no se puede afirmar entrega. No se publica ZIP.

## N03.17a — actualización de plataforma

Se migra WinForms a net10.0-windows, SDK 10 y Desktop Runtime 10. CI verifica requisitos; manifiesto incluye dotnetMajor 10 y verifica TFM y frameworks del runtimeconfig; prueba negativa con hash regenerado y TFM 8. No se modifican SQL ni base, no se distribuye paquete. Revalidación integral pendiente. El workflow de construcción congelada anterior conserva evidencia histórica; no se ejecutará de nuevo para instalar .NET 8. Se congelará un SHA nuevo solo tras éxito.

## N03.17b — validación física parcial (.NET 10)

CI 49411953668 success, 29/29 unitarias y paquete .NET 10/first-run aprobados. Usuario confirma instalación, persistencia tras reinicio y acceso sin internet. Capturas muestran admin local, producto PRUEBA001, compra L 3000, simulación POS L 500/cambio L 100 sin venta guardada, cierre de caja ficticia L 1300 sin diferencia. Respaldo manual 777787 bytes y restauración aislada de 11 tablas verificados por salida compartida. Fallo del botón Respaldos, probable política PowerShell; se sustituye por COM y se añade autoprueba real de tarea deshabilitada temporal. Nueva revisión pendiente CI, instalación y ejecución física de programación. Sin firma, no fiscal ni comercial; no cambiar datos existentes ni políticas.
