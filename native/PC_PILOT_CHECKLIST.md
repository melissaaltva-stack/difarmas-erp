> **N03.17a:** candidato anterior .NET 8 retirado para instalaciones nuevas. Las pruebas manuales siguen pendientes y la nueva revisión .NET 10 requiere CI completo antes de ejecutarlas.

# Farmi Native — protocolo de aceptación en PC piloto (N03.15c)

**No ejecutar con información real.** Solo después de que CI apruebe el commit candidato y se autorice el ensayo local. Usar una PC o máquina virtual Windows independiente, con una cuenta de Windows exclusiva, sin el clúster Native previo. No copiar datos de DIFARMÁS, producción, Testing o Docker.

## Preparación

- Registrar commit exacto y enlace de CI completada con success.
- Windows x64, PostgreSQL 17 oficial, .NET 10 Desktop Runtime; SDK .NET 10, Git y Node 22 x64 solo para construir. La instalación no descarga ni instala PostgreSQL/.NET.
- Construir localmente desde copia de trabajo independiente y limpia con el script build-pilot.ps1. Verificar SHA-256 del ZIP y conservar recibo. El recibo no acredita CI ni autentica al publicador; no usar paquetes de origen desconocido.
- No subir el ZIP, credenciales, logs de datos o respaldos al repositorio público.

## Casos manuales (sin marcar hasta disponer de evidencia)

| Caso | Acción | Resultado esperado | Estado |
|---|---|---|---|
| M01 | Extraer ZIP, verificar integridad e instalar desde carpeta nueva | Archivos de programa separados de datos; ningún clúster creado | Pendiente |
| M02 | Abrir Farmi.exe y seleccionar Preparar Farmi | Confirmación, preparación, administrador generado una vez | Pendiente |
| M03 | Cerrar y abrir Farmi, crear producto ficticio | Acceso local e inventario correcto, sin regenerar cuenta | Pendiente |
| M04 | Cerrar Farmi y reiniciar Windows | Producto ficticio conservado; sin duplicados | Pendiente |
| M05 | Activar inicio con Windows y reiniciar sesión | Lanzador minimizado, sin navegador; abrir Farmi manualmente | Pendiente |
| M06 | Desactivar inicio con Windows y reiniciar sesión | Farmi no se inicia automáticamente | Pendiente |
| M07 | Desconectar Wi-Fi/Ethernet y abrir Farmi | Login, inventario y lectura local disponibles | Pendiente |
| M08 | Crear acceso directo y verificar apertura | Acceso directo abre el programa instalado; no sobrescribe otro | Pendiente |
| M09 | Programar respaldo y comprobar tarea real ejecutada | Paquete verificado, tarea propia, sin contraseñas en argumentos | Pendiente |
| M10 | Retirar programación de respaldo | Tarea retirada, respaldos permanecen | Pendiente |
| M11 | Imprimir documento de prueba no fiscal | Impresión física coincide con vista previa y no emite documento fiscal | Pendiente |
| M12 | Intentar reinstalar programa y preparar base existente | Rechazo, sin sobrescribir ni borrar | Pendiente |
| M13 | Cerrar lanzador con operación de preparación/respaldo activa | Cierre bloqueado; normal cierra HTTP y conserva PostgreSQL | Pendiente |

Registrar por caso: fecha, commit, resultado esperado/obtenido, aprobado/fallido, evidencia sin contraseñas ni datos reales. Si un caso falla, conservar los datos, no borrar perfiles ni reinstalar a ciegas. No considerar el piloto autorizado para ventas reales: operación fiscal SAR, pagos y caja son funciones de ensayo, no certificadas. No se realizará distribución final hasta autorización y canal privado.

## Candidato congelado (N03.16a)

- SHA histórico (.NET 8, no instalar): `a992c51735cc0f138c217d1bfe3e4ab2b5e3b710`
- CI aprobada: https://github.com/melissaaltva-stack/difarmas-erp/actions/runs/49405236344
- El candidato automatizado está aprobado; los 13 casos manuales permanecen pendientes.
- Para construir, usar un checkout independiente del SHA exacto, no una rama que haya avanzado. Con Git, Node 22 x64 y SDK .NET 10 instalados, crear una carpeta de salida local fuera del repositorio y de cualquier instalación Farmi; identificar la licencia oficial de Node. Ejecutar `native/build-pilot.ps1 -ExpectedCommit <SHA> -OutputDirectory <ruta-absoluta-existente> -NodeLicense <ruta-absoluta-LICENSE> -Preview` y luego el mismo comando sin Preview únicamente si se aprueba la construcción local. No instalar en un equipo operativo ni ejecutar con datos reales. El script no modifica políticas de PowerShell ni distribuye archivos.

Construcción local validada en CI 49407212497 (N03.16b). Consultar `CONSTRUIR_PILOTO.md` para el procedimiento de obtención de código y generación del paquete en una carpeta independiente. Las comprobaciones manuales siguen pendientes.
