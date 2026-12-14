# Actualizaciones Farmi Native piloto — N03.12a

Primera etapa: **validación y preparación sin instalación**, exclusivamente paquetes de interfaz Windows. No descarga paquetes, no ejecuta código de actualización, no cambia archivos activos ni migra PostgreSQL.

La firma Ed25519 cubre los bytes exactos de manifest.json; manifest.sig contiene la firma binaria de 64 bytes. El directorio payload contiene exactamente index.html, ui.css, ui.js. El manifiesto declara kind FARMI_NATIVE_UPDATE, format 1, channel pilot, platform win32, scope ui-only, fromRelease (baseline 1), release entero mayor, version, plan SHA-256, baseUiSha256 (huella de los 3 archivos de interfaz activos) y files con path, bytes y sha256 por archivo. No admite extras, redirecciones, rutas relativas arbitrarias ni otro plan. La clave pública debe fijarse una sola vez comparando su huella SHA-256 SPKI DER con un valor obtenido por un canal confiable independiente; no aceptar claves incluidas en el propio paquete. No se genera ni incluye clave privada de firma real en el repositorio.

```powershell
node native/launcher.mjs update-trust-key C:\Claves\farmi-public.pem HUELLA_SHA256_CONFIABLE
node native/launcher.mjs update-check C:\Paquetes\FarmiNative
node native/launcher.mjs update-stage C:\Paquetes\FarmiNative
```

La preparación exige PostgreSQL local activo, genera respaldo manual nuevo y valida catálogo y SHA-256; guarda el paquete firmado y stage.json en el directorio privado updates/release-N. No reemplaza una versión preparada. El registro no acredita restauración previa, instalación ni migración. La activación futura debe volver a verificar firma, versión, respaldo, huellas y estado de servicios; implementar intercambio atómico, rollback y recuperación tras interrupción. INSTALLED_RELEASE es una línea base de piloto, no una versión de instalador distribuida. Pruebas usan claves efímeras únicamente. Ningún paquete distribuido o autoridad de firma real se aprovisiona en esta fase.
