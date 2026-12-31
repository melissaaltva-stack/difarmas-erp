## Farmi Native — candidato UI compatible (31 diciembre 2026)

- Rama separada `desktop/native-ui-refresh-20261231`, base c9782c7dc5aa9fab2025c8a516e044f0f670ac09; referencia Testing 91f17b541dd52a9e6b4dc5b6486bd8e0a21eca00 exclusivamente para diseño/flujo. Native sirve `native/ui` y sus propios endpoints, no la SPA web; una fusión indiscriminada rompería el aislamiento. Candidato de los tres archivos UI, sin cambios SQL, launcher, credenciales ni políticas.
- POS: apertura automática de caja piloto cuando no existe turno; reintento y ver turno; cancelar conserva carrito y deshabilita simulación hasta confirmar apertura, reconsulta antes de simular, historial independiente. El botón de cobro real sigue deshabilitado. Cierre ofrece cálculo por denominaciones y monedas, conserva solo el total contado en la API existente (sin alterar esquema). Actualización visual ejecutiva compacta y alerta local agrupada de agotados/bajos, con enlace directo a filtros. No implementa alertas de lotes/fiscales ni marcar todas leídas porque no existen los datos/servicio equivalente en Native.
- Validación local: 29 unitarias Node, navegador Chromium con API ficticia (cero conexiones externas), pruebas roja/verde para apertura, denominaciones y alertas, conservación del carrito y rechazo de consulta fallida. Plan de actualización de base sin cambio (77f9d75d7c07052700ab50bf94bfbf40fe0ab41ec81ee8f50522c321175fdbbe); paquete de interfaz exacto firmado/verificado con clave efímera de ensayo, eliminado sin publicar. CI Edge/PostgreSQL adaptado y pendiente de ejecución. No se habilita operación comercial/fiscal: el port de procesos transaccionales web y turnos reales por usuario requiere otro plan de migraciones, con pruebas y recuperación separadas.
- No se modificó la rama histórica Native, Testing, producción, ni el programa o la base local del usuario. Pendiente CI verde, comprobar versión instalada, clave de firma autorizada, respaldo fresco y restauración aislada antes de preparar una actualización real. No usar firma efímera ni instalar manualmente los archivos del repositorio.

---

## Farmi Native — N03.18i, autorización de preparación únicamente (15 diciembre 2026)

- CI 49558482125 success: ensayo combinado con ejecutables compilados y respaldo PostgreSQL real de la base sintética, antes del nuevo supervisor C#. CI 49559314549 success: revisión c064877, compilación, registro de tarea y ensayo de sustitución. CI integral del supervisor C# 49559314586 aún pendiente; no autorizar activación hasta concluir y revisar. Se puede preparar candidato separado desde commit exacto c0648778e1e5b698ffcd887e331d612eaf0c9d77, verificar compatibilidad y manifiestos, sin tocar programa instalado ni datos. Reutilizar checkout independiente si limpio; no reinstalar ni ejecutar comandos de preparación de base. Si cambia un archivo protegido o falla cualquier prueba, detener. Guía anterior conserva prohibición de activación mientras no se apruebe.
- Próximo: obtener evidencia de checkout/build/verificación del PC y de CI integral; respaldo fresco y restauración aislada inmediatamente antes de autorizar sustitución supervisada. Producción, Testing, Docker y datos intactos.

---

## Farmi Native — N03.18h, activador local supervisado implementado (15 diciembre 2026)

- f508e02 añade inspección de estado estrictamente de lectura, huellas explícitas, recibo, compatibilidad, respaldo real previo y verificación posterior; e1057cb/49be8d9/69faab2/dc58cca añaden supervisor Windows local, mutex real de lanzador, bloqueo exclusivo de respaldo y actualización, consulta de sesiones interactivas y rechazo de tarea existente, sin deshabilitarla. C# realiza renombres y persiste intención; Node sólo verifica. 86d6f4d/3823ee4/c064877 integran exactamente la misma transacción de supervisor en fixture CI con respaldo PostgreSQL real, sin consulta de sesiones interactivas en CI. Recuperación conservadora a programa anterior, no base de datos. El comando local existe en fuente, pero **no está aprobado para ejecutar en el PC** hasta pruebas verdes, revisión del checkout y autorización supervisada. No elimina bloqueos huérfanos. Aún falta prueba física de sesión única, cierre y respaldo programado; no garantiza recuperación frente a pérdida eléctrica o acciones externas concurrentes. Paquete sin firma de editor; no habilitar actualización automática. Producción, Testing, Docker y datos del usuario intactos.
- Próximo: validar suite de supervisor, revisar problemas si aparecen, actualizar guía manual y autorizar preparación del candidato exacto en PC; no reinstalar.

---

## Farmi Native — N03.18g, procedimiento de actualización manual supervisada (15 diciembre 2026)

- CI 49557711750: paso de respaldo PostgreSQL real y restauración aislada aprobado; combinado 49558482125 pendiente. 56b45e0 agrega --check de compatibilidad sin escritura antes de --stage, prueba que no crea carpetas ni modifica manifiesto instalado. d092542 documenta en native/ACTUALIZACION_MANUAL.md checkout fijado, build local con Node 22 instalado y SDK 10, verificación explícita de huellas, preparación separada, respaldo reciente/restauración y validación física. Activación sigue deliberadamente deshabilitada hasta integrar exclusión real y recuperación supervisada; no usar rutas CI ni reinstalar. No se realizaron acciones en PC, ni cambios en PostgreSQL, Producción, Testing o Docker.
- Próximo: validar ejecución integral y nuevo --check, finalizar coordinador local supervisado con controles reales y autorización expresa, conservar versión anterior y probar apertura/respaldos físicos.

---

## Farmi Native — N03.18f, ensayo con respaldo PostgreSQL auténtico (15 diciembre 2026)

- CI 49558248385 success: compilación de antiguo/nuevo lanzador, coordinador externo, sustitución y reversión reales en fixture, autoprueba de inicio y archivo de respaldo sintético aprobados. 8b38374 añade modo CI explícito con respaldo PostgreSQL de la base sintética del runner: verifica catálogo pg_restore 17, copia exclusiva de archivo/manifiesto/evidencia de restauración, huellas antes y después, conserva origen; no usa fallback de catálogo sintético en modo real. 5b554cd conecta el modo al coordinador; 8b1c369 integra el ensayo en suite integral. Pendiente aprobación del nuevo ensayo combinado; autoprueba de inicio no equivale a login ERP con datos reales.
- Próximo: validar suite, preparar procedimiento manual de actualización limitada al lanzador en PC con cierre confirmado, respaldo nuevo y restauración aislada, exclusión de procesos y recuperación supervisada; no habilitar actualización automática sin autenticación del editor. No se toca instalación del usuario, Producción, Testing ni Docker.

---

## Farmi Native — N03.18e, coordinador externo y ejecutables compilados (15 diciembre 2026)

- CI 49557711876 success: respaldo sintético obligatorio, rechazo de evidencia incorrecta/expirada y bloqueo huérfano aprobados. Prueba real PostgreSQL de 49557711750 aún pendiente al iniciar fase. 95b2b48/fe6b069/395c450 conectan guardia Windows a proceso Node externo en CI alojada, con mutex de fixture, bloqueo de respaldos y consulta de tarea única ausente. 0466710 integra sustitución/reversión y autoprueba de inicio de ambos ejecutables; adc2b9b compila revisión antigua fija 99f4638 con backend/SQL/runtime idénticos al nuevo, sin alterar checkout vigente. El ensayo usa archivo de respaldo sintético (prueba PostgreSQL real separada), tarea ausente de fixture y autoprueba de inicio, no sesión operativa ni instalación real. Pendiente resultado, integración de evidencia real en transacción y validación de exclusión multisesión/recuperación supervisada antes de habilitar actualización del PC. No se toca Producción, Testing, Docker ni datos del usuario.

---

## Farmi Native — N03.18d, respaldo obligatorio antes de activar (15 diciembre 2026)

- CI 49429195388, 49429195399, 49428485296 y 49428995647 success; exclusión sintética de procesos/tarea y suites integrales previas aprobadas. 37a949e añade verificador externo de respaldo local: máximo una hora, SHA-256/tamaño/catálogo PostgreSQL 17, plan SQL idéntico, evidencia aislada ligada al identificador/hash y huellas válidas de las 11 tablas; es evidencia local, no firma ni comparación obligatoria con base activa. ae02bda integra esta condición en la transacción sintética antes de escribir intención/renombrar; rechaza ausencia, hash incorrecto y expiración. a602400 añade prueba integral con pg_dump y pg_restore reales de CI sintética. 72f0064 ensaya bloqueo huérfano creado por proceso terminado, rechazo sin eliminarlo y reversión después de retirar exclusivamente el bloqueo de la fixture. Pruebas nuevas pendientes.
- Falta conectar la exclusión Windows al activador externo real, resolver coordinación entre sesiones, ensayar sustitución con binarios reales y definir recuperación supervisada de bloqueos reales. No se elimina automáticamente un bloqueo desconocido; no se autoriza activación local ni actualización automática. No se han modificado SQL, programa instalado, datos, Producción, Testing ni Docker.

---

## Farmi Native — N03.18c, exclusión de procesos y respaldos durante actualización (14 diciembre 2026)

- CI 49428995535 success: transacción, recuperación de interrupciones simuladas y reversión de N03.18b aprobadas. 56f7125 agrega primitivas de exclusión Windows: mutex de lanzamiento, creación exclusiva de .backup-lock, inspección de ejecutables Farmi/Node y callback de inactividad de tarea. 591e8f9 integra prueba CI de tarea propia deshabilitada/sin instancias, ausencia, mutex ocupado, bloqueo de respaldo preexistente, proceso Node sintético activo, rechazo y liberación de recursos propios. No detiene procesos ajenos, no deshabilita tareas; sólo finaliza el Node creado para su propio ensayo. Pruebas 49429195388 y 49429195399 pendientes.
- Guardas todavía no conectadas al activador externo ni habilitadas en equipo de usuario; mutex sintético y directorio de prueba aislados. Pendiente coordinar el mutex real de la versión antigua, sesiones Windows múltiples, cambios concurrentes de tarea y comandos directos, respaldo previo verificado, recuperación de bloqueos huérfanos y ensayo con binarios reales. No afirmar protección completa contra apagón o modificación externa. No instalar. Producción, Testing y Docker intactos.

---

## Farmi Native — N03.18b, transacción de actualización con intención persistente (14 diciembre 2026)

- CI 49428810836 success: registro COM y preparación/sustitución/reversión sintéticas de N03.18a aprobadas. 45761cd añade transacción de ensayo restringida a Windows CI alojada, bloqueo exclusivo de actualización, validación de recibo/huellas/plan/alcance, intención escrita antes de renombrar y recuperación conservadora al programa anterior sin eliminar paquetes. Ensaya interrupciones por excepción después de registrar intención, apartar versión anterior, activar candidato y durante reversión; reintento de recuperación y rechazo de bloqueo existente. No simula apagón físico ni garantiza durabilidad ante pérdida eléctrica. Prueba nueva pendiente. Falta coordinación con procesos Farmi/Node y tarea de respaldo, tratamiento de bloqueo huérfano, verificación de respaldo reciente y ensayo con binarios reales antes de habilitar activación. No instalar en PC; Producción, Testing y Docker intactos.

---

## Farmi Native — N03.18a, preparación de actualización reversible (14 diciembre 2026)

- bbcac70 añade native/program-update-stage.mjs, herramienta externa de preparación, no empaquetada. Verifica paquetes y huellas explícitas de manifiestos, igualdad del plan y de todos los archivos excepto binarios .NET del lanzador y dos documentos de respaldo/escritorio; rechaza cambios en SQL, Node y backend. Copia programa anterior y candidato a carpeta hermana independiente con recibo, no activa ni modifica base. No autentica editor: sigue sin firma Authenticode. dcb5df0 añade prueba CI de preparación, rechazo de huella/archivo protegido, sustitución y reversión exclusivamente sintéticas (DLL alterada nunca se ejecuta, marcadores de datos y respaldo intactos). Pruebas pendientes; no hay activador operativo, ni protección contra interrupción durante activación real. Siguiente N03.18b: validar pruebas, diseñar bloqueo de procesos/tarea y recuperación de interrupciones, comprobar respaldo reciente antes de activación. No instalar en PC todavía. Producción, Testing y Docker intactos.

---

## Farmi Native — N03.17e, registro COM aprobado en Windows (14 diciembre 2026)

- Revisión e5ec46c: smoke 49428485348, job 152147086919, pasos de construcción/instalación sintética y registro/consulta/conflicto/retiro de tarea deshabilitada completados con success. El fallo 1200002 también quedó reproducido en suite anterior 49427759186. Corrección específica validada; no acredita ejecución de respaldo real a las 18:00. Suite integral 49428485296 aún pendiente. Próximo N03.18: preparar actualización reversible del directorio de programa, comprobar igualdad del plan SQL y copia íntegra anterior, conservar directorio de datos y respaldos, ensayar sustitución y reversión en entorno sintético; no instalar todavía. Producción, Testing y Docker intactos.

---

## Farmi Native — N03.17d, tarea inexistente reconocida correctamente (14 diciembre 2026)

- Smoke Windows 49428327701, job 152146532853: paquete compilado/instalado en runner aislado; autoprueba falló con 1200002 = etapa 12 (consulta inicial de tarea inexistente) + código bajo HRESULT 2 (ERROR_FILE_NOT_FOUND). e5ec46c corrige filtro de excepción: compara HRESULT exacto 0x80070002 independientemente de si .NET lo materializa como COMException o FileNotFoundException; no silencia acceso denegado ni otros errores. Causa concreta del fallo observado localizada; corrección pendiente de ejecución Windows, no confundir con aprobación de registro o respaldo automático físico. Se mantiene la comprobación XML y la tarea sintética deshabilitada.
- Próximo: comprobar smoke del commit e5ec46c y suite integral; corregir cualquier fallo posterior. No instalar candidato previo ni sustituir datos. Producción, Testing y Docker intactos.

---

## Farmi Native — N03.17c, diagnóstico y corrección de verificación del Programador de tareas (14 diciembre 2026)

- CI 49426762011 falló exclusivamente en la autoprueba COM (código 1); compilación, instalación sintética, integridad, SQL, Edge, respaldo y restauración aprobados. 7b4becb añade código de etapa/HRESULT sin datos sensibles; CI 49427759186 pendiente. 478c567 reemplaza inspección dinámica de IAction/IExecAction por XML registrado, exige propietario SID, logon interactivo, privilegio mínimo y acción exacta; añade rechazo de XML alterado. Hipótesis de causa, no confirmada todavía. 7cfe649 añade smoke Windows independiente, tarea temporal deshabilitada, marcador sintético, sin base ni publicación. Validar ambos workflows y corregir según evidencia; no actualizar PC hasta aprobar y disponer de reversión segura.
- PC piloto: archivo PREPARAR_BASE_NATIVA.cmd faltante recuperado únicamente tras verificar bytes y SHA-256 del manifiesto (CRLF); paquete vuelve a verificar. Respaldo nuevo 777787 bytes verificado y restaurado aisladamente, 11 tablas, sin comparación con base activa. Usuario descargó checkout 99f4638 en carpeta independiente; no compilar/instalar esa revisión fallida. No se modifican datos, políticas de Windows, Producción, Testing ni Docker.

---

## Farmi Native — N03.17b, corrección de programación de respaldos (14 diciembre 2026)

- CI 49411953668 success (.NET 10). Usuario instaló piloto, confirmó persistencia y acceso offline; capturas de inventario, compra L 3000, POS simulado L 500/cambio L 100, caja ficticia L 1300 sin diferencia. Respaldo manual 777787 bytes SHA-256 y catálogo verificados; restauración aislada 11 tablas, base original intacta. Botón Respaldos falla en PC con scripts deshabilitados; reemplaza PowerShell por COM Task Scheduler 2.0, misma tarea SID, identidad/acción exacta y rechazo de conflicto/ejecución. CI registra tarea temporal deshabilitada y elimina; pendiente resultado y actualización local conservando base. No se cambian políticas, SQL ni producción/Testing/Docker.

---

## Farmi Native — N03.17a, migración a .NET 10 LTS (14 diciembre 2026)

- Usuario confirma migración tras aviso fin de soporte de .NET 8; PostgreSQL 17 detectado en PC, Git disponible, Node 26 existente, SDK pendiente. Cambia WinForms a net10.0-windows, SDK y runtime 10, CI comprueba ambos, manifiesto dotnetMajor 10 y runtimeconfig, prueba negativa TFM anterior. Guías del candidato histórico marcadas no instalar. SQL/DB sin cambios. CI nuevo pendiente, no entregar ni usar asistente .NET 8 previo. Tras CI verde congelar nuevo SHA y revalidar build privado, configurar Node 22 portátil sin reemplazar 26. Producción, Testing y Docker intactos.

---

## Farmi Native — fase N03.16b, construcción local aprobada (14 diciembre 2026)

- CI 49407212497 success sobre candidato congelado a992c51735cc0f138c217d1bfe3e4ab2b5e3b710: Preview, ZIP, extracción, SHA-256/recibo, rechazo sobrescritura, sin base/programa/publicación. Actualiza matriz y guía native/CONSTRUIR_PILOTO.md con comandos de checkout independiente y build local. No se modifica candidato ni código; el ZIP CI no se carga. Próximo: construir en equipo/VM de ensayo con requisitos, autorizar prueba, resolver firma Authenticode y completar 13 casos manuales; no hay acceso a PC física ni canal privado de binarios. No comercial/fiscal. Producción, Testing y Docker intactos.

---

## Farmi Native — fase N03.16a, candidato congelado y construcción privada local (14 diciembre 2026)

- Candidato aprobado exacto a992c51735cc0f138c217d1bfe3e4ab2b5e3b710; CI 49405236344 y 49404928612 success, 29/29 unitarias y 21 etapas exitosas. Actualiza matriz A01–A12 con evidencia, A13–A15 requieren PC físico/canal/firma, A16 no operativo. Nuevo workflow de construcción local sin base/instalación/publicación, checkout del SHA congelado, preview, ZIP, recibo y SHA-256, rechazo de sobrescritura; resultado pendiente. Repositorio público confirmado: no upload ni release. Siguiente verificar construcción y efectuar 13 casos de PC piloto con datos ficticios y autorización; no instalador descargable ni firma Authenticode. Producción, Testing y Docker intactos.

---

## Farmi Native — fase N03.15c, candidato reproducible y protocolo de PC piloto (14 diciembre 2026)

- CI 49404231202, 49404598706 y 49404928612 en ejecución; todavía no llegaron a instalación completa al consultar. Sin nuevos fallos finales confirmados. Añade native/build-pilot.ps1: SHA esperado, checkout limpio, requisitos SDK/Node, vista previa, construcción local aislada, ZIP extraído verificado, recibo SHA-256, destino nuevo fuera del repo/programa/datos; no instala ni publica. native/PC_PILOT_CHECKLIST.md detalla 13 casos físicos y evidencia. Script no ejecutado en Windows en esta revisión; no hay ZIP descargable, firma ni autorización operativa. Próximo comprobar CI final, corregir fallos y autorizar ensayo privado solo tras evidencia. Producción, Testing y Docker intactos.

---

## Farmi Native — fase N03.15b, revisión de auditoría y alcance de paquete (14 diciembre 2026)

- CI 49404231202 y 49404598706 en ejecución, sintaxis/unitarias aprobadas; sin resultados finales. Corregido selector first-run login según HTML y prueba Edge previa (Entrar a FARMI), logout explícito. Añade prueba de colisión HTTP con listener ajeno, exige error sin señal listo ni sustituir listener. Constructor/verificador comparten lista exacta de archivos permitidos y plan; rechazan extras con hashes regenerados y metadatos inesperados, prueba en copia temporal de ZIP extraído. Sin firma Authenticode ni publicación, validación nueva pendiente. Siguiente revisar CI y casos manuales antes de liberar candidato. Producción, Testing y Docker intactos.

---

## Farmi Native — fase N03.15a, matriz de aceptación y persistencia de instalación (14 diciembre 2026)

- CI 49402996040/49403288339 fallaron por el mismo código esperado de reinstalación; logs confirman ZIP, programa instalado, integridad, estado PostgreSQL y rechazo. 49404231202 en ejecución con corrección N03.14b. Añade native/ACCEPTANCE.md con evidencia histórica y bloqueos; workflow extrae ZIP y verifica, first-run desde paquete extraído prueba alteración, producto ficticio persistente tras cierre HTTP y PostgreSQL/reinicio, acceso Edge con red externa bloqueada y respaldo. desktop-run termina HTTP si se cierra stdin o falla bind, no detiene DB. Pruebas nuevas pendientes. Sin paquete descargable ni aprobación operativa, firma y PC real pendientes. Próximo revisar resultados de CI, corregir bloqueos y completar auditoría. Producción, Testing y Docker intactos.

---

## Farmi Native — fase N03.14b, programación de respaldo y cierre HTTP (14 diciembre 2026)

- CI 49402428772/49402732598 fallaron tras rechazo esperado de reinstalación; logs confirman paquete construido/copias y rechazo, paso PowerShell conservaba exit 1. Corrige usando Start-Process y validación exacta de código 1, exit 0 tras ZIP. 49402996040/49403288339 pendientes. GUI Respaldos permite consultar tarea propia, programar 18:00 y retirar mediante PowerShell fijo/Node empaquetado, sin cambiar política. Cierre HTTP mediante stdin, espera salida y deja PostgreSQL activo; CI verifica cierre. No registra tareas ni prueba logon real. Próximo revisar resultados de CI y auditoría N03.15; sin distribución pública. Producción, Testing y Docker intactos.

---

## Farmi Native — fase N03.14a, inicio opcional al entrar en Windows (14 diciembre 2026)

- CI 49402428772, 49402732598 y 49402996040 en ejecución al consultar. Farmi.exe ofrece casilla Iniciar con Windows solo en instalación reconocida y servicio validado, desactivada por defecto; HKCU Run valor propio y comando absoluto --autostart, no modifica registro ajeno, permite retirar propio incluso si falla servicio. Inicio minimizado sin navegador, una instancia, no crea DB ni usuarios. CI ejecuta autoprueba del binario en clave temporal HKCU, no registra inicio real. No instala servicio SYSTEM, requiere login, reinicio físico/GUI pendientes. Siguiente N03.14b verificación de apagado/reinicio, revisión de CI y respaldo programado integrado. Producción, Testing y Docker intactos.

---

## Farmi Native — fase N03.13d, asistente de primera instalación (14 diciembre 2026)

- CI 49401883259 aprobada (arranque backend y compilación Farmi.exe framework-dependent); 49402428772 y 49402732598 en ejecución al consultar. Nuevo desktop-setup combina preparación inicial protegida y creación de administrador. GUI agrega Preparar Farmi solo si no existe directorio de datos, confirmación, ejecución asíncrona local, cierre bloqueado durante preparación, contraseña mostrada una vez sin registros, arranque tras confirmación, fallos parciales sin reinicializar. CI first-run usa comando combinado y verifica rechazo de duplicados. No instala PostgreSQL/.NET ni se distribuye ZIP; pruebas nuevas y GUI real pendientes. Siguiente N03.14 inicio automático opcional por usuario, condicionado a corregir resultados de CI. Producción, Testing y Docker intactos.

---

## Farmi Native — fase N03.13c, validación de primera instalación (14 diciembre 2026)

- CI 49401883259 y 49402428772 en ejecución al consultar. Compilación win-x64 explícita; primera instalación en perfil temporal independiente del runner alojado, desde paquete, prepara módulos y administrador, rechaza duplicados, inicia servicio desde base detenida, consulta inventario vacío y verifica respaldo. Conserva marcador y directorio de instalación sintética anterior; detiene perfil temporal antes de borrarlo. Lanzador muestra estado de primera instalación/directorio incompleto, botón Carpeta. CI pendiente, no se afirma instalación probada ni ZIP descargable; .NET 8 Desktop/PostgreSQL 17 siguen requisitos. Próximo N03.13d validar resultados y simplificar instalación/inicio de servicios. Producción, Testing y Docker intactos.

---

## Farmi Native — fase N03.13b, paquete de instalación Windows por usuario (14 diciembre 2026)

- CI 49401292479 y 49401883259 en ejecución al consultar. Empaquetado Windows x64: dotnet publish framework-dependent, Node 22 + licencia, archivos Native y SQL del plan explícitos, manifiesto SHA-256 y comprobación completa. Instalador por usuario copia a directorio Program separado del clúster Pilot, rechaza sobrescritura, no prepara/modifica DB; comandos independientes para preparar base nueva y crear admin, script de acceso directo opcional. CI arma ZIP local, verifica copia, instala en runner sintético, verifica estado y rechazo de reinstalación. Repositorio público confirmado: no se publica ZIP ni artefactos. Requiere PostgreSQL 17 y .NET 8 Desktop previos; sin firma Authenticode, instalador monolítico, prueba GUI/instalación nueva ni descarga confirmada. Siguiente N03.13c validación y refinamiento de instalación/arranque inicial. Producción, Testing y Docker intactos.

---

## Farmi Native — fase N03.13a, lanzador de escritorio Windows (14 diciembre 2026)

- CI 49400827521 y 49401292479 en ejecución al consultar. Proyecto WinForms .NET 8 Farmi.exe (framework-dependent), instancia por SID, inicia Node empaquetado de ruta fija, espera señal del servicio propio antes de abrir localhost, cierre solo de proceso HTTP sin matar PostgreSQL. desktop-prepare explícito solo nueva instalación, secuencia de módulos desde CI, admin separado; desktop-run verifica instalación existente y plan, inicia clúster identificado, no crea DB ni migra, valida módulos y usa recuperación UI. CI añade prueba de arranque desde PostgreSQL detenido, rechazo de reinicialización, salud HTTP y compilación GUI. No se generó instalador ni ejecutable descargable confirmado, no se empaquetaron runtimes ni se probó GUI/instalación nueva. Próximo N03.13b empaquetado y preparación de instalador Windows, revisar CI. Producción, Testing y Docker intactos.

---

## Farmi Native — fase N03.12d, generación de paquetes para distribución privada (14 diciembre 2026)

- CI 49400145905 aprobada (activación reversible); 49400827521 en ejecución al consultar. Generador offline update-publish.mjs/update-publisher.mjs: verifica igualdad del plan SQL de base/candidato, huella autorizada Ed25519, tres archivos UI exactos, sintaxis sin ejecución, release creciente, hashes y firma, verifica con consumidor y publica directorio local sin sobrescribir. Clave privada externa a repositorios/destino, no se incluye en paquete, pruebas efímeras. CI amplía sintaxis y tests de generación/verificación, rechazo de firma, rutas, extras y versión. No se publicó ni distribuyó paquete real, no hay canal remoto ni actualización automática del binario/DB. Siguiente N03.13a preparar instalador Windows y lanzador Farmi.exe, revisando CI. Producción, Testing y Docker intactos.

---

## Farmi Native — fase N03.12c, prueba integrada de reinicio y recuperación (14 diciembre 2026)

- CI 49399478735 aprobada (verificación y preparación de actualización); 49400145905 en ejecución al consultar. Nuevo ui-serve-recover opt-in: solo ante payload activo inválido y registro válido, verifica anterior y publica reversión bajo bloqueo conservando máximo release. ui-serve estricto sigue bloqueando fallos. CI Edge ampliada: clave efímera, paquete firmado real, stage y activate con respaldos, servidor activo conserva versión, reinicio sirve nueva UI, prueba Edge, rechazo sintaxis de release posterior, corrupción de payload, arranque estricto falla y arranque de recuperación retorna UI original; inventario comparado antes/después y baseline intacta. Pruebas nuevas pendientes. No recupera fallos funcionales del navegador automáticamente, no hay canal remoto ni instalador. Próximo N03.12d revisión y canal de distribución firmado o instalador según validaciones. Producción, Testing y Docker intactos.

---

## Farmi Native — fase N03.12b, activación reversible de interfaz firmada (14 diciembre 2026)

- CI 49398863675 aprobada (protección de respaldos); 49399150984 y 49399478735 en ejecución al consultar. Activación selecciona paquete preparado por registro atómico active.json sin reemplazar UI original, revalida firma, huellas, plan, respaldo preparado y genera respaldo nuevo; preflight node --check sin ejecutar código. UI serve carga buffers verificados de versión seleccionada; servidor ya iniciado mantiene versión hasta reinicio. Rollback manual valida versión anterior sin necesitar payload activo, conserva máximo release para impedir regresión/reutilización. Tests de rechazo, respaldo, sintaxis, activación, corrupción y reversión. No migra PostgreSQL, no hay comprobación visual posterior ni reinicio/rollback automático, clave de firma real pendiente. Siguiente N03.12c prueba integrada de inicio y reversión con paquetes sintéticos. Producción, Testing y Docker intactos.

---

## Farmi Native — fase N03.12a, verificación y preparación de actualizaciones firmadas (14 diciembre 2026)

- CI 49398219308 aprobada (restauración aislada PostgreSQL); 49398541955, 49398863675 y 49399150984 en ejecución al consultar. Módulo update-lib: clave pública Ed25519 fijada con huella SHA-256 independiente, manifiesto firmado, release monotónico desde línea base 1, compatibilidad del plan y huella exacta de UI, solo 3 archivos UI, límites de tamaño y rechazo de extras/redirecciones. Comandos update-trust-key/check/stage; stage requiere respaldo nuevo verificado y guarda paquete en directorio privado, sin activar, reemplazar UI ni tocar DB. Pruebas sintéticas de firma, clave ajena, alteración, rollback, rutas, compatibilidad y respaldo requerido. CI pendiente. Sin clave de firma real ni canal de descarga. Siguiente N03.12b activación reversible, validación de respaldo y rollback bajo bloqueo, todavía sin migraciones SQL. Producción, Testing y Docker intactos.

---

## Farmi Native — fase N03.11e, auditoría de cadena de respaldo (14 diciembre 2026)

- CI 49397887896 aprobada (respaldo PostgreSQL, idempotencia diaria y verificación); 49398219308, 49398541955 y 49398863675 en ejecución al consultar. Corrige orden de copias al cruzar medianoche UTC dentro del mismo día Honduras, verifica concordancia de hora de identificador/manifiesto, elimina salida descifrada incompleta al fallar, normaliza huellas a UTC/ISO. Nueva prueba Windows backup-protection-ci: pg_dump real existente → cifrado → importación independiente → pg_restore aislado → huellas contra origen sintético, sin tocar base activa. Sustituye prueba de restauración directa en CI para cubrir cadena completa, mantiene comando manual. Pruebas nuevas pendientes. No se afirma recuperación operativa, cifrado local ni prueba de disco externo real; siguen pendientes junto a instalación de tarea Windows. Próximo N03.12 diseño seguro de actualización, condicionado a corregir cualquier fallo de CI. Producción, Testing y Docker intactos.

---

## Farmi Native — fase N03.11d, exportación cifrada y conservación (14 diciembre 2026)

- CI 49397887896, 49398219308 y 49398541955 en ejecución al consultar. AES-256-GCM con nonce aleatorio y clave portátil 32 bytes separada, exportación verificada a directorio elegido fuera de instalación, importación autenticada y verificación sin modificar DB; no sobrescribe copias. Informe de conservación 30 días editable (solo revisión, última válida protegida, no elimina). Tests de ida/vuelta, clave errónea, alteración, no sobrescritura y conservación. Original local sigue sin cifrar, copia externa manual, pérdida de clave impide descifrar; no es recuperación operativa. CI pendiente. Próximo revisión de validaciones y recuperación de instalación/actualización Native. Producción, Testing y Docker intactos.

---

## Farmi Native — fase N03.11c, programación diaria Windows (14 diciembre 2026)

- CI 49397524364, 49397887896 y 49398219308 en ejecución al consultar. Script backup-schedule.ps1 con Preview/Install/Status/Remove, tarea exclusiva por SID con InteractiveToken/LeastPrivilege, 18:00 local editable, repetición horaria, inicio de sesión, StartWhenAvailable y reintentos; rutas absolutas y sin contraseñas en argumentos, no sobrescribe tareas ajenas. Comando backup-scheduled verifica usuario/ruta y usa backup-daily, sin iniciar/detener PostgreSQL ni reconstruir días pasados. CI verifica XML sin registrar tareas y ejecuta comando en clúster sintético. No se instaló tarea en PC real; pruebas pendientes. Próximo N03.11d protección de respaldo, política de retención y copia externa segura. Producción, Testing y Docker intactos.

---

## Farmi Native — fase N03.11b, restauración aislada de verificación (14 diciembre 2026)

- CI 49397251317, 49397524364, 49397887896 aún en ejecución al consultar. Comando backup-restore-check: valida copia local y huella, copia a directorio temporal privado, initdb PostgreSQL 17 con credencial efímera y puerto 56434, verifica identidad antes de SQL/pg_restore, recrea roles NOLOGIN, restaura en transacción, valida plan y permisos, calcula huellas de tablas principales y registra evidencia separada; detiene y elimina solo clúster temporal. CI sintética compara huellas de origen en reposo y restauración; pruebas unitarias de identidad, roles y nombres permitidos. No es recuperación operativa completa, no habilita login ni sustituye base, no restaura roles globales/credenciales originales. CI pendiente. Próximo N03.11c programación diaria Windows; cifrado, copia externa y restauración operativa aún pendientes. Producción, Testing y Docker intactos.

---

## Farmi Native — fase N03.11a, núcleo de respaldos locales (14 diciembre 2026)

- CI 49397251317 y 49397524364 en ejecución al consultar; recibos 49396521052 aprobados previamente. Implementa backup-create, backup-daily (una copia por fecha Honduras) y backup-verify: pg_dump custom de base local PostgreSQL 17 identificada, directorio protegido, publicación de paquete temporal, tamaño SHA-256 y catálogo pg_restore, bloqueo entre comandos, sin eliminación de copias completadas. Unit tests de fecha, idempotencia, corrupción, rutas y fallos; CI Windows crea y verifica copia sintética después de Edge, sin subir archivos. No está cifrado; incluye base y datos sensibles, no roles globales, secretos de conexión ni archivos de instalación. No equivale a restauración verificada, programación automática aún pendiente. Siguiente N03.11b restauración aislada y N03.11c programación Windows. Producción, Testing y Docker intactos.

---

## Farmi Native — fase N03.10g, revisión integral de Finanzas piloto (14 diciembre 2026)

- CI 49396308793 aprobada (historial de abonos). CI 49396841904 falló por SyntaxError Unexpected end of input en launcher; corregido en abc4669, cuya ejecución 49397251317 superó sintaxis y etapa SQL al consultar. Recibos 49396521052 aún en ejecución. Auditoría: se detectó que ruta HTTP anterior permitía efectivo sin caja; se bloquea cuando la integración está disponible, conservando consulta/transferencia y rutinas SQL piloto internas anteriores. Recibo ahora revalida y muestra vínculo, turno, saldo o ausencia de movimiento. Edge amplía casos de intento por ruta antigua, conciliación 1.00−0.01=0.99, cierre sin diferencia, reintento tras cierre sin duplicación y consulta histórica. CI nueva pendiente; impresión física y prueba concurrente real pendientes. No se toca ERP operativo, dinero real, Producción, Testing ni Docker. Próximo: validar ejecuciones y avanzar a respaldo/restauración Native.

---

## Farmi Native — fase N03.10f.7b, interfaz de abonos con caja piloto (14 diciembre 2026)

- Se corrige llave de cierre faltante en guardia de launcher de N03.10f.7a. La ventana consulta turno y revisión, muestra saldo de caja, exige turno válido para efectivo y bloquea insuficiencia/límite; usa ruta atómica para efectivo, transferencia independiente. Confirma movimiento vinculado, saldo posterior y reintento exacto. Nueva consulta autorizada de vínculo por pago, cuenta y tipo; historial muestra turno/movimiento y saldo o ausencia de vínculo histórico. Pruebas Edge añadidas con caja cero, fondo ficticio, egreso, transferencia y aislamiento por tipo. CI pendiente; no altera ERP original, inventario ni dinero real. Siguiente revisión integral de Finanzas piloto y respaldo/restauración Native. Producción, Testing y Docker intactos.

---

## Farmi Native — fase N03.10f.7a, motor atómico de abonos y caja piloto (14 diciembre 2026)

- CI 49395745237, 49396308793 y 49396521052 en ejecución al consultar. Ruta SQL/HTTP nueva de efectivo vinculada explícitamente a turno y revisión; bloquea deuda y caja por administrador en orden fijo, valida saldo de ambos, guarda abono y movimiento de caja en una transacción con vínculo único, reintento exacto incluso tras cierre, rechazo de turno cerrado/ajeno, saldo insuficiente, operación reutilizada y revisión antigua. Cobro ingreso, pago egreso; cierre usa el libro existente. Transferencias y simulaciones antiguas quedan independientes, sin migración retroactiva. Smoke verifica saldos, aislamiento y cierre. CI pendiente; siguiente N03.10f.7b conexión de ventana, consulta de vínculo y pruebas Edge. No modifica ERP original, inventario ni caja real. Producción, Testing y Docker intactos.

---

## Farmi Native — fase N03.10f.6, recibos de abonos ficticios (14 diciembre 2026)

- CI 49395745237 y 49396308793 en ejecución al consultar. Desde historial → detalle → Ver recibo / reimprimir, vista previa carta y diálogo estándar de impresión Windows/Edge; verifica nuevamente sesión, cuenta, tipo y registro inmutable antes de previsualizar e imprimir. Recibo no fiscal, identifica registro, operación, cuenta, fecha Honduras, método, referencia, saldo anterior, importe y saldo posterior. Usa ID de cuenta, no nombre actual del titular porque el libro histórico no guarda ese nombre. No emite correlativo fiscal, no altera saldos ni crea otro abono al reimprimir. Edge verifica contenido, igualdad vista/impresión simulada, reimpresión y ausencia de cambios; CI pendiente, impresión física pendiente. Siguiente integración atómica con caja exclusivamente ficticia. Producción, Testing y Docker intactos.

---

## Farmi Native — fase N03.10f.5, historial de abonos ficticios (14 diciembre 2026)

- CI 49395277620 y 49395745237 en ejecución al consultar. Consulta inmutable por administrador, cuenta y tipo; 50 registros por página, totales, fecha Honduras, método, referencia, saldo anterior/posterior y operación. Ventana separada desde detalle de CxC/CxP, consulta de detalle nuevamente autorizada, limpieza por sesión. Smoke SQL con 51 registros, paginación, aislamiento y rollback; Edge consulta abono ficticio de transferencia. CI pendiente. Siguiente impresión de recibos ficticios; caja aún independiente. Producción, Testing y Docker intactos.

---

## Farmi Native — fase N03.10f.4, ventana de abonos ficticios (14 diciembre 2026)

- CI 49394140044 aprobada, 49394855551 y 49395277620 en ejecución al consultar. Desde detalle de CxC/CxP abre cobro/pago ficticio con saldo original, abonos simulados, saldo disponible y resultado proyectado, importe exacto, efectivo/transferencia, referencia ficticia y confirmación. Solo administrador y cuentas elegibles; servidor revalida saldo y vínculo. UUID único, reintento exacto ante respuesta incierta, bloqueo de cierre durante intento pendiente, limpieza por sesión. Después del abono muestra registro confirmado y vuelve a consultar saldo piloto. Pruebas Edge añadidas para transferencia parcial, validación y conservación de cuenta original; CI pendiente. Historial de simulaciones e impresión siguientes. No toca caja real ni piloto, ERP o inventario. Producción, Testing y Docker intactos.

---

## Farmi Native — fase N03.10f.3, motor de abonos ficticios (14 diciembre 2026)

- CI 49394140044 y 49394855551 en ejecución al consultar. Nuevo módulo SQL/HTTP separado para simular cobros y pagos parciales/totales sobre saldo consultado; libro privado por administrador y tipo de cuenta, sin tocar ERP, caja ni inventario. UUID idempotente por usuario, revisión de saldo, bloqueo de concurrencia, huella de origen, validación de documento y titular/historial, rechazo de excesos y fuentes modificadas. Efectivo y transferencia ficticios; no recibos ni conexión bancaria. Smoke SQL comprueba saldo, repetición, conflicto, aislamiento y rollback. CI pendiente, interfaz, historial visual de simulaciones y eventual integración atómica con caja ficticia siguientes. No habilita cobros reales. Producción, Testing y Docker intactos.

---

## Farmi Native — fase N03.10f.2, interfaz de cuentas por cobrar y pagar (14 diciembre 2026)

- CI 49392957175, 49393333575 y 49393623735 confirmadas exitosas; 49394140044 en ejecución al consultar. Finanzas → Cuentas por cobrar / pagar: ventana compacta común, búsqueda y filtros de estado, totales del filtro, paginación superior e inferior, detalle de saldos, notas existentes e historial paginado, avisos de excesos, documento sin vínculo y pagos no conciliados. Solo lectura, administrador, limpieza de datos al cerrar/cambiar sesión y descarte de respuestas tardías. Añadidas verificaciones Edge de CxP, búsqueda, limpieza y apertura de CxC. CI de esta fase pendiente; todavía no permite abonos, pagos ni recibos. Producción, Testing y Docker intactos.

---

## Farmi Native — fase N03.10f.1, consulta de cuentas por cobrar y pagar (14 diciembre 2026)

- CI 49392957175 completado con éxito (motor cierre); 49393333575 y 49393623735 en ejecución. Nuevo módulo SQL/HTTP de solo lectura por cuenta administrador: CxC (total + notas débito − abonos − notas crédito) y CxP (total − pagado), vencimiento Honduras, búsqueda cliente/proveedor/documento, estado, paginación 50, detalle de historial de pagos y notas existentes por tipo y cuenta. Identifica saldo excesivo, documento sin vínculo y abonos que no coinciden con historial registrado; no inventa pagos históricos. No permite abonos, crédito, notas ni modificaciones. Smoke sintético incluye notas, vencimiento, búsqueda, historial separado por tipo, aislamiento y rollback. CI nueva pendiente; interfaz y posterior motor de abonos piloto pendientes. Producción, Testing y piloto Docker intactos.

---

## Farmi Native — fase N03.10e.3, impresión de arqueo ficticio (14 diciembre 2026)

- CI 49392957175 y 49393333575 en etapa SQL al consultar. Vista previa e impresión de comprobante de cierre desde historial, lectura nuevamente autorizada del registro guardado antes de previsualizar e imprimir, verificación de importes/revisión; si cambia de página o registro no coincide se exige actualizar. Formato carta compartido con impresión de compras/ventas, turno, fechas Honduras, saldo inicial, ingresos, egresos, cantidad, esperado, contado, diferencia y motivo; aviso PILOTO NO FISCAL SIN VALIDEZ TRIBUTARIA. Edge verifica vista e impresión simulada y limpieza. Nueva CI pendiente, impresión física no realizada. Siguiente cuentas por cobrar/pagar. Producción, Testing y piloto Docker intactos.

---

## Farmi Native — fase N03.10e.2, interfaz de arqueo y cierres (14 diciembre 2026)

- CI 49391924551 y 49392322296 completadas con éxito (movimientos SQL y Edge); CI 49392957175 en etapa SQL al consultar. Nueva ventana de arqueo en Caja piloto con saldo esperado, contado, diferencia, motivo obligatorio y confirmación de cierre; comparación de respuesta con turno/revisión esperados y reintento exacto ante incertidumbre, sin permitir nuevas entradas durante cierre. Historial paginado de cierres, detalle de apertura, importes, movimientos y motivo; solo lectura. Edge verifica L300.25 esperado/L295.25 contado, faltante L5, motivo obligatorio, cierre confirmado, historial y nueva apertura cero. CI nueva pendiente; impresión de arqueo siguiente. Sin dinero real. Producción, Testing y piloto Docker intactos.

---

## Farmi Native — fase N03.10e.1, motor de arqueo y cierre de caja ficticia (14 diciembre 2026)

- CI 49391540820 aprobada completa (Finanzas y apertura de caja); CI 49391924551 y 49392322296 superaron SQL de movimientos y siguen en ejecución al consultar. Nuevo motor de arqueo/cierre: saldo esperado calculado en servidor, efectivo contado ficticio, diferencia firmada y motivo si no coincide; verifica balance de cada entrada, revisión y bloqueo del turno, guarda cierre y marca turno cerrado en una transacción. UUID de operación y reintento idempotente; rechaza cambios tras cierre y permite nueva apertura. Historial paginado por cuenta, sin edición/borrado por gateway. Smoke incluye faltante L5, cierre exacto cero, conflictos, aislamiento, rechazo de movimientos posteriores y rollback sin cambios del ERP. HTTP preparado; interfaz y CI nueva pendientes. Sin dinero real. Producción, Testing y piloto Docker intactos.

---

## Farmi Native — fase N03.10d.2, interfaz de movimientos de caja ficticia (14 diciembre 2026)

- CI 49391540820 superó etapa SQL de Finanzas y apertura, aún pendiente Edge al consultar. CI 49391924551 en SQL. Ventana Caja piloto integra ingreso/egreso, concepto, confirmación ficticia, saldo e historial paginado, valores confirmados y conciliados con PostgreSQL, revisión del turno y UUID idempotente. Ante error incierto conserva payload exacto y bloquea nuevas operaciones hasta confirmar el intento; rechazo explícito exige actualizar. Edge prueba L250.50 + L100 - L50.25 = L300.25, rechazo de egreso L400, persistencia al reabrir, separación de caja real. Nueva CI pendiente, arqueo y cierre siguientes. Producción, Testing y piloto Docker intactos.

---

## Farmi Native — fase N03.10d.1, motor de movimientos de caja ficticia (14 diciembre 2026)

- CI 49390941857 y 49391211277 fallaron por el mismo fixture sin invoiceNumber; corrección 916619c en CI 49391540820 aún en ejecución. Nuevo libro independiente, entradas inmutables por turno, ingresos/egresos positivos a centavos, concepto 3–120, revisión y UUID idempotente, bloqueo por cuenta y turno, saldo calculado desde apertura y movimientos, rechazo de egreso superior al saldo y límite de L1 millón. Consulta paginada 50, fecha y saldo después de cada movimiento, solo cuenta administradora. Sin efectos en ERP, ventas, bancos ni dinero real; sin edición/borrado. Smoke de saldo L250.50+100−50.25=L300.25, precisión, conflictos, duplicidad, permisos, aislamiento y rollback. HTTP preparado, interfaz y CI pendientes. Siguiente ventana de movimientos y cierre. Producción, Testing y piloto Docker intactos.

---

## Farmi Native — fase N03.10c.2, interfaz de apertura de caja ficticia (14 diciembre 2026)

- CI 49390622693 falló SQLSTATE 22023: Invoice number is required, fixture financiero omitió invoiceNumber. Se agregan números ficticios únicos sin modificar triggers ni validadores. CI 49390941857 y 49391211277 en curso al consultar. Ventana Finanzas → Caja piloto: consulta turno vigente, saldo inicial con centavos, confirmación de datos ficticios, UUID de operación, recuperación por consulta ante resultado incierto, bloqueo doble apertura y reapertura de ventana mostrando turno. No integra dinero real ni altera resumen de caja no conciliada. Edge verifica apertura L250.50, duplicado 409, recuperación y separación de caja real; nueva CI pendiente. Siguiente movimientos y arqueo. Producción, Testing y piloto Docker intactos.

---

## Farmi Native — fase N03.10c.1, apertura de caja piloto (14 diciembre 2026)

- CI auditoría 49389964809 y 49390242192 aprobadas; Finanzas 49390622693/49390941857 en ejecución al consultar. Módulo privado de turnos de caja ficticia, cuenta administrador, importe inicial en centavos incluso cero, UUID de operación, revisión y fecha; bloqueo transaccional por cuenta e índice único de caja abierta. Reintento idéntico recupera turno, distinto importe o segunda apertura rechazada. HTTP local requiere synthetic:true; lectura de turno actual. Sin afectar ERP, ventas, inventario, caja real ni cuentas bancarias. Pruebas SQL de permisos, idempotencia, apertura cero, aislamiento y rollback. CI nueva pendiente, interfaz apertura y movimientos/cierre pendientes. Producción, Testing y piloto Docker intactos.

---

## Farmi Native — fase N03.10b, interfaz de Finanzas (14 diciembre 2026)

- CI 49389684896 aprobada (interfaz fiscal persistente); CI auditoría 49389964809/49390242192 y resumen 49390622693 en curso al consultar. Ventana Finanzas exclusiva de administrador, período hoy/mes/fechas personalizadas, consulta PostgreSQL, ventas piloto y pagos ficticios, compras por método, cuentas por pagar actuales de todas las fechas y saldo vencido, indicador de sobrepago; caja explícitamente no conciliada. Verifica conciliación de importes proyectados, limpia resultados al cambiar filtros/cerrar, no modifica registros. Edge comprueba venta sintética registrada, transferencia, compras/deudas, período inválido y limpieza. Nueva CI pendiente. Siguiente libro de caja piloto separado y apertura/ingresos/egresos/cierre. Producción, Testing y piloto Docker intactos.

---

## Farmi Native — fase N03.10a, resumen financiero de solo lectura (14 diciembre 2026)

- Inicia Finanzas: módulo SQL/HTTP por cuenta administrador, período de hasta 366 días y fecha Honduras, ventas exclusivamente nativeTrial separadas de compras registradas por método, ISV de ventas y cuentas por pagar vigentes de todas las fechas (saldo y vencido). No representa caja conciliada, flujo real, utilidad neta ni libro fiscal; cashBalance=null. No altera registros. Excluye estados de cancelación conocidos y valida importes en centavos; datos históricos incompatibles fallan cerrados. Fixture sintético separado de ventas, compras y deudas, período, exclusión de ventas no piloto/anuladas, aislamiento, rollback. CI anteriores aún en curso al consultar; CI nueva pendiente. Siguiente interfaz de Finanzas y posteriormente libro de caja separado, sin usar importes piloto como efectivo real. Producción, Testing y piloto Docker intactos.

---

## Farmi Native — fase N03.9h.4b, interfaz de auditoría fiscal (14 diciembre 2026)

- CI 49389264752 completado con éxito (persistencia fiscal SQL y Edge); 49389684896 y 49389964809 aún en ejecución al consultar. Nueva ventana Historial de cambios fiscales desde configuración, consulta paginada y fecha/hora de Honduras, creación/modificación y detalle antes/después, revisiones y campos permitidos, sin CAI ni RTN, sin edición ni eliminación. Conserva formulario al cerrar historial y limpia detalle. Edge guarda y modifica borrador ficticio, comprueba dos eventos, cambio de correlativo 00000001→00000002, cierre y ausencia de pérdida de formulario. CI nueva pendiente. Emisión fiscal y cobro real deshabilitados; siguiente revisión de controles para salida del piloto y comienzo de Finanzas. Producción, Testing y piloto Docker intactos.

---

## Farmi Native — fase N03.9h.4a, auditoría de borradores fiscales (14 diciembre 2026)

- CI 49388782312 aprobado integralmente (validador fiscal, venta integrada e impresión simulada); 49389264752 superó SQL de persistencia, Edge en curso; 49389684896 aún en SQL. Nuevo módulo aditivo de auditoría local: trigger transaccional sobre creación/actualización efectiva de borrador, revisiones anterior/nueva, fecha, campos cambiados y valores anteriores/nuevos de serie/rango/correlativo/fecha límite; sin CAI, RTN ni tokens. Tabla privada con RLS, sin permisos directos del gateway, consulta por cuenta administrador, páginas de 50, sin endpoint de edición/borrado. Registros existentes antes de instalar el módulo no se reconstruyen. Pruebas SQL de creación, cambio, no-op, conflicto, aislamiento, permisos, no mutación del registro fiscal y rollback. HTTP preparado; interfaz de historial y CI pendientes. No emisión, reserva ni autorización fiscal real. Producción, Testing y piloto Docker intactos.

---

## Farmi Native — fase N03.9h.3b, interfaz de persistencia fiscal ficticia (14 diciembre 2026)

- CI 49388782312 en Edge y 49389264752 en SQL al consultar. Ventana fiscal carga borrador propio al abrir, permite recargar, comprobar y guardar solo identificadores ficticios tras verificación exacta de campos, revisión UUID y nueva validación SQL. Cambios invalidan resultado; conflicto o guardado incierto bloquea reintentos hasta recargar. Confirma descarte de cambios y limpia el formulario al cerrar; Limpiar no borra el borrador guardado. Pruebas Edge guardado, invalidación, recarga y reapertura. Nueva CI pendiente, sin emisión ni almacenamiento de CAI real. Producción, Testing y piloto Docker intactos.

---

## Farmi Native — fase N03.9h.3a, persistencia de borradores fiscales ficticios (14 diciembre 2026)

- CI 49388782312 en etapa SQL al consultar. Módulo privado separado del ERP, RLS, sin privilegios directos de gateway; lectura y guardado por sesión de administrador y cuenta propia, revisión UUID y bloqueo por cuenta, revalidación fiscal antes de guardar, no-op conserva revisión. Solo permite RTN/CAI/serie ficticios definidos; no almacena autorizaciones reales ni modifica settings, correlativos, registro de facturas o emisión. Pruebas SQL de creación, lectura, actualización, conflicto, rechazo de identificador real, aislamiento, permisos y rollback. HTTP local preparado; interfaz de cargar/guardar pendiente y nueva CI pendiente. No se afirma cifrado en reposo. Producción, Testing y piloto Docker intactos.

---

## Farmi Native — fase N03.9h.2, interfaz de borrador fiscal (14 diciembre 2026)

- CI 49387761298 falló por ciPreviewResponse.status (corregido en 4886014); CI 49388079972 falló SQLSTATE 42702 por referencia k ambigua en fiscal_draft. Se califica la columna fields.field_name; módulo nuevo aún no aprobado, cambio de hash exige revisar cualquier instalación previa del borrador antes de migrar (no se modifica ninguna base existente aquí). Ventana Configuración fiscal para administrador, campos de texto preservan ceros, fecha límite, vista previa, cantidad restante, días y aviso de vencimiento próximo. Consulta local, sin guardar CAI/RTN o reservar número, limpia datos y resultados al cerrar o editar, emisión deshabilitada. Edge prueba borrador válido, rango inválido y limpieza; CI pendiente. Impresión y registro integrado aún pendientes de revalidación. Producción, Testing y piloto Docker intactos.

---

## Farmi Native — fase N03.9h.1, validador de borrador fiscal (14 diciembre 2026)

- CI integración 49387154985 falló por TypeError ciPreviewResponse.status is not a function en Edge; corregido uso de propiedad fetch. CI impresión 49387761298 en curso. Nuevo módulo SQL/HTTP de solo consulta para administrador: formato de RTN/CAI/serie según reglas históricas de Farmi, rango de 8 dígitos, correlativo dentro del rango, fecha válida y no vencida en Honduras, registro global (representaciones con/sin separador), agotamiento y vista previa del número. No guarda datos, no reserva correlativos, no emite documentos ni confirma autorización del SAR; el número de vista previa es solo informativo. Pruebas sintéticas de fechas, rango, duplicidad, agotamiento, permisos, no mutación y rollback, prueba HTTP. CI pendiente; siguiente interfaz de configuración de borrador y verificación fiscal formal. Producción, Testing y piloto Docker intactos.

---

## Farmi Native — fase N03.9g, comprobante no fiscal de venta piloto (14 diciembre 2026)

- CI redondeo 49386575859 e historial 49386878404 aprobados. Integración de cobro 49387154985 en Edge al consultar. Se corrige uso de Response.status en la prueba fetch (propiedad, no método). Desde Historial → Ver venta piloto → Imprimir comprobante piloto, nueva vista previa carta de venta guardada; reconsulta autorizada por id al abrir e imprimir, comparación exacta del documento, conciliación de centavos por línea y totales, referencia/pago ficticios, advertencia NO FISCAL destacada. Usa hoja de impresión comercial aislada, diálogo estándar del navegador, no emite ni altera ventas, inventario ni caja. Edge verifica vista previa y contenido de impresión mediante stub y limpieza de hoja. Nueva CI pendiente, impresión física pendiente, Cobrar real deshabilitado. Producción, Testing y piloto Docker intactos.

---

## Farmi Native — fase N03.9f.2, integración de cobro sintético con historial (14 diciembre 2026)

- CI simulación 49386248894 completado con éxito. Redondeo 49386575859 superó SQL y estaba instalando dependencias de navegador; historial 49386878404 aún en ejecución. Se añade comando de integración exclusivamente para runner Windows hospedado de GitHub, con bandera explícita, identidad de clúster nativo, cuenta única admin-local sintética, catálogo EDGE- y ausencia de ventas/CAI. Lee token por stdin, revalida carrito y registra una venta estándar de transferencia ficticia mediante motor privado, en transacción única con comprobación de reintento idempotente. No añade endpoint HTTP ni permiso de escritura a gateway; usuario normal sigue en simulación. Edge comprueba venta persistida en la base desechable, historial por número y detalle, pago, stock 30→28 y ausencia de duplicados. Nueva CI pendiente; no se ha ejecutado en PC del usuario. Producción, Testing y piloto Docker intactos.

---

## Farmi Native — fase N03.9f.1, historial de ventas piloto (14 diciembre 2026)

- CI 49386029299 completado con éxito (POS/estándar transaccional y Edge); redondeo 49386575859 y simulación 49386248894 pendientes al consultar. Módulo de lectura de ventas guardadas marcado nativeTrial, cuenta propia administrador, búsqueda número/producto, tipo, paginación 50, detalle de líneas, ISV, total y desglose de pago si existe. No expone costos ni operaciones de otras cuentas. Nueva ventana Historial de ventas dentro de POS; no incluye simulaciones, no emite ni altera documentos, Cobrar permanece deshabilitado. Smoke con venta piloto real sintética en transacción revertida, detalle, aislamiento entre cuentas y ausencia de mutaciones; Edge verifica historial vacío después de simular, filtros y conservación del carrito. CI nuevo pendiente. Siguiente: validar redondeo e historial y preparar ejecución piloto estrictamente aislada, no fiscal. Producción, Testing y piloto Docker intactos.

---

## Farmi Native — fase N03.9e.3, redondeo ISV piloto (14 diciembre 2026)

- CI 49386029299 superó la etapa SQL que fallaba anteriormente, incluyendo ventas POS y estándar sintéticas; Edge aún pendiente al consultar. Módulo local aditivo trial-rounding con comprobación estricta de fragmentos de funciones, redondeo a dos decimales por línea únicamente en facturas estándar piloto de administrador sintético con configuración PILOTO- sin CAI. Regla histórica exacta preservada en los demás documentos. No se modifican archivos de migraciones compartidas ni se expone el motor de escritura. Fixtures con 2 x L16.69: 15% ISV L5.01 total L38.39; 18% ISV L6.01 total L39.39, rechazo de impuesto manipulado y de aplicar redondeo a documento sin marca piloto; rollback. CI nuevo pendiente; interfaz simulación 49386248894 en curso al consultar. Cobro real y SAR siguen deshabilitados. Producción, Testing y piloto Docker intactos.

---

## Farmi Native — fase N03.9e.2, simulación visual de cobro (14 diciembre 2026)

- CI 49385769815 y 49386029299 siguen en ejecución al consultar; no se confirma aún la corrección del fallo de pos-trial-smoke. Se incorpora botón separado Simular cobro, únicamente tras verificar carrito. Efectivo con importe recibido y cambio en centavos, transferencia exacta y referencia ficticia, reconsulta POS de solo lectura por revisión antes de mostrar confirmación, invalida carrito si cambia, limpia referencias al cerrar. Cobrar sigue deshabilitado. No se llama a motor transaccional ni se modifica caja, ventas o inventario. Edge incluye pruebas insuficiente, cambio L10, transferencia y limpieza. Nuevo CI pendiente; precisión histórica ISV y registro definitivo pendientes. Producción, Testing y piloto Docker intactos.

---

## Farmi Native — fase N03.9e.1, revalidación de ventas piloto (14 diciembre 2026)

- CI 49385420981 falló en pos-trial-smoke (psql código 3); preparación del módulo y etapas previas aprobadas. El registro no mostró SQLSTATE ni contexto por falta de diagnóstico sintético. Se amplía la lista permitida solo en runner hospedado de GitHub, con --synthetic-ci-diagnostic y puntos de control; no se vuelcan SQL, credenciales ni datos de producción. Se inicializa explícitamente erp_state de ambas cuentas ficticias: catálogo/lotes pueden actualizar exclusivamente inventario compartido sin crear estado personal. Es una causa plausible aún no confirmada. Se verifica configuración PILOTO- antes del commit. No se alteran motores, manifiestos SQL ya instalados ni validadores centrales. CI 49385769815 aún en ejecución al consultar; nueva revalidación pendiente. Se pospone redondeo ISV y ventana de cobro hasta aclarar fallo transaccional. Producción, Testing y piloto Docker intactos.

---

## Farmi Native — fase N03.9d, facturación estándar y pagos piloto (14 diciembre 2026)

- CI interfaz 49385056580 y transacción POS 49385420981 en ejecución al consultar. Módulo privado sin gateway/HTTP, exige cuenta sintética @users.farmi.invalid, marca explícita nativeStandardTrial, serie POS PILOTO- y ausencia de CAI. Facturación estándar gravada vía validador central y correlativo comercial histórico estándar independiente del POS; no autorización SAR. Reutiliza FEFO, atomicidad, revisión, total esperado e idempotencia; lista uniforme; ISV 15/18 o exento. Rechaza impuestos de fracción de centavo por diferencia del validador histórico: no se altera regla compartida. Plan de efectivo con cambio y transferencia exacta con referencia (sin confirmación bancaria), no crédito ni multipago ni arqueo real. Fixture L40+6=46, efectivo L50 cambio L4, stock 7→5 y rollback. CI pendiente, Cobrar permanece deshabilitado. Siguiente: alinear precisión de impuestos con validación nativa, verificar pruebas, preparar interfaz de pagos piloto. Producción, Testing y piloto Docker intactos.

---

## Farmi Native — fase N03.9c, motor transaccional POS interno piloto (14 diciembre 2026)

- CI prevalidación 49384712352 e interfaz 49385056580 aún en ejecución al consultar. Módulo privado sin permisos de gateway/HTTP, exige serie PILOTO- sin CAI, administrador, revisión vigente, UUID idempotente y total esperado. Solo efectivo exento ISV y lista de precio uniforme: validador central actual exige facturación estándar para gravados y lista uniforme. Bloquea inventario y cuenta, recalcula carrito/FEFO, construye venta, existencias, lotes, Kardex y correlativo en commit central sin eludir validaciones; reintento idéntico retorna misma venta, payload distinto rechaza. Fixture sintético con 7→5 unidades, venta L40, reintento, stock/precio desactualizado y rollback. CI pendiente, no se habilita Cobrar, no hay factura fiscal ni arqueo real. Siguiente: validar y resolver numeración fiscal, pagos y ventas gravadas antes de exposición. Producción, Testing y piloto Docker intactos.

---

## Farmi Native — fase N03.9b, carrito visual POS piloto (14 diciembre 2026)

- Compras inteligentes [CI 49383966080](https://github.com/melissaaltva-stack/difarmas-erp/actions/runs/49383966080) aprobadas. Motor POS 49384712352 superó etapa SQL, CI integral en ejecución al consultar. Botón POS Venta exclusivo administrador abre ventana independiente, búsqueda paginada de productos con stock, carrito hasta 30 productos únicos, cantidades editables, precio detalle/mayor, verificación SQL de importes/lotes FEFO, totales y detalle de lotes previstos. Cada cambio invalida cálculo; stock insuficiente rechaza y mantiene totales sin confirmar. Cobrar deshabilitado; sin reserva, venta, pago, numeración ni factura fiscal. Edge agrega verificación mayorista 2 unidades, rechazo de stock insuficiente, inventario intacto y limpieza. CI nuevo pendiente. Producción, Testing y piloto Docker intactos.

---

## Farmi Native — fase N03.9a, prevalidación POS (14 diciembre 2026)

- Motor compras inteligentes [CI 49383630302](https://github.com/melissaaltva-stack/difarmas-erp/actions/runs/49383630302) aprobado; UI 49383966080 pendiente. POS etapa de solo lectura SQL/HTTP para administrador: carrito de 1–30 productos únicos, cantidades enteras, precio vigente detalle/mayor, ISV por línea, total, revisión inventario, disponibilidad y asignación FEFO con exclusión de lotes vencidos/bloqueados y reconciliación de stock. Rechaza productos no elegibles, cantidades insuficientes y cambios concurrentes. No reserva ni descuenta, no crea correlativo ni factura, no cobra. Fixture sintético de precios, ISV, FEFO, disponibilidad y acceso anónimo; CI pendiente. Siguiente: interfaz carrito y después motor transaccional de venta, numeración fiscal, pagos y auditoría. Producción, Testing y piloto Docker intactos.

---

## Farmi Native — fase N03.8b, ventana de compras inteligentes (14 diciembre 2026)

- Edición/historial [CI 49383065065](https://github.com/melissaaltva-stack/difarmas-erp/actions/runs/49383065065) aprobado. Impresión 49383342660 aún en curso; motor de sugerencias 49383630302 superó etapa SQL, CI integral pendiente. Nueva compra → Compras inteligentes abre consulta independiente: filtros producto/código/laboratorio, 30/60/90 días (60 por defecto), cobertura 7–90 (30 por defecto), paginación, ventas, promedio, stock, apto FEFO, mínimo, pendientes, cobertura y sugerencia. No modifica compras ni inventario. Sin historial indica Sin cálculo, no cero. Edge verifica producto real sintético con 4 unidades y sin ventas, filtros y limpieza al cerrar. CI nuevo pendiente; cálculo neto de devoluciones, rotación real por lote y POS nativo aún pendientes. Producción, Testing y piloto Docker intactos.

---

## Farmi Native — fase N03.8a, motor de compras inteligentes (14 diciembre 2026)

- CI edición/historial 49383065065 e impresión 49383342660 aún en ejecución al consultar. Módulo SQL/HTTP de solo lectura para administrador, ventas brutas facturadas agregadas de cuentas locales, ventanas 30/60/90 días, cobertura objetivo 7–90 días, stock FEFO no vencido, órdenes confirmadas/parciales pendientes, mínimo y cantidad sugerida redondeada al alza. Sin ventas o FEFO no emite recomendación. Paginación 50, filtros y fixture de cálculo. No mide aún devoluciones netas, tiempo real venta por lote, estacionalidad ni plazo por proveedor; POS nativo pendiente y resultados sin historial son indeterminados. CI e interfaz pendientes. Producción, Testing y piloto Docker intactos.

---

## Farmi Native — fase N03.7a, impresión comercial (14 diciembre 2026)

- CI N03.6a 49382444540 y N03.6b 49383065065 aún en curso al consultar. Formatos carta de solicitud y orden guardadas: vista previa, reconsulta autenticada antes de imprimir, revisión de concurrencia, cálculo de importes en centavos y verificación del total. Solicitud no revela costos internos ni ofertas; orden muestra proveedor, precio acordado, ISV y total. Documento cancelado identificado y ambos no fiscales. DOM con textContent, CSS de impresión aísla solo documento, limpia contenido al cerrar/salir de sesión. Usa diálogo estándar de Windows/Edge, no impresión silenciosa. Pruebas Edge de proyección y llamada a print simulada; impresión física y CI pendientes. Producción, Testing y piloto Docker intactos.

---

## Farmi Native — fase N03.6b, edición e historial de ofertas (14 diciembre 2026)

- Motor N03.6a CI 49382444540 aún en ejecución al consultar; etapa SQL superada. Interfaz reutiliza formulario con proveedor fijo, motivo obligatorio, validación de líneas y recálculo. Historial de solo lectura por oferta y cuenta mediante SQL/HTTP aditivo, accesible desde solicitud y orden convertida; conserva versiones con importe, líneas, autor ID, fecha y motivo. Pruebas SQL de proyección/aislamiento y Edge de edición L169→L146 e historial. CI nuevo pendiente. Producción, Testing y piloto Docker intactos.

---

## Farmi Native — fase N03.6a, motor de edición de ofertas (14 diciembre 2026)

- Vinculación y primera recepción completa [CI 49358484991](https://github.com/melissaaltva-stack/difarmas-erp/actions/runs/49358484991) aprobadas. Base d8b97274fdc6f023dc1c6c336dfb7b55d01ac42f. Edición SQL/HTTP aditiva de oferta existente en solicitud abierta, conserva UUID/proveedor, exige revisión personal y motivo de 3–240 caracteres, valida todas las líneas, guarda instantánea anterior con autor/fecha/motivo, limita a diez revisiones, rechaza cambios nulos y solicitudes convertidas/canceladas. Comparación usa datos vigentes y proyecta versión/recuento; conversión conserva instantáneas y usa precio vigente. Fixture verifica L169→L146, ranking, aislamiento, rechazo de cambios inválidos, conversión con precio nuevo, rollback e inventario intacto. CI pendiente, interfaz y consulta de revisiones pendientes. Primera recepción parcial de producto nuevo sigue pendiente. Producción, Testing y piloto Docker intactos.

---

## Farmi Native — fase N03.5g.2, interfaz primera recepción completa (14 diciembre 2026)

- CI 49354957772 y 49355489935 fallaron en Edge por etiquetas duplicadas Precio detalle/mayoreo entre ficha de catálogo y alta desde solicitud. Motor SQL de primera recepción aprobado en [CI 49355489935](https://github.com/melissaaltva-stack/difarmas-erp/actions/runs/49355489935), incluidos regresiones normal y directa inicial. Se acotan selectores de precios al diálogo de producto. UI permite recepción completa de producto con stock cero y sin lotes/Kardex, con comprobación definitiva de elegibilidad en servidor; primera parcial permanece bloqueada. Edge agrega flujo cotización L32 → alta → vínculo → orden → recepción real de 4 a L8 → FEFO y lote; verifica rechazo de primera parcial. CI nuevo pendiente; no se declara interfaz aprobada. Producción, Testing y piloto Docker intactos.

---

## Farmi Native — fase N03.5g.1, primera recepción completa de orden (14 diciembre 2026)

- Interfaz vinculación [CI 49354957772](https://github.com/melissaaltva-stack/difarmas-erp/actions/runs/49354957772) aún en ejecución al consultar. Base 63b557f22973052a3c152bac8156e0fee89890b7. Módulo nativo aditivo: recepción completa de orden confirmada admite producto nuevo stock cero cuando su único antecedente es esa orden de su cuenta. Guard FEFO privado verifica factura real, orden preparada/recibida, producto, lote, cantidad, costo y referencia; conserva las demás validaciones y no usa flags de bypass. Activa FEFO en misma transacción; no apertura ficticia. Fixture mixto L169, stock 5/7, costos 14/22.14, deuda única, rechazo de recepción directa y otra orden previa, rollback; CI añade regresiones de recepción normal y directa inicial. Nuevo CI pendiente. UI de recepción inicial y primeras entregas parciales pendientes. Sin cambios en Producción, Testing ni piloto Docker.

---

## Farmi Native — fase N03.5f.3b, interfaz de vinculación (14 diciembre 2026)

- Motor [CI 49353610054](https://github.com/melissaaltva-stack/difarmas-erp/actions/runs/49353610054) aprobado. Base 8329108db50cb09069653048d3ce0800cc0e762c. Ventana desde detalle de SC abierta: búsqueda de coincidencias exactas, selección y confirmación; alta separada de ficha con stock/costo cero, código y precios editables, comprobación previa de coincidencias, confirmación posterior de vínculo, sin pérdida de ofertas. Alta nativa solo Unidad y nombre compuesto hasta 120 caracteres; otras unidades requieren ficha compatible existente o ampliación posterior. Si alta se guarda y vínculo no se confirma, la ficha permanece explícitamente en catálogo. Edge amplía flujo manual con alta, vínculo, oferta L32 conservada, conversión y stock cero. CI pendiente; no se declara aprobado. No cambia SQL ni habilita primera recepción mediante orden. Producción, Testing y piloto Docker intactos.

---

## Farmi Native — fase N03.5f.3a, motor de vinculación explícita (14 diciembre 2026)

- Revalidación N03.5f.2 [CI 49350763667](https://github.com/melissaaltva-stack/difarmas-erp/actions/runs/49350763667) aprobada. Base 3348caee3843d51c05b45a721ddc30402a414a95. Módulo aditivo SQL/HTTP vincula línea manual de solicitud abierta a producto existente compatible (nombre y concentración concatenados en nombre de catálogo, presentación, laboratorio, unidad exactos salvo mayúsculas/espacios externos), exige revisiones y rol administrador, rechaza coincidencias ambiguas, conserva UUID, descripción original, cantidad, ISV y ofertas; no cambia inventario. Fixture sintético vincula producto registrado con stock cero y convierte oferta de L201 sin movimientos. CI pendiente, no se declara aprobado. Alta separada con catálogo existente; interfaz de vinculación, prueba HTTP específica, unidades distintas de las admitidas por catálogo nativo y primera recepción mediante orden siguen pendientes. Producción, Testing y piloto Docker intactos.

---

## Farmi Native — revalidación N03.5f.2 (14 diciembre 2026)

- Motor manual [CI 49349334338](https://github.com/melissaaltva-stack/difarmas-erp/actions/runs/49349334338) aprobado. Interfaz [CI 49349734515](https://github.com/melissaaltva-stack/difarmas-erp/actions/runs/49349734515): pruebas SQL aprobadas; Edge falló por selector de Presentación ambiguo entre formulario manual y catálogo. Corrección `6618c6643cf62af4bb2fb9f6fe605d22d4b3e42e` limita todos los campos y el botón Añadir al diálogo manual, sin alterar motor ni interfaz. Revalidación pendiente. No declarar N03.5f.2 aprobada en Edge hasta verificar resultado. Próxima fase N03.5f.3: vinculación explícita con producto compatible existente o alta separada con stock cero, preservando UUID de línea y ofertas; impedir conversión mientras quede una línea sin vínculo. Primera recepción por orden sigue pendiente. Producción, Testing y piloto Docker sin cambios.

---

## Farmi Native — fase N03.5f.2, interfaz productos manuales (14 diciembre 2026)

- Conversión UI [CI 49348899589](https://github.com/melissaaltva-stack/difarmas-erp/actions/runs/49348899589) aprobada; motor manual [CI 49349334338](https://github.com/melissaaltva-stack/difarmas-erp/actions/runs/49349334338) en ejecución al consultar. Base a264e5039e6db1cd37e7ff5ced29e71c751689d0, rama desktop/farmi-native-windows. Formulario Producto no registrado, nombre/concentración/presentación/laboratorio/unidad/cantidad/ISV; líneas mixtas/manuales, duplicidad y eliminación individual. Detalle y ofertas identifican descripción, no se permite conversión sin vincular. Edge prueba dos concentraciones, duplicado, quitar una, solicitud manual, oferta L32, inventario intacto. CI pendiente. Vinculación explícita, impresión, edición de ofertas y primera recepción por orden pendientes. Producción, Testing y piloto Docker intactos.

---

## Farmi Native — fase N03.5f.1, productos manuales en solicitudes (14 diciembre 2026)

- Conversión motor [CI 49347685433](https://github.com/melissaaltva-stack/difarmas-erp/actions/runs/49347685433) aprobado; UI [CI 49348899589](https://github.com/melissaaltva-stack/difarmas-erp/actions/runs/49348899589) en ejecución al consultar. Base d38ba039d41bc5d06b3c14f108946e59a32dc6fc, rama desktop/farmi-native-windows. Módulo aditivo create/detail v2 admite catálogo + líneas manuales o solo manuales, nombre/concentración/presentación/laboratorio/unidad, cantidad/ISV, UUID de línea sin productId ni costo referencial, rechaza duplicidad/identidad ambigua. Oferta mixta de 201 L, manuales de distintas concentraciones, conversión bloqueada hasta vinculación, sin stock/compra/deuda, rollback. CI pendiente. UI, vinculación explícita, edición de ofertas, impresión y primera recepción por orden pendientes. Producción, Testing y piloto Docker intactos.

---

## Farmi Native — fase N03.5e.4b, interfaz conversión de ofertas (14 diciembre 2026)

- Motor conversión [CI 49347685433](https://github.com/melissaaltva-stack/difarmas-erp/actions/runs/49347685433) y comparador [CI 49347081046](https://github.com/melissaaltva-stack/difarmas-erp/actions/runs/49347081046) aprobados completos. Base 2be2ebcb00e761e318df3b00e752d7d90a47cf83, rama desktop/farmi-native-windows. Botón Convertir en orden solo oferta comparable de SC abierta, confirmación explícita, fecha/pago y total fijo; historial SC actualizado y OC muestra SC original, costos elegidos y todas las ofertas. Edge conserva cancelación y añade conversión B153.96, historial tres ofertas, inventario intacto. Nuevo CI pendiente, sin cambios SQL. Edición de ofertas, productos no registrados y primera recepción por orden pendientes. Producción, Testing y piloto Docker intactos.

---

## Farmi Native — fase N03.5e.4a, conversión de oferta (14 diciembre 2026)

- Motor ofertas [CI 49346657781](https://github.com/melissaaltva-stack/difarmas-erp/actions/runs/49346657781) aprobado completo; interfaz [CI 49347081046](https://github.com/melissaaltva-stack/difarmas-erp/actions/runs/49347081046) pendiente al consultar. Base 14e4de24c390c89b90b323fba116194ecc20a145, rama desktop/farmi-native-windows. Módulo SQL/HTTP aditivo convierte SC en misma OC confirmada, oferta completa y proveedor/productos compatibles, precios/ISV derivados del servidor, fecha y pago explícitos. Conserva SC, identidad, líneas y todas las ofertas; detail_v2 proyecta costos elegidos e historial. No stock/compra/deuda hasta recepción. Fixture oferta B153.96, rechazo incompleta/duplicidad/ajeno/conflicto, una OC, recepción con FEFO activo y deuda 153.96, stock 12/7, rollback. CI pendiente; UI, edición de ofertas, productos manuales y primera recepción por orden pendientes. Producción, Testing y piloto Docker intactos.

---

## Farmi Native — fase N03.5e.3b, interfaz de ofertas (14 diciembre 2026)

- Solicitudes [CI 49346178146](https://github.com/melissaaltva-stack/difarmas-erp/actions/runs/49346178146) aprobado completo; motor ofertas [CI 49346657781](https://github.com/melissaaltva-stack/difarmas-erp/actions/runs/49346657781) en ejecución al consultar. Base 050637dc2fcdb5437fe86449be5c589f54f6db16, rama desktop/farmi-native-windows. Ventana Ofertas, proveedor activo sin oferta, costo antes de ISV/disponibilidad por línea, fecha/notas, comparación completa y detalle con diferencias, revisiones y bloqueo ante conflicto. Edge añade A 169, B 153.96, C incompleta, verifica ranking/diferencia 15.04 y ausencia de cambios de stock/órdenes. CI pendiente, no cambia SQL. Conversión, edición, productos manuales e impresión pendientes. Producción, Testing y piloto Docker intactos.

---

## Farmi Native — fase N03.5e.3a, ofertas de proveedores (14 diciembre 2026)

- Motor solicitudes [CI 49345786043](https://github.com/melissaaltva-stack/difarmas-erp/actions/runs/49345786043) aprobado completo; interfaz [CI 49346178146](https://github.com/melissaaltva-stack/difarmas-erp/actions/runs/49346178146) pendiente al consultar. Base 741f60a626320469603663e3799cc940e8a13c64, rama desktop/farmi-native-windows. Módulo SQL/HTTP aditivo para registrar ofertas inmutables (20, una por proveedor activo), precio antes de ISV y disponibilidad por línea, fecha/notas; comparación solo completas con proveedor aún activo, total por cantidad solicitada e ISV por línea, diferencia al mínimo. Incompletas sin total comparable. Sin cambios en inventario/deuda/compra/orden. Fixture A 169, B 153.96, C incompleta, diferencia 15.04, aislamiento/rollback. CI pendiente, UI/edición/conversión/productos manuales/impresión pendientes. Producción, Testing y piloto Docker intactos.

---

## Farmi Native — fase N03.5e.2, interfaz solicitudes de cotización (14 diciembre 2026)

- Recepciones parciales [CI 49345203485](https://github.com/melissaaltva-stack/difarmas-erp/actions/runs/49345203485) aprobado completo; motor solicitudes [CI 49345786043](https://github.com/melissaaltva-stack/difarmas-erp/actions/runs/49345786043) en ejecución al consultar. Base af545b44426ddb545b94c875b8804bef666522a7, rama desktop/farmi-native-windows. Ventana independiente de solicitudes SC al inicio de Compras, selección de catálogo, cantidad/ISV, costo referencial no editable, fecha/notas, historial filtrable, detalle y cancelación. Edge crea/consulta/cancela solicitud de dos líneas, prueba quitar/reagregar, verifica tres órdenes previas y saldos intactos. CI pendiente; no modifica SQL. Ofertas reales, comparación y conversión, productos manuales e impresión pendientes. Sin envío externo. Producción, Testing y piloto Docker intactos.

---

## Farmi Native — fase N03.5e.1, solicitudes de cotización (14 diciembre 2026)

- Recepción completa [CI 49344738402](https://github.com/melissaaltva-stack/difarmas-erp/actions/runs/49344738402) aprobada; interfaz parcial [CI 49345203485](https://github.com/melissaaltva-stack/difarmas-erp/actions/runs/49345203485) SQL aprobado, Edge pendiente al consultar. Base 94531e5016ebb8ee5d7053c2c8944883efd9fd94, rama desktop/farmi-native-windows. Módulo aditivo SQL/HTTP de solicitudes SC, hasta 20 productos distintos de catálogo, cantidad, ISV previsto, costo referencial servidor, fecha y notas; total cero, ningún proveedor ganador, orden, compra, stock o deuda. Consulta, detalle y cancelación, permisos y revisión; pruebas sintéticas con rollback. CI pendiente. UI, ofertas de proveedores, comparación/conversión, productos manuales e impresión pendientes. No se envían solicitudes externas. Producción, Testing y piloto Docker intactos.

---

## Farmi Native — fase N03.5d.2, interfaz entregas parciales (14 diciembre 2026)

- Motor parcial [CI 49344629433](https://github.com/melissaaltva-stack/difarmas-erp/actions/runs/49344629433) SQL aprobado, sintaxis [CI 49344738402](https://github.com/melissaaltva-stack/difarmas-erp/actions/runs/49344738402) aprobada; Edge pendiente al consultar. Base 5d044e60c5fcf87b0f89e288551f89f7914e7eec, rama desktop/farmi-native-windows. Botones Recibir entrega parcial/Continuar recepción, saldo por línea, lotes solo entregados, referencia por entrega, factura real total confirmada explícitamente en primera entrega y bloqueada en posteriores, rechazo exceso/entrega vacía, bloqueo conflicto. Edge prueba 2 entregas por L169, saldo pendiente 2/3, final 30/18, misma compra e historial único. CI pendiente; no modifica motor SQL ni ruta completa. No múltiples facturas, entrega sin factura, primera recepción mediante orden ni uso real. Producción, Testing y piloto Docker intactos.

---

## Corrección de prueba Edge — 14 diciembre 2026

- CI 49344002698: SQL aprobado; Edge no iniciado por SyntaxError receiptResponse duplicada. Aislamiento léxico del caso de recepción de orden y comprobación node --check temprana de JS/MJS. Sin cambios SQL. Revalidar junto al motor parcial de e0ca00143889f9fd9f47f8954e137f09d2679a26. Producción y Testing intactos.

---

## Farmi Native — fase N03.5d.1, motor de recepciones parciales (14 diciembre 2026)

- Motor completo [CI 49343573538](https://github.com/melissaaltva-stack/difarmas-erp/actions/runs/49343573538) aprobado; interfaz CI 49344002698 SQL aprobado, Edge pendiente al consultar. Base 685df669a3101b357891b95a5a584deb4c6b8254, rama desktop/farmi-native-windows. Módulo aditivo de entregas parciales de una única factura real por orden: importe explícito igual al total, referencia de entrega única, FEFO activo y seis meses mínimos. Primera entrega factura/deuda total y solo stock recibido; posteriores mismo purchaseId sin cambiar factura/deuda. Pendientes por producto, estado parcial/recibida, rechazo exceso, duplicidad, factura distinta, revisión y permisos. SQL sintético 2 entregas por 169 L, deuda única, rollback. Nuevo CI pendiente, UI/HTTP específicos pendientes. No múltiples facturas, entrega sin factura, cambios de precios, primera recepción FEFO ni uso real. Producción, Testing y piloto Docker intactos.

---

## Farmi Native — fase N03.5c.2, interfaz recepción completa (14 diciembre 2026)

- Interfaz órdenes [CI 49343075453](https://github.com/melissaaltva-stack/difarmas-erp/actions/runs/49343075453) aprobado completo; motor recepción [CI 49343573538](https://github.com/melissaaltva-stack/difarmas-erp/actions/runs/49343573538) en ejecución al consultar. Base 5b85611db80b5dcd1ce5db100a650cb2d05853ee, rama desktop/farmi-native-windows. Botón Recibir orden, ventana con verificación FEFO, revisiones y datos factura, cantidades/costos/ISV fijos, lotes múltiples y seis meses mínimos, bloqueo de recepción incompleta y conflicto. Edge orden L169, 3 lotes, prueba de cantidad incompleta, estado Recibida, inventario 25/15, costos 12.93/23 e historial. Nuevo CI pendiente; no modifica SQL. Parcial, primera recepción mediante orden, cambios de precio, solicitudes e impresión pendientes. Producción, Testing y piloto Docker intactos.

---

## Farmi Native — fase N03.5c.1, recepción completa vinculada (14 diciembre 2026)

- Motor órdenes [CI 49342627114](https://github.com/melissaaltva-stack/difarmas-erp/actions/runs/49342627114) aprobado completo; interfaz CI 49343075453 SQL aprobado, Edge pendiente al consultar. Base a5a39cffa59af1a5c07de78b02bb270610399e8d, rama desktop/farmi-native-windows. Nuevo motor SQL/HTTP de recepción completa de orden nativa confirmada, 1–20 productos FEFO activos, hasta 40 lotes, seis meses mínimos, precios/cantidades/ISV/pago de orden, datos factura y lotes aportados. Dos commits centrales en misma transacción atómica para preparar factura y conciliar recepción, estado Recibida, compra/deuda/lotes/Kardex. Pruebas SQL sintéticas por 169 L, stock 12/7, costo 11.67/22.14, deuda, duplicidad, parcial/exceso, permiso/aislamiento y rollback. CI pendiente. UI/HTTP específicos pendientes. No recibe productos sin FEFO (historial de orden bloquea activación inicial), ni parcial ni cambios de precios; requiere etapa posterior. Producción, Testing y piloto Docker intactos.

---

## Farmi Native — fase N03.5b, interfaz de órdenes de compra (14 diciembre 2026)

- Motor órdenes [CI 49342627114](https://github.com/melissaaltva-stack/difarmas-erp/actions/runs/49342627114) en ejecución al consultar. Base 4da48fabe745597bf73af4506eb1fe48afc4b04f, rama desktop/farmi-native-windows. Ventana independiente en Compras con buscadores, líneas de catálogo, cantidad/costo/ISV, totales, entrega/pago/notas, historial filtrable, detalle y cancelación explícita sin recepción. Edge crea orden 169 L, quita/reagrega línea, consulta/cancela y verifica saldos intactos. Nuevo CI pendiente. No cambia motor SQL. Recepción vinculada, solicitud de cotización, productos no registrados e impresión pendientes. No usar compra directa como recepción de orden. Producción, Testing y piloto Docker intactos.

---

## Farmi Native — fase N03.5a, motor de órdenes de compra (14 diciembre 2026)

- Primera recepción [CI 49337395978](https://github.com/melissaaltva-stack/difarmas-erp/actions/runs/49337395978) aprobado completo. Base b5c725c06520c8ea11dcfbe9fa2db901a32eb05b, rama desktop/farmi-native-windows. Módulo aditivo SQL/HTTP para crear orden confirmada con proveedor activo y hasta 20 productos distintos, fecha prevista, notas, forma de pago, ISV y total servidor; estructura existente purchaseLogistics/procurement. Consulta, detalle y cancelación de órdenes nativas sin recepción, solo cuenta administrativa y revisión. Commit solo planning, sin stock, compra ni deuda. Fixture sintético 169 L, aislamiento, rechazo y cancelación con rollback. CI pendiente; interfaz y recepción vinculada pendientes, también solicitudes, productos no registrados e impresión. Producción, Testing y piloto Docker intactos.

---

## Farmi Native — fase N03.4f.2, interfaz primera recepción (14 diciembre 2026)

- Motor primera recepción [CI 49336693343](https://github.com/melissaaltva-stack/difarmas-erp/actions/runs/49336693343) aprobado completo. Base 7c890a6025b0b0caa6ca72bacc0aefaed80d2a17, rama desktop/farmi-native-windows. Nueva compra acepta producto FEFO activo o elegible nuevo; aviso de activación y ruta receive-initial al incluir cualquier producto nuevo, incluso sin impuesto/descuento. Edge verifica compra mixta L111, stock 5/12 y costos 13/22.50, historia y Kardex Compra único, sin apertura. Pruebas SQL adicionales del validador con candidato válido y alteraciones de referencias de lote/Kardex y cantidad de historial, permisos. CI pendiente, no modifica motores ni manifiestos. Producto debe existir en catálogo y no tener historial. Próximo: órdenes de compra tras revalidación; producción, Testing y piloto Docker intactos.

---

## Farmi Native — fase N03.4f.1, primera recepción directa FEFO (14 diciembre 2026)

- ISV/descuento [CI 49335869631](https://github.com/melissaaltva-stack/difarmas-erp/actions/runs/49335869631) aprobado completo. Base 02d2c8bd3b559b5e020c83e99ec71d73515c310c, rama desktop/farmi-native-windows. Módulo nativo aditivo adapta dos condiciones exactas de validador FEFO instalado con función privada que prueba stock cero sin historial, permisos inventario/compras, factura real, lotes Compra y conciliación de referencias/cantidad/costo; ningún bypass por parámetro de sesión, no apertura ficticia. Ruta receive-initial y motor priced adaptado, una transacción con activación FEFO, fixture rollback mixto y regresión de lotes y compra priced después de instalar. CI pendiente. Integración UI/HTTP y pruebas negativas adicionales del validador pendientes; no uso real. Testing, Producción y piloto Docker intactos.

---

## Farmi Native — fase N03.4e.2, interfaz con ISV y descuento (14 diciembre 2026)

- Interfaz multiproducto [CI 49334773111](https://github.com/melissaaltva-stack/difarmas-erp/actions/runs/49334773111) aprobado completo; motor priced [CI 49335423069](https://github.com/melissaaltva-stack/difarmas-erp/actions/runs/49335423069) SQL aprobado, Edge pendiente al consultar. Base 97eef5141dbd3bf840030d7175f16df5237d5292, rama desktop/farmi-native-windows. Campos descuento por unidad y tasa 0/15/18 predeterminada desde catálogo, cálculo preliminar en centavos enteros y desglose, ruta priced cuando corresponde; flujos simples previos conservados. Edge prueba factura de dos productos por 156.17, descuentos 11, ISV 22.17, saldos 20/10, costos 12.66/22.40 e historial. CI pendiente. No cambia SQL ni permisos; no certificación fiscal, no primera recepción FEFO, descuentos globales/porcentuales ni impuestos incluidos. Testing, Producción y piloto Docker intactos.

---

## Farmi Native — fase N03.4e.1, motor de compra con ISV y descuento (14 diciembre 2026)

- Motor multiproducto [CI 49334314989](https://github.com/melissaaltva-stack/difarmas-erp/actions/runs/49334314989) aprobado completo; interfaz CI 49334773111 SQL aprobado, Edge pendiente al consultar. Base 3bce9f2304cb4240790a25896ea74c5efadcc968, rama desktop/farmi-native-windows. Módulo aditivo SQL/HTTP de compras 1–5 productos FEFO activos, hasta 10 lotes, costo bruto sin ISV, descuento monetario fijo por unidad, tasa explícita 0/15/18, costo neto para inventario y separado ISV, redondeo por producto y deuda total. Pruebas SQL sintéticas: bruto 145, descuento 11, neto 134, ISV 22.17, total 156.17, costos 11.25 y 21.29; segunda factura exenta y rechazo completo de datos inválidos. CI pendiente; interfaz y HTTP específicos pendientes. No implica certificación fiscal, no incluye descuentos globales/porcentuales ni primera recepción FEFO: validador central exige apertura previa. No modifica motores previos, Testing, Producción ni piloto Docker.

---

## Farmi Native — fase N03.4d.2, interfaz multiproducto (14 diciembre 2026)

- Comparador [CI 49333769915](https://github.com/melissaaltva-stack/difarmas-erp/actions/runs/49333769915) aprobado completo; motor multiproducto [CI 49334314989](https://github.com/melissaaltva-stack/difarmas-erp/actions/runs/49334314989) SQL aprobado, Edge pendiente al consultar. Base 8973e0a4693566ae1211ee7b3705a67fe7799c5a, rama desktop/farmi-native-windows. Nueva compra con lista de productos preparada, añadir/quitar líneas sin escritura, lotes/costos por producto, total acumulado, única factura/pago, límites del motor, revisiones comunes y bloqueo de borrador desactualizado. Conserva compra simple y rutas SQL existentes. Edge prueba compra real de dos productos (total 105, saldos 15 y 7, costos 12.54 y 22.14), historial único y regreso a inventario. CI pendiente. Impuestos/descuentos, primera recepción, órdenes, POS pendientes. Producción, Testing y piloto Docker intactos.

---

## Farmi Native — fase N03.4d.1, motor multiproducto (14 diciembre 2026)

- Historial [CI 49333375724](https://github.com/melissaaltva-stack/difarmas-erp/actions/runs/49333375724) aprobado completo; comparador [CI 49333769915](https://github.com/melissaaltva-stack/difarmas-erp/actions/runs/49333769915) SQL aprobado, Edge pendiente al consultar. Base 7e5c610a5a26dbf9bbb936714d9c9fdb46c40b87, rama desktop/farmi-native-windows. Nuevo módulo SQL/HTTP aditivo: 2–5 productos FEFO distintos, hasta 10 lotes por factura, costo común por producto, sin ISV/descuentos/fracciones, una deuda si crédito. Un solo commit central, doble revisión, bloqueo y rechazo completo si cualquier producto inválido. Fixture SQL con 2 productos, 3 lotes, total 145, costos 11.67 y 22.14, auditoría, permisos y rollback. CI pendiente. Pantalla y prueba HTTP multiproducto pendientes; no se modifican módulo de compra simple ni interfaz previa. Testing, Producción y piloto Docker intactos.

---

## Farmi Native — fase N03.4c.2, comparador de proveedores (14 diciembre 2026)

- N03.4b.1 [CI 49332803201](https://github.com/melissaaltva-stack/difarmas-erp/actions/runs/49332803201) completo aprobado; historial CI 49333375724 en ejecución al consultar. Base e5e85e9ee1cd211208bc3b9567c81ab9f1c36c83, rama desktop/farmi-native-windows. Comparador aditivo de solo lectura por producto/cuenta, agrupa múltiples lotes por factura, costo ponderado de adquisición, última/anterior compra por proveedor según ID, variación y alerta visual, orden por menor último costo y paginación. API fija y consulta en Nueva compra; SQL sintético con tres facturas/dos proveedores, aislamiento y rollback, Edge. No modifica recepción ni costos, no representa ofertas actuales. CI pendiente. Multiproducto, impuestos/descuentos, alertas globales, órdenes pendientes. Producción, Testing y piloto Docker intactos.

---

## Farmi Native — fase N03.4c.1, historial de compras y costos (14 diciembre 2026)

- [CI 49332803201](https://github.com/melissaaltva-stack/difarmas-erp/actions/runs/49332803201): etapas SQL y unitarias aprobadas, Edge pendiente al consultar. Base c5a6ffc3fb8acdcfb6e16c5222b3be14347463a4, rama desktop/farmi-native-windows. Se añade historial independiente de solo lectura por cuenta administrativa, facturas y líneas de costo, filtros proveedor/producto/factura, paginación de 50, proyección limitada, API fija y sección de Compras. Pruebas SQL con dos cuentas, rollback y Edge tras compra. Motor transaccional anterior intacto, nuevo CI pendiente. No se incorporan compras multiproducto, alertas, comparación automática, impuestos, descuentos, pagos ni órdenes. Producción, Testing y piloto Docker intactos.

---

## Farmi Native — fase N03.4b.1, corrección de prueba visual (14 diciembre 2026)

- [CI 49331639304](https://github.com/melissaaltva-stack/difarmas-erp/actions/runs/49331639304), job 151802137589: todas las etapas SQL y unitarias aprobadas; Edge falla antes de Nueva compra por strict mode violation (texto FEFO activo presente en panel de compras oculto y resumen de lotes). Base f8649359ad146c4b5ce6ac99b5a33c48720486d9, rama desktop/farmi-native-windows. Se acota el selector al resumen del diálogo visible; se amplía prueba de filas de lote y validación HTTP de la compra real desde pantalla (saldo 13, total 28, costo 12.16); ajuste de fecha mínima de deuda y estimación sin costo. Sin cambio en motor SQL, permisos ni manifiestos. CI pendiente; no se añade historial ni multiproducto hasta revalidar. Testing, Producción y piloto Docker intactos.

---

## Farmi Native — fase N03.4b, interfaz Nueva compra (14 diciembre 2026)

- N03.4a aprobado en [CI 49330870189](https://github.com/melissaaltva-stack/difarmas-erp/actions/runs/49330870189): SQL, HTTP y Edge completos. Base 0b94b4f5e97bc1a2b5de991ec3339dc0cad491f6, rama desktop/farmi-native-windows. Nueva pantalla de compras con búsqueda acotada de producto/proveedor, selección con revisiones, factura, pago, vencimiento de crédito, costo común, 1–5 lotes, total y costo promedio estimados, confirmación de servidor, protección de sesión y conflictos. Sin modificar motor SQL ni manifiestos. Edge incorpora compra a crédito de dos lotes y verifica inventario 13 y ambos lotes; nuevo CI pendiente. Restricción un producto FEFO activo sin ISV/descuentos; faltan historial visual, compra multiproducto, primera recepción, órdenes y contabilidad. No uso real. Testing, Producción y piloto Docker intactos.

---

## Farmi Native — fase N03.4a, motor de compra directa (14 diciembre 2026)

- N03.3.1 aprobado en [CI 49328888021](https://github.com/melissaaltva-stack/difarmas-erp/actions/runs/49328888021): SQL y Edge completos, ajustes y directorios validados. Base eaba7119dc68643754c31291cc5db19765fba7c9, rama desktop/farmi-native-windows. Nuevo módulo aditivo de recepción directa administrador-only: un producto físico ya FEFO, hasta cinco lotes con costo común, sin ISV/descuentos/fracciones, proveedor activo de la cuenta. Cálculo servidor de total/costo ponderado, lotes, movimientos, Kardex, historial, compra y CxP para crédito; validación de revisiones, factura duplicada y vencimiento, commit central. Ruta HTTP fija, prueba SQL rollback, prueba HTTP y consulta visual posterior. CI pendiente. Formulario de compras, recepción de varios productos, primera recepción sin apertura, impuestos, órdenes, contabilidad y pagos pendientes. No se modifican módulos previos ni Testing, Producción o piloto Docker.

---

## Farmi Native — fase N03.3.1, corrección de listas desplegables (14 diciembre 2026)

- [CI 49328048049](https://github.com/melissaaltva-stack/difarmas-erp/actions/runs/49328048049), job 151789210701: SQL de ajustes aprobado, Edge falla locator.selectOption en Tipo de ajuste (30 s) tras comprobar saldo 5 por ajuste negativo. [CI 49328523098](https://github.com/melissaaltva-stack/difarmas-erp/actions/runs/49328523098), job 151790921624: SQL de directorios y ajustes aprobado, Edge pendiente al consultar. Base db2aad487bad679747e625de45e5b263e0d0fedf, rama desktop/farmi-native-windows. Se separan cinco etiquetas/select para nombre accesible inequívoco, prueba con combobox exacto y espera de diálogo, liberación del flag saving antes de refrescar tras cierre para evitar descartar clic inmediato. Causa específica del timeout no confirmada hasta revalidar. No modifica SQL, manifiestos, controles ni bases. Nuevo CI pendiente; compras no incorporadas. Producción, Testing y piloto Docker intactos.

---

## Farmi Native — fase N03.3, registros de clientes y proveedores (14 diciembre 2026)

- N03.2d [CI 49328048049](https://github.com/melissaaltva-stack/difarmas-erp/actions/runs/49328048049): etapa SQL completa exitosa, Edge pendiente al consultar. Base 8793bfa89d0032436f8423703d95a89a55c637fc, rama desktop/farmi-native-windows. Módulo aditivo de directorios por cuenta administrativa, búsqueda/paginación, alta/edición/desactivación, campos acotados, revisión personal, código único, commit central y preservación de registros. API fija, interfaz separada y pruebas SQL de aislamiento de dos cuentas/rollback, Edge. CI nuevo pendiente. No directorio compartido entre cuentas, eliminación, edición de crédito, CRM, compras ni ventas. Testing, Producción y piloto Docker intactos.

---

## Farmi Native — fase N03.2d, ajuste físico por lote (14 diciembre 2026)

- N03.2c aprobado en [CI 49327438868](https://github.com/melissaaltva-stack/difarmas-erp/actions/runs/49327438868), job 151787032016: 9/9 unitarias, SQL de lotes, permisos/rollback y Edge aprobados. Base cdd6d122b8e6c158a7df07bd8a87bfd13573faa2, rama desktop/farmi-native-windows. Se añade módulo aditivo de ajustes de lotes existentes administrador-only: cantidades enteras, motivo, revisión, conciliación previa, no saldo negativo, no entrada a lote vencido y restricción a costo igual al catálogo. Commit central con referencia AJUSTE MANUAL, Kardex, saldo, movimiento general y auditoría. API/diálogo y pruebas sintéticas SQL/Edge; CI pendiente. Sin nuevas recepciones/lotes, compras, ventas, costo contable ni uso real. No se alteran módulos previos ni bases de Testing, Producción o piloto Docker.

---

## Farmi Native — fase N03.2c.2, corrección del fixture de lotes (14 diciembre 2026)

- [CI 49326901667](https://github.com/melissaaltva-stack/difarmas-erp/actions/runs/49326901667), job 151785111849: 9/9 unitarias, inicio/reinicio, autenticación, búsqueda, catálogo y preparación de lotes aprobados. Checkpoints confirman alta, rechazo de entradas inválidas, apertura, conciliación, duplicado y auditoría; falla check_permissions con SQLSTATE 42702 (column reference "id" is ambiguous, inline_code_block línea 41). Se renombra variable local product_id y se califica actor_account.id en actualización y comprobación de rollback. No se altera el módulo transaccional ni su hash. Nuevo CI pendiente, incluido rechazo de solo lectura, rollback y Edge. No se añaden ajustes hasta revalidación. Producción, Testing y piloto Docker intactos.

---

## Farmi Native — fase N03.2c.1, diagnóstico de fallo de apertura (14 diciembre 2026)

- [CI 49326435133](https://github.com/melissaaltva-stack/difarmas-erp/actions/runs/49326435133), job 151783438412: 8/8 unitarias, inicio/reinicio, autenticación, búsqueda, catálogo y preparación de lotes aprobados. lot-smoke falló psql código 3 sin error SQL visible, Edge omitido. Base 6691db376a1bf32fe111eb8eb821a2a99af642aa, rama desktop/farmi-native-windows. Se añade diagnóstico explícito y limitado a fixture sintético de runner hospedado (SQLSTATE, mensaje de error acotado, función/línea y checkpoints); prueba de filtrado. No se cambia lot-opening.sql ni su manifiesto, no se presume causa, no se implementan ajustes adicionales antes de corregir. Nuevo CI pendiente. Testing, Producción y piloto Docker intactos.

---

## Farmi Native — fase N03.2c, primera apertura de lote y Kardex (14 diciembre 2026)

- N03.2b aprobado en [CI 49325441718](https://github.com/melissaaltva-stack/difarmas-erp/actions/runs/49325441718): SQL, arranque, autenticación, alta/edición y Edge exitosos. Base 3aa46a2480682aafb1083e9aa8bd2fc360f616d1, rama desktop/farmi-native-windows. Módulo aditivo administrador-only para apertura única de un lote inicial en producto nuevo sin stock ni historial, cantidad entera, vencimiento vigente y motivo; costo del catálogo, revisión de inventario y commit central atómico con movimiento general, Kardex, FEFO y auditoría. Consulta de hasta 100 lotes/movimientos, API fija y diálogo. SQL rollback y Edge incorporados; nuevo CI pendiente. No permite ajustes generales, aperturas multilote, compras, ventas ni consumo FEFO desde UI. No es ERP completo. Testing, Producción y piloto Docker intactos.

---

## Farmi Native — fase N03.2b, alta y edición de catálogo (14 diciembre 2026)

- N03.1 y N03.2a aprobados en [CI 49324350466](https://github.com/melissaaltva-stack/difarmas-erp/actions/runs/49324350466) y [CI 49324741751](https://github.com/melissaaltva-stack/difarmas-erp/actions/runs/49324741751). Base 601e6a450af964af9ce60124f99d29470d11da08, rama desktop/farmi-native-windows. Se añade módulo SQL aditivo administrador-only con proyección de detalle, lista cerrada de campos, revisión compartida, código único, ID de servidor, stock inicial cero, protección de costo con stock y commit central/auditoría; API de rutas fijas y formulario compacto. Prueba SQL con rollback de alta/edición, permisos, revisión antigua, duplicado, stock e invariantes; prueba Edge de alta/edición. CI pendiente. No habilita movimientos/FEFO, compras, facturación, ni toda la interfaz React. Testing, Producción y piloto Docker intactos.

---

## Farmi Native — fase N03.2a, catálogo con búsqueda y filtros (14 diciembre 2026)

- Base d16bd16d1def8a2166896ed98f06f042b6498b23, rama desktop/farmi-native-windows. N03.1 ejecución 49324350466: SQL (incluido esquema UI y rollback), arranque y autenticación aprobados al consultar; Edge pendiente mientras instala dependencias. Se añade módulo independiente de búsqueda y proyección de catálogo, filtros de existencias/archivados, orden estable y paginación de 50, ruta fija autenticada, diseño compacto y pruebas SQL de 53 productos con rollback, HTTP y Edge. Se protege la respuesta tardía tras cerrar sesión. No se modifican manifiestos previos ni se habilitan escrituras, costos, movimientos, FEFO o facturación. Nuevo CI pendiente. Próximo: validar navegador y adaptar alta/edición transaccional del producto, sin stock inicial ni cambios de existencia fuera del flujo autorizado. Testing, Producción y piloto Docker intactos.

---

## Farmi Native — fase N03.1, acceso visual e inventario de lectura (14 diciembre 2026)

- N02.2 aprobado en [CI 49323205105](https://github.com/melissaaltva-stack/difarmas-erp/actions/runs/49323205105). Base d440baed5a6fb3ab0395fd4dad2afaeed03a7ec1, rama desktop/farmi-native-windows. N03.1 incorpora pantalla inicial con estilo Farmi, servido por API loopback sin recursos externos, token solo en memoria, logout revocable y vista de inventario paginada (50 filas, proyección id/código/nombre/existencia). Módulo SQL aditivo con sesión vigente y autorización, rol gateway sin acceso directo, pruebas sintéticas con rollback, HTTP y Windows Edge. Nuevo CI pendiente. No es el ERP React completo; no hay ventas/compras/escrituras ni facturación fiscal. Prueba de desconexión física, administración, respaldos, actualización e instalador pendientes. Ningún cambio en bases reales, Testing, Producción o piloto Docker.

---

## Farmi Native — fase N02.2, servicio local y primer administrador (14 diciembre 2026)

- N02.1 aprobado: [CI 49322631670](https://github.com/melissaaltva-stack/difarmas-erp/actions/runs/49322631670), job 151769822547, pruebas de autenticación, SQL y reinicio sin Docker. Base e5868c14ae333a8a943a4322264bda54193793ad, rama desktop/farmi-native-windows. N02.2 incorpora rol de conexión limitado separado del gateway NOLOGIN, secreto aleatorio fuera de Git, manifiesto aditivo, primer administrador sin sobrescritura, servicio HTTP loopback 56433 con rutas fijas, tokens Bearer, rechazo de origen/tamaño y límite de intentos en memoria. Pruebas unitarias HTTP y flujo real de login, duplicado, sesión y revocación en Windows sintético incorporadas; CI pendiente. No expone RPC comercial ni conecta UI. Limitador no persiste al reinicio; separación OS de secretos y recuperación de credenciales pendientes. No se alteran esquemas N01/N02.1 ni bases reales. Testing, Producción y piloto Docker intactos.

---

## Farmi Native — fase N02.1, núcleo de autenticación local (14 diciembre 2026)

- N01.1 aprobado: [CI Windows 49321677998](https://github.com/melissaaltva-stack/difarmas-erp/actions/runs/49321677998), job 151766401949, inicio, migración, escritura/rollback, stop/restart y stop final exitosos sin Docker. Base a1ed5816b7c404edf2d3afde463b3cd58a527de7, rama desktop/farmi-native-windows. N02.1 incorpora scrypt con sal y verificación de tiempo constante, tokens opacos/digest, esquema aditivo con manifiesto independiente, roles sin login y funciones privadas para lookup, emisión, consulta y revocación; pruebas de cambio de contraseña, rol, expiración, desactivación, permisos y rollback. CI nuevo pendiente. No se crea usuario permanente, API HTTP ni login de UI. El servicio de confianza y la limitación de intentos siguen pendientes; la función de emisión no verifica por sí misma la contraseña. No se cambian bases reales, Testing, Producción ni piloto Docker.

---

## Farmi Native — fase N01.1, corrección de inicio nativo (14 diciembre 2026)

- Base 053e21face1b92b32e854cc23ea0fac5af895b86, rama desktop/farmi-native-windows. Ejecución 49319913961: 3/3 pruebas de aislamiento, entorno y manifiesto aprobadas; inicio pg_ctl ETIMEDOUT y detención bloqueada por identidad. Logs de limpieza muestran procesos postgres huérfanos, consistente con herencia de pipes en Windows; no se ha confirmado causa definitiva. Se elimina captura de pipes al arrancar pg_ctl (log PostgreSQL en archivo), se normaliza dirección inet mediante host(inet_server_addr()) sin relajar validación de host, puerto, usuario, versión ni directorio. Se agrega prueba del contrato de stdio/SQL y diagnóstico restringido en CI sintético. Revalidación pendiente; no se conecta UI ni se implementa login en esta corrección. No se toca Producción, Testing ni piloto Docker.

---

## Farmi Native — fase N01, PostgreSQL nativo sin Docker (14 diciembre 2026)

- Base b8d8fb97a73612f0fd65154079929f9eddd58787; rama desktop/farmi-native-windows. Se conserva rama local/farmi-windows y se separa el objetivo de escritorio. N01 añade clúster dedicado de PostgreSQL 17, puerto 56432, SCRAM y carpeta de usuario, identidad del servidor comprobada, plan de 43 scripts del piloto más bootstrap de compatibilidad sin usuarios, manifiesto, arranque/detención y prueba SQL con rollback. Se crea CI en Windows sin Docker. No se conecta aún la UI ni se implementan autenticación real, API, servicio de Windows, actualizador, respaldo integral o Farmi.exe. Pendiente resultado de CI y siguiente fase N02 de contrato de autenticación/API. Solo datos ficticios. Vercel desactivado; Testing y Producción intactos.

---

## Farmi Local — fase L02, preparación y acceso al piloto 0.2 (14 de diciembre de 2026)

Rama `local/farmi-windows`. Base L01 `1275f565`. Guía en [docs/FARMI_LOCAL.md](docs/FARMI_LOCAL.md). Solo datos ficticios. Ningún cambio en Testing, Producción, Vercel o autorizaciones fiscales.

- Se corrigió la instalación tras el error interno de npm `edgesOut`. El nuevo `local/PREPARAR_FARMI_LOCAL.cmd` verifica el plan y usa npm 11.21.3 con `package-lock.json`. El arranque comprueba el motor Docker local. El navegador usa la configuración local y lee el inventario sin pedir la función compacta ausente.
- El inicio real con Supabase CLI 2.122.1 detectó que la migración 6 necesitaba una transacción explícita. Se corrigió la copia generada sin cambiar el SQL original. Se habilitó el acceso con contraseña manteniendo cerrado el registro público. `npm run local:upgrade-plan` admite el plan anterior verificado con servicios detenidos. Solo actualiza los archivos generados. Prueba adicional con L01 y finales de línea LF y CRLF en entorno aislado.
- La ejecución 49313487690 confirmó la persistencia y reveló consultas 404 a tienda y respaldos de nube. Se retiraron del piloto. En 49314188138 la prueba se detuvo en el menú Clientes. Se corrigió el recorrido del submenú.
- [Ejecución 49314968722](https://github.com/melissaaltva-stack/difarmas-erp/actions/runs/49314968722) sobre `31d00b883dd3cddce0d9bf0b24c61fd5538136cc` aprobada en 4 de 4 trabajos. Windows y Linux compilaron con Node 22, 6 de 6 pruebas sin omisiones y preparación mediante el archivo CMD en Windows. En Linux se probaron las 43 migraciones en PostgreSQL 17, los controles de acceso y bloqueo de CAI, Supabase en Docker, rechazo de autorregistro y administrador duplicado, guardado y conflicto de revisión. Tras detener y volver a iniciar con el lanzador, una sesión nueva de Chrome recuperó el mismo cliente y revisión, recargó, mostró la fila en Registros de clientes y cerró sesión sin errores HTTP ni de interfaz en ese recorrido.

**Próximo trabajo.** Probar Docker Desktop y WSL2 en Windows con el motor local, verificar un reinicio sin internet y preparar un respaldo cifrado con restauración independiente. Mantener las pruebas en datos ficticios. La persistencia tras reiniciar Docker no demuestra recuperación desde un respaldo. Pendientes también paridad de módulos, impresión física, actualización firmada y evaluación antes de cualquier uso en red.

---

## Farmi Local — fase L01, piloto independiente (14 diciembre 2026)

- Base 61a6f92835dfbf0bdde6e2d24ac41320f62b70a9; rama local/farmi-windows. Build 49309234282 y SQL 49309234341 aprobados en rama fiscal; navegador pendiente. Se prepara piloto Windows con plan SQL cerrado, Supabase local/PostgreSQL 17, scripts de preparación/inicio/administrador/detención y guardas loopback/clave pública/CAI. No copia datos reales ni activa fiscal. Despliegue Vercel desactivado en rama y CI propio. Pendiente comprobar CI, instalar y validar Auth/Docker en Windows, respaldos, actualizador firmado, paridad de módulos y endurecimiento para LAN. No se modifica Testing/Producción.

---

## Fase 57 — rutas optimizadas comerciales con control fiscal (14 diciembre 2026)

- Base 204cf9e73aafcfc572b642cedc50aa8d852fc92f; rama feat/qa-farmi-81-revalidation. Build 49308578221 y seguridad 49308578213 aprobados; navegador 49308577784 en ejecución al consultar. Se revisan definiciones de Testing por lectura de metadatos: catálogo, compra y producto compartido delegan al commit público; delta POS conserva su wrapper. Cliente src/services/remoteErpState.ts usa Supabase con publishable key y sesión; api/admin-users.ts y api/store-catalog.ts usan credencial de servicio, sin referencia directa a RPC comerciales revisados en esos archivos; no se descarta dependencia indirecta/externa. Se incorporan cinco definiciones de esquema de Testing (huellas MD5 documentadas en fixture), únicamente en savepoint de CI, con permisos autenticados del fixture y rollback. Escenario: venta estándar por delta de catálogo, vínculo fiscal, rechazo de edición de venta vinculada, delta de producto y rechazo de revisión antigua, compra válida y rechazo de campo ventas, preservación de registros y siguiente número fiscal. Nuevo CI pendiente. No se reproduce aún toda la optimización de imágenes ni equivalencia de grants de Testing. Pendiente respaldo real independiente y resto de migraciones. Sin modificaciones de bases reales ni activación fiscal.

---

## Fase 56 — límites de acceso comercial y respaldos (14 diciembre 2026)

- Base bf7231ef3bdbbc5d2a55f563ac3915aaef54b996; rama feat/qa-farmi-81-revalidation. Testing solo lectura: 18 funciones inspeccionadas, ninguna ejecutable por anon; 8 tablas con RLS, 7 privadas sin SELECT/INSERT/UPDATE/DELETE autenticado; erp_state permite SELECT/INSERT/UPDATE autenticado bajo políticas de titularidad, actividad y rol (Solo lectura excluido de escritura), sin DELETE. Los cinco RPC públicos de respaldo consultados incluyen llamada al guard de administrador (comprobación textual, no prueba de ejecución). Los deltas de catálogo, compra y producto compartido referencian el commit público; delta POS usa otra ruta cubierta por wrapper propio. Testing concede EXECUTE a service_role en commit compartido y delta POS; candidato fiscal lo revoca y conserva authenticated. Se añade aserción de límites para ambos RPC y las dos exportaciones verificadas; no se cambia ningún grant real. Pendiente identificar dependencias legítimas de service_role y reproducir deltas de catálogo/compra en CI antes de habilitar fiscal. No se acredita paridad ni recuperación real. Producción y Testing sin intervención directa. Nuevo CI pendiente.

---

## Fase 55 — conciliación de historial de esquema (14 diciembre 2026)

- Base 2200df3f8cd27e6f6acfa772eff4b130eb378b7b; rama feat/qa-farmi-81-revalidation. Seguridad 49307546555 aprobada (job 151715984401, todas las etapas, incluida consolidación FEFO); build 49307546568 aprobado, navegador 49307546502 en ejecución al consultar. Testing solo lectura: 99 migraciones, 8 coincidencias por versión, 33 por nombre, 1 alias candidato, 1 fixture, 56 pendientes (34 con ruta candidata por nombre, 22 sin ruta por nombre). Se registra matriz completa y huellas de cinco funciones en docs/FISCAL_SCHEMA_RECONCILIATION.md. No se equipara nombre a contenido ni se presume paridad. Prioridad: transacciones comerciales, grants, respaldos. Pendiente recuperación real independiente. No se ejecutan migraciones ni se cambia Testing/producción ni se activa fiscal.

---

## Fase 54 — consolidación fiscal con reservas FEFO (14 diciembre 2026)

- Base 53a114fb3afac4fa84d20078e66f1e041b9dbe21; rama feat/qa-farmi-81-revalidation. Build 49306655589 y seguridad 49306655659 aprobados (job 151712804192, todas las etapas incluyendo consolidación sin FEFO y restauración sintética); navegador 49306655535 en ejecución al consultar; Vercel success. Se añade escenario aislado, conservando el anterior: dos pedidos de un producto reservados en dos lotes con fechas diferentes, saldo inicial 4 y final 2, rechazo de asignaciones faltantes/duplicadas/fecha inválida, cliente/RTN incorrecto y doble descuento; verifica saldo por lote, kardex, correlativo único y vínculo fiscal, con rollback. Nuevo CI pendiente; no se presume validación FEFO hasta resultado. Sigue pendiente paridad de esquema y recuperación real independiente. No se toca Testing ni producción, no se activa fiscal.

---

## Fase 53 — corrección de datos sintéticos de pedidos consolidados (14 diciembre 2026)

- Base 31c29247f64c62ae58b82c4699d1a0a7b982a831; rama feat/qa-farmi-81-revalidation. Build 49184890821 y navegador 49184890860 aprobados; seguridad 49184890876, job 151306115218, falló con `Invalid pending order` en `farmi_validate_order_transfer`: el fixture generaba siete dígitos tras PED- y el contrato exige seis. Se corrige únicamente el número sintético a PED-997191/PED-997192, sin modificar validadores, permisos ni datos reales. Nuevo CI pendiente; no se acredita aún la consolidación fiscal, FEFO consolidado ni la paridad de esquema. Continúa pendiente verificar y restaurar el respaldo real en entorno independiente. Producción y Testing sin intervención directa; no se activa fiscal.

---

## Auditoría — compatibilidad con pedidos consolidados del esquema Testing (13 diciembre 2026)

- Base 82c8540fb8ad8180a2df802aa5ec5422aacc4837; rama feat/qa-farmi-81-revalidation. Build 49184587867 aprobado; SQL/navegador en ejecución. La copia descargada permanece en el dispositivo del operador: no se ha verificado su archivo local ni restaurado datos reales. Consulta de metadatos de Testing confirma huellas de commit a25d5b5f94e9a103e8afd8e8910a02ea, delta 998d03cf392e3f7c79896a8cb04a7841, candidato 6605f4521926c1a13cba6dceced3b0f2 y respaldo 78b76e502b8b1b1e4a15ae0f8b23fb40 sin cambios. Comparación de historial detecta migraciones posteriores no reproducidas en CI, incluida 20261212172334 consolidate_pending_orders_into_one_invoice. Se recupera exclusivamente su definición de esquema (MD5 34279dcdc2dda8d39c2ca4955a2b27c2, tres reemplazos anclados; verificados contra fuentes base) y se incorpora como fixture CI antes de envolver el commit fiscal. Se añade prueba sintética de dos reservas convertidas en una factura estándar, rechazo de clientes/RTN distintos y doble descuento, un solo correlativo y snapshot. Nuevo CI pendiente; no se presume paridad total del esquema ni FEFO consolidado. No se toca Testing, producción ni datos reales. Pendiente recuperación independiente autorizada y conciliación del resto de migraciones.

---
## Recuperación — descarga de respaldo reciente confirmada (13 diciembre 2026)

- Base afa157a126a45886b51e849b865789fabe48a48e; rama feat/qa-farmi-81-revalidation. Operador confirma descarga. Consulta de solo lectura a Farmi-testing: respaldo del 14/12 00:00:00 UTC (13/12 18:00 Honduras), último acceso download 14/12 00:21:41 UTC (13/12 18:21 Honduras), corresponde al último respaldo, hash en servidor correcto, 24 correlativos incluidos. Exportaciones actuales bajo demanda 0 (se usó descarga histórica verificada); módulo fiscal ausente. No se extrajo payload. La evidencia de descarga no certifica que el archivo local se conservó íntegro, cifrado, ni que se restauró. Siguiente paso: verificar el archivo descargado por canal local con SHA-256 confiable y manifiesto (24 correlativos), custodiar cifrado y restaurar en entorno independiente autorizado. No adjuntar archivo al chat ni GitHub, no restaurar sobre Testing o producción. No se instala fiscal ni se modifica base de datos. Producción sin intervención.

---
## Recuperación — restauración sintética ampliada aprobada y punto real conciliado (13 diciembre 2026)

- Base 3138f2b3bcc2852fe329603850ddfdbbf007eae5; rama feat/qa-farmi-81-revalidation. Build 49183318617 y seguridad 49183318659 aprobados, incluida recuperación de estado comercial y lectura fiscal autorizada; navegador 49183318641 en ejecución al consultar. Preview dpl_Cddt7Vux2p7MLGa6sZguYtEt3YEW READY, https://difarmas-hy8khh414-melissaaltva-2389.vercel.app, SHA exacto. Producción comprobada READY dpl_4J1QDxCTPdYD2F5GjJSVDaiGFt1a, SHA 0b74b46c5634a6d47c3b815d7bf5bb0d494e2342, intacta. Testing SELECT: copia automática 14/12 00:00:00 UTC, hash correcto, 24 ventas y 24 correlativos en respaldo, cero huérfanos y diferencias bidireccionales frente a ventas actuales; estados ERP e inventario compartido expandido coinciden exactamente, 3 roles y 4 espacios respaldados. 25 copias (300069222 bytes), 0 exportaciones actuales, fiscal ausente. No implica recuperación real, custodia, restauración de Auth/Storage ni capacidad sostenida. Prioridad operador: descargar último respaldo verificado (18:00 Honduras), custodiar cifrado fuera del proyecto, comprobar recuperación en entorno independiente, registrar evidencia. No enviar payload al chat/GitHub. No se aplica migración fiscal ni modifica datos reales. Este cambio documental puede generar nuevo preview; enlace anterior corresponde al SHA probado.

---
## Recuperación — respaldo automático recuperado y orden de restauración (13 diciembre 2026)

- Base 862f74d238745f547ac4d2a0799175fcca256334; rama feat/qa-farmi-81-revalidation. Build 49182159800 y navegador 49182159798 aprobados; seguridad 49182159807 falló en restauración ampliada (job 151297378535): Original return lines required. El trigger de devoluciones requiere factura en OLD.sales y devoluciones previas; se restaura primero la venta y luego cada devolución en orden, conservando todos los triggers y comparación exacta del estado. CI nuevo pendiente; no se acredita restauración comercial ampliada aún. Testing SELECT: cron 14/12 00:00:00 UTC (13/12 18:00 Honduras) succeeded, nueva copia V1 con 24 correlativos y hash correcto; 25 copias conservadas por proceso automático, 0 exportaciones actuales, fiscal ausente. No se ejecutó eliminación manual ni cambio de retención. La copia reciente reemplaza la insuficiente del 12/12 como candidata a recuperación, pero falta descarga, custodia, restauración independiente y comprobar sostenibilidad de capacidad. Sin instalación fiscal ni cambios de datos reales por esta intervención. Producción intacta.

---
## Recuperación — restauración de estado comercial vinculado al fiscal (13 diciembre 2026)

- Base daefad57db6803e257fcdbf932c54276073bc817; rama feat/qa-farmi-81-revalidation. Build 49181753296 y seguridad 49181753254 aprobados (verificador de manifiesto incluido); navegador en curso. Testing SELECT: 0 exportaciones actuales, 27 respaldos históricos, 24 correlativos, fiscal ausente, último automático fallido. Se amplía restauración sintética V2 del subconjunto fiscal: reconstruye estados ERP, inventario compartido, roles de cuentas ficticias existentes y registro, compara filas exactas, verifica lectura histórica por cada titular y denegación cruzada tras restaurar. Conserva triggers de integridad; auditoría generada por recuperación no se equipara a historial restaurado. El fixture conserva un hueco deliberado del monitor. No restaura Auth real, Storage, auditoría completa ni acredita recuperación comercial real. CI nuevo pendiente. No aplica cambios a Testing/producción. Requerida descarga actualizada por administrador y restauración independiente real.

---
## Recuperación — verificación local de manifiesto y correlativos (13 diciembre 2026)

- Base 7ff9481dd8625d0ed5fc6d5b32a2aa1a2f57b86d; rama feat/qa-farmi-81-revalidation. Build 49181597782 aprobado; SQL job 151295545994 completó migraciones, exportación directa V2, seguridad y recuperación sintética; concurrencia/navegador aún en ejecución. Se amplía verificador offline con --check-manifest y --expected-invoice-count: conserva SHA-256 y precisión, comprueba secciones V1/V2, identidad única de ventas y correlativos, correspondencia bidireccional, y vínculos de documentos fiscales. Emite solo conteos, nunca datos. Pruebas sintéticas positivas y negativas; nuevo CI pendiente. Procedimiento voluntario de diagnóstico previo a restauración, no acredita Auth/Storage ni recuperación real; una inconsistencia exige conciliación, no eliminación. No se toca Testing/producción ni se activa módulo fiscal.

---
## Recuperación — exportación directa compatible con registros fiscales V2 (13 diciembre 2026)

- Base b90552c6b730d1dc40b3a9587376ce028a6ae677; rama feat/qa-farmi-81-revalidation. Build 49181442705 aprobado; job SQL 151295040338 aprobó etapa de migraciones/pruebas (devoluciones gravadas y notas de crédito incluidas), recuperación sintética y restauración V2 de subconjunto; concurrencia aún en curso al consultar. Se prepara actualización de exportación directa V2, que debe aplicarse en misma transacción que respaldo fiscal: mantiene auditoría V1, autorización, límites y bloqueo, incluye cinco secciones fiscales en una lectura y rechaza payload incompleto; cliente acepta V1/V2 sin reserializar. Prueba sintética compara exportación V2 poblada con respaldo guardado, SHA-256, metadatos y acceso, sin consumir historial. Nuevo CI pendiente. No aplica migración ni activa fiscal. Sigue pendiente descarga actual, custodia, restauración real y capacidad automática.

---
## Auditoría — corrección de datos sintéticos de devolución fiscal (13 diciembre 2026)

- Base f12b439d7778a358dde78de4a1a463256c51dd9f; rama feat/qa-farmi-81-revalidation. Build 49180778429 aprobado. Seguridad 49180778514, job 151292842154: se confirman pruebas anteriores de correlativos, cobros y pagos mixtos aprobadas; fixture nuevo falló antes de emitir por jsonb_build_object con número impar de argumentos (faltaba clave authorizedRangeEnd). Se corrige exclusivamente el dato sintético, sin debilitar ningún control. Nuevo CI pendiente; devoluciones gravadas y notas de crédito todavía no acreditadas. Testing: 0 exportaciones actuales, 27 respaldos, 24 correlativos, fiscal ausente; último automático fallido. Sin instalación fiscal ni cambios en datos reales; pendiente recuperación independiente y capacidad.

---
## Auditoría — devoluciones gravadas y notas de crédito internas (13 diciembre 2026)

- Base 21918874d0a9c15b962cb96ed3ee05446ba77d80; rama feat/qa-farmi-81-revalidation. Fase 43 build 49168908696, seguridad 49168908702 y navegador 49168908747 aprobados, incluidos nueve casos de distribución de pagos. Testing: 0 exportaciones actuales, 27 respaldos históricos, 24 correlativos, fiscal ausente; último automático fallido. Se añade fixture de factura estándar a crédito gravada 15%, dos devoluciones parciales sin reintegro de inventario ni salida de caja, reducción de CxC, rechazo de impuesto manipulado y devolución excesiva, notas de crédito simuladas con base/ISV/total y reintento idempotente, conservación de factura y snapshot. Nuevo CI pendiente. No prueba emisión oficial ni devoluciones físicas; no altera Testing ni producción. Continúa bloqueo por recuperación independiente real y capacidad.

---
## Auditoría — validación de distribución de pagos fiscales en servidor (13 diciembre 2026)

- Base b16d6a0a1c4dd887568feaf23d71ab0126c03ed3; rama feat/qa-farmi-81-revalidation. Build 49168745020 aprobado; SQL job 151254320903 aprobó etapa de migraciones/pruebas (crédito y mixto incluidos) y restauración sintética; concurrencia aún en curso al consultar. Se incorpora validación privada de pagos desglosados para documentos nuevos con CAI y runtime activo: centavos exactos, métodos activos y únicos, referencia exigida, tipo y rótulo, suma igual al total, cambio únicamente desde efectivo y en orden del cliente. Nueve casos negativos con rollback en fixture; CI nuevo pendiente. No cambia ruta histórica ni documentos sin CAI ni emisión electrónica; no se instala módulo en Testing/producción. Sigue pendiente copia actual independiente y restauración real.

---
## Auditoría — corrección de fixture de emisión POS fiscal (13 diciembre 2026)

- Base e018f801c85a946e28ecbff85de763efaead8014; rama feat/qa-farmi-81-revalidation. Build 49167401261 y navegador 49167401243 aprobados; seguridad 49167401284 falló en fixture nuevo: POS sequence must advance with the sale (job 151250033553). El commit completo exige settings.documentNumbering.factura.nextNumber igual al candidato + 1; la prueba omitía settings. Se corrige el fixture, no el motor: añade avance atómico, verifica rechazo explícito si falta, rollback y persistencia de correlativo, y exige error exacto de deuda incongruente (evita falsos positivos). Nuevo CI pendiente; no se acredita la emisión crédito/mixta ni recuperación en ejecución fallida. No se toca Testing ni producción. Sigue pendiente copia actual independiente y restauración real.

---
## Auditoría — emisión interna a crédito y pagos mixtos (13 diciembre 2026)

- Base acf598d5929a25ce3c1c430d65be3c5710314428; rama feat/qa-farmi-81-revalidation. Fase 40 job SQL 151249509819 completó pruebas de seguridad (incluidos cobros vinculados) y restauración sintética; concurrencia aún en curso. Testing SELECT: 0 exportaciones actuales, 27 respaldos históricos, 24 correlativos y fiscal ausente; último automático fallido. Se añade fixture de emisión POS interna a crédito con deuda y pago mixto inmediato, por commit completo; rechazo de delta restringido y deuda incongruente, comprobación de correlativo, inventario, cuenta por cobrar y snapshot. No valida toda la semántica de pagos mixtos de servidor ni autorización SAR; CI nuevo pendiente. Sin migración, activación ni escrituras en datos reales. Sigue necesario descargar copia actual y recuperar de forma independiente.

---
## Auditoría — compatibilidad de cobros con facturas vinculadas (13 diciembre 2026)

- Base 1a218d9b4402473008b9a3b53fa621cf3f4bef70; rama feat/qa-farmi-81-revalidation. Fase 39 build 49166451133 y seguridad 49166451177 aprobados; navegador aún en ejecución. Testing SELECT: 0 exportaciones actuales, 27 respaldos históricos, 24 correlativos y fiscal ausente; último automático fallido. Se añade fixture de crédito vinculado sintético, con cobro empresarial de transferencia real mediante RPC en CI, parcial y total, reintento idempotente, rechazo de sobrepago y referencia duplicada, comparación del documento, snapshot, inventario, recibos y mayor auxiliar. No demuestra emisión a crédito ni pagos mixtos, ni restaura respaldo real. Nuevo CI pendiente. Sin migración, activación ni cambios de datos reales. Sigue necesario descargar copia actual y recuperar de forma independiente.

---
## Auditoría — conciliación histórica y protección transversal de documentos (13 diciembre 2026)

- Base 69d35617fec244f99204596c0c6009170aee520e; rama feat/qa-farmi-81-revalidation. Testing SELECT: 24 ventas (20 minoristas, 4 estándar); 24 correlativos coinciden por número normalizado, cuenta y venta, cero duplicados, sin ventas huérfanas ni registros huérfanos. Aún 0 exportaciones actuales, 27 respaldos históricos, último automático fallido. Se confirman huellas de funciones críticas: commit a25d5b5f94e9a103e8afd8e8910a02ea; delta POS 998d03cf392e3f7c79896a8cb04a7841; candidato 6605f4521926c1a13cba6dceced3b0f2; respaldo 78b76e502b8b1b1e4a15ae0f8b23fb40; trigger registro 68232cfeb8de2689baec103131e28e46. Esas huellas no equivalen a compatibilidad integral: migraciones remotas posteriores no reproducidas por CI. Se detecta que el guard existente del wrapper no cubre eliminación de factura ni otras rutas de escritura; se añade guard de tabla para conservar JSON exacto de ventas enlazadas, cuenta y protección TRUNCATE solo con runtime activo. Pruebas sintéticas directas de edición/borrado y cambios no comerciales; CI pendiente. Faltan pruebas de cobro mixto/crédito, devoluciones, pedidos consolidados y restauración independiente real. No se aplica SQL fiscal en Testing ni producción; no promoción.

---
## Despliegues — exportación actual habilitada exclusivamente en Testing (13 diciembre 2026)

- Base c0be555014877f02dd277b99f2d6831fa381de83; rama feat/qa-farmi-81-revalidation. Build 49161432084 aprobado; job SQL 151231010682 completó pruebas de seguridad, recuperación sintética y concurrencia. Preflight Testing: payload coincide con definición vigente, 24 correlativos, 15,870,379 bytes de texto, respuesta estimada 16,013,356 bytes. Migración aditiva 20261213204542 testing_current_verified_backup_export aplicada a Farmi-testing (euqvcpoicbyzdhemzlwu). Comprobación: endpoint presente, authenticated sujeto a guarda admin, anon/service_role sin ejecución, helper y auditoría privados, 27 respaldos conservados y 24 correlativos, 0 exportaciones actuales, fiscal ausente. Flag VITE_FARMI_CURRENT_BACKUP_EXPORT=true creado solo preview rama de QA, no fiscal. Este cambio documental dispara preview nuevo; comprobar READY y descarga real. No se han extraído datos reales, eliminado copias ni alterado retención. Recuperación independiente y respaldo automático pendientes; migración fiscal bloqueada. No promover.

---
## Auditoría — descarga real registrada y copia actual requerida (13 diciembre 2026)

- Base a5921377c04ad5cfb8eaa56a47ff6bd8e6af3e09; rama feat/qa-farmi-81-revalidation. Fase 35 build 49160214458, seguridad 49160214305 y navegador 49160214262 aprobados; preview dpl_2YydQis1xr3xtCs4HHTDXzLSRRe8 READY. Descarga del usuario 13/12 20:41:23 UTC registrada, hash correcto en servidor. Manifiesto V1 histórico: 0 correlativos; Testing actual 24 ventas/24 correlativos. No se autoriza migración con ese punto de recuperación. Se prepara exportación actual sin ocupar historial, metadatos privados, guarda admin, rate limit, SHA-256, flag separado y bloqueo de V1 al existir fiscal. Pruebas/CI pendientes; no migración ni transferencia. Copia independiente cifrada/restaurada y capacidad siguen pendientes. Producción sin promoción.

---
## Diseño — descarga de respaldo accesible en móvil (13 diciembre 2026)

- Base ad25d7206366ac97fa5805dc1886b8f279381ba8; rama feat/qa-farmi-81-revalidation. Captura de Testing del usuario confirma texto de descarga verificable habilitado, filtro Desde 13/12 sin copias, último respaldo 12/12 y aviso de fallo automático. Consulta agregada Testing: 27 copias, 312213854 bytes, ninguna descarga registrada, fiscal ausente. Se agrega acción directa del último respaldo independiente de filtros, checksum visible y filas móviles sin desplazamiento horizontal; controles acotados, acceso a mostrar todas las copias. Nuevo CI y validación visual pendientes. No se ha descargado ni restaurado copia real, ni eliminado o modificado datos/retención. Producción sin promoción. Migración fiscal bloqueada por recuperación real.

---
## Despliegues — habilitación exclusiva de respaldo verificable en Testing (13 diciembre 2026)

- Base 751b44ceef5a0ffb0575b546b6a6a700d9b45bd8; rama feat/qa-farmi-81-revalidation. Fase 30 build 49159298587 y seguridad 49159298685 aprobados. Migración Testing 20261213202546 instalada y permisos comprobados, sin registro fiscal, 27 respaldos conservados. Flag VITE_FARMI_VERIFIED_BACKUPS creado solo preview de rama y comprobado; fiscal ausente. Producción dpl_4J1QDxCTPdYD2F5GjJSVDaiGFt1a/main 0b74b46c sin cambios. Se actualiza documentación para disparar preview; comprobar READY y prueba autenticada real. Advertencia advisor por RPC SECURITY DEFINER autenticado con guarda de administrador; revisar en contexto de auditoría. Pendiente copia independiente cifrada, restauración real, capacidad y migración fiscal. Sin promoción, eliminación ni transferencia de datos comerciales.

---
## Desarrollo — custodia cifrada y desacople del respaldo fiscal (13 diciembre 2026)

- Base fb00ae59cd3fdf10759317ab12acb631af103026; rama feat/qa-farmi-81-revalidation. Fase 28 seguridad 49158816103 aprobada; fase 29 build 49159020300 aprobado, job 151223246852 completó pruebas SQL y recuperación V2, concurrencia en curso. SELECT Testing confirma guarda administrativa de respaldos existente y exportación verificable/registro fiscal ausentes. Se desacopla RPC y flag de descarga del sistema fiscal, prepara verificación local por stdin para descifrado GPG y pruebas sintéticas. Nuevo CI pendiente. No se ha descargado copia real, creado almacenamiento externo ni restaurado datos reales. Siguiente: revalidar y liberar solo descarga verificable en Testing para que operador pueda custodiar y restaurar copia. Fiscal y producción deshabilitados/intactos.

---
## Desarrollo — exportación verificable de respaldo (13 diciembre 2026)

- Base 3f2608ef379f16f0c5656cdc8fb7407bf84f844b; rama feat/qa-farmi-81-revalidation. Fase 28 build 49158816027 aprobado; job SQL 151222608272 pasó pruebas y recuperación V2, concurrencia en curso. Testing SELECT sin nuevo respaldo: 27 copias, último 12 diciembre 14:55 UTC, cron fallido 13 diciembre 18:00 UTC. Se prepara descarga exacta de texto PostgreSQL, SHA-256 servidor/navegador, auditoría y verificador local independiente; SQL y cuatro pruebas unitarias; CI pendiente. No se transfiere información ni se configura almacenamiento externo. La exportación verificable requiere migración y flag; copia real cifrada/restaurada sigue pendiente. No borrar, no alterar retención, no activar fiscal ni producción.

---
## Desarrollo — panel preventivo de respaldos (13 diciembre 2026)

- Base e8d1c2a012a2f607a0a117f4221df3b76fb002ef; rama feat/qa-farmi-81-revalidation. Fase 27 build 49158567133 y seguridad 49158567136 aprobados, incluida recuperación V2 sintética. Se integra aviso en historial existente y diagnóstico avanzado de capacidad tras flag, con parser, sesión, cancelación y cinco pruebas. UI nueva pendiente CI/visual. Se documenta custodia externa; no hay destino externo verificado ni copia real restaurada, no se aprovisiona servicio ni se transfiere datos. Sin escrituras Supabase, borrado o cambios de retención. Migración fiscal sigue bloqueada; producción intacta. Siguiente: validar CI y obtener copia independiente real con operador autorizado.

---
## Auditoría — capacidad de respaldos y recuperación V2 (13 diciembre 2026)

- Base 045053602348c36d2bd6b51f88b7c20fc9e30fac; rama feat/qa-farmi-81-revalidation. Fase 26 build 49158251929 aprobado; job SQL 151220783326 completó recuperación lógica V2 poblada en base desechable y restauración pg_dump, concurrencia en ejecución. Testing SELECT: 26 automáticos/1 manual, 2 vencidos 18,786,012 bytes. Payload V1 puntual estimado 16,035,568 bytes; margen tras retención 5,109,390 bytes y límite base 46,316,125 bytes. Se agrega diagnóstico administrativo de capacidad sin payload ni escritura, estima según última copia, estados desconocido/bloqueado/bajo/ajuste estimado, antigüedad y permisos; prueba SQL nueva. Actualiza runbook. No se ha solucionado almacenamiento externo ni restauración real, no se borran copias ni aumenta límite; migración bloqueada. CI nuevo pendiente, interfaz pendiente. Sin escrituras Supabase ni producción. No promover ni activar emisión.

---
## Auditoría — recuperación fiscal V2 y fallo de respaldos automáticos (13 diciembre 2026)

- Base afbb04b9898fc508c8f173e141721e0347c16f10; rama feat/qa-farmi-81-revalidation. Fase 25 build 49158058506 aprobado; job SQL 151220145264 completó pruebas y restauración sintética pg_dump; concurrencia pendiente al consultar. Se incorpora recuperación de subconjunto lógico V2 poblado en dos bases CI desechables, validación checksum, orden FK, igualdad de contenido y permisos; CI nuevo pendiente. No prueba restauración completa ni real. SELECT Testing: cron activo cada seis horas, últimas 4 ejecuciones fallaron por límite preventivo; 312213854/314572800 bytes de respaldos, último 12 diciembre 14:55 UTC. No borrar ni subir límite sin copia independiente. Migración bloqueada por respaldo real/almacenamiento y reconciliación de esquema. Sin escrituras en Supabase ni producción. No promover ni activar emisión.

---
## Auditoría — respaldo fiscal v2 y preflight de Testing (13 diciembre 2026)

- Base c7b5488df7e034a5c08b10e3968635a8a8906a4b; rama feat/qa-farmi-81-revalidation. Fase 23 seguridad aprobada 49157513993; fase 24 build y seguridad aprobados 49157766164/187. Consulta de solo lectura Testing: 27 respaldos v1 con checksum correcto; último 12 diciembre 14:55 UTC. Función real incluye expansión de imágenes y no tablas fiscales. Se prepara extensión v2 con cinco secciones fiscales en el mismo snapshot y checksum; conserva campos existentes, prueba de respaldo poblado en CI con expansión de imágenes simulada. Nuevo CI pendiente. No equivale a restauración real; pendiente verificar cron y restaurar respaldo lógico fuera de Testing, comparar esquema/migraciones completas y preparar migración formal. Sin escrituras en Supabase ni producción. No promover ni activar emisión.

---
## Auditoría — barrera fiscal y preflight Testing (13 diciembre 2026)

- Base 5b43b5a8094dc926df49b0c68700d3e58772f56e; rama feat/qa-farmi-81-revalidation. Fase 23 build 49157513822 e integración selectiva 49157513848 aprobados; seguridad/navegador en ejecución al consultar. Supabase Farmi-testing verificado por SELECT: 2 espacios, 24 números registrados, 0 CAI configurados, funciones comerciales presentes, tablas fiscales/wrappers nuevos ausentes. Se detectó que flag frontend no protege lógica SQL. Se incorpora barrera privada desactivada por defecto, delegación a funciones originales, candidato preservado, timeout/work_mem conservados, activación no reversible por simple toggle. Pruebas CI de caminos apagados y activos en fixtures revertidos. Diferencias en historial de migraciones remoto/local y cambios posteriores a CI requieren reconciliar antes de aplicar. Nuevo CI pendiente. Ninguna escritura en Supabase ni despliegue de Producción. Siguiente: revalidar y reproducir esquema Testing completo antes de migrar. No promover ni activar emisión.

---
## Desarrollo — panel y notificaciones fiscales (13 diciembre 2026)

- Base 7bc491d082676b14e530e3dbcb43abfd0fa9110a; rama feat/qa-farmi-81-revalidation. Fase 21 seguridad 49156990663 e integración selectiva 49156990711 aprobadas; fase 22 build 49157163047 y seguridad 49157163171 aprobados. Se integra panel Configuración y alertas Sistema en Notificaciones, parser, sesión y paginación, cobertura de alertas primera página hasta 100 con aviso parcial/error; expiradas visibles en panel. Cinco pruebas nuevas; CI nuevo y revisión visual pendientes. Flag deshabilitado, sin migración aplicada ni emisión. Siguiente: cerrar brechas y preparar plan de migración/validación integral Testing, conciliación fiscal real. No promover.

---
## Desarrollo — control de rangos y vigencia SAR (13 diciembre 2026)

- Base 7fb201c476b4a35e17ffd755a369528c2d0a6891; rama feat/qa-farmi-81-revalidation. Fase 21 build 49156990822 aprobado, job SQL 151216738966 aprobó pruebas y restauración, concurrencia en ejecución. Se prepara consulta administrativa paginada de rangos 01 internos y 06/07 simulados, máximo central, huecos, no vinculados, vigencia y alertas. Pruebas SQL integradas, CI pendiente. Remanente orientativo no oficial; no reserva ni emite. UI y conciliación con datos reales pendientes. Sin migración, flag, cambios de Supabase ni main. No promover.

---
## Desarrollo — corrección SQL y pantalla ISV empresarial (13 diciembre 2026)

- Base 6a71368794d47b2f253272b699682dc2b9fbea51; rama feat/qa-farmi-81-revalidation. Fase 19 build, SQL e integración selectiva aprobados (49156518471/486/515). Fase 20 build aprobado, SQL 49156735433 falló: alias a ambiguo (job 151215954427), restauración/concurrencia omitidas. Se corrige alias y agrega pantalla detrás del flag fiscal, admin activo sincronizado, parser y controles de sesión, totales parciales explícitos y exportación. Seis pruebas unitarias. CI nuevo, pruebas visuales y rendimiento pendientes; no aplicar migración ni habilitar flag. Siguiente: revalidación SQL y control de vigencia/consumo CAI. No promover ni activar emisión.

---
## Desarrollo — consolidado empresarial ISV (13 diciembre 2026)

- Base ab72b43c823c98dbe0a8c5faa25ac3588bc65ac2; rama feat/qa-farmi-81-revalidation. Fase 18 seguridad 49156331695 aprobada; fase 19 build 49156518471 aprobado, job SQL 151215255577 completó pruebas y restauración, concurrencia en ejecución. Se prepara reporte agregado de todas las cuentas de la instalación, solo administrador activo, sin datos personales ni SIM/CxC. Conciliación estricta a centavos, deduplicación, control de devoluciones y faltantes; SQL y pruebas de dos cuentas solo CI. CI nuevo pendiente; interfaz, rendimiento y validación real pendientes. No migrar, no promover, no emitir.

---
## Desarrollo — control interno de ISV SAR (13 diciembre 2026)

- Base 6617635162e25825a0c2d9daaca9d49e356ed8eb; rama feat/qa-farmi-81-revalidation. Corrección 49156151217 aprobada; fase 18 build 49156331734 aprobado, job SQL 151214644072 completó pruebas y restauración, concurrencia en ejecución. Se agrega reporte de cuenta cargada por fecha/cliente/factura, bases 0/15/18, devoluciones y anulaciones, alertas, totales conciliados y descarga existente; cinco pruebas. No es declaración ni consolidado, no incluye notas SIM o CxC, faltantes no se tratan como tasa cero. CI nuevo y revisión visual pendientes; pendiente reporte empresarial autorizado, control CAI, conciliación y validación Testing. Sin cambios en Supabase ni main. No promover ni activar emisión.

---
## Desarrollo — registro de simulación de débito SAR (13 diciembre 2026)

- Base 37cc433381069fd51c83b2e278abdfe6a26b4c98; rama feat/qa-farmi-81-revalidation. Corrección previa build 49156151231 aprobado y job 151214057719 completó SQL y restauración; concurrencia aún en ejecución. Se agrega SQL privado para simulación de débito con serie 07, evidencia referenciada no verificada, ISV servidor, correlativo SIM e idempotencia. Pruebas de límites, permisos, inmutabilidad, cancelación y ausencia de cambios contables; CI nuevo pendiente. No migra ni habilita entorno real. Siguiente: revalidar y preparar reporte tributario diagnóstico, revisar brechas para Testing. No promover ni activar emisión.

---
## Auditoría — protección de historial y notas SAR (13 diciembre 2026)

- Base b4feb5467e1f6c10a1153892561f79ffeaf0e65c; rama feat/qa-farmi-81-revalidation. Fases 16 y 17 build aprobados (49155864846,49155986383), seguridad fallida (49155864858,49155986353). Log job 151213513979: TRUNCATE de snapshots rechazado por FK de nueva tabla de borradores, antes del trigger. Se separan comprobaciones de rechazo por FK y por trigger append-only (TRUNCATE conjunto e individual de borradores). Se mantienen restricciones y lógica de negocio intactas. Nuevo CI pendiente; restauración/concurrencia omitidas en intento fallido. No avanzar registro débito hasta revalidación. No se toca Supabase, main ni producción.

---
## Desarrollo — borrador de nota de débito SAR (13 diciembre 2026)

- Base d2f6d14b182f1b4a133d36346c40ebbd1021abe7; rama feat/qa-farmi-81-revalidation. Fase 15 build y seguridad aprobados (49155631898/49155631964); fase 16 seguridad 49155864858 aún en ejecución al consultar. Se prepara modelo puro de débito con cargo explícito, soporte y referencia de revisión tributaria, autorización propia 07, ISV en centavos y rechazo de facturas anuladas/devueltas totalmente. Seis casos de prueba añadidos. No se acredita procedencia legal, no se registra saldo ni nota oficial; falta verificación servidor y transacción de cargo. No se toca Supabase, main ni producción. CI nuevo pendiente. No promover.

---
## Desarrollo — borrador transaccional de nota de crédito SAR (13 diciembre 2026)

- Base d623ce3970930b3600f8f2794760f93f25a27d33; rama feat/qa-farmi-81-revalidation. Fase 14 build/SQL/integración selectiva aprobados (49155429977/30072/29968); fase 15 build 49155631898 aprobado y job SQL 151212384675 superó migraciones, pruebas y restauración; concurrencia en ejecución. Se añade registro privado inmutable de simulación SIM- para nota de crédito ligada a ajuste confirmado y autorización propia 06, reintento idempotente y conciliación. Prueba vía RPC de anulación y ausencia de cambios contables adicionales. Nuevo CI pendiente. Sin exposición pública, migración activa, cambios reales de base ni emisión oficial. Próximo: validar, pruebas de concurrencia específicas y flujo de débito/cargos. No promover.

---
## Desarrollo — autorizaciones separadas de notas SAR (13 diciembre 2026)

- Base 05a8986bc08d06c3019ea556ad6564b8cc5c3623; rama feat/qa-farmi-81-revalidation. Fase 13 build y SQL aprobados (49155203376/400); fase 14 build aprobado (49155429977), otras pruebas en ejecución al consultar. Se revisó texto consolidado SAR arts. 25/27 (06 crédito, 07 débito). Se amplía registro privado, manteniendo RPC de facturas limitado a 01, incorpora registro/listado privados por clase de nota y rechaza snapshot de factura con autorización de nota. Pruebas SQL sintéticas añadidas. No se asignan correlativos ni se emiten notas, no se modifica contabilidad ni se aplica migración. CI nuevo pendiente. Siguiente: registro transaccional de notas, conciliación de devoluciones y débitos, reportes. No promover ni activar emisión.

---
## Desarrollo — preparación de notas fiscales SAR (13 diciembre 2026)

- Base fe6c075f02899cebbb883534425cf9db17422158; rama feat/qa-farmi-81-revalidation. Fase 12 seguridad 49155005627 aprobada, fase 13 build 49155203376 aprobado, seguridad/navegador en ejecución al consultar. Se añade borrador puro de crédito derivado de devolución/anulación confirmada con vínculo original y conciliación de ISV e importes; se identifican claramente las notas CxC impresas como internas. Siete casos de prueba agregados. No se asigna correlativo fiscal, no se modifica guardado, saldos ni Supabase. Débito fiscal, registro transaccional de notas y autorización propia pendientes; CI nuevo pendiente. No promover ni activar emisión.

---
## Desarrollo — impresión inmediata SAR (13 diciembre 2026)

- Base a94a2786121bc7fa0f0b86b8224ca57c19954063; rama feat/qa-farmi-81-revalidation. Fase 12 build 49155005713 aprobado; job SQL 151210381538 confirmó pruebas y restauración, concurrencia en ejecución. Se comparte preparación de impresión tras venta confirmada entre POS, estándar e historial, con controles de sesión y snapshot esperado, reintento de impresión POS sin repetir cobro. Cinco pruebas unitarias agregadas. CI nuevo pendiente, no se habilita flag, no se aplica SQL a Supabase ni main. Siguiente: revalidar, notas fiscales y anulaciones, conciliación y validación física. No promover ni activar emisión.

---
## Desarrollo — lectura histórica y reimpresión SAR (13 diciembre 2026)

- Base f23bcd305e98ca65c22f3330e6c5b2ceb69ee039; rama feat/qa-farmi-81-revalidation. Fases 10 y 11 build, SQL y navegador aprobados (49153009601/745/661 y 49153209319/280/346). Se añade RPC de lectura para dueño de venta con permiso del módulo, parser y reimpresión en historial unificado detrás del flag; sin conexión se bloquea, no sustituye CAI actual. Pruebas SQL de lectura propia y ajena, identidad y parser. CI nuevo pendiente, impresión inmediata pendiente, migración formal/advisors y pruebas físicas pendientes. Sin modificación de Supabase, main o producción. No promover ni activar emisión.

---
## Desarrollo — preparación de impresión histórica SAR (13 diciembre 2026)

- Base d3f89c8b41a87fc995c8be6436dfbabedbbc6769; rama feat/qa-farmi-81-revalidation. Corrección fase 10: build 49153009601 aprobado; job SQL 151203989610, migraciones/pruebas SQL, preflight y restauración aprobados, concurrencia en ejecución. Se añade adaptador de renderizado histórico interno para ticket/carta/estándar y cinco casos de prueba; sin conectar a impresión real ni usar CAI actual en documentos previos. CI nuevo pendiente. Falta lectura remota autorizada, datos completos del emisor al emitir, validación física y migración formal. Sin cambios en Supabase ni main. No promover ni activar emisión.

---
## Auditoría — corrección SQL correlativos compartidos (13 diciembre 2026)

- Base 46fa1d954b6f08909c9d95b0326ff24f345a3f85; rama feat/qa-farmi-81-revalidation. Fase 9 build, seguridad y navegador aprobados (49143168673, 49143168652, 49143168672). Fase 10 build y navegador aprobados (49143340236, 49143340175), seguridad fallida (49143340296, job 151173124012: psql línea 176, delimitador SQL $ incorrecto). Inspección adicional detectó patrón de serie mal cerrado y segmento duplicado en candidato, causado por sustitución de texto. Se reconstruye desde candidato original y se utiliza delimitador explícito en wrapper POS. Se comprueba estáticamente definición única y patrón completo. Nuevo CI pendiente; no avanzar emisión/impresión hasta revalidación. No se toca Supabase, main ni producción.

---
## Desarrollo — correlativos compartidos SAR (13 diciembre 2026)

- Base a15b4f9cde7d38bccf80d5801dd7b55e2874b9dd; rama feat/qa-farmi-81-revalidation. Revalidación POS 49142978369 aprobada; build desglose ISV 49143168673 aprobado; seguridad del último commit en ejecución al consultar. Se prepara candidato común POS/estándar con CAI y asociación de estándar en SQL exclusivo CI; conserva documentos sin CAI y bloquea edición de documentos vinculados. Prueba sintética de dos cuentas, rango compartido y agotamiento añadida. CI pendiente, sin migración formal ni datos reales. Pendiente revalidar, comprobar crédito/FEFO/mixto, conciliación de numeración y formato SAR, impresión histórica. No promover ni activar emisión.

---
## Desarrollo — desglose ISV de factura estándar (13 diciembre 2026)

- Base 5bad7d16a27419d24869f8cc8b3b4818b4dcad1b; rama feat/qa-farmi-81-revalidation. Build de corrección POS aprobado (49142978344); seguridad 49142978369 y navegador en ejecución al consultar. Se avanza en una función independiente sin activar emisión: desglose ISV interno en factura estándar con base neta 0/15/18, ISV separado, tasas no clasificadas e inconsistencias; cuatro pruebas unitarias. No cambia cálculos comerciales ni impresión. CI nuevo pendiente; revalidación de POS sigue bloqueante para integrar emisión estándar. Sin cambios en Supabase ni main. No promover.

---
## Auditoría — corrección de prueba POS SAR (13 diciembre 2026)

- Base fa835a4abb2617648e52ebe8991a43f88c8900c8; rama feat/qa-farmi-81-revalidation. Fase 7 build y seguridad aprobados (49142542060). Fase 8 build aprobado (49142751313), seguridad fallida (49142751373, job 151171234850): psql línea 37, referencia ambigua r en has_function_privilege. Se corrige con alias calificados y se añade verificación de rollback de registro/snapshot. Restauración y concurrencia no ejecutadas en el intento fallido. Nuevo CI pendiente; no avanzar emisión estándar hasta revalidación. No se toca Supabase, main ni producción.

---
## Desarrollo — integración POS SAR aislada (13 diciembre 2026)

- Base 1b4cfb557386a39ac5e29fbb6018ce3eac2f08d8; rama feat/qa-farmi-81-revalidation. Build fase 7 (49142542107) aprobado, seguridad 49142542060 y navegador en ejecución al consultar. Se agrega integración de las rutas POS completa/delta en SQL de preparación y prueba transaccional sintética (rollback ante CAI ausente, venta/stock y snapshot); incorpora delta existente en CI. No se modifica migración existente ni se aplica en Supabase. CI pendiente, no se presume aprobación. Pendiente factura estándar, crédito/mixto/FEFO, concurrencia, impresión y migración formal. No promover ni activar emisión.

---
## Desarrollo — asociación fiscal POS (13 diciembre 2026)

- Base 42b652c25a34b13212e4ebafccef8b367c65dce3; rama feat/qa-farmi-81-revalidation. Fase 6: build 49142037629 y seguridad 49142037690 aprobados, Vercel success; navegador 49142037666 en ejecución al consultar. Se añade helper privado de asociación al registro global y pruebas sintéticas de coincidencia, reintento, aislamiento de cuenta, fecha y rollback. No se enlaza aún a las rutas de guardado comercial ni se cambia numeración estándar; CI pendiente. Sin migración activa ni cambios a Supabase, main o producción. Siguiente paso: verificar SQL y conectar en entorno aislado las rutas POS delta y completa, y diseñar numeración fiscal para factura estándar sin alterar históricos. No promover.

---
## Desarrollo — interfaz de autorizaciones SAR (13 diciembre 2026)

- Base b87ef9aee2166ee102de39c5e482762856199d01; rama feat/qa-farmi-81-revalidation. Build fase 5 (49141745841) y seguridad aislada (49141745748) aprobados, navegador en ejecución. Se agrega interfaz de registro/historial no verificado en Configuración > Empresa, parser, flag desactivado por defecto y fachada RPC únicamente en SQL de preparación; pruebas de roles y parser. CI nuevo pendiente. No se aplicó migración, no se configuró flag, no se modificó Supabase ni main. Próximo: validar CI, generar migración formal y probar en entorno aislado con advisors y permisos reales; no promover ni habilitar emisión. 

---
## Desarrollo — administración privada SAR (13 diciembre 2026)

- Base ca8f9c0a11a52cfbbc5a54c5c1e866d6f6def250; rama feat/qa-farmi-81-revalidation. Build fase 4 (49141331961) y seguridad SQL aislada (49141331925) aprobados; navegador aún en ejecución al consultar. Se amplía contrato SQL de preparación con registro/listado privados, administrador activo, actor y fecha de servidor, idempotencia, paginación y pruebas de acceso. Sin RPC público ni interfaz conectada, sin migración activa; no se modificaron proyectos Supabase, main ni producción. CI nuevo pendiente. Siguiente paso: verificar SQL, preparar migración formal y transporte administrativo autorizado, conectar interfaz y luego vincular emisión transaccional. No promover.

---
## Desarrollo — esquema privado SAR (13 diciembre 2026)

- Base 98da4b60758a154b3c987adc0cfa937f21d0f95c; rama feat/qa-farmi-81-revalidation. Build fase 3 aprobado (49141148120); seguridad y navegador en ejecución al consultar. Se agrega SQL de preparación fuera de migrations, CI PostgreSQL desechable y fingerprint de restauración. Protege versiones no verificadas y vínculo inmutable a registro interno, sin RPC ni modificación de proyectos Supabase. CLI local no disponible, migración formal y validación SQL/advisors pendientes. CI nuevo pendiente; no promover ni activar emisión. Próximo paso: verificar pruebas, crear migración formal en entorno aislado, diseñar acceso administrativo y transacción fiscal. Archivos: supabase/operations/staged_fiscal_registry.sql, supabase/tests/staged_fiscal_registry.sql, workflow database-security y restore_fingerprint.

---
## Desarrollo — versiones de autorización SAR (13 diciembre 2026)

- Base 7ae14f43e6bd5718e96afafafdddaa053b6d5043; rama feat/qa-farmi-81-revalidation. Build fase 2 (49140406298) y seguridad (49140406312) aprobados, navegador en ejecución al consultar. Se detectó discrepancia: el RPC y POS concatenan serie y número sin guion adicional. Se corrige la comprobación y pruebas, sin renumerar. Se añade modelo puro de autorizaciones no verificadas y snapshot de documento interno, cuatro casos unitarios; no se persiste ni se conecta a emisión. Pendiente CI, modelo empresarial privado y confirmación transaccional, impresión histórica y conciliación con formato oficial. Sin cambios en base de datos, main ni promoción.

---

## Desarrollo — control central SAR (13 diciembre 2026)

- Base dfe59e38ad8a4fc6ffb65953334c0d805eec24aa; rama feat/qa-farmi-81-revalidation. Build de fase anterior aprobado (Actions 49140229623); navegador y seguridad en ejecución al consultar. Verificado en código registro global y RPC de candidato POS/estándar existentes; se reutiliza RPC para consulta de solo lectura en Configuración > Empresa, con coincidencia de datos guardados, flag compartido y validación de serie/rango/fecha; muestra capacidad desde candidato y alerta de 50 o menos. Se añaden tres casos unitarios; CI pendiente. No reserva números, no modifica bases, configuración real, registros históricos ni main. El candidato sigue sujeto a confirmación transaccional; falta autorización empresarial versionada y snapshot fiscal inmutable antes de emisión oficial. Coordinar con QA #81. No promover.

---

## Desarrollo — facturación SAR (13 diciembre 2026)

- Base ed537cd6b042d347d358bb2444157cfe6f69f897; rama feat/qa-farmi-81-revalidation. Se reutilizan los controles existentes de CAI, RTN, fecha y rango de POS; facturación estándar conserva serie comercial. Se agrega diagnóstico de configuración y vencimiento, pruebas unitarias, y requisitos de transición CAEE (Acuerdo 739-2026, 7 diciembre). No se crea un correlativo fiscal, no se conecta al SAR ni se altera numeración, impuestos, inventario o datos históricos. Continúan bloqueadas la emisión oficial y promoción a producción. CI de este cambio pendiente; pruebas operativas y autorización real pendientes. Archivos: src/services/fiscalService.ts, src/services/fiscalService.test.ts, src/components/Settings.tsx, docs/FISCAL_READINESS_HN.md. Siguiente paso: modelo empresarial de autorizaciones, registro fiscal atómico y snapshot histórico, después integración de formatos y notas; coordinar QA #81.

---

## Protocolo de continuidad entre chats — 13 diciembre 2026

Este archivo es el punto de entrada técnico; consultar primero el bloque vigente y después solo las secciones necesarias. No copiar todo el historial a cada chat. Separar conversaciones por área:

| Área | Alcance |
| --- | --- |
| Desarrollo | Funcionalidades y reglas de negocio |
| Diseño | Componentes compartidos, accesibilidad y experiencia visual |
| Auditoría | Regresiones, pruebas, evidencias y pendientes |
| Rendimiento | Medición, navegación, tiempos y optimizaciones |
| Base de datos | Seguridad, sincronización, inventario compartido y respaldos |
| Despliegues | CI, previews, Testing y promoción autorizada |

**Al iniciar:** verificar rama y commit vigentes, issue pertinente, estado de CI y entorno; no asumir que el último chat es el más reciente. Leer únicamente los archivos necesarios. Evitar ramas paralelas con cambios incompatibles y consultar los cambios existentes antes de editar.

**Al terminar cada cambio:** registrar fecha, área, rama, commit de aplicación, archivos afectados, pruebas aprobadas/fallidas/omitidas con enlaces de evidencia, estado del despliegue y siguiente acción. Diferenciar pruebas automatizadas de comprobación operativa. Mantener un resumen breve al principio y conservar el historial previo; no duplicar información ni registrar credenciales o datos comerciales.

**Regla de seguridad:** no escribir en main, producción ni bases de datos reales ni promover despliegues sin autorización expresa. Ejecutar validaciones en entornos aislados. No declarar resuelto un fallo sin evidencia. Un cambio exclusivamente documental no constituye una nueva validación de la aplicación.

**Reanudación en otro chat:** «Continúa Farmi desde FARMI_CONTINUIDAD.md en la rama vigente de trabajo; confirma el último commit y las pruebas antes de actuar. Trabaja únicamente en el área indicada, actualiza el registro y mantén producción intacta».

---

## Despliegues — punto de reanudación (13 diciembre 2026)

- Rama vigente `feat/qa-farmi-81-revalidation`, referencia desplegada `e51ecf7876bda215a3ea113631e722ee2d3c8435`. [Preview READY](https://difarmas-kn13hdj5c-melissaaltva-2389.vercel.app), [Vercel](https://vercel.com/melissaaltva-2389/difarmas-erp/sYhZakevqwTFoT3ymB6AWYHxoreb). Comparación con `2359e0689ad153cd6892ac55834ea66e4d8b1365`: seis commits, únicamente FARMI_CONTINUIDAD.md; no repetir despliegues manualmente por cambios documentales.
- CI comprobado para 2359e06: [build](https://github.com/melissaaltva-stack/difarmas-erp/actions/runs/49128324903), [navegador](https://github.com/melissaaltva-stack/difarmas-erp/actions/runs/49128324893), [seguridad](https://github.com/melissaaltva-stack/difarmas-erp/actions/runs/49128324912), [integración selectiva](https://github.com/melissaaltva-stack/difarmas-erp/actions/runs/49128324927) y [rendimiento](https://github.com/melissaaltva-stack/difarmas-erp/actions/runs/49128325999) exitosos. Para e51ecf7: [build](https://github.com/melissaaltva-stack/difarmas-erp/actions/runs/49131452549) aprobado, [seguridad](https://github.com/melissaaltva-stack/difarmas-erp/actions/runs/49131452566) y [navegador](https://github.com/melissaaltva-stack/difarmas-erp/actions/runs/49131452644) en ejecución al consultar; Vercel success. READY no equivale a aprobación operativa.
- Producción comprobada en Vercel: [dpl_4J1QDxCTPdYD2F5GjJSVDaiGFt1a](https://vercel.com/melissaaltva-2389/difarmas-erp/4J1QDxCTPdYD2F5GjJSVDaiGFt1a), main `0b74b46c5634a6d47c3b815d7bf5bb0d494e2342`, READY, coincide con referencia histórica. No promover ni modificar producción.
- Próximo paso: confirmar CI del HEAD y destino/flags del preview con Base de datos, validar acceso y operación con usuarios de ensayo autorizados en Farmi-testing. Coordinar con Auditoría #81 las pruebas omitidas, ventas concurrentes e impresión física, y con Base de datos la restauración independiente. No declarar aprobadas pruebas no ejecutadas; exigir evidencia antes de recomendar promoción, que requiere autorización expresa.
- Intervención de consulta y registro únicamente: sin cambios de código de aplicación, bases de datos, main, configuración Vercel ni despliegue manual. El commit documental puede activar CI y Preview automáticos. No se validó sesión interactiva ni destino efectivo de la base del preview.

---

## Base de datos — punto de reanudación (13 diciembre 2026)

- Rama vigente `feat/qa-farmi-81-revalidation`; referencia consultada `3311e23c0b24528379d3db3fca805c64ce983c5f` (solo documentación); issue [#81](https://github.com/melissaaltva-stack/difarmas-erp/issues/81) abierto, coordinado con Auditoría. No abrir rama paralela ni duplicar pruebas de rendimiento.
- Evidencia directa: [seguridad SQL 49131125805](https://github.com/melissaaltva-stack/difarmas-erp/actions/runs/49131125805) exitosa, incluidos límites de acceso, preflight comercial, restauración en base desechable y concurrencia con sesiones PostgreSQL independientes. Para la referencia consultada, [build 49131301667](https://github.com/melissaaltva-stack/difarmas-erp/actions/runs/49131301667) aprobado; [seguridad 49131301534](https://github.com/melissaaltva-stack/difarmas-erp/actions/runs/49131301534) y [navegador 49131301461](https://github.com/melissaaltva-stack/difarmas-erp/actions/runs/49131301461) en ejecución al consultar.
- Farmi-testing activo y saludable: consultas SELECT confirman RLS habilitado en las cinco tablas públicas, políticas autenticadas de lectura/inserción/actualización en erp_state y farmi_account_workspaces, existencia de RPC de inventario compartido, registro central inicializado y respaldos vigentes. No equivale a comprobar permisos efectivos por rol, correcta configuración del preview ni restauración real. No se extrajeron contenidos de respaldos ni datos comerciales.
- Prioridad: comprobar flags de inventario compartido y destino del preview vigente, contrastar permisos efectivos y sincronización de dos sesiones autorizadas con datos sintéticos aislados; verificar conflictos, reintentos y ausencia de ventas duplicadas o pérdida de existencias. Después, comprobar integridad y restauración de un respaldo en entorno independiente, sin sobrescribir Testing ni producción. Coordinar con Auditoría las pruebas concurrentes; conservar evidencias y no repetir SQL ya aprobado sin cambios.
- Esta intervención es documental y de lectura: no se modificaron datos, esquema, código de aplicación, main, ni se promovieron despliegues. CI puede activarse automáticamente. No se dispone de una validación interactiva de dos dispositivos ni de restauración real autorizada; ambas siguen pendientes.

---

## Rendimiento — punto de reanudación (13 diciembre 2026)

- Rama vigente `feat/qa-farmi-81-revalidation`; issue [#81](https://github.com/melissaaltva-stack/difarmas-erp/issues/81) coordinado con Auditoría. La comparación contra a913354b11c8b24f94a98efc111b40722e5d3d7f mostró un commit adicional exclusivamente documental. No abrir rama paralela.
- Verificado directamente: [rendimiento 49126743238](https://github.com/melissaaltva-stack/difarmas-erp/actions/runs/49126743238), tres variantes baseline, optimized y optimized-incremental completadas con éxito, y [integración selectiva 49126743068](https://github.com/melissaaltva-stack/difarmas-erp/actions/runs/49126743068) aprobada; corresponden al commit de aplicación 8a6a0dc según registro previo. [Build y unitarias 49131125850](https://github.com/melissaaltva-stack/difarmas-erp/actions/runs/49131125850) aprobados; navegador 49131125814 y seguridad 49131125805 seguían en ejecución al consultar. No repetir estas pruebas sin un cambio o una hipótesis nueva.
- No duplicar lectura selectiva, paginación indexada, caché de catálogo/logo, compra incremental, montaje diferido y optimización de ordenamiento. Referencias históricas controladas: compra con historial grande 1953→149 ms; cargas posteriores 931→236 ms; ordenamiento de 10000 filas 553→22 ms. No son mediciones de operación real; no está demostrada una mejora uniforme de cobros.
- Siguiente paso: medir carga fría/caliente, navegación, cobro POS/facturación estándar, guardado de producto y recepción de compra con sesión autorizada de Farmi-testing y datos de ensayo aislados, registrando mediana, p95, bytes, solicitudes y tiempo hasta confirmación visible. Priorizar cuellos de botella comprobados; conservar integridad de inventario, FEFO, correlativos, permisos y confirmación remota. Coordinar con Base de datos la configuración del inventario compartido y con Auditoría las pruebas concurrentes, sin duplicarlas.
- Revisión exclusivamente documental: no se ejecutaron nuevas pruebas ni se modificó código de aplicación, bases de datos, main o despliegues. CI puede activarse automáticamente. Falta validar tiempos en una sesión real de Testing; no se ha verificado un nuevo preview en esta intervención.

---

## Auditoría — punto de reanudación (13 diciembre 2026)

- Área responsable de regresiones, corrección de fallos y revalidación; issue [#81](https://github.com/melissaaltva-stack/difarmas-erp/issues/81) abierto. Rama vigente `feat/qa-farmi-81-revalidation`; HEAD consultado `a913354b11c8b24f94a98efc111b40722e5d3d7f` (solo FARMI_CONTINUIDAD.md). No abrir rama paralela ni duplicar tareas de Diseño/Desarrollo.
- Último resultado general documentado: b9a1b2f, 110 aprobadas, 0 fallidas, 18 omitidas; [ejecución 49126882970](https://github.com/melissaaltva-stack/difarmas-erp/actions/runs/49126882970) comprobada: suite y dos casos visuales focalizados con éxito. No equivale al reporte histórico de 43 casos ni a comprobación operativa. Para ecadb163: [build](https://github.com/melissaaltva-stack/difarmas-erp/actions/runs/49131009421) y [seguridad](https://github.com/melissaaltva-stack/difarmas-erp/actions/runs/49131009430) exitosos; [navegador](https://github.com/melissaaltva-stack/difarmas-erp/actions/runs/49131009451) en ejecución. En HEAD consultado, [build](https://github.com/melissaaltva-stack/difarmas-erp/actions/runs/49131125850), [seguridad](https://github.com/melissaaltva-stack/difarmas-erp/actions/runs/49131125805) y [navegador](https://github.com/melissaaltva-stack/difarmas-erp/actions/runs/49131125814) aún en ejecución.
- Próximo paso: confirmar los resultados vigentes antes de repetir; reconciliar las 18 omisiones con las 15 pendientes operativas y las tres pruebas sustitutas de la interfaz retirada, sin reactivar dicho módulo ni declarar aprobaciones sin evidencia. Priorizar cobros, compras, inventario y facturación. Coordinar con Base de datos la configuración del inventario compartido, y comprobar ventas concurrentes desde dos dispositivos, impresión física y restauración en entorno independiente con datos de ensayo autorizados.
- Actualización exclusivamente documental: no se ejecutaron nuevas pruebas deliberadamente ni se corrigió código de aplicación, no se modificaron bases de datos ni main, ni se promovieron despliegues. CI puede activarse automáticamente por el commit documental. No cerrar #81 hasta recuperar/reconciliar evidencia histórica y validar pendientes.

---

## Diseño — punto de reanudación (13 diciembre 2026)

- Actualización Diseño (13 diciembre): HEAD base `b5b0a03df90a9ed5fc2635401466138b985461c1`, solo documentación frente a 2359e06. [Navegador 49131552705](https://github.com/melissaaltva-stack/difarmas-erp/actions/runs/49131552705): 113 aprobadas, 0 fallidas, 15 omitidas, tres pruebas focalizadas de compras aprobadas; build y seguridad también aprobados. Métricas sintéticas en 390/768/1024/1280/1440 px: sin desbordamientos de documento ni acciones registrados. Se identificaron botones de acciones comerciales de 40 px en móvil por regla común de sales-document.css. Se eleva únicamente su mínimo a 44 px (hasta 650 px); se preservan escritorio, iconos de filas, lógica e impresión. Se añade aserción a las dos variantes móviles existentes para factura estándar, pedidos y cotizaciones. Archivos: src/sales-document.css, e2e/farmi.pw.mjs. Validación nueva pendiente de CI de este cambio; no se inspeccionaron manualmente las capturas, ni se modificaron datos, main o producción. No promover. Próximo paso: confirmar aserciones y geometría de los tres documentos en ambos temas.

- Chat dedicado a componentes compartidos, accesibilidad y experiencia visual. Rama vigente `feat/qa-farmi-81-revalidation`; revisión de referencia `ecadb16351f061f59be00b40e454c2fa220820ca`. No abrir una rama paralela ni cambiar lógica comercial. Issue #81 se gestiona desde Auditoría.
- No duplicar: tablas y tipografía compartidas, calendario, desplegables, ventanas movibles/redimensionables, tarjetas superiores, menú configurable, CRM integrado y corrección de buscadores de directorio. Conservar logotipo original, diseño compacto y tokens existentes (36 px escritorio, 44 px móvil para buscadores). No reactivar interfaz retirada de órdenes de compra.
- Evidencia registrada: b9a1b2f, 110 pruebas generales de navegador aprobadas, 0 fallidas, 18 omitidas; dos casos visuales focalizados aprobados. No equivale a validación física/operativa. En la revisión de referencia: [build aprobado](https://github.com/melissaaltva-stack/difarmas-erp/actions/runs/49131009421), [Browser smoke en ejecución](https://github.com/melissaaltva-stack/difarmas-erp/actions/runs/49131009451), [seguridad en ejecución](https://github.com/melissaaltva-stack/difarmas-erp/actions/runs/49131009430); estado Vercel success.
- Próximo paso de Diseño: revisar resultado visual vigente y comparar componentes en escritorio/móvil y claro/oscuro; priorizar inconsistencias demostradas de tablas, filtros, acciones, diálogos y estados de foco. Coordinar con Auditoría para no repetir casos; comprobar vista previa de impresión sin declarar validada impresión física. Solo corregir diferencias reproducibles, sin relajar pruebas.
- Actualización exclusivamente documental: no se ejecutaron nuevas pruebas, no se modificó código de aplicación, bases de datos ni main, ni se promovieron despliegues.

---

## Desarrollo — punto de reanudación (13 diciembre 2026)

- Chat dedicado a funcionalidades y reglas de negocio. Base revisada: `15f8183521e4f241c35df4fc132a8a48f6640cc0` (protocolo documental); rama `feat/qa-farmi-81-revalidation`. Issue #81 sigue abierto y se gestiona desde Auditoría.
- No duplicar: CRM integrado en Clientes, historial unificado de documentos, correlativo confirmado de pedidos, demanda agrupada, desactivación/reactivación de productos y compras inteligentes con demanda histórica ya están registrados como implementados; no implica validación operativa completa.
- Próximo candidato de desarrollo, sujeto a comprobar código y pruebas vigentes: completar reglas de demanda operativa y conciliación de fuentes históricas, conservando separación fiscal de documentos y sin sumar colisiones ni asignar identidades ambiguas. Priorizar necesidades nuevas del usuario y no reactivar la interfaz retirada de órdenes de compra.
- Evidencia consultada al inicio: [build aprobado](https://github.com/melissaaltva-stack/difarmas-erp/actions/runs/49130570279), [seguridad aprobada](https://github.com/melissaaltva-stack/difarmas-erp/actions/runs/49130570286), [Browser smoke en ejecución](https://github.com/melissaaltva-stack/difarmas-erp/actions/runs/49130570278); estado Vercel success. No se ejecutaron pruebas nuevas en esta revisión documental ni se modificó código, base de datos o producción.

---

# Revalidación QA — pruebas omitidas (13 diciembre)
- Commit b9a1b2f: 110 pruebas generales de navegador aprobadas, 0 fallidas, 18 omitidas; los dos casos visuales focalizados también aprobaron. Actions 49126882970.
- 9 pruebas selectivas aprobadas en Actions 49126743068 y 6 casos de rendimiento (30 ejecuciones incremental, 25 baseline y 25 optimized) en Actions 49126743238 del commit de aplicación 8a6a0dc. Las diferencias del commit b9a1b2f solo son CI y documentación.
- Las otras tres omisiones corresponden a la interfaz de compras retirada. Se reemplazan por tres pruebas activas en Nueva compra y su historial: comparación de dos proveedores, alta en inventario con stock cero, vinculación y recepción parcial/final de una sola factura, y dos pruebas visuales claro/oscuro de escritorio/móvil con filtros, conservación de borrador, geometría de diálogos y cero escrituras. No reactivar módulo retirado. Pendiente ejecución focalizada y general.
- La validación directa con usuarios de Farmi-testing, impresoras físicas y respaldo/restauración real permanece pendiente. No se modifica producción.

# Revalidación QA — corrección de CI (13 diciembre)
- Ejecución 49126743078 del commit 8a6a0dc: compilación aprobada, pero el paso focalizado no ejecutó Playwright debido a una comilla incompleta en el comando grep y bloques duplicados en el YAML. No constituye evidencia de fallo de la interfaz.
- Restaurar workflow a partir de la versión anterior válida y agregar el paso focalizado mediante reemplazo literal; conservar toda la suite general y los artefactos. Sin cambios adicionales a la aplicación. Pendiente resultado de ambas pruebas y suite completa. Producción intacta.

# Revalidación QA — tercera ronda (13 diciembre)
- Ejecución be985fc: 108 pruebas de navegador aprobadas, 2 fallidas, 18 omitidas; 595 unitarias, compilación, seguridad, integración y rendimiento aprobados. Evidencia Actions 49125635810.
- Ambos fallos corresponden al buscador de clientes/CRM: 48,296875 px medidos, frente a los tokens de 36 px escritorio y 44 px móvil. Ajustar el buscador compartido de directorios (clientes y proveedores) al token existente, preservar el grid y evitar desbordamiento del input; no cambiar tolerancias ni eliminar pruebas.
- CI: ejecutar los dos casos visuales afectados primero en la rama QA; solamente si aprueban, repetir la suite completa. Las pruebas omitidas y la validación real en Farmi-testing siguen pendientes. Sin promoción a producción.

# Revalidación QA — segunda ronda (13 diciembre)
- Ejecución 84f572a: 94 aprobadas, 16 fallidas, 18 omitidas; 594 unitarias, compilación, seguridad, integración y rendimiento aprobados. Evidencia: Actions 49124734018.
- Navegación: la auditoría debe cerrar explícitamente una pestaña inactiva al alcanzar el límite configurado, sin alterar el límite ni descartar borradores reales. Selectores de prioridad, geometría, impresión y tablas deben operar en el panel o diálogo activo. Conservar todas las verificaciones y añadir diagnóstico de estilos.
- Inteligencia 360: error de aplicación confirmado por captura de Playwright (toLocaleLowerCase sobre undefined); resolver nombre de línea histórica desde nombre legado, catálogo o ID, preservando importes; prueba de regresión unitaria y defensa en búsqueda. Inventario: restaurar confirmación flotante únicamente tras asignación confirmada.
- Pendiente nueva ejecución y evidencia de pruebas reales en Farmi-testing. Sin cambios en main ni promoción.

# Revalidación QA — corrección de contrato de pruebas (13 diciembre)
- Ejecución f545950: 61 aprobadas, 49 fallidas, 18 omitidas; 594 unitarias y seguridad SQL aprobadas. La auditoría no se cierra.
- Causa común observada: React Activity conserva paneles ocultos, mientras el helper elegía el primer .content; el layout ahora contiene un panel por módulo. Actualizar selectores a panel activo y conservar las comprobaciones de geometría, accesibilidad y flujos. Adaptar CRM a listado integrado, confirmar título real de clientes, verificar notificaciones flotantes y arrancar la prueba de calendario antes de navegar. No se eliminan escenarios ni se marcan aprobados por anticipado.
- Corregir ausencia de confirmación flotante al guardar una orden/solicitud confirmada; no cambiar lógica de inventario, caja ni persistencia. Repetir CI aislado y revisar fallos restantes; sin merge ni promoción.

# Revalidación QA issue #81 — 13 diciembre
- Rama aislada `feat/qa-farmi-81-revalidation` basada en `76dc42a`. Evidencia previa: Browser smoke 48900427516, 95 aprobadas, 11 fallidas, 18 omitidas; build 49068346089, 594 unitarias aprobadas en base. No corresponde al reporte original de 43 casos, aún no localizado.
- Cambios candidatos: código de cliente en borrador web desde su creación y evitar escrituras cuando el editor no cambia datos; mantener aserción de una sola escritura. Alinear acciones documentales, nombre accesible de encabezados filtrables y secciones 360, limitar altura inicial de devolución con scroll interno. Ajustar pruebas para abrir menú móvil real y seleccionar la factura concreta por número, sin omitir aserciones. Habilitar Browser smoke en rama de diseño. No se declaran resueltos los fallos sin nueva ejecución; quedan por diagnosticar geometría de inventario, tipografía de listados y cualquier fallo residual de Inteligencia 360/editores móviles.
- Segunda revisión: se retiran tamaños y espaciados de tabla que ignoraban los tokens compartidos de FarmiTable, sin alterar columnas ni filtros de clientes; se preservan las preferencias y se fijan explícitamente los anchos de Ubicación/Vencimiento. Verificar de nuevo geometría y uniformidad sin relajar las aserciones.
- CI sintético y PostgreSQL desechable; no tocar producción, migraciones reales, correlativos ni datos comerciales. Sin promoción ni merge. Pendiente conciliación del Preview original y pruebas autenticadas en Farmi-testing.

## 12 diciembre — rendimiento de inventario y tablas
- Búsqueda local de productos independiente de vencimientos y etiquetas. Admite tildes omitidas, botón de limpieza y Esc. Filtros de columnas con selección de coincidencias y orden natural con comparador reutilizable.
- Node, 10 000 filas simuladas, orden por nombre 553 ms antes y 22 ms después, mismos resultados en cinco casos. Pendiente comprobar interfaz con sesión y suite completa.
 
## 12 diciembre — calendario común aprobado
- Selector de fechas unificado con meses y años, navegación, semana desde lunes, fecha seleccionada, hoy y limpiar. Conserva el input date original, valor ISO, validaciones min/max/step/required y eventos de React; entrada manual nativa y respaldo nativo en navegadores sin Popover. Se integra globalmente, incluidos campos dinámicos; sin cambios de datos ni producción. Pruebas unitarias y de navegador añadidas; resultado pendiente de verificar.

## 12 diciembre — botones superiores de Factura estándar, Pedidos y Cotizaciones
- Se aplica la misma cuadrícula y estilos de tarjetas de Inventario e Inteligencia 360 a los accesos superiores de los tres documentos de venta. Se conservan iconos, textos, contadores, estados deshabilitados, permisos y acciones de apertura. Se unifica el estado expandido con el resaltado activo y se retiran reglas de tamaño específicas de documentos. CI/preview y validación visual pendientes; producción intacta.

## 12 diciembre — accesos superiores de Inteligencia 360
- Se reutiliza el diseño de las tarjetas de secciones de Inventario (mismas clases y regla compartida de cuadrícula 4/2/1 columnas, iconos, descripción, estado seleccionado y tema). Se retiran los estilos propios de los botones de navegación de Inteligencia 360. Se conservan las secciones condicionales, selección, filtros y montaje diferido. CI/preview y comprobación visual pendientes; producción intacta.

## 12 diciembre — encabezados uniformes en el listado de clientes
- Se aplica una única tipografía de 11 px a encabezados con y sin filtro, con la misma altura de línea y peso; contenido 12 px y metadatos 10 px. Se acortan etiquetas visibles manteniendo nombres completos de filtros y exportaciones; se compactan celdas y acciones, sin recuperar el ancho mínimo forzado. El componente compartido permite alias opcionales de encabezado sin alterar los demás módulos. Validación visual pendiente; producción intacta.

## 12 diciembre — compactación del registro integrado de clientes
- Se elimina el ancho mínimo forzado de 1450 px del CRM y de 1060 px del listado normal. Distribución porcentual fija, encabezados y textos con ajuste de línea, acciones compactas con salto de línea; disposición adaptable en pantallas estrechas. Se conservan las columnas, filtros, exportación y datos. Validación visual pendiente; producción intacta.

## 12 diciembre — corrección definitiva de la comparación de rutas del CRM
- El preview c415997 falló de nuevo con TS2367. El diagnóstico apunta a la comparación de nav.find dentro de la última rama del render: tras descartar los módulos renderizados, TypeScript infería únicamente la ruta antigua crm_comercial, que no existe en nav. Se sustituye esa búsqueda por workspaceLabel(requested), fuera de la reducción de tipos de la rama; canonicalWorkspace devuelve Exclude<Module,'crm_comercial'>. Sin cambiar datos ni permisos. CI/preview pendientes de confirmación.

## 12 diciembre — corrección de compilación CRM integrado
- El preview 476fc1b falló con TS2367 en App.tsx (comparación con la antigua ruta crm_comercial). Se centraliza el alias de navegación en canonicalWorkspace, con tipo Module explícito y resolución previa al renderizado; se elimina la etiqueta separada y se añade prueba de alias sin duplicación de pestañas. Se mantiene la comprobación de permisos CRM original, sin alterar registros ni producción. CI/preview pendientes de confirmación.

## 12 diciembre — CRM integrado en Registros de clientes
- Se elimina la vista/pestaña separada del CRM: el registro de clientes conserva un único buscador, filtros, tabla, paginación y exportación. Se añaden filtros de segmento/vendedor, resumen de contactos/recompra, columnas comerciales opcionales, exportación de datos comerciales y acción por fila para historial y nuevo seguimiento. Reutiliza el cálculo y formulario del CRM por ID; permanece limitado a administradores autorizados no demo, sin cambiar permisos ni datos. Registros inactivos conservados sin seguimiento activo. CI/preview y validación visual pendientes. Producción y base de datos intactas.

## 12 diciembre — margen interior del editor de productos
- El cuerpo desplazable de Nuevo/Editar producto tenía 0 px de relleno izquierdo y recortaba los bordes/indicadores de enfoque. Se añade espacio interior simétrico, reserva para la barra de desplazamiento y límites de ancho de los campos, también al redimensionar. En móvil se conserva un margen compacto. Sin modificar dimensiones predeterminadas de la ventana ni lógica de productos. Validación visual pendiente; producción intacta.

## 12 diciembre — corrección de compilación de listas desplegables
- Los despliegues f8c7f3a y 5269604 fallaron en compilación. Vercel confirmó TS2322: HTMLElement.hidden admite boolean o 'until-found'; se normaliza explícitamente a boolean para DropdownOption. Se conserva el diseño aprobado. CI y nuevo preview pendientes de comprobación; producción intacta.

## 12 diciembre — listas desplegables unificadas (diseño aprobado)
- Estilo común de selectores nativos, menú emergente de escritorio en navegadores con Popover API, búsqueda sin acentos en listas de más de siete opciones, grupos existentes, selección resaltada, desplazamiento y navegación por teclado. Conserva control nativo, valores, validación, opciones deshabilitadas y eventos; móvil, multiselección nativa y navegadores sin soporte mantienen su selector nativo. Buscadores actuales de clientes/proveedores comparten tokens visuales. No se convierte una selección simple a múltiple ni se altera la lógica transaccional. Seis pruebas de modelo/posición añadidas; CI/preview y prueba visual pendientes. Producción y base de datos intactas.

## 12 diciembre — ventanas desplazables y redimensionables
- Se amplía el servicio compartido dialogDragging para arrastre por encabezado y redimensionamiento por los cuatro bordes/esquinas con mouse en escritorio, dentro de los límites de pantalla. Doble clic en encabezado o Alt+Mayús+R restaura el tamaño y posición predeterminados; no modifica valores de formularios, permisos, impresión ni persistencia. Se conservan las reglas de dispositivos móviles; no se aplica a popovers no modales. Se agregan seis pruebas geométricas; CI, despliegue y validación visual pendientes. Producción y base de datos intactas.

## 12 diciembre — personalización integral, fase 1
- Apariencia: densidad, tamaño de texto y filas alternas de tablas compartidas, tema personal, cantidad de registros en listados locales comunes e inventario de productos/vencimientos; no cambia páginas de consultas remotas ni documentos fiscales. Navegación: ordenar/priorizar módulos autorizados y elegir 3/5/7 pestañas sin cerrar borradores existentes. Dashboard: mostrar/ocultar ocho bloques y gráfica 7/14 días. Importar/exportar JSON de preferencias personales, restaurar valores originales, almacenamiento por usuario/navegador sin datos ni permisos. Acceso desde Apariencia y control personal para roles sin Configuración. Pruebas añadidas; CI/preview y revisión visual pendientes. Próxima fase: columnas por listado, reglas operativas de compras/ventas/inventario, perfiles empresariales y por rol, persistencia segura central y respaldos de configuración. Producción y base de datos intactas.

## 12 diciembre — restaurar logotipo original
- Se recupera exactamente el marcado original de Farmi y su tipografía, sin dividir las letras del nombre. El lateral compacto utiliza una marca independiente F. solo cuando está contraído. Los tres diseños de menú permanecen disponibles. Validación visual pendiente; producción intacta.

## 12 diciembre — tres diseños personales de menú
- Configuración → Apariencia → Diseño del menú: lateral actual (predeterminado), horizontal superior y lateral compacto por iconos. Se reutilizan los botones, permisos, submenús y navegación de pestañas existentes. El compacto se amplía temporalmente al abrir un grupo; el horizontal admite filas y submenús anclados; móviles usan menú desplegable. Preferencia local por usuario/navegador sin escrituras al ERP; los usuarios sin Configuración disponen de Apariencia en el menú. Cuatro pruebas unitarias añadidas; CI, despliegue y validación visual pendientes. Sin cambios en producción ni base de datos.

## 12 diciembre — alertas de alta rotación y riesgo de agotamiento
- Campana, Centro de notificaciones y avisos flotantes usan la demanda neta de ventas operativas de Compras inteligentes (60 días; alta rotación según política existente, plazo histórico o 14 días, seguridad 7 días). Agotado es crítico incluso sin mínimo; cobertura inferior al plazo/seguridad o mínimo es alta. Se indican pedidos pendientes (sin sumarlos al stock); se excluyen servicios, archivados, insumos y datos insuficientes. Una alerta por producto sustituye la genérica; se renueva al escalar o resolverse y reaparecer, no con cada venta. Acceso con permisos de compras, o inventario más ventas/facturación; pedidos pendientes solo con compras. Sin cambios de datos ni producción. Diez pruebas unitarias añadidas; CI, preview y validación de interfaz pendientes.

## 12 diciembre — cierre directo de pestañas
- Se elimina la confirmación genérica del navegador al cerrar módulos mediante X. Se mantiene la protección durante el guardado en curso y la navegación de retorno al Dashboard o a otro módulo autorizado. Cerrar puede descartar formularios sin guardar; no altera documentos registrados. Sin cambios de datos ni producción. Validación de CI y navegador pendiente.

## 12 diciembre — pestañas internas compactas y Dashboard sin pestaña
- Dashboard es inicio, no consume un espacio del máximo de cinco módulos y se abre desde el menú sin cerrar los borradores. La barra se oculta si no hay módulos abiertos; el cierre del último vuelve al Dashboard si está autorizado. Para usuarios sin ese permiso se conserva el último módulo. Estilo conectado al encabezado, indicador activo, iconos y cierres uniformes, contador y desplazamiento horizontal móvil. Ocho pruebas unitarias de navegación; CI y revisión visual pendientes. Sin cambios de datos ni producción.

## 12 diciembre — pestañas internas de módulos (preview)
- Hasta cinco módulos en una sola sesión; navegación por el menú existente, barra de pestañas con cierre individual y confirmación de posibles cambios sin guardar. Los paneles conservan estado de React durante el cambio y suspenden efectos al ocultarse mediante Activity; no hay una segunda sesión ni escrituras independientes. POS y factura estándar tienen pago separado; se evita volver a cargar una cotización ya abierta al reactivar factura. Proveedores tiene panel independiente y las cuentas por cobrar/pagar comparten una ruta cada una. Se conserva el acceso por rol y no se cambian datos, reglas de guardado ni producción. Las pestañas son de sesión, no un respaldo al recargar la página. Cinco pruebas unitarias añadidas; compilación, despliegue y verificación de borradores y regresiones de navegador pendientes de evidencia.

## 12 diciembre — historial unificado de documentos
- POS y factura estándar comparten DocumentHistory: facturas POS, estándar y pedidos pendientes/facturados; fechas, buscador, paginación, detalles y reimpresión con su formato. El listado combinado usa el snapshot operativo ya autorizado; el filtro POS conserva la consulta paginada al servidor. Ventas históricas separadas. Sin cambios de datos ni producción. Pruebas nuevas pendientes de ejecución.

## 12 diciembre — imprimir pedidos con correlativo confirmado
- Pedidos y POS guardan el pedido y su reserva de inventario mediante el contrato CAS antes de abrir la impresión. Se imprime el registro confirmado, se conserva su número al reimprimir, y se limpia el borrador solo después de confirmar. Cancelar la impresión de un pedido ya guardado no cancela la reserva. Se actualizaron pruebas de navegador; ejecución final pendiente. No se modificaron datos ni producción.

## 12 diciembre — confirmaciones exclusivamente flotantes
- Se retiran confirmaciones de éxito en línea de formatos, ajustes, inventario, compras, facturación, pedidos, finanzas, RRHH, respaldos y acciones directas revisadas. Se conserva la confirmación remota del hook ERP, los errores de validación y las acciones para reimprimir recibos. Los eventos directos se muestran en el mismo sistema flotante. Las ventanas nativas reciben el único contenedor de alertas mediante portal para evitar que queden detrás del diálogo. Se priorizan las confirmaciones nuevas sin duplicarlas. Pruebas actualizadas, validación final de CI y navegador pendiente. Sin cambios de datos ni producción.

## 12 diciembre — propuesta visual de Farmi
- Rama independiente `design/farmi-visual-preview`, basada en `feat/orders-page-multidrafts` (4d21d23). Panel con avance mensual único, gráfica de siete días consultable por teclado y toque, alertas de inventario y ventas recientes con importes identificados. Encabezado común y avisos compactos. Inventario con accesos alineados, exportación junto al título en escritorio y ajustes de columnas. Se conservan los permisos, la configuración y las operaciones.
- Validación local con datos ficticios y servicios simulados. Compilación correcta, 531 pruebas unitarias y 15 pruebas seleccionadas en Chromium aprobadas, incluidas seis configuraciones visuales. Tras el fallo inicial de ancho en Ubicación se restauraron las medidas previstas y se repitió la prueba con éxito. Pendiente de revisión con sesión autorizada en la vista previa. Sin cambios en producción.

## 11 diciembre — configuración centralizada, fase inicial
- Nueva pestaña Preferencias del sistema: interruptor y tipos de avisos no críticos, posición, duración, máximo simultáneo, días laborales del Dashboard. Metas, gastos fijos y margen disponibles también aquí reutilizando el editor existente. Preferencias por cuenta, guardado confirmado con permisos y sincronización existentes. Errores críticos siguen activos. Cuatro pruebas nuevas de normalización y límites; validación visual y despliegue pendientes. No se modifican datos fiscales, permisos, producción ni parámetros aún no parametrizados.

## 11 diciembre — alertas flotantes globales
- Diseño aprobado: avisos de éxito, advertencia, error e información, esquina superior derecha, cierre manual, adaptación móvil/oscura e impresión excluida. Reutiliza alertas con permisos existentes; agrupa la carga inicial, deduplica por versión y limita a cuatro. Cerrar no marca leída ni resuelve la alerta. Éxito solo después de guardado remoto confirmado (operaciones de snapshot, producto, cotización y autosave); error de sincronización permanece hasta cierre o recuperación. Cinco pruebas unitarias añadidas; verificación de compilación y navegación pendiente. Sin escrituras de datos ni producción.

## 11 diciembre — encabezados de inventario en una línea
- Tipografía de 10 px solo en encabezados del listado de productos, sin corte de palabras, con espacio reservado para filtros y anchos ajustados de costo/precios, stock, ubicación y vencimiento. Mantiene desplazamiento horizontal móvil, datos y acciones existentes. Validación visual pendiente; producción intacta.

## 11 diciembre — encabezado compacto de inventario
- Título y conteo a la izquierda, exportación PDF/Excel a la derecha en la misma fila cuando hay espacio, sin icono decorativo aislado. Paginación superior junto al encabezado y adaptación móvil. Se conservan acciones, exportaciones, datos y tabla. Validación visual pendiente; producción intacta.

## 11 diciembre — usuario conectado en barra superior
- La cabecera muestra nombre de la sesión autenticada (nombre completo, nombre, usuario o correo como respaldo) y rol verificado de app_metadata junto a Cerrar sesión. Estilo compacto y responsive, sin solicitudes de red ni modificación de permisos/datos. Tres pruebas unitarias añadidas; validación del despliegue y visual pendiente. Producción sin cambios.

## 11 diciembre — punto de equilibrio sin ventas
- Dashboard usa margen bruto estimado configurable (30% por defecto, no modifica meta ni gastos) cuando no existe margen real positivo; distingue el cálculo estimado del real. Mantiene 26 días de trabajo. Campo persistido en settings de cada cuenta con guardas de sincronización existentes. Cinco pruebas unitarias añadidas; compilación, despliegue y validación autenticada pendientes. Producción sin cambios.

## 11 diciembre — simplificar reporte de productos solicitados
- Se retira la columna Nota del reporte de demanda, impresión, descarga y búsqueda por nombre; se conservan las notas originales en la base de datos. Siete columnas con títulos breves, anchos proporcionados, estilos de FarmiTable, filtros de columna, paginación y edición individual de estados. Sin cambios de datos. Validación visual autenticada pendiente.

## 11 diciembre — tabla de productos solicitados
- Ajuste de tabla de demanda tras carga de 589 solicitudes: ocho columnas con anchos explícitos, nombres amplios, encabezados sin corte de palabras, scroll horizontal móvil y notas desplegables. Los textos completos permanecen en impresión, filtros y descargas. Sin escrituras de datos ni producción. Validación visual autenticada pendiente.

## 11 diciembre — integración de consultas históricas (primera fase)
- Auditoría de Farmi-testing: 6,884 facturas y 12,210 líneas; sin faltantes entre cabecera/detalle, sin diferencias superiores a L 0.02; 1,157 enlaces válidos, 144 pendientes. Cuatro números históricos también existen en el registro operativo de pruebas con fechas/importes diferentes. 364 líneas con costo cero. Clientes históricos anonimizados.
- Dashboard, Finanzas y Reportes incorporan evolución mensual en una tabla con columnas independientes para ventas/utilidad anteriores de empresa y actuales de cuenta, sin sumarlas mientras no se concilie el alcance y las colisiones. POS y Factura estándar consultan las facturas anteriores desde el mismo historial mediante selector de origen; tabla compartida, paginación doble, sin acciones fiscales sobre documentos históricos. Finanzas ventas incluye consulta anterior. Compras inteligentes incorpora selector de demanda histórica con simulación existente, sin crear pedidos. Se conserva el acceso de administrador activo exclusivamente en Farmi-testing y no se modifica el backend.
- Pruebas unitarias añadidas para comparación de fuentes, ajustes, fecha Honduras y respuesta duplicada/inválida. No se asignan identidades ni productos ambiguos ni se cambian correlativos. Queda pendiente integración en una sola consulta paginada, conciliación fiscal y CRM, exportaciones combinadas, demanda operativa y validación autenticada. CI/preview pendientes, producción intacta.

## 11 diciembre — limpieza de encabezado de reportes
- Se retiran del encabezado visible las líneas Alcance y Periodo. Se conservan el título, fecha de generación, moneda, filtros de fecha y cálculos; los metadatos de alcance/período de las descargas siguen intactos. CI/preview pendientes, producción intacta.

## 11 diciembre — unificar demanda y seguimiento de compras
- Reportes → Productos más solicitados: una sola tabla por producto/presentación, con veces solicitado, unidades, última fecha, pendientes, notas y estado. Solicitudes únicas editables directamente, grupos múltiples desplegables con estado individual y resumen mixto cuando corresponde. Sin borrar registros ni alterar el flujo de compras. Filtros de columna, paginación, métricas y exportación coherentes; exportación única con detalle textual por solicitud, e impresión de todos los grupos filtrados. Pruebas unitarias de agrupación y regresión de navegador agregadas; CI/preview pendientes, producción intacta.

## 11 diciembre — extensión de filtros de columna
- Filtros en detalle de cuentas por cobrar/pagar, movimientos y pagos, publicación de tienda y cantidades del Kardex FEFO. Los documentos contables/estados de cuenta siguen completos por diseño; sus totales no se redefinen con filtros visuales. Los historiales remotos aún requieren conexión completa y validada; no se filtran páginas parciales. CI/preview pendientes, producción intacta.

## 11 diciembre — filtros en encabezados de tablas (primera integración)
- Componente reutilizable FarmiTable/useColumnFilters: menú compacto, búsqueda de valores, selección múltiple, orden ascendente/descendente, filtros combinados y limpieza individual/global; usa datos completos antes de paginar y exportar. Integrado en Inventario, Vencimientos, contenedores, historial de costos, lotes/Kardex, traslados, clientes, proveedores, cotizaciones, pedidos pendientes y notificaciones. Se conservan acciones y editores. No se simulan filtros sobre páginas remotas: compras, movimientos e historial POS requieren integración adicional con consultas de servidor; otras tablas aún pendientes. Pruebas unitarias y de navegador agregadas, CI/preview pendientes. Producción intacta.

## 11 diciembre — alinear filas de cuentas registradas
- Ajuste visual exclusivo de Configuración → Usuarios y permisos: identidad a la izquierda, columnas comunes para Rol, Acceso activo, Editar permisos y contraseña; controles de igual altura alineados por su base, checkbox junto a su texto, separación vertical compacta. Diseño de dos columnas en pantallas estrechas, sin modificar permisos ni lógica Auth. Regresión geométrica con cuentas sintéticas de usuario/correo en 1440, 1280, 768, 390 y 320 px. CI/preview pendientes, producción intacta.

## 11 diciembre — productos desactivados en la tabla principal
- A petición del usuario se elimina el listado separado de inactivos. La tabla principal conserva las filas de productos con archiveReason='inactive', con fondo gris suave y borde lateral (incluye modo oscuro); el mismo botón alterna Desactivar/Reactivar. Búsqueda exclusiva de Inventario incluye inactivos; búsquedas comerciales mantienen exclusión original. Se conserva stock, costos, lotes e historial. Eliminar un producto inactivo ahora cambia realmente su motivo de archivo y lo retira de la tabla. Se deshabilita fraccionamiento de inactivos. Sin migraciones. Se añaden pruebas unitarias y se actualiza la regresión de navegador. CI/preview pendientes, producción intacta.

## 11 diciembre — desactivar y reactivar productos en Inventario
- Nueva acción independiente con icono Power, confirmación y guardado confirmado. Desactivación utiliza la exclusión existente archivedAt y distingue archiveReason='inactive' de eliminación histórica; sección Productos inactivos con buscador, paginación y Reactivar, separada de Productos eliminados. Conserva stock, lotes, costos y documentos; no crea movimientos ni realiza migraciones. Se amplía la columna de acciones para cuatro botones de 34px sin superposición. La reactivación limpia los dos campos de exclusión. Las reservas existentes y devoluciones históricas conservan los flujos previos. CI/preview pendientes, producción intacta. Prueba sintética de exclusión POS, reactivación y conservación de stock/historial, y geometría de cuatro botones.

## 11 diciembre — limpieza de Control de vencimientos
- Se elimina únicamente el párrafo explicativo bajo el encabezado Control de vencimientos, conservando el título, icono, filtros, indicadores, tablas y cálculos FEFO. CI/preview pendientes. Producción intacta.

## 11 diciembre — POS Devoluciones y Notificaciones
- Aviso de usuario sin captura específica de estos dos errores. Revisión estática: Devoluciones se renderizaba dentro del checkout sticky (contexto de apilamiento); se mueve al nivel de las demás ventanas POS, sin cambiar lógica de ajuste ni permisos. Se muestran ventas recientes al abrir, se limpia selección antigua al editar búsqueda, se conserva confirmación de guardado y se muestra aviso incluso después de limpiar selección. Cierre bloqueado durante guardado; Escape y botón devuelven foco. Scroll del cuerpo y tabla en móvil, campos adaptados.
- Notificaciones elimina botón invisible de pantalla completa, sustituido por cierre con pointerdown fuera del panel, sin bloquear la acción de otros controles. Panel anclado al botón y limitado al área visible, cierre y campana táctiles, sin modificar conteos/estado de lectura ni alertas. Se añade regresión sintética conjunta escritorio y 390/320 px/paisaje: abrir campana, abrir devolución con un clic, buscar y seleccionar factura, cancelar, cerrar, reabrir campana sin escrituras. CI/preview pendientes. No se reprodujo en dispositivo real ni se ejecutaron devoluciones reales. Producción intacta.

## 10 diciembre — corregir espacios vacíos en Editar producto móvil
- Captura iPhone del usuario: tipo de producto y SKU aparecen separados por un gran espacio, resto del formulario queda fuera del área visible. Causa identificada: estilos inline de flex-basis 300/600px diseñados para filas de escritorio se convierten en alturas en el diseño móvil con flex-direction:column. Se usan filas de grid intrínsecas en código/tipo/nombre y campos principales exclusivamente en pantallas móviles, se eliminan anchos fijos, se respetan los selectores de catálogo con botón +, se mantiene scroll del cuerpo y se permite scroll horizontal en tabla de precios. No se toca lógica, tamaño de escritorio ni datos.
- Se añade regresión de geometría con separación máxima 16px entre campos y botones, altura acotada de etiquetas, acceso al nombre y ubicación, sin desbordamiento ni escrituras. Tamaños 390×844, 320×568, 844×390 y 390×420. CI y preview pendientes; comprobar en iPhone real antes de declarar corregido. Producción intacta.

## 10 diciembre — ventanas adaptables a teléfonos
- Nueva hoja transversal src/mobile-dialog.css e instalación de visualViewport (sin deshabilitar zoom): dimensiones máximas ajustadas al área visible y zonas seguras, límites de altura/ancho también en paisaje, desplazamiento interior, formularios de una columna en pantallas estrechas, campos de 16 px para evitar zoom automático iOS, acciones y cierre táctiles, tablas con scroll local y conservación de la ventana superior al abrir otra. Se mantienen los estilos de escritorio y de impresión, controles y flujos existentes; no hay cambios de datos ni permisos.
- Se añade prueba sintética de edición de producto, alta rápida anidada de proveedor, historial POS y retorno de borrador, tamaños 390×844, 320×568, 844×390 y 390×420. CI y preview de esta modificación pendientes; altura reducida simula espacio disponible pero no certifica el teclado real de iOS/Android. Verificar además cobros, CxC/CxP, compras, RRHH, impresión y demás ventanas manualmente antes de declarar cobertura completa. Producción intacta; únicamente rama feat/orders-page-multidrafts.

## 10 diciembre — auditoría y corrección de regresiones de navegador (16:03 Honduras)
- Base de aplicación b62419943a58e61f078d4974c065e07e31a8a701; preview READY https://difarmas-py33rd0i6-melissaaltva-2389.vercel.app. Build 48654176476, seguridad DB 48654176625, integración selectiva 48654176442 y rendimiento 48654176557: success. Browser smoke 48654176664: 89 aprobadas y 10 fallidas; pruebas del nuevo catálogo y proveedor no figuran entre los fallos. Evidencia: https://github.com/melissaaltva-stack/difarmas-erp/actions/runs/48654176664.
- Se actualizan tres pruebas de historial POS para verificar ambos paginadores por nombre accesible y la prueba de movimientos para comprobar el resumen real «Mostrando …» en ambos controles. Se mantiene la comprobación de filas, solicitudes acotadas y exportación completa. Geometría documental admite los valores equivalentes de alineación inicial y conserva la medición de posición real; ubicación verifica ausencia de movimientos tanto si el delta omite el campo como si envía una lista vacía. Se corrige el cierre del diálogo de productos solicitados POS para cerrar antes de desmontar y devolver el foco al botón que lo abrió; se añade comprobación de foco al cancelar.
- Pendientes de diagnóstico: Inteligencia 360 no encuentra la sección de detalle; recuperación de pedido web registra una segunda escritura de workspace al incorporar customerCode, aunque conserva el mismo ID. No se relajan las aserciones de idempotencia. Repetir auditoría de navegador del nuevo commit y revisar cualquier fallo residual antes de declarar corregido. No se ha realizado validación manual ni medición real autenticada. Producción confirmada READY en main 0b74b46c5634a6d47c3b815d7bf5bb0d494e2342, dpl_4J1QDxCTPdYD2F5GjJSVDaiGFt1a; sin migraciones, promociones ni modificaciones de datos.

## 10 diciembre — paginación del catálogo de productos
- En Reportes e impresión > Catálogo de productos se agregan controles compartidos superior e inferior, 24 productos por página, sincronizados y reiniciados al cambiar búsqueda/configuración. En orden por laboratorio se conserva el orden de los grupos y se repite el encabezado si continúa en otra página. Descarga conserva todos los productos filtrados; impresión directa expande el catálogo durante beforeprint y restaura la página tras afterprint. Se amplía useListPagination con tamaño opcional, manteniendo 25 por defecto en otros listados. Catálogo de tienda y Farmi Móvil ya tenían paginación doble. Regresión de búsqueda, navegación, grupos, descarga completa e impresión añadida; CI y preview pendientes. Producción intacta.

## 10 diciembre — selector de proveedor idéntico a los catálogos
- Tras revisar el video del usuario, se reemplaza el selector especial de proveedor por el mismo select nativo, estructura, dimensiones y botón + de Categoría/Laboratorio/Presentación. La lista no ocupa espacio dentro del formulario y no desplaza Ubicación física. Se mantienen los proveedores activos ordenados y el nombre histórico asignado, así como el alta rápida. Se elimina la búsqueda personalizada por RTN/teléfono/código en este campo para respetar el diseño aprobado; el select admite la navegación/búsqueda por teclado nativa. Se conserva el cuerpo desplazable y pie fijo independiente. Regresión de geometría y selección actualizada. CI y preview pendientes; producción intacta.

## 10 diciembre — corregir ventana de producto y proveedor
- Se separa la cabecera/pestañas, el cuerpo desplazable y pie de acciones fijo fuera del scroll; se conserva tamaño del modal, evitando que Guardar/Cancelar/Eliminar tapen Ubicación física o Principios activos. Se sustituye datalist nativo de proveedores por selector de búsqueda con lista interna compacta, iconos, coincidencia por nombre/código/RTN/teléfono, selección explícita, teclado, exclusión de proveedores inactivos y conservación del proveedor histórico. Nuevo proveedor mantiene su diálogo y selección tras registro. No se guarda texto de búsqueda como proveedor ni se cambia esquema. Se agrega regresión escritorio/móvil, scroll y selector; CI y preview pendientes. Producción intacta.

## 10 diciembre — campo Código de cliente en documentos y POS
- Se agrega campo de solo lectura Código de cliente en Factura estándar, Pedidos, Cotizaciones y Ventas/POS, respetando los campos de cada diseño. Muestra código del cliente seleccionado/registrado, se limpia al cambiar búsqueda o consumidor final y conserva el código en borradores POS y Pedidos. En documentos anteriores sin identificador se consulta una coincidencia inequívoca; no se asigna código por nombre ambiguo. Se compacta fila de datos documentales para cinco campos. No se altera correlativo, registro de clientes, formato de impresión ni esquema de documentos guardados; código histórico no se captura como campo adicional en transacciones. Prueba unitaria añadida; CI y preview pendientes. Producción intacta.

## 10 diciembre — paginación superior e inferior
- Se duplican los controles de los listados ya paginados, con un único estado por listado, misma cantidad de registros, etiquetas accesibles diferenciadas, botones y contador sincronizados y estilo compacto común. Se incluyen Inventario (productos, ubicaciones, vencimientos, movimientos, costos, lotes, Kardex, traslados, conteos y prioridades), clientes, proveedores, compras, órdenes, pedidos, cotizaciones, facturas, finanzas, contabilidad, RRHH, CRM, auditoría, notificaciones, tienda, redes sociales y Farmi Móvil. Se preserva el flujo de consultas remotas y se deshabilita navegación de compras mientras carga. No se añaden páginas a tablas que no estaban paginadas. Pruebas existentes adaptadas a dos controles y regresión de sincronización superior/inferior, límites y búsqueda añadida. CI y preview pendientes. Producción intacta.

## 10 diciembre — filtros predeterminados compactos
- Se crea FarmiFilterBar y FarmiFilterField, con iconos, etiqueta y control alineados, banda de fondo suave y altura común. En Inventario se agrupan Vista, Contenedor, Sin ubicación, Asignar ubicación y Cargar desde Excel encima del buscador, con conteo filtrado debajo. Se adopta la misma estructura en Clientes, Proveedores, Lista de compras, Compras recibidas, Órdenes de compra, Historial de facturas, Auditoría y CRM. Se conservan filtros y acciones originales; otros módulos aún requieren adopción específica. Se adapta prueba de geometría anterior y se añade regresión de orden, tamaños y filtros de inventario. CI y preview pendientes; producción intacta.

## 10 diciembre — ajuste entre Ubicación y Vencimiento
- Se compacta Ubicación (132 → 112 px) y Vencimiento (112 → 104 px), alineando ambos encabezados y contenidos a la izquierda; se recuperan 28 px para Producto. Acciones conserva 132 px, botones 34 × 34 y separación. Prueba geométrica reforzada: columnas contiguas y alineación. Se corrige además referencia a helper inexistente synced() en la prueba de ubicación, sin modificar lógica comercial. Validación anterior ad9057c: preview READY, build, seguridad, integración y rendimiento aprobados; Browser smoke con cinco fallos (dos geometría documental, Inteligencia 360, foco POS y helper synced). Los cuatro primeros quedan pendientes, el último requiere repetición. Producción intacta. CI/preview de esta revisión pendientes.

## 10 diciembre — tabla predeterminada de Farmi
- Se crea FarmiTable (tabla HTML semántica con clases centrales) y farmi-list.css con tokens de cabecera, tipografía, espaciado compacto, filas alternas, hover, iconos y paginación; compatible con tema claro/oscuro. Se aplica a 70 tablas operativas en 25 componentes (inventario, clientes, proveedores, compras, pedidos, cotizaciones, facturación, POS, finanzas, contabilidad, RRHH, gestión, auditoría, tienda y otros). Los formularios de documentos, recibos, catálogo imprimible y plantillas de impresión conservan su propio diseño. Se conservan columnas, filtros, selección, orden, permisos y acciones existentes. Los nuevos listados deben usar FarmiTable y los componentes compartidos ListPagination/ListExportActions cuando correspondan. Regresión visual multi-módulo añadida; CI y preview pendientes. Producción intacta.

## 10 diciembre — compactar columnas de inventario
- Ancho mínimo de tabla de 1188 a 1020 px. Selección 32, precios 88 cada uno, stock 72, ubicación 132, vencimiento 112, acciones 132; producto conserva ancho flexible. Se reduce padding a 7×6 px, sin reducir botones 34×34 ni tipografía general. Desplazamiento horizontal local en pantallas estrechas. Se refuerza regresión de geometría para exigir tabla sin recorte en viewport 1440. CI y preview pendientes. Producción intacta.

## 10 diciembre — columna Ubicación en inventario
- Nueva columna independiente entre Stock y Vencimiento, con contenedor, nivel, compartimento y múltiples ubicaciones, o Sin asignar. Se elimina el duplicado debajo del producto. Se conserva filtro, exportación y datos. Ancho de tabla y desplazamiento horizontal ajustados, sin alterar los anchos de Vencimiento y Acciones; regresión geométrica actualizada a selectores semánticos y nueva prueba de ubicaciones. CI y preview pendientes; producción intacta.

## 10 diciembre — Ubicaciones exclusivamente para contenedores
- Se elimina de Ubicaciones el listado de productos, los indicadores de productos y las herramientas de asignación/filtro de productos. Queda el listado paginado de contenedores (registrados y utilizados), búsqueda y registro en ventana. Se conserva asignación masiva mediante botón en listado de productos del inventario y selección existente, con ventana compacta; filtros y exportación de productos permanecen en Inventario. No se eliminan ubicaciones ni se alteran existencias. CI y preview pendientes.

## 10 diciembre — rediseño de Ubicaciones físicas
- Diseño aprobado aplicado: encabezado compacto y registro de contenedores en ventana, cuatro indicadores calculados a partir de productos activos y contenedores registrados/en uso, herramientas separadas de asignación y filtros, buscador por producto/código/laboratorio/ubicación, tabla y exportación PDF/Excel del resultado filtrado. Se conserva asignación masiva confirmada y permisos. Se evita duplicar acciones e importar datos sin un flujo validado; no se añade botón de importación ilustrativo. No se modifica stock ni producción. Pruebas y preview pendientes.

## 10 diciembre — diseño uniforme en ficha de producto
- Se aplica la propuesta visual aprobada exclusivamente a Ubicación física y Principios activos: encabezado suave, icono a la izquierda, título y descripción apilados, botones verdes de igual tamaño, mismos campos, bordes y estados vacíos. Reutiliza clases existentes y tokens de tema, con adaptación móvil. No cambia tamaño del modal, asistente farmacológico ni lógica de guardado. CI y preview pendientes.

## POS — Imprimir pedido junto a Guardar pedido
- Se agrega botón contiguo en la zona de cobro, con el diálogo de formatos compartido de Pedidos (formato habitual o ticket). Imprime el carrito actual como Borrador, con descuentos, cliente, RTN y total mostrado en POS; no guarda, no consume correlativo, no vacía carrito ni reserva existencias. Se conserva Guardar pedido y Cobrar. Se añade regresión de alineación, impresión, cancelación y ausencia de escrituras. CI y preview pendientes; producción intacta.

## Ubicaciones físicas — asignación múltiple y validación
- Se añade selección por página y asignación masiva aditiva de contenedor/nivel/compartimento (hasta 500 productos seleccionados y 20 ubicaciones por producto), con validación integral y confirmación de snapshot antes de publicar cambios. Solo administrador desde la interfaz, no se modifica stock, lotes ni movimientos. Registro de contenedores mediante guardado confirmado de configuración. Se agregan pruebas unitarias y de navegador con backend simulado; pendientes CI y revisión de preview. Producción intacta.

## Ubicaciones físicas de productos — primera integración
- Campos opcionales por producto (contenedor, nivel, compartimento, múltiples asignaciones), normalización y deduplicación, sugerencias de contenedores, registro administrativo desde Inventario > Ubicaciones, filtro y exportación de productos por ubicación, consulta en ficha, POS, facturación, pedidos y cotizaciones. Se reutilizan guardado de producto y configuración existentes; no se asigna cantidad por ubicación ni se crea movimiento. No se aplica migración ni se modifica producción. Pendiente comprobar persistencia real, CI, preview y asignación masiva atómica (no incluida en esta revisión). Pruebas unitarias añadidas.

## 9 diciembre — validación de Compras recibidas
- Preview del commit 1a7999021f6b768d5118bdf6d896efdbc5a8dba1 READY: https://difarmas-c3ipcnx62-melissaaltva-2389.vercel.app. Build, integración selectiva, seguridad DB y comparación de rendimiento aprobados. Browser smoke https://github.com/melissaaltva-stack/difarmas-erp/actions/runs/48422329694 falló en cinco pruebas: dos de geometría de documentos (flow-start vs flex-start), Inteligencia 360, foco al cerrar modal POS y selector de pago en Compras recibidas. La prueba nueva pasó las comprobaciones de paginación, búsqueda y disponibilidad de exportación antes del fallo del selector. Se añaden nombres accesibles explícitos a proveedor, pago y fechas; repetir CI antes de declarar corregido. No se modifican las otras cuatro pruebas ni lógica comercial. Producción intacta.

## 9 diciembre — diseño de Compras recibidas en Finanzas
- Se sustituye el listado simple por indicadores compactos de compras filtradas (cantidad, total, efectivo y crédito), buscador por proveedor/factura/nota sin distinguir acentos, filtros de proveedor, pago y fechas de recepción de Honduras, tabla con factura y total alineado a la derecha, paginación de 25 y exportaciones del conjunto filtrado mediante los componentes compartidos. Se ordena por recepción reciente; no se crean movimientos, se modifican compras ni se cambian permisos. Se añade regresión de filtros, paginación, exportaciones disponibles, móvil y ausencia de escrituras. CI y preview pendientes; producción intacta.

## 9 diciembre 2026 — comprobación de continuidad (16:35 Honduras)
- Revisión de aplicación comprobada: bca99979eecff0b50485b0b3ca4e7a3cb8b5c38e; Vercel READY del mismo SHA: https://difarmas-6roh218fm-melissaaltva-2389.vercel.app (dpl_BsudsANjKBnVVbLQeJ5mMgHWcsf7, preview). La variable pública VITE_SUPABASE_URL específica de esta rama tiene como destino Farmi-testing (euqvcpoicbyzdhemzlwu), no producción. No se cambiaron variables ni se realizaron escrituras de prueba.
- Compilación y 501 pruebas unitarias de 48 archivos aprobadas; auditoría npm reporta 0 vulnerabilidades. Estado de las cinco ejecuciones del SHA consultado:
- Build DIFARMÁS ERP: success — https://github.com/melissaaltva-stack/difarmas-erp/actions/runs/48421608918
- Farmi performance comparison: in_progress — https://github.com/melissaaltva-stack/difarmas-erp/actions/runs/48421608945
- Browser smoke: in_progress — https://github.com/melissaaltva-stack/difarmas-erp/actions/runs/48421608943
- Selective browser integration: success — https://github.com/melissaaltva-stack/difarmas-erp/actions/runs/48421609006
- Database security: success — https://github.com/melissaaltva-stack/difarmas-erp/actions/runs/48421609455
- Main confirmado 0b74b46c5634a6d47c3b815d7bf5bb0d494e2342; Vercel producción READY dpl_4J1QDxCTPdYD2F5GjJSVDaiGFt1a, sin cambios. No se fusionó, promovió ni aplicó migración alguna.
- Próximo: consultar conclusión de Browser smoke y comparación de rendimiento del SHA anterior; revisar logs si fallan y corregir solamente problemas comprobados. Medir carga, cobro, guardado y recepción con datos aislados cuando exista sesión autenticada autorizada de Farmi-testing; inspección visual manual aún pendiente. No se declaran verificadas las pruebas que siguen en ejecución ni los flujos reales. Esta intervención es exclusivamente documental y de verificación, no modifica código comercial.

## 9 diciembre — accesos rápidos del resumen financiero
- Reembolsos a clientes y Reporte financiero histórico sustituidos por botones compactos debajo de indicadores, usando el diseño compartido de Nueva compra. Reembolsos abre diálogo nativo conservando validaciones, referencia, confirmación y guardado; se impide cerrar durante guardado. Reporte histórico mantiene la navegación original a Reportes y su restricción de acceso. Sin cambios en datos ni permisos. Prueba de apertura/cierre añadida; CI y preview pendientes.

## 9 diciembre — limpieza de Recursos Humanos
- Se retiran el título duplicado Recursos Humanos dentro del módulo y el distintivo Información interna. Se mantienen el encabezado principal, la etiqueta Gestión del personal y todas las funciones. Se añade verificación de ausencia de los elementos retirados; CI y preview pendientes. Producción intacta.

## 9 diciembre — carga de productos solicitados en orden de compra
- Se añade selección individual/múltiple de solicitudes pendientes desde Nueva compra > Productos solicitados. El botón Agregar a la orden cambia el tipo de documento a Orden de compra, conserva el carrito existente y carga nombre, presentación, cantidad y observaciones como líneas sin vínculo de catálogo y costo por cotizar. Se evita repetir el mismo registro dentro del documento; no se cambia el estado de la solicitud, inventario ni saldos. Se conserva Buscar. Se agregan pruebas unitarias y de navegador. CI y preview pendientes; producción intacta.

## 9 diciembre — corrección de compilación Gestión y análisis
- Vercel y CI detectaron TS2322 en App.tsx: el tipo de la sección financiera incluía `gestion`, valor no aceptado por Finance. Se restituye la exclusión explícita en la propiedad `section`; Gestión y análisis conserva su ruta independiente y no monta el resumen financiero. No se modifican funciones ni cálculos. Validación del nuevo preview pendiente.

## 9 diciembre — Gestión y análisis separada por herramientas
- Se elimina la duplicación del resumen financiero dentro de Gestión y análisis (permanece en su sección propia). Se organizan las seis herramientas existentes en pestañas internas, con Reportes gerenciales como inicio y montaje exclusivo del contenido activo. Se pagina Rentabilidad y CRM (25 registros), se añade búsqueda CRM y se evita recorrer todas las ventas por cada cliente. Se mantienen los cálculos, las funciones de clientes y el alcance de datos; al cambiar de pestaña se reinician filtros y simulaciones locales no guardados. Se añade prueba de navegación y diseño móvil. CI y preview pendientes; producción intacta.

## 9 diciembre — Cuentas por pagar con diseño de Cuentas por cobrar
- Finanzas > Cuentas por pagar abre el módulo completo existente, con los mismos contenedores, indicadores, buscador, exportación PDF/Excel, ficha por proveedor, facturas, pagos, estado de cuenta imprimible y modal Nuevo pago. Se conserva el guardado financiero, se bloquean pagos duplicados durante el guardado y se valida el saldo; no se modifican registros reales. Se comparte CSS con Cuentas por cobrar y se agrega prueba de navegación, filtros, modal y cancelación sin movimientos. CI y preview pendientes; producción intacta.

## 9 diciembre — Cuentas por cobrar unificadas
- El acceso Finanzas > Cuentas por cobrar utiliza el módulo completo existente, también accesible desde notificaciones. Se conservan permisos y guardado financiero; se restituyen buscador, facturas, abonos, notas, recibos, estados de cuenta e historial, con exportación PDF/Excel de todas las cuentas. Se unifica el diseño con tarjetas compartidas y controles de altura estándar, sin modificación de datos ni de cuentas por pagar. Se añade prueba de navegación y apertura de abono sin registrar movimientos. CI y preview pendientes; producción intacta.

## 9 diciembre — limpieza de Notificaciones
- Se elimina exclusivamente el párrafo explicativo al pie del centro de notificaciones. Se conservan las alertas, filtros, permisos, paginación y estado de lectura local. Se añade verificación de ausencia del texto. Pendiente comprobar CI y preview; producción intacta.

## 9 diciembre — productos no registrados para cotizar desde Nueva compra
- En Tipo de documento = Orden de compra, Agregar producto no registrado abre el formulario de cotización (nombre, concentración, presentación, laboratorio, unidad, cantidad, costo opcional y observaciones). Precarga la búsqueda y permite editar o quitar líneas sin crear productos ni existencias. Si hay líneas manuales, el documento se guarda como solicitud pendiente, combinada con el carrito normal; proveedor opcional y, si seleccionado, oferta inicial sin precios ni disponibilidad confirmados. Total queda pendiente, nunca se presenta costo desconocido como cero. Historial permite consultar, imprimir, registrar ofertas y convertir a orden; recepción exige vincular productos activos. Cambiar a compra directa exige confirmar descarte de líneas manuales; compra directa sigue igual. Se añaden pruebas unitarias y de navegador. Preview anterior c78bf4b READY, build/seguridad/integración/rendimiento aprobados, browser smoke cancelado. Nueva revisión pendiente de CI y preview. Producción intacta.

## 9 diciembre — tipo de documento integrado en Nueva compra
- Compra directa por defecto y Orden de compra en el mismo formulario, sin reintroducir la página del menú. Proveedor activo, fecha prevista, carrito y precios; número OC automático al guardar, sin factura, lotes obligatorios, deuda ni movimiento de inventario antes de recibir. Se crea una orden interna con los precios indicados usando la estructura de procurement existente, cantidades en unidades base, ISV explícito y total con impuesto; líneas repetidas requieren costo base e ISV iguales. Historial accesible desde Nueva compra y Lista de compras, reutilizando el editor de registros y la recepción existente; se imprime desde el historial, se permite recepción parcial/total y cancelación conforme a las validaciones anteriores. No se modifica la compra directa ni el backend. Se corrige el orden visual del editor histórico. Se agregan pruebas unitarias y de navegador del flujo integrado; pendiente CI y preview. Producción intacta.

## 9 diciembre — retiro de Órdenes de compra de la interfaz
- Por solicitud del usuario se retira la página y el acceso del menú Compras, incluida la acción Cotizar carrito que llevaba a ese módulo. Se mantienen Nueva compra, Lista de compras, Registros de proveedores, impresión desde Nueva compra y las funciones de recepción habituales. No se eliminan registros, servicios, tipos, historial de órdenes, ni se alteran inventario, permisos o base de datos. El componente se conserva en el repositorio para posible reactivación. Se excluyen explícitamente tres pruebas de navegador de la interfaz retirada (flujo y visual claro/oscuro), manteniendo pruebas de servicios y añadiendo comprobación del menú y Nueva compra. Pendiente CI y preview. Producción intacta.

## 9 diciembre — Órdenes de compra con la estructura real de Nueva compra
- Se reutilizan las clases y selectores existentes de Nueva compra para datos y buscador dentro de una tarjeta, detalle con botón de agregar, estado vacío y pie de conteo, y resumen vertical inferior. Accesos de historial/ofertas permanecen arriba; observaciones al final. Los campos conservan datos reales de solicitud/orden; proveedor solo se confirma mediante oferta, el resumen distingue estimación de oferta confirmada y no simula impuestos ni facturas. Se preservan validaciones, conversión, impresión y recepción, sin cambios de servicios o base de datos. Se adapta la regresión visual. Pendiente CI y preview. Producción intacta.

## 9 diciembre — accesos superiores de Órdenes de compra
- Se trasladan Historial de órdenes y Ofertas de proveedores encima del formulario principal. Se reutilizan exactamente las clases de acceso rápido de Nueva compra (`page-intro standard-invoice-shortcuts`, `orders-pending-shortcut`, icono y texto compartidos), alineación izquierda y ajuste móvil. Se elimina la fila inferior; no se modifican diálogos, borradores ni lógica comercial. Se actualiza la regresión de posición y estilos. Pendiente comprobar CI y preview; producción intacta.

## 9 diciembre — simplificación de Órdenes de compra
- Formulario principal sin panel de ofertas permanente. Accesos inferiores Historial de órdenes y Ofertas de proveedores con los botones de Nueva compra. Ambos abren diálogos; consultar o cerrar no descarta el borrador, seleccionar otro registro o iniciar nueva solicitud conserva confirmación de descarte. Se reutilizan filtros, paginación, comparación y recepción existentes. Al convertir oferta correctamente se cierra el diálogo. Se amplían pruebas de conservación del borrador y flujo de compras. Pendiente CI y preview; producción intacta.

## 9 diciembre — diseño integrado de Órdenes de compra
- Se sustituye la presentación propia de estados por los indicadores compactos compartidos (tarjetas de 64px mínimo, iconos semánticos, cifras y etiquetas estándar), conservando el filtro interactivo. Se usa el patrón de filtros, tarjetas y títulos de Farmi; acciones del editor y ofertas a la izquierda, separación y alturas de controles con variables comunes, tablas contenidas y ofertas con la misma superficie de tarjetas. Se conserva el editor en la página principal, historial, cotización, ofertas, impresión, WhatsApp y recepción. Pruebas visuales ampliadas para indicadores, filtro y alineación en temas claro/oscuro; pendiente ejecución y revisión del preview. Producción intacta.

## 9 diciembre — iconos uniformes de notificaciones
- Se corrige la compresión de los SVG en el desplegable causada por filas flexibles con descripciones de distintas longitudes. Cada alerta tiene una columna de 18px, SVG fijo de 14px y texto que puede envolver sin reducir el icono; el punto de lectura ocupa una columna estable. En el centro de notificaciones se preservan botones de 34px e iconos de acción de 16px. Se conservan colores, prioridades, acciones, conteos y estado de lectura. Se añade regresión de geometría con descripciones largas, escritorio/móvil y alertas leídas. Pendiente comprobar CI y preview. Producción intacta.

## 9 diciembre — un solo desplazamiento vertical en Inventario
- Se elimina la altura fija y el scroll vertical interno de la tabla de productos. La página es el único desplazamiento vertical del contenido; se conserva el horizontal cuando la tabla supera el ancho disponible y la paginación de 25 productos. Al cambiar página se lleva el documento al inicio de la tabla; la altura se adapta a las filas, incluso en la última página. Se reemplaza la regresión del viewport fijo por comprobaciones de ausencia de desbordamiento vertical interno, navegación y scroll horizontal móvil. Sin cambios de inventario, datos ni permisos. Pendiente CI y preview; producción intacta.

## 9 diciembre — alineación de cliente y forma de pago
- Se unifica la fila de cliente en Facturación estándar, Pedidos y Cotizaciones. Buscador, icono de registro y selector de pago de 34px, sin márgenes verticales heredados, alineación de etiquetas y controles. En móvil se conserva cliente e icono juntos y pago debajo a ancho completo. El buscador de otros módulos no recibe los estilos específicos ni la etiqueta opcional. Se añade verificación de geometría en escritorio y móvil oscuro. Sin cambios de lógica, datos ni impresión; pendiente CI y preview. Producción intacta.

## 9 diciembre — limpieza de texto en Dashboard
- Se elimina exclusivamente el texto «Inventario compartido · No son totales consolidados de la empresa.» del encabezado. Se conserva «Resumen de esta cuenta», sus métricas y alcance real; sin cambios de datos, permisos ni cálculos. Regresión de ausencia del texto añadida. Pendiente comprobar CI y preview. Producción intacta.

## 9 diciembre — alineación izquierda en documentos de venta
- Facturación estándar, Pedidos y Cotizaciones: accesos superiores y botones de acción del documento alineados a la izquierda mediante sales-document.css compartido. Se conserva el orden, tamaños, ajuste móvil, totales a la derecha, impresión y lógica comercial. Se añade verificación de posición del primer botón en ambos grupos para escritorio y móvil oscuro. Pendiente comprobar CI y preview. Producción intacta.

## 9 diciembre — reanudación de banda al cerrar configuración
- Causa identificada: la regla CSS :focus-within sobre toda la banda mantenía la animación pausada porque el diálogo nativo devuelve el foco al botón de configuración al cerrarse. Además, el hover del contenedor completo incluía los controles. Se limita la pausa por foco a los productos con foco visible y el hover a la zona móvil de productos. La pausa mientras la configuración está abierta, navegación por teclado, avance manual y preferencia de movimiento reducido se conservan. No se fuerza la pérdida de foco ni se cambian datos.
- Se amplía la regresión existente: guardar, cancelar, cerrar con X y Escape, con foco devuelto al botón y comprobación del avance real de la animación sin clic externo; también hover habilitado/deshabilitado. Pendiente comprobar CI de esta revisión.
- Preview anterior 28747f5 confirmado READY; build, seguridad DB e integración selectiva aprobados. Browser smoke y rendimiento estaban en ejecución al consultar. No se altera producción.

## 9 diciembre — configuración de banda de vencimientos
- Se sustituye el botón Pausar por un icono de configuración común a los cuatro documentos. Preferencias locales por usuario/navegador: mostrar productos, rango 30/60/90/120 días (límite vigente de vencimientos verificables), velocidad 35/65/100 px/s, orden por fecha/existencia/nombre y pausa al pasar el cursor. Se conserva pausa por foco y movimiento reducido, avance manual, búsqueda y recordatorio completo. Cuando está desactivada o vacía queda el acceso de configuración para reactivarla. Guardar/Cancelar/Restablecer; sin cambios de ERP, inventario ni Supabase.
- Pruebas de navegador actualizadas para guardar, filtrar, navegación, recarga y reactivación, con cero escrituras comerciales. Pendiente comprobar CI y preview.
- CI anterior de 90f1c423: build, seguridad DB, integración y rendimiento aprobados; Browser smoke 48332410235: 81 aprobadas, 15 omitidas, 1 fallo pendiente de Inteligencia 360 (panel Rentabilidad no encontrado). No considerarlo resuelto ni mezclarlo con esta intervención. Producción intacta.

## 9 diciembre — revalidación de Dashboard, CRM e Inteligencia 360
- HEAD consultado: 15775c57e0dc5174c68f78c9365faaa4214b1078. Vercel Preview READY del mismo SHA: https://difarmas-jemwmn4ld-melissaaltva-2389.vercel.app (dpl_oaUgURz2weTRsACV9ThGL5Rrfk77). Main y despliegue de producción confirmados sin cambios: 0b74b46c5634a6d47c3b815d7bf5bb0d494e2342, dpl_4J1QDxCTPdYD2F5GjJSVDaiGFt1a, READY. No se modificó Supabase ni se promovió un despliegue.
- En ese SHA se verificaron build y 496 pruebas unitarias (48 archivos) [48331528038](https://github.com/melissaaltva-stack/difarmas-erp/actions/runs/48331528038), integración selectiva [48331528090](https://github.com/melissaaltva-stack/difarmas-erp/actions/runs/48331528090), seguridad DB [48331527921](https://github.com/melissaaltva-stack/difarmas-erp/actions/runs/48331527921) y rendimiento [48331527836](https://github.com/melissaaltva-stack/difarmas-erp/actions/runs/48331527836), todos exitosos. Browser smoke [48331527846](https://github.com/melissaaltva-stack/difarmas-erp/actions/runs/48331527846) aún en progreso al consultar.
- La ejecución previa [48330822170](https://github.com/melissaaltva-stack/difarmas-erp/actions/runs/48330822170) tuvo 79 aprobadas, 15 omitidas, 3 fallidas: región Rentabilidad, mínimo de tarjeta Dashboard 76px vs 64px, selector Segmento. Se corrige el mínimo CSS usando el token compartido (altura natural si el contenido requiere más), se asocia el título visible al panel de Inteligencia 360, se etiqueta explícitamente el combobox CRM y se refuerzan las pruebas de encabezado, panel visible, asociación de título y filtro accesible. No se cambian permisos, cálculos, filtrado ni escrituras. Repetir CI del nuevo commit; no marcar resueltas hasta observar resultados.
- Medianas de cinco muestras por variante con backend simulado (base / lectura optimizada / incremental): cobro POS 130/96/124 ms; compra historial vacío 113/103/116 ms; compra historial grande 1999/1924/153 ms. JSON de compra grande 1,895,263/1,895,263/1,389 bytes. La reducción del tiempo de compra grande base a incremental es 92.3%; no es medición real ni prueba de mejora uniforme en cobros.
- Pendiente: verificar CI y preview del nuevo commit, confirmar destino Farmi-testing antes de ensayos, medir sesión autenticada con datos aislados y revisar visualmente. No se dispone aquí de una sesión interactiva de prueba autorizada, por lo que las mediciones reales y la inspección manual siguen abiertas. Mantener producción intacta.

## Dashboard — retirar acceso a historial importado
- Eliminado únicamente el contenedor Historial importado y su botón de acceso desde Dashboard. No se eliminan registros, importaciones ni los reportes históricos; se conserva el acceso a través de Reportes e impresión y el acceso financiero existente. Se amplía la regresión del Dashboard para comprobar que la tarjeta ya no se muestra. Pendiente CI y preview. Producción intacta.

## Dashboard — organización de contenedores
- Se retira el encabezado visible Metas y punto de equilibrio y su texto redundante. Se conserva la región accesible, las cuatro tarjetas, sus fórmulas y las hipótesis de cálculo (26 días y margen del mes) en sus descripciones. Se elimina el contenedor exterior de esa fila para alinear sus cuatro columnas con los indicadores principales. Espacio uniforme entre secciones, títulos/descripciones de ventas y alertas alineados a la izquierda; importes a la derecha. Se añadió regresión de geometría y móvil. Pendiente comprobar CI y preview; producción intacta.

## CRM comercial — retirar filtros duplicados
- Se eliminaron las cinco tarjetas/botones de segmentación sobre el buscador. El desplegable Segmento conserva las seis opciones existentes y la lógica de filtrado; siguen disponibles búsqueda, vendedor, Limpiar, exportaciones, paginación y seguimiento. Se ajustó la prueba visual de tarjetas y se añadió regresión de filtro/restablecimiento. Pendiente comprobar CI y preview. Producción intacta.

## Clientes — unificación de registros y CRM comercial
- Se mantiene una sola entrada de registros en el menú Clientes y se añade navegación interna Registros de clientes / CRM comercial, con título superior Clientes. Se conservan las pantallas especializadas, datos compartidos, filtros, exportaciones y permisos existentes (CRM solo administrador activo, sin demo). Se añade acceso directo a Seguimiento comercial desde la ficha de cliente activo, por ID, sin duplicar registros. Cuentas por cobrar queda en su ubicación actual. Se actualiza la navegación de auditoría visual y añade regresión de acceso por ficha. Pendiente comprobar CI y preview; producción intacta.

## Iconos semánticos en tarjetas de indicadores
- Se sustituyó el icono estadístico repetido en metas del Dashboard por Target, CalendarDays, Scale y Calculator. Se añadió SummaryIndicatorIcon con selección por etiqueta, aplicado en indicadores de Finanzas, Contabilidad, CRM, Notificaciones, Gestión y análisis, Comisiones, consolidado e históricos. Inventario usa iconos específicos de existencia, vencimiento y margen. Se conserva el estilo compacto, iconos propios ya existentes y datos. Se mantiene una opción genérica solo cuando no hay clasificación específica. Regresión de cuatro formas distintas en metas; pendiente CI y preview. Producción intacta.

## Diseño compartido — tarjetas de indicadores compactas
- Referencia visual: tarjetas de Clientes (64 px mínimo, icono 18 px a la izquierda, cifra 14 px destacada y detalle 11 px). Se añade contrato CSS común para grupos de métricas, alertas, RRHH, contabilidad, cierre de caja y CRM, sin transformar formularios, documentos de impresión ni gráficas. Iconos existentes conservados; métricas sin icono tienen uno estadístico decorativo. Se preservan estados de riesgo y selección, colores del tema y contenido; en móvil se permite una columna para evitar recortes. Regresión de navegador con diez módulos, pendiente comprobar CI y preview. Producción intacta.

## Farmi Móvil — cliente y RTN
- Se reemplazaron los dos controles de búsqueda/selección por CustomerSearchInput (mismo buscador de Facturación y Pedidos) con sugerencias por nombre, código o RTN, sin alta de clientes desde móvil. El campo RTN es de solo lectura y refleja el registro seleccionado. Si se edita el nombre se limpia la selección y el RTN para impedir transferir un pedido a un cliente incorrecto. Se conserva la lista de precios asignada, el borrador y las guardas. Se actualizan regresiones de geometría, búsqueda por RTN, invalidación y transferencia. Pendiente comprobar CI y preview; producción intacta.

## Farmi Móvil — detalle de pedido y motivo de bloqueo
- Captura: no hay cliente seleccionado y el botón está deshabilitado. Se mantuvieron los requisitos de cliente activo, productos válidos y workspace sincronizado; ahora se muestra el motivo exacto junto al botón y se permite reintentar una carga fallida. Se conserva la selección del cliente entre resultados del buscador. Detalle con nombres/presentaciones alineados a la izquierda, importes y acciones organizados en columnas y totales compactos; adaptación móvil. Regresión de navegador con cliente simulado, bloqueo sin cliente, habilitación y transferencia de borrador, sin escritura comercial. Pendiente comprobar CI y preview; producción intacta.

## Farmi Móvil — cabecera y filtros compactos
- Se ordenaron el encabezado y el botón Pedidos en una línea, el buscador de cliente, selección y precios en tres columnas para escritorio y apilados para móvil, y los filtros de catálogo con icono integrado, etiquetas a la izquierda y altura compartida. Se conservan los estados, filtrado, precios, paginación y transferencia de pedidos. Se añadió regresión de geometría escritorio/móvil y navegación de pestañas sin escrituras. Pendiente comprobar CI y preview; producción intacta.

## Usuarios — diagnóstico de alta de vendedores
- Farmi-testing: consultas de solo lectura confirman RPC de bloqueo disponibles a service_role, cero bloqueos vigentes y una cuenta Ventas con identificador sintético existente. Logs recientes muestran GET administrativos, no POST de creación. No hay evidencia suficiente del error específico del usuario. No se creó ni modificó ninguna cuenta real.
- Se mejoró el alta: validación junto al botón, detección local de usuario ya registrado, respuesta de Auth como confirmación independiente del refresco de lista y copia local; se muestran errores de duplicado, contraseña débil, identificador rechazado y límites por código seguro, sin exponer claves ni errores internos. Se conserva el mínimo de 12 caracteres, bloqueo administrativo, permisos y dominio de login existente. Pruebas unitarias y de navegador con backend simulado; pendientes CI/preview y reproducción real.

## Dashboard — edición de metas sin actualización por tecla
- Meta mensual y gastos fijos se mantienen en campos de borrador locales, sin modificar indicadores, estado ERP ni persistencia mientras se escribe. Guardar cambios aplica ambos importes en un único evento React, con la guarda de sincronización/roles existente; Cancelar restablece los valores actuales. Se rechazan importes vacíos, negativos o no finitos. Se añadió prueba de escritura lenta, cancelación, único commit de ambos valores y persistencia tras recarga. Pendiente comprobar CI y preview; producción intacta.

## Ajuste solicitado — Gestión empresarial sin submenú
- Restaurado exactamente CompanySummary.tsx del commit 61f8860, con las siete tarjetas en la cuadrícula original, sin botones de navegación internos. Se conserva la ubicación en Inteligencia 360 y los permisos introducidos en a5e2ebb/30eff40. Se quita únicamente el CSS de los paneles ocultos, manteniendo el estilo original. Se actualiza la regresión de navegador para comprobar las siete tarjetas visibles y ausencia del submenú. Pendiente validar CI y preview; producción intacta.

# Farmi — registro de continuidad
Actualizado: 2026-12-08 (America/Tegucigalpa).
Este archivo es el punto de partida para continuar Farmi desde cualquier chat. Consultar el HEAD de la rama y la evidencia actual antes de modificar código: el registro puede quedar desactualizado. Actualizar este mismo archivo al finalizar cada bloque de trabajo.

## Gestión empresarial en Inteligencia 360
- CI 48178150500 detectó TS2367 por repetir la comprobación Administrador dentro de una rama JSX ya acotada a otros roles. Se calculó el permiso de caja una sola vez antes de la bifurcación, manteniendo exactamente la condición anterior. Pendiente revalidar compilación y navegador.
- Traslado de CompanySummary (consolidado, conciliación de cajas, operaciones, cobros por transferencia, pagos, reembolsos, cobros en efectivo) desde Dashboard a Inteligencia 360; el Dashboard conserva sus métricas y configuración de metas. No se toca Gestión y análisis de Finanzas, que es otra funcionalidad.
- Los administradores ven el nuevo botón Gestión empresarial; los supervisores/finanzas que ya tenían permiso empresarial acceden a Inteligencia 360 únicamente para gestión empresarial, sin ampliar su acceso a los demás análisis. Se conserva la autorización de cobros en efectivo y los RPC. Los paneles permanecen montados tras abrir la sección para conservar formularios y operaciones pendientes al cambiar botones.
- Se añadió regresión de navegación/visibilidad de las siete operaciones, se actualizó la auditoría de Dashboard y se añadió role=region explícito a los análisis para resolver el fallo de localización de Rentabilidad del navegador 48173772921. Pendiente comprobar todas las pruebas, sin declarar corrección verificada aún. Producción sin cambios.

## Inteligencia 360 — navegación compacta
- Se separó el contenido en botones Resumen, Rentabilidad, Rotación, Vencimientos, Márgenes, Clientes inactivos, Comisiones y Rotación histórica (solo entorno de pruebas autorizado). Solo la sección activa es visible. Resumen conserva indicadores, gráfica y recomendaciones que navegan a su análisis. Comisiones conserva parámetros al cambiar de sección; la simulación histórica no consulta datos hasta abrirla. Se mantienen cálculos, alcance, permisos y exportaciones existentes. CSS compacto adaptable al estilo Farmi.
- Se actualizó la prueba de comisiones para navegar por su botón y se añadió una prueba de navegación, exclusividad de vistas, conservación de parámetros y geometría móvil. Pendiente comprobar CI y preview. Sin modificaciones comerciales ni de producción.

## Primera carga de Pedidos y Redes sociales
- Se detectó que ambos módulos iniciaban una consulta independiente de farmi_account_workspaces únicamente al entrar; la importación anticipada del módulo no calentaba los datos. Se inicia la lectura autorizada de ambos espacios y la importación de sus módulos al expandir Facturación, después de la sincronización principal. La intención se conserva por sesión para reutilizar peticiones; no se añade tráfico al inicio de sesión.
- Se preservan permisos, validación de revisión, recuperación de errores y cola de escritura. La precarga no crea registros faltantes ni escribe borradores: la inicialización permanece condicionada al editor activo. No se modifica la base de datos.
- Se agregaron pruebas con 900ms de latencia simulada: lectura única de cada espacio, cero escrituras al expandir el menú incluso cuando faltan registros y primera navegación sin nueva petición. Se actualizó el caso de continuidad de borradores. Pendiente comprobar resultados de CI, preview y latencia real.
- Inventario e8db091: cinco workflows aprobados (Browser smoke 48163963057, build 48163963066, integración 48163962988, DB 48163963091, rendimiento 48163962974). Preview solicitado https://difarmas-7b8y8pin1-melissaaltva-2389.vercel.app. No promover producción.

## Inventario — paginación estable
- Se mantiene una altura adaptable constante del área de tabla cuando hay más de una página, incluido el último grupo de menos de 25 registros. Scroll interno, encabezado en flujo normal (sin fijarlo, a petición del usuario), espacio de scrollbar estable, sin cambios de posición del documento ni scroll horizontal; al paginar se reinicia únicamente el scroll vertical interno. Se ajusta también la página solicitada cuando disminuye el total de resultados. Los listados de una sola página conservan su altura natural.
- Prueba E2E añadida con 51 productos, descripciones de diferente longitud, páginas de 25/25/1, escritorio y móvil; compara posición de tabla, paginador, scroll de documento e interno y ausencia de escrituras. Pendiente comprobar CI. No se toca inventario ni reglas comerciales ni producción.
- Historial POS 81cd2f7: los cinco workflows aprobaron (Browser smoke 48157520074, build 48157519961, integración 48157519914, DB 48157519989, rendimiento 48157519890). Preview solicitado dpl_3xB4oUj6JCg8Q3HmrUwd6xWR4KX9 https://difarmas-lxkcz37tz-melissaaltva-2389.vercel.app. Falta confirmar READY.

## Historial POS — carga y estabilidad visual
- Grabación 08.12.2026_14.44.15_REC.mp4: al reabrir el historial aparece pequeño con Consultando y luego se expande bruscamente al cargar facturas. Se detectó una espera fija de 150 ms aplicada a toda consulta, incluso primera carga y paginación.
- Implementada consulta inmediata salvo escritura de búsqueda, precarga del módulo al pasar el cursor/enfocar, deduplicación de peticiones y caché en memoria por instancia POS/cuenta/revisión/filtros (6 páginas, 60 s); las filas reutilizadas no permiten acciones hasta confirmar la respuesta nueva del servidor. Se conserva paginación de 25 y validación de revisión. Altura estable de la ventana de listado, scroll interno y acciones con iconos. No se toca base de datos ni facturación estándar.
- Añadida prueba con latencia artificial de 1200 ms: altura estable, reapertura con filas visibles no interactivas hasta confirmación, paginación y ausencia de escrituras. Pendiente comprobar CI del nuevo commit y medir con sesión real autorizada.
- Arrastre 65222879ad0d20481ff85ad231bd59a9e06a7d0b: build 48154991759, navegador 48154991776, seguridad 48154991797, integración 48154991786 y rendimiento 48154992057 aprobados.

## Ventanas desplazables — 8 diciembre
- Nuevo comportamiento compartido de arrastre con clic izquierdo sobre encabezados de ventanas emergentes. Implementación delegada en src/services/dialogDragging.ts, instalada desde main.tsx; CSS de pantalla en business-design.css. Mantiene tamaños, foco, botones y acciones; limita desplazamiento al área visible y restablece posición al cerrar diálogos nativos o recrear ventanas, y al redimensionar. No cambia scroll táctil ni usa arrastre en controles.
- Prueba E2E nueva: historial estándar y compras inteligentes (diálogo nativo), movimiento, límites, dimensiones, edición de campo, cierre, reapertura y Escape sin escrituras. Pendiente comprobar nueva compilación y navegador; la cobertura de otros encabezados debe revisarse visualmente, no declarar validación universal todavía. Producción sin cambios.

## Continuidad visual del 8 de diciembre
- Work implementó el marco común de páginas, márgenes y estilos de tarjetas, campos, tablas y botones en 0766b80c364316af308699b8caa3a8b5fc5eb715. Build 48146634130, seguridad DB 48146634401, integración selectiva 48146634294 y rendimiento 48146634286 aprobados. Browser smoke 48146634229 aprobado. No confundir el preview anterior con el nuevo código.
- Se detectó una incompatibilidad de CSS entre el campo de búsqueda compuesto de Compras/CRM (altura fija 34px) y el mínimo adaptable de su input (36/44px). Se ajustó exclusivamente la capa visual compartida para igualar las alturas, impedir que el input sobresalga y conservar una cuadrícula móvil legible en CRM. Se añadieron comprobaciones de geometría, ausencia del encabezado duplicado y limpieza del filtro en la auditoría E2E existente. Commit 2a8556d2bae29d68ae0f296e1b8f06081e6a61d8: [Browser smoke](https://github.com/melissaaltva-stack/difarmas-erp/actions/runs/48147489042) aprobado (66 pruebas, 15 omitidas por modos específicos); build 48147489232, integración selectiva 48147488805, seguridad 48147488913 y rendimiento 48147488940 aprobados. Pruebas sintéticas de escritorio y móvil, no una inspección manual del preview.
- Último preview READY consultado antes de este cambio: https://difarmas-5t8v32lyy-melissaaltva-2389.vercel.app (785ff415, anterior a 0766b80). Main comprobado sin cambios: 0b74b46c5634a6d47c3b815d7bf5bb0d494e2342. No modificar producción, ni reglas comerciales, ni tamaños de impresión.
- Preview del commit 2a8556d2 solicitado y aceptado: https://difarmas-cpqkuf9v9-melissaaltva-2389.vercel.app (dpl_EpfBpgGng7sruYgFNuoivjHYM5Ke, INITIALIZING al solicitar). Confirmar READY y destino Farmi-testing antes de validación real. Siguiente: revisar visualmente el preview y medir compras/cobros con sesión de prueba autorizada y datos aislados. No promover producción.

## Continuación del 8 de diciembre — compras, cobros y validación

- Rama `feat/orders-page-multidrafts`. La revisión `52daa71cd5ea80a9af5e1d153e2ee34c7f616b4e` amplía las pruebas y las mediciones. La revisión `7f282f24734c329aa2e3fa72aaef8c36df370748` corrige una colisión entre los identificadores sintéticos de ventas y compras detectada en la primera ejecución de CI. El código de la aplicación corresponde a `07e19b08ef4f1e96a4d0aab1cc55bc7f5c30a892`, que incluye el ajuste de filtros de CRM y los botones de acción con icono.
- Se corrigió la prueba que fallaba desde `7870eb0`. En Facturación estándar, la prueba abre **Asistente IA** y comprueba el contenido del diálogo. En Ventas / POS comprueba que los dos asistentes estén ausentes al entrar y al volver desde Facturación. El fallo anterior se puede consultar en [Browser smoke de 07e19b0](https://github.com/melissaaltva-stack/difarmas-erp/actions/runs/48138032563).
- El contrato de compra FEFO ejecuta el mismo RPC incremental experimental en PostgreSQL desechable. Comprueba el rechazo de una recepción sin movimiento de Kardex y la ausencia de cambios tras ese rechazo. Dos conexiones con el mismo número de factura y la misma revisión compiten por el inventario. La segunda espera el bloqueo y recibe `40001`. Se comprueban una factura, una cuenta por pagar, un registro de costo, un movimiento de compra y la conciliación de existencias con los lotes. El lote recibido vence en 30 días y se usa el contrato vigente de Nueva compra.
- El preview [Farmi](https://difarmas-j23wzzmi9-melissaaltva-2389.vercel.app) está `READY`. Tanto la portada como su archivo JavaScript principal respondieron HTTP 200. Se comprobó que el código desplegado apunta a Farmi-testing. En Farmi-testing se confirmó por consulta de solo lectura que están instalados el RPC incremental, el de caché de catálogo y la regla de vencimiento vigente para Nueva compra. Falta medir el flujo completo con una sesión de prueba autorizada y datos aislados. Las mediciones siguientes se realizaron con datos sintéticos.
- Producción conserva el despliegue `dpl_4J1QDxCTPdYD2F5GjJSVDaiGFt1a` de `main` en `0b74b46c5634a6d47c3b815d7bf5bb0d494e2342`.
- Aprobadas en GitHub Actions la compilación con [495 pruebas unitarias](https://github.com/melissaaltva-stack/difarmas-erp/actions/runs/48144449180), la [integración selectiva con 9 pruebas](https://github.com/melissaaltva-stack/difarmas-erp/actions/runs/48144019593) y la [seguridad DB con las cuatro pruebas de concurrencia y restauración](https://github.com/melissaaltva-stack/difarmas-erp/actions/runs/48144449151).
- La [prueba de navegador repetida](https://github.com/melissaaltva-stack/difarmas-erp/actions/runs/48144019820) aprobó 66 casos. Los 15 casos omitidos corresponden a modos que tienen sus propias ejecuciones. El asistente de Facturación y su ausencia en POS quedaron comprobados en la nueva corrida.

### Medición de cobro y recepción

Cinco ejecuciones independientes por variante con 1,754 productos y el mismo servidor simulado a 35 ms de latencia de escritura y 10 Mbps. El tiempo de operación empieza en el clic real y termina cuando Playwright observa la confirmación. La espera de Playwright hasta el clic, el tiempo del clic a la solicitud, la escritura simulada y la espera posterior a preparar la respuesta se registran por separado. Para aislar la escritura con historial grande, la prueba entrega los historiales completos al iniciar. El historial grande contiene 2,500 compras, 2,500 registros de costo y 5,000 movimientos de inventario.

Mediana en milisegundos, con mínimo y máximo entre paréntesis. [Resultados de las tres variantes en GitHub Actions](https://github.com/melissaaltva-stack/difarmas-erp/actions/runs/48144019603).

| Operación | Base | Lectura optimizada | Lectura optimizada y compra incremental |
|---|---:|---:|---:|
| Cobro POS | 108 (108–111) | 119 (114–130) | 125 (122–138) |
| Compra con historial vacío | 100 (96–101) | 115 (114–117) | 117 (112–127) |
| Compra con historial grande | 1,953 (1,951–1,957) | 1,980 (1,976–1,993) | 149 (145–156) |

| JSON de la solicitud | Base | Lectura optimizada | Lectura optimizada y compra incremental |
|---|---:|---:|---:|
| Cobro POS | 995 B | 995 B | 995 B |
| Compra con historial vacío | 1,373 B | 1,373 B | 1,389 B |
| Compra con historial grande | 1,895,263 B | 1,895,263 B | 1,389 B |

En la compra incremental con historial vacío, la espera mediana hasta el clic real fue de 260 ms. Desde el clic hasta el envío transcurrieron 20 ms. Esa espera de automatización explica buena parte de los tiempos iniciales de recepción. Con historial grande, la mediana de escritura simulada pasó de 1,558 a 53 ms de base a incremental. El efecto se concentra en el tamaño de la escritura de compras. La medición de cobro usó el mismo RPC y volumen en las tres variantes.

## Intervención del 8 diciembre: validación y auditoría repetida
- HEAD de código comprobado: 7870eb08f2971e0fe7497ca220d452f3f8c1e60f. Build, seguridad DB, integración selectiva y comparación de rendimiento anterior exitosos (runs 48123380037, 48123379614, 48123380041, 48123379737). Browser smoke 48123379691 aún en ejecución al consultar; comprobar resultado. Menú 0915218: todos los workflows reportan success, incluido Browser smoke 48121777791. Formulario principal: Browser smoke 48104854819 completado con success.
- Preview confirmado READY del commit 7870eb08: https://difarmas-dg18twfmn-melissaaltva-2389.vercel.app (dpl_gHoJweSCmvEn3BdLH3oVisKzvjCs, target preview). El bloqueo histórico de cuota ya no impidió este despliegue. Producción READY sigue en main 0b74b46c5634a6d47c3b815d7bf5bb0d494e2342, dpl_4J1QDxCTPdYD2F5GjJSVDaiGFt1a. No tocar producción ni cambiar variables/planes.
- Se amplió exclusivamente la infraestructura de pruebas de rendimiento: 5 ejecuciones independientes por variante (base, lectura optimizada y lectura + compra incremental), un worker, latencia simulada de escritura 35 ms + transferencia 10 Mbps, bytes JSON reales de la solicitud, tiempo antes de interceptación, hasta respuesta lista y posterior hasta confirmación visible. No equivalen a tiempo puro CPU ni a latencia real. CI publica mediana/mínimo/máximo y exige 5 muestras válidas. Fixture sintético de 1754 productos y sin historial grande. Mock incremental reconstruye adiciones de historial, comprueba revisión inicial y rechaza duplicados; prueba conflicto sin reintento, stock, compra, movimiento, costo y deuda únicos. No se modificó código comercial ni DB.
- La ejecución de `b2cea0f` aprobó [compilación](https://github.com/melissaaltva-stack/difarmas-erp/actions/runs/48123980946), [seguridad DB](https://github.com/melissaaltva-stack/difarmas-erp/actions/runs/48123980638), [integración selectiva](https://github.com/melissaaltva-stack/difarmas-erp/actions/runs/48123980645) y [rendimiento](https://github.com/melissaaltva-stack/difarmas-erp/actions/runs/48123980731). Su prueba de navegador falló por la apertura del asistente descrita en la continuación. Sus tiempos empezaban antes del clic real.

## Última intervención: retirar asistentes IA de Ventas / POS
- Se retiró la tarjeta PharmacyAssistant (consultas OpenAI) de POS y se excluyó Ventas / POS del asistente administrativo flotante de App. Se conservan las fichas farmacológicas de referencia (openFDA/datos registrados, no IA), los asistentes de Facturación estándar y el módulo Asistentes IA.
- Añadida prueba de navegador para ausencia de ambos asistentes IA en POS, conservación en Facturación y navegación. La continuación registra la corrección de esta prueba y su repetición.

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
- Preview verificado READY: https://difarmas-j23wzzmi9-melissaaltva-2389.vercel.app (despliegue dpl_4DU8XZ1ncFJhQBjccKtF1DkhKwKV, commit 7f282f24734c329aa2e3fa72aaef8c36df370748).
- Última revisión de aplicación: `07e19b08ef4f1e96a4d0aab1cc55bc7f5c30a892`. La revisión del preview incluye las pruebas actualizadas. El commit de este registro es documental.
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

1. Cuando haya una sesión autorizada de Farmi-testing con datos de ensayo aislados, medir carga fría y caliente, navegación, cobro, guardado de producto y recepción de compra con historiales pequeños y grandes. Registrar latencia y transferencia observadas, junto con el tiempo hasta confirmación visible.
2. Comparar dichas muestras con la auditoría simulada y verificar la paginación de historiales grandes durante una sesión real. Mantener el RPC incremental limitado al preview experimental hasta una revisión explícita de producción.

## Cómo continuar
En un chat nuevo: «Continúa Farmi desde el archivo FARMI_CONTINUIDAD.md de la rama feat/orders-page-multidrafts en GitHub. Comprueba los resultados más recientes, ejecuta el siguiente pendiente y actualiza el registro. Producción intacta».

- 2026-12-09: POS — Registro de producto solicitado y producto no disponible abren el mismo diálogo modal nativo compacto, conservando campos, guardado y aviso. Cierre por X, Cancelar o Escape; se agregó prueba de escritorio/móvil y guardado sin modificar inventario. Validación CI y preview pendientes.

- 2026-12-09: Configuración de banda — selectores con altura y bordes de los campos Farmi, encabezado arrastrable con mouse o toque, límites del área visible y recentrado al abrir; sin cambios en guardado, pausa o preferencias. Se amplió prueba de navegador; CI y preview pendientes.
