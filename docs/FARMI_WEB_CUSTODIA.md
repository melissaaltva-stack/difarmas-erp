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
