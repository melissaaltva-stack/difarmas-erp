# Actualizaciones Farmi Native piloto — N03.12a

Primera etapa: **validación y preparación sin instalación**, exclusivamente paquetes de interfaz Windows. No descarga paquetes, no ejecuta código de actualización, no cambia archivos activos ni migra PostgreSQL.

La firma Ed25519 cubre los bytes exactos de manifest.json; manifest.sig contiene la firma binaria de 64 bytes. El directorio payload contiene exactamente index.html, ui.css, ui.js. El manifiesto declara kind FARMI_NATIVE_UPDATE, format 1, channel pilot, platform win32, scope ui-only, fromRelease (baseline 1), release entero mayor, version, plan SHA-256, baseUiSha256 (huella de los 3 archivos de interfaz activos) y files con path, bytes y sha256 por archivo. No admite extras, redirecciones, rutas relativas arbitrarias ni otro plan. La clave pública debe fijarse una sola vez comparando su huella SHA-256 SPKI DER con un valor obtenido por un canal confiable independiente; no aceptar claves incluidas en el propio paquete. No se genera ni incluye clave privada de firma real en el repositorio.

```powershell
node native/launcher.mjs update-trust-key C:\Claves\farmi-public.pem HUELLA_SHA256_CONFIABLE
node native/launcher.mjs update-check C:\Paquetes\FarmiNative
node native/launcher.mjs update-stage C:\Paquetes\FarmiNative
```

La preparación exige PostgreSQL local activo, genera respaldo manual nuevo y valida catálogo y SHA-256; guarda el paquete firmado y stage.json en el directorio privado updates/release-N. No reemplaza una versión preparada. El registro no acredita restauración previa, instalación ni migración. La activación futura debe volver a verificar firma, versión, respaldo, huellas y estado de servicios; implementar intercambio atómico, rollback y recuperación tras interrupción. INSTALLED_RELEASE es una línea base de piloto, no una versión de instalador distribuida. Pruebas usan claves efímeras únicamente. Ningún paquete distribuido o autoridad de firma real se aprovisiona en esta fase.

## Activación reversible (N03.12b)

`update-activate N` verifica la firma y archivos preparados otra vez, comprueba respaldo de preparación y crea otro respaldo nuevo; comprueba sintaxis JS sin ejecutarlo y selecciona la interfaz mediante un archivo de activación publicado atómicamente. `update-status` indica versión seleccionada, no necesariamente la de un servidor ya iniciado. Cierra y vuelve a iniciar la interfaz de Farmi para cargarla; un servidor iniciado conserva sus archivos en memoria. `update-rollback` selecciona la versión anterior verificada incluso si se dañó la versión activa; no revierte la base de datos. No permite reinstalar un número de versión utilizado (se conserva el máximo histórico), por lo que un paquete corregido necesita un número nuevo. Conserva los archivos originales y preparados, sin migraciones SQL. Si queda un bloqueo huérfano, verificar que no hay otro proceso de activación antes de retirar exclusivamente el directorio de bloqueo vacío. La comprobación de sintaxis no acredita funcionamiento visual: pruebas operativas, reinicio gestionado y rollback automático aún pendientes. La clave pública real y los paquetes distribuidos siguen sin aprovisionar.

## Reinicio y recuperación controlada (N03.12c)

`ui-serve` no inicia si el paquete activo no supera la verificación. `ui-serve-recover` permite explícitamente recuperar la versión anterior si el registro de activación es válido, el paquete activo falla y la versión anterior se verifica. No recupera automáticamente errores del navegador, PostgreSQL, registros de activación dañados ni problemas de puerto. El número máximo de release utilizado se conserva. CI Windows prueba paquetes firmados con clave efímera, respaldo real previo, reinicio de servidor, carga Edge, rechazo de JavaScript inválido y recuperación de bytes activos dañados, comparando inventario antes/después. La integración con el futuro lanzador de escritorio sigue pendiente.

## Generación y distribución privada (N03.12d)

El responsable de versiones puede generar un paquete de interfaz a partir de dos checkouts revisados, con el mismo plan SQL. No se genera ni se distribuye una clave de firma real en GitHub. Mantén la clave Ed25519 PEM privada fuera de ambos repositorios, del directorio de distribución y del equipo cliente, con permisos restringidos. El comando requiere su huella pública SPKI SHA-256 previamente aprobada, no una huella tomada del paquete. En esta fase el archivo PEM debe ser legible por Node (no se implementa solicitud de frase de paso); se recomienda custodiarlo en un volumen cifrado bajo control del responsable.

```powershell
node native/update-publish.mjs C:\FarmiBase C:\FarmiCandidato E:\Distribucion C:\FirmaPrivada\farmi.pem HUELLA_PUBLICA_CONFIABLE 1 2 0.2.0-pilot
```

El destino debe existir y estar separado de los directorios de interfaz. Genera `farmi-native-release-2` con los tres archivos permitidos, manifiesto firmado y firma. Comprueba el plan, sintaxis JS, huella y contenido utilizando el mismo verificador del cliente antes de publicar localmente el directorio, sin sobrescribir una versión existente. Transfiere el directorio completo mediante un medio privado de confianza y usa `update-check`, `update-stage` y `update-activate` en el cliente. No se habilita descarga remota, publicación pública, servidor de versiones, generación de claves operativas ni instalación automática. Los tests utilizan exclusivamente claves efímeras.
