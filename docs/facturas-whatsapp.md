# Facturas digitales por WhatsApp (Testing)

En Ventas / POS o Facturación estándar, abrir Historial de documentos → Ver detalle → Enviar por WhatsApp. Disponible solo para facturas ya registradas; no se crea otra venta, modifica numeración, ni se envía un mensaje automáticamente.

1. Revisar número de factura, cliente, importe y teléfono. Utiliza el teléfono de la factura o, si no existe, el del cliente activo que coincida inequívocamente por nombre y RTN. El teléfono es editable para este envío; no modifica fichas ni facturas. Honduras acepta 8 dígitos locales o +504; otro país requiere prefijo internacional explícito.
2. Escritorio: Descargar PDF, luego Abrir WhatsApp. El chat contiene un mensaje genérico, sin datos de compra. Adjuntar manualmente el PDF descargado y confirmar el destinatario y envío en WhatsApp.
3. En un dispositivo compatible aparecerá Compartir PDF. Seleccionar WhatsApp, revisar el destinatario y confirmar. El selector nativo no permite especificar un chat automáticamente; puede cancelarse.
4. El mismo PDF de Enviar por correo se prepara localmente. Es una copia informativa, no reemplaza la factura fiscal original. El PDF no se publica ni se sube a Farmi o a otro servidor para compartirlo. Contiene datos confidenciales, por lo que se debe comprobar el destinatario.

Un enlace de WhatsApp abre un chat con texto prellenado, no adjunta archivos. Para enviar automáticamente a un número concreto haría falta configurar la integración oficial WhatsApp Business Platform, manejar autorización y consentimiento, y configurar una cuenta de empresa; esta implementación no requiere credenciales, API ni compras. Farmi no afirma que el envío o la entrega se realizaron.

Referencias:
- https://faq.whatsapp.com/5913398998672934?locale=es_LA
- https://developer.mozilla.org/en-US/docs/Web/API/Navigator/share
