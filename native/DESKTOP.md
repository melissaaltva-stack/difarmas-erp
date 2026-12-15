# Farmi Native — lanzador Windows (N03.13a)

Proyecto WinForms .NET 10 Windows: `dotnet build native/desktop/Farmi.csproj -c Release` genera Farmi.exe y sus dependencias. Es un lanzador, no todavía un instalador autónomo. El empaquetado futuro debe colocar el ejecutable/dependencias en la raíz, `runtime/node.exe` (Node 22), `native/launcher.mjs` con sus módulos, UI, SQL y plan de migración, y PostgreSQL 17 oficial (ruta predeterminada o `postgres/bin`). No se suministran runtimes ni un ejecutable descargable en esta fase.

`node native/launcher.mjs desktop-prepare` prepara una instalación NUEVA solamente, con todos los módulos piloto. Rechaza cualquier directorio de instalación existente, incluso incompleto. Tras éxito, `node native/launcher.mjs auth-admin` genera el primer administrador; guarda la contraseña una sola vez. No hay usuario predeterminado ni creación automática al abrir el programa. Si la preparación falla parcialmente, no borres los datos ni reintentes a ciegas: revisión de instalación requerida.

`desktop-run` valida el plan de una instalación existente, inicia solo su PostgreSQL local si está detenido, comprueba controles, módulos y servicio, usa recuperación de UI verificada y emite una señal de listo únicamente tras abrir el puerto HTTP propio. No crea base ni aplica migraciones. Farmi.exe utiliza esa señal antes de abrir el navegador predeterminado en localhost. Una instancia de lanzador por sesión/usuario; si otro proceso ocupa el puerto, no abre esa dirección sin confirmación. Cerrar el lanzador detiene únicamente su proceso HTTP, no PostgreSQL; no se elimina información. No se inicia el sistema al iniciar Windows todavía. No incluye actualización automática de binarios ni modo nativo fiscal operativo. CI compila el proyecto y prueba el arranque del backend con base sintética previamente preparada, no ejecuta el GUI ni prueba instalación nueva completa. Instalador, runtimes, accesos directos, firma de código y pruebas de PC pendientes.

## Paquete de instalación por usuario (N03.13b)

`dotnet publish native/desktop/Farmi.csproj -c Release --no-self-contained -o <directorio>` y `node native/package-build.mjs <publish> <destino-nuevo> <licencia-Node>` (rutas absolutas) producen un paquete Windows x64 con Node 22, ejecutable .NET framework-dependent, SQL del plan, módulos UI y archivos de instalación. El script valida integridad y plan; instala en directorio de programa separado, no toca datos, rechaza sobrescritura, ofrece preparación nueva/admin y acceso directo por acciones explícitas. PostgreSQL 17 y .NET 10 Desktop siguen siendo requisitos previos. CI construye, comprueba, instala en runner sintético, vuelve a verificar y comprueba estado de base existente y rechazo de reinstalación. Repositorio público: no se suben artefactos ni se publica distribución. Falta firmar el código, probar GUI y preparar instalación nueva completa. Consulta INSTALACION_NATIVE.md.

## Validación de primera instalación (N03.13c)

Compilación dirigida a win-x64 y prueba de instalación nueva desde paquete, con LOCALAPPDATA temporal exclusivo de runner Windows alojado. Se detiene la base sintética anterior sin borrar su directorio, verifica preparación inicial completa, administrador, rechazo de duplicados, reinicio, inventario vacío y respaldo; detiene y retira únicamente perfil de prueba y restaura el servicio sintético anterior cuando puede confirmar detención. El lanzador informa primera instalación o directorio incompleto y permite abrir la carpeta. Pendiente prueba GUI real y firma de código.

## Asistente de instalación inicial (N03.13d)

Farmi.exe permite preparar la base nueva y el primer administrador en una sola acción explícita, con diálogo de contraseña y arranque posterior. `desktop-setup` utiliza la protección de `desktop-prepare` y `auth-admin`: no admite un directorio ya existente ni sobrescribe cuentas. El cierre de la ventana se bloquea mientras prepara; fallos parciales requieren revisión. No registra credenciales. CI de primera instalación usa el comando combinado y verifica rechazo de repetición. Prueba visual del asistente pendiente.

## Inicio opcional con Windows (N03.14a)

En Farmi.exe instalado, una vez que el servicio está verificado, se habilita la casilla Iniciar con Windows. Desactivada inicialmente; registra únicamente el valor propio en HKCU Run con la ruta absoluta de Farmi.exe y --autostart. Rechaza valores ajenos y permite desactivar el propio aunque falle la base. Al iniciar sesión, Farmi arranca minimizado y no abre el navegador; utiliza Abrir Farmi en la ventana de la barra de tareas. No ejecuta como SYSTEM, no inicia antes del login, no prepara bases nuevas ni crea administradores automáticamente. CI prueba lectura/escritura/retiro y conflictos en clave temporal, no modifica Run ni simula un inicio de sesión real. Pendiente validar la interacción gráfica y reinicio físico.

## Respaldos y cierre (N03.14b)

Botón Respaldos en lanzador disponible tras arranque validado. Consulta tarea propia, permite confirmar programación diaria 18:00 con reintentos o retirarla, usa Node empaquetado y PowerShell del sistema sin modificar política. No habilita por defecto. El cierre normal solicita al proceso HTTP propio terminar por stdin y espera confirmación; deja PostgreSQL activo. Si no confirma, conserva la ventana para reintentar. CI verifica cierre HTTP y base aún disponible; prueba de tarea sigue sin registrar tarea real. Corrección del paso de CI: rechazo previsto de duplicado se evalúa con Start-Process y se termina con exit 0 solo tras verificaciones/ZIP. Pruebas y GUI pendientes.

## Construcción local reproducible (N03.15c)

Desde checkout independiente y limpio de la revisión candidata, utilizar native/build-pilot.ps1 con ExpectedCommit (SHA completo), OutputDirectory (existente y separado del repo/programa/datos), NodeLicense (licencia oficial Node 22 local). Preview solo verifica requisitos y rutas. Sin Preview construye en directorio temporal, comprueba ZIP extraído, registra commit y SHA-256 y entrega carpeta nueva sin publicar. Requiere SDK .NET 10, Git y Node 22 x64. No instala ni toca base; no certifica CI ni firma del paquete. Consultar PC_PILOT_CHECKLIST.md antes del ensayo en PC.

## N03.17b — programación sin PowerShell

El botón Respaldos usa Task Scheduler 2.0 COM directamente; no ejecuta .ps1 ni modifica políticas. Conserva tarea por SID, identidad, descripción y acción exacta; rechaza conflictos y tareas en ejecución. CI registra una tarea temporal deshabilitada y la retira; ejecución física pendiente. La herramienta manual de PowerShell histórica sigue disponible si la política lo permite. No se modifica la base ni se instala automáticamente esta revisión.
