# FARMI — Continuidad de desarrollo y control de calidad

Actualizado: 2026-12-07. Rama de desarrollo: `feat/orders-page-multidrafts`. Producción y sus datos quedan fuera del alcance sin aprobación explícita. No fusionar a main ni aplicar migraciones comerciales por este documento.

## Evidencia comprobada

Versión auditada: [f23bd349491ad252f8b7ef59b602645531be5924](https://github.com/melissaaltva-stack/difarmas-erp/commit/f23bd349491ad252f8b7ef59b602645531be5924).

- [Auditoría Chromium inicial](https://github.com/melissaaltva-stack/difarmas-erp/actions/runs/47744665942): 43 pruebas, 12 aprobadas y 31 fallidas. El registro contiene los 31 nombres.
- [Chromium actual](https://github.com/melissaaltva-stack/difarmas-erp/actions/runs/47826002977): 46/46 aprobadas, API y credenciales sintéticas. Se revisó el log y las declaraciones de las pruebas en e2e/farmi.pw.mjs; las áreas de los 31 fallos originales están cubiertas por la suite actual, con modificaciones de pruebas (incluido el recordatorio de vencimientos). No es una comparación idéntica de versiones ni certificación de producción.
- [Compilación y unitarias](https://github.com/melissaaltva-stack/difarmas-erp/actions/runs/47826002738): compilación aprobada, 378/378 pruebas en 40 archivos, npm audit reportó 0 vulnerabilidades conocidas.
- [PostgreSQL aislado](https://github.com/melissaaltva-stack/difarmas-erp/actions/runs/47826002695): aprobado; permisos, correlativos, inventario, compras, caja, cobros, devoluciones, restauración sintética y tres escenarios concurrentes con sesiones independientes.
- [Vercel](https://vercel.com/melissaaltva-2389/difarmas-erp/6iZgp8dihpWiKif4fqvjvzsACVGE): estado de commit exitoso. No se verificó aquí la URL pública ni una sesión real.

## Funcionalidades recientes cubiertas por la suite

- POS: esperar confirmación del servidor antes de imprimir; conservar carrito ante rechazo.
- Compras: recepción, stock y saldo por pagar; revisión de precios y vencimientos.
- Inventario: acciones sin superposición, búsquedas, FEFO, alertas.
- Facturación, cotizaciones y pedidos: correlativos, formatos guardados, reimpresión y geometría.
- Comisiones de vendedores: estimaciones con ajustes y exportación filtrada.
- Tienda: zonas de entrega y confirmación administrativa de pagos manuales con acuse del servidor.
- Pedidos web: apertura del borrador solo después de confirmación en nube y prevención de preparación duplicada.

## Siguiente trabajo (no marcar como completado)

1. Recuperación segura de borradores de pedidos web interrumpidos: revisar estado remoto, distinguir borrador ya confirmado de intento pendiente, evitar duplicados, respetar cuenta y permisos, probar recarga, desconexión, rechazo y reintento. No alterar pedidos ni datos reales.
2. Validación integral de tienda y ERP en entorno aislado: solicitud, entrega, pago manual, pedido, factura e inventario; revisar autenticación de clientes y Turnstile. Credenciales reales de terceros y pagos automáticos requieren configuración/autorización independiente; no inventarlas ni activar cobros reales.
3. Aceptación real por roles, dos dispositivos, reconexión, impresión física, conciliación y respaldo comercial restaurado. Ver docs/security/FINAL_AUDIT_STATUS.md y FINAL_AUDIT_REPORT.md; el CI sintético no sustituye aceptación operativa.
4. Mantener revisión fiscal y autorización explícita de producción como puertas de salida.

## Protocolo de colaboración

ChatGPT continúa como desarrollador principal. Claude gratuito es un revisor opcional, manual; no existe conexión directa ni se requiere suscripción. Compartir únicamente fragmentos mínimos de código y pruebas sin claves, credenciales, datos personales ni información comercial sensible. Las propuestas de revisión no se consideran aplicadas hasta que haya un commit y pruebas asociadas.

Antes de cada cambio, comprobar la cabeza de la rama y evitar sobrescribir cambios concurrentes. Registrar commit, pruebas ejecutadas, resultado, limitaciones y siguiente tarea. No afirmar que una funcionalidad fue corregida sin evidencia. No utilizar producción para probar.
