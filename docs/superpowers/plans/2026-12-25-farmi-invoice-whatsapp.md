# Farmi Testing — factura digital por WhatsApp

Base 7eb8deb (calendario dinámico). Melissa solicitó compartir factura digital por WhatsApp igual que por correo. POS y Facturación estándar comparten Historial de documentos: agregar acción solo a facturas guardadas, sin alterar correo ni impresión.

- Preparar en memoria el mismo PDF informativo generado por invoicePdf, con nombre seguro. No publicar ni subir PDF, no generar facturas ni modificar registros.
- Prefijar teléfono de factura o, cuando falte, el cliente activo inequívoco por nombre/RTN; aceptar Honduras local de 8 dígitos, 504 completo y números internacionales explícitos con +. No inferir otros países ni permitir texto arbitrario; revisar número antes de compartir.
- Usar diálogo Farmi con resumen, teléfono editable y mensaje genérico sin datos de compra en URL. Móvil: compartir archivo por selector nativo solo si canShare; elegir WhatsApp y verificar destinatario manualmente. Escritorio: descargar PDF y abrir el chat exacto con borrador, adjuntarlo manualmente. Ninguna acción confirma envío o entrega; sin credenciales/API, sin enviar automáticamente. Reusar CSS de correo.
- Pruebas TDD de normalización, duplicidad/identidad y URL; e2e fixture POS y estándar: descarga PDF válida, contacto, no apertura sin revisión, enlace interceptado, share cancelado y fallback, geometría móvil, correo sigue funcionando. Probar con datos ficticios; build, unitarias, check:design, CI y Vercel Testing solamente.
