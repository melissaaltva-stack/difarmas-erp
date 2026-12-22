# Correo de facturas en Farmi

En Ventas / POS o Facturación estándar, abrir Historial de documentos, seleccionar Ver detalle de una factura registrada y pulsar Enviar por correo. Revisar número, importe y destinatario antes de confirmar. El PDF es una copia informativa. No emite facturas, no cambia la numeración y no reemplaza el original fiscal.

## Activar envío directo en Testing

1. Verificar en Resend el dominio del remitente y crear una clave limitada al envío desde ese dominio.
2. En Vercel, proyecto difarmas-erp, configurar en Preview para la rama feat/qa-farmi-81-revalidation las variables de servidor RESEND_API_KEY y FARMI_INVOICE_FROM. La segunda contiene solo la dirección verificada, por ejemplo facturas@example.com. No usar el prefijo VITE_ ni guardar claves en el repositorio o el chat.
3. Volver a desplegar Testing. GET /api/invoice-email debe responder con configured en true. Esta comprobación indica que existen los valores, sin validar las credenciales con el proveedor.
4. Probar únicamente con un cliente de prueba y un buzón autorizado. Confirmar recepción y revisar el adjunto. La respuesta de aceptación del proveedor no confirma entrega. Los reintentos de la misma factura y destinatario usan la misma clave de idempotencia durante la ventana de Resend de 24 horas.

El envío exige sesión activa y facturación o ventas autorizadas. El servidor consulta la venta usando la sesión del operador. Se requiere un único cliente activo coincidente por nombre y, si existe en la factura, documento fiscal. Se utiliza el correo de facturación y en su ausencia el principal. No se permite enviar automáticamente a otro destino.

Si el envío no está configurado o se necesita otra dirección, Descargar borrador genera un archivo .eml local con el PDF adjunto. Abrir en un cliente compatible con X-Unsent o adjuntar manualmente el PDF a un correo nuevo. Los archivos contienen datos de compra y deben tratarse como confidenciales. No se envía nada al descargar.
