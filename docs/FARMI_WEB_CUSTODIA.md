# Farmi web — custodia independiente de respaldos

Fase 59. Candidato de herramienta offline, pendiente de CI y prueba operativa. No modifica Supabase, Vercel, Farmi Native ni la política de retención. No automatiza la descarga.

## Flujo supervisado

1. Un administrador autorizado descarga la exportación verificada desde Farmi Testing. Registrar fecha, identificador y checksum del historial confiable, así como cantidad de correlativos, del mismo punto de recuperación. No enviar el JSON, datos, claves o contraseñas a chats ni a GitHub.
2. Elegir un medio independiente (por ejemplo, unidad externa cifrada o almacenamiento externo privado previamente autorizado). Una carpeta diferente en el mismo disco no acredita independencia. Mantener el original en ubicación restringida.
3. Preparar GnuPG de fuente confiable y una clave de cifrado propia; custodiar clave privada y frase de acceso separadamente. Confirmar por un canal confiable la huella completa de la clave o subclave capaz de cifrar; no elegir por correo o nombre. La clave debe permitir descifrar en el equipo de verificación.
4. Tras aprobar CI y fijar revisión del repositorio, ejecutar localmente con Python y GPG:

```text
python scripts/custody_backup_export.py "RUTA_EXPORTACION_JSON" "DESTINO_INDEPENDIENTE" --expected-checksum SHA256_CONFIABLE --expected-invoice-count CONTEO --encryption-fingerprint HUELLA_COMPLETA_CLAVE_CIFRADO
```

La herramienta valida texto exacto SHA-256, formato, secciones y correlativos. Cifra con GPG usando la huella fijada, descifra y valida de nuevo sin crear un archivo de texto plano recuperado. Genera un directorio nuevo con backup.gpg y custody-receipt.json. No sube archivos ni elimina copias. Un fallo conserva original y carpeta incompleta; no considerar comprobada una copia sin recibo válido.

5. Guardar la huella SHA-256 del archivo cifrado en un registro confiable separado, junto al checksum del export, conteo y huella de clave. Leer la copia desde el medio independiente (sin necesitar el JSON original), y ejecutar:

```text
python scripts/custody_backup_export.py --recheck "CARPETA_CUSTODIA" --expected-checksum SHA256_CONFIABLE --expected-invoice-count CONTEO --encryption-fingerprint HUELLA_COMPLETA_CLAVE_CIFRADO --expected-ciphertext-sha256 SHA256_CIFRADO_CONFIABLE
```

El comando es de solo lectura y devuelve exclusivamente evidencia de integridad, descifrado y conciliación; no confirma recuperación operativa. No usar el recibo de la misma copia como única fuente de las huellas. Verificar custodia de la clave de recuperación en otra ubicación segura. Conservar evidencia de acceso y lectura, sin revelar registros.
6. Recuperar en un PostgreSQL independiente, con esquema compatible revisado, sin conexiones a Producción o Testing. El recibo solo acredita cifrado, descifrado y conciliación de manifiesto, no restauración de Auth, Storage ni operatividad del ERP. La prueba sintética existente no sustituye este ensayo real.
7. No autorizar cambios de retención o reducción del historial hasta contar con copia independiente comprobada, restauración real, política de conservación aprobada y procedimiento para evitar pérdida de nuevas operaciones. Automatizar posteriormente solo con destino y autenticación aprobados, cifrado previo al transporte, comprobación de recuperación y seguimiento de fallos.

## Alcance y límites

- La descarga directa de Farmi Testing evita persistir otra copia completa en la tabla de respaldos, pero sigue requiriendo capacidad de ejecución y transferencia. No garantiza almacenamiento externo.
- La herramienta no verifica independencia física, autenticidad del emisor del archivo más allá del checksum proporcionado, ni disponibilidad de la clave en una futura emergencia. No borra el original.
- El recibo no es una firma digital ni una autorización de borrado. No se debe incorporar ningún archivo de respaldo ni clave real al repositorio.
- Falta seleccionar y aprobar el destino operativo; no se ha contratado ni configurado servicio externo.

## Fase 62 — punto de recuperación operativo

15 diciembre 2026: prueba integral sintética de custodia a restauración fiscal/comercial aprobada en CI 49571068884 (job 152636449643, etapa Recover populated logical V2 fiscal backup subset in separate disposable database). No usar el script de fixture en una base real. La copia de Testing actualmente es V1; el éxito V2 no sustituye un ensayo de recuperación de ese esquema concreto.

Consulta de metadatos de Testing: última copia automática 15/12 06:00 Honduras (12:00 UTC), 24 correlativos, SHA-256 recalculado correcto; 23 copias, 307064574 bytes acumulados, tamaño base 401946291 bytes. Última descarga registrada 13/12 18:21 Honduras, anterior al punto actual. Cero exportaciones directas. No se extrajo contenido.

**Puerta operativa:** el operador debe abrir Farmi Testing, descargar la última copia verificada (o exportar el estado actual si requiere un punto más reciente), conservar el archivo original y elegir medio de custodia independiente. Registrar hash esperado y conteo del mismo punto mediante fuente confiable. No enviar archivo al chat. Para una copia V1, preparar restauración específica a un entorno desechable compatible y comprobar inventario, ventas, compras, caja, permisos y correlativos. No confundir la prueba Native con recuperación web. No cambiar cuotas ni retención hasta concluir la recuperación real y aprobar el almacenamiento y su política. No se ha configurado un destino externo ni realizado una recuperación real.

## 29 dic — destino computadora: cifrado en navegador
En Testing el administrador puede usar Configuración → Copias de seguridad → Descargar copia cifrada. El estado actual se lee mediante el RPC verificado existente, sin crear otra copia persistente en la tabla de backups. La frase exclusiva se introduce y confirma en la pantalla; no se envía al servidor ni se guarda. El navegador descarga sólo el sobre AES-256-GCM (PBKDF2 SHA-256 600000, salt 16 bytes e IV 12 bytes aleatorios, AAD `farmi-local-encrypted-backup-v1`). Guardar la frase por separado. Verificar copia cifrada seleccionando el archivo guardado y la frase: comprueba descifrado e integridad SHA-256, no restaura. Guardar checksum mostrado y conteo de correlativos por separado. No enviar archivos ni frase al chat. El formato no depende de la sesión o de Farmi para descifrar; el lector independiente `scripts/verify_local_encrypted_backup.py` (Python con cryptography) usa getpass y verifica desde disco sin escribir texto claro:
```
python scripts/verify_local_encrypted_backup.py "ARCHIVO.farmi.json" --expected-checksum HASH --expected-invoice-count CONTEO
```
Ensayo con archivo ficticio descargado en Chromium y verificado con Python. Sigue pendiente ejecutar el flujo real en la computadora de Melissa, comprobar medio independiente y recuperación operativa, y configurar automatización local sin credenciales expuestas. No se eliminan copias ni se habilitan sucursales/fiscal hasta verificar restauración.
