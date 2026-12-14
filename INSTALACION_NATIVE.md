# Instalación piloto Farmi Native para Windows x64

Requisitos previos: Windows x64, PostgreSQL 17 oficial instalado en la ruta predeterminada `C:\Program Files\PostgreSQL\17\bin`, Microsoft .NET 10 Desktop Runtime x64. No requiere Docker. Node 22 x64 se incluye con su licencia. El programa abre la interfaz en el navegador local; no es aún un ERP operativo certificado.

1. Obtén el paquete mediante un canal privado y confiable del responsable de versiones. El manifiesto SHA-256 detecta daños, no autentica al publicador; el ejecutable no tiene firma Authenticode en esta etapa. No ejecutes un paquete de origen desconocido.
2. Extrae todos los archivos. Ejecuta `INSTALAR_FARMI.cmd`. Instala únicamente los archivos del programa en `%LOCALAPPDATA%\DIFARMAS-FarmiNativeProgram-v1` sin modificar la base. No se sobrescribe una instalación anterior.
3. Si no existe base Native, abre la carpeta instalada y ejecuta `PREPARAR_BASE_NATIVA.cmd`. Luego ejecuta `CREAR_ADMIN_NATIVO.cmd` una sola vez; conserva la contraseña de forma segura. Para una base existente compatible, omite ambos pasos. No uses estos comandos para una base de producción/Testing/Docker.
4. Ejecuta `Farmi.exe` en la carpeta instalada. Opcionalmente, desde PowerShell ejecuta `CREAR_ACCESO_DIRECTO.ps1` para crear un acceso directo (no sobrescribe). Si la política de ejecución bloquea el script, consulta a tu administrador; no se modifica la política automáticamente.

La base permanece en `%LOCALAPPDATA%\DIFARMAS-FarmiNativePilot-v1`; el programa y sus datos están separados. No se implementa desinstalación, actualización del binario, instalación automática de PostgreSQL/.NET ni recuperación de instalaciones incompletas. La preparación nueva y la interfaz gráfica deben validarse en Windows real. No se proporciona un instalador firmado ni se publica un paquete en el repositorio público.

## Primer inicio (N03.13c)

El lanzador distingue ausencia de base y directorio incompleto sin intentar repararlos ni crear usuarios. El botón Carpeta abre los archivos instalados para ejecutar los comandos de preparación y administrador; después utiliza Reintentar. CI ejecuta una instalación nueva desde el paquete en un perfil temporal, sin utilizar la base sintética anterior: instala archivos, prepara módulos, genera administrador, rechaza duplicación, detiene y vuelve a iniciar PostgreSQL desde el lanzador backend, comprueba login, inventario vacío y respaldo. Solo se elimina el perfil de prueba si se confirma detención; no se distribuye ningún archivo. Pendiente comprobar GUI y acceso directo en PC real.

## Asistente de primer inicio (N03.13d)

Después de instalar los archivos, abre Farmi.exe. Si no existe el directorio de datos, el botón Preparar Farmi solicita confirmación y ejecuta `desktop-setup` (preparación nueva seguida de creación del primer administrador). La ventana muestra la contraseña generada una sola vez y permite seleccionarla para guardarla. No la registra en archivos. Tras confirmar que se guardó, inicia Farmi. Si la preparación falla parcialmente, no la repite ni borra datos; usa revisión manual. Los comandos separados siguen disponibles para diagnóstico. No instala PostgreSQL ni .NET y no importa datos previos. La prueba sintética usa el mismo comando; el diálogo gráfico aún requiere prueba visual en Windows real.

## Inicio con Windows (N03.14a)

Cuando Farmi esté disponible, activa la casilla Iniciar con Windows si deseas iniciar sus servicios al entrar en tu sesión. El programa se abre minimizado, sin abrir el navegador. Desactiva la casilla para retirar el inicio automático; no detiene la base ni elimina datos. Si está abierto, utiliza la ventana existente de la barra de tareas. No se habilita automáticamente ni instala servicios de Windows.

Desde Farmi.exe, Respaldos permite consultar/programar/retirar la tarea diaria a las 18:00 (con reintentos y usuario conectado). Requiere política de PowerShell compatible. No se elimina ninguna copia. El cierre normal detiene el servicio HTTP de Farmi sin detener PostgreSQL.
