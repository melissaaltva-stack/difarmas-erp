# Auditoría de aceptación Farmi Native — N03.15a

Fecha de corte: 14 diciembre 2026. Rama desktop/farmi-native-windows. Exclusivamente piloto, sin datos reales. **No autorizado para operación ni distribución final.**

| Caso | Criterio de aceptación | Evidencia a la fecha | Estado |
|---|---|---|---|
| A01 | PostgreSQL 17 local, esquema identificado y controles de permisos | CI 49403288339: pasos SQL y reinicio anteriores al fallo de empaquetado | Aprobado en CI anterior |
| A02 | Interfaz, autenticación e inventario en Edge sin solicitudes externas | CI 49403288339: paso Verify native UI in Windows Edge aprobado | Aprobado en CI anterior |
| A03 | Respaldo, cifrado, importación y restauración aislada | CI 49403288339: paso Verify native local logical backup aprobado | Aprobado en CI anterior |
| A04 | Actualización firmada, reinicio, recuperación y rechazo de contenido alterado | CI 49400827521 completo; 49403288339 Edge aprobado | Aprobado en CI anterior |
| A05 | Compilar ejecutable, construir ZIP, instalar sin sustituir programa | CI 49402996040 y 49403288339: registros confirman compilación, paquete, copia y rechazo; paso falló por exit 1 esperado | Evidencia parcial; revalidar paso completo |
| A06 | Inicio con Windows: clave temporal, alta/baja y rechazo de conflicto | CI 49403288339: autoprueba superada antes de la copia duplicada | Aprobación parcial; logon físico pendiente |
| A07 | Extraer ZIP, verificar integridad y rechazar archivo alterado | Nueva prueba CI del paquete extraído y alteración sintética | Pendiente |
| A08 | Instalación nueva, administrador único y acceso | Nueva prueba first-run-ci desde ZIP en perfil aislado | Pendiente |
| A09 | Crear producto, cerrar HTTP y PostgreSQL, reiniciar y conservar registro | Nueva prueba first-run-ci, producto ficticio | Pendiente |
| A10 | Inicio de sesión en Edge con solicitudes externas bloqueadas | Nueva prueba first-run-ci | Pendiente |
| A11 | Respaldo desde instalación nueva | Nueva prueba first-run-ci | Pendiente |
| A12 | Cierre HTTP seguro y arranque con puerto ocupado | Cierre por stdin incorporado; cierre al perder padre/error de bind añadido | Pendiente |
| A13 | Tarea de respaldo Windows realmente registrada, ejecutada y retirada | XML y ejecución manual aprobados; no registra tarea real CI | Pendiente en PC piloto |
| A14 | Reinicio físico Windows, icono, asistente y apertura/impresión física | Sin evidencia de PC real | Pendiente |
| A15 | Distribución privada, firma de código, origen verificable | No se publica ZIP ni artefactos en repositorio público | Bloqueado hasta definir canal y firma |
| A16 | Datos reales, fiscal SAR, pagos y caja operativos | Módulos piloto/sintéticos, no certificación fiscal | Fuera de alcance de este piloto; bloquea producción |

Regla de cierre: exigir CI verde sobre el mismo commit candidato, revisar pruebas fallidas, completar casos manuales con datos ficticios en un PC independiente, no usar credenciales reales, registrar versión/resultado y evidencia. SHA-256 del paquete no sustituye firma Authenticode. No se afirma que el equipo esté sin internet: A10 limita y observa solicitudes del navegador local; comprobar desconexión física en PC. La primera instalación no instala PostgreSQL ni .NET. No tocar producción, Testing o Docker.

## N03.15b — revisión de pruebas y alcance de paquete

CI 49404231202 y 49404598706 en curso al consultar; pasos de sintaxis y unitarios aprobados en ambos, no hay resultado final. Se corrige el selector de login de first-run-ci para usar el botón existente Entrar a FARMI, se añade logout y prueba de colisión HTTP (listener ajeno no se reemplaza, no emite señal listo). El constructor y verificador comparten lista exacta de archivos permitidos y plan, rechazan extras incluso si se regeneran hashes, metadatos inesperados o archivos faltantes. Prueba negativa en copia temporal del ZIP extraído, sin datos reales. Sigue pendiente evidencia del candidato completo y PC físico. Esta lista de archivos no sustituye firma de código ni garantiza seguridad frente a un paquete malicioso que modifique el propio verificador.

## N03.15c — preparación reproducible del candidato

CI 49404231202, 49404598706 y 49404928612 en curso al consultar; ninguna concluyó instalación completa. Sin nuevos fallos finales confirmados. Se añade build-pilot.ps1 (build-only, revisión exacta, checkout limpio, destino nuevo separado, ZIP verificado tras extracción y recibo SHA-256 sin afirmar firma/CI), y PC_PILOT_CHECKLIST.md con 13 casos manuales y reglas de aceptación. No se ejecutó el script en Windows ni se distribuyó ZIP. La aprobación exige CI verde y prueba física; no confundir construcción con autorización operativa.
