# Gestión de sucursales Farmi Testing — aprobado el 26/12/2026

## Objetivo
Ofrecer la gestión de sucursales de Modular dentro de Farmi sin perder su identidad, sus flujos, los datos, las autorizaciones fiscales ni sus garantías de consistencia. Testing exclusivamente; producción no se modifica.

## Referencia y situación actual
* Modular: selector de sucursal, registro/edición de nombre, código y ubicación, catálogo/contactos compartidos, existencias inicialmente en cero en las nuevas sucursales, métricas por período, traslados entre orígenes/destinos y asignación de sucursales por cuenta en el servidor.
* Farmi: BranchConfig y WarehouseConfig viven en ErpSettings (estado personal); el stock, los lotes y el kardex viven en un único estado central. El traslado actual retira stock de esa única colección y lo devuelve a la misma colección al recibir. No hay separación operativa de stock por sucursal.
* La capa de persistencia usa revisiones de inventario y estado personal, con validadores SQL y rutas especializadas de venta/compra. Un filtro del navegador o una copia del catálogo por sucursal no garantiza aislamiento. La numeración fiscal y la autorización no se remodelan implícitamente.

## Enfoques
1. Solo mejorar Configuración y mostrar un selector visual: no satisface la separación de existencias, permite vender stock de otra sucursal; descartado.
2. Replicar una empresa independiente por sucursal: duplica catálogo, contactos y fiscalidad, fragmenta consolidación y traslados; descartado.
3. Registro central de sucursales e inventario por sucursal con catálogo único, ámbitos comprobados por servidor, y transición gradual con reconciliación. Elegido como diseño propuesto.

## Diseño de experiencia
- Selector en encabezado (icono de tienda, nombre, lista de sucursales autorizadas). Cambio de ámbito explícito, bloqueado mientras haya escritura o borrador no resuelto.
- Vista Sucursales: alta/edición de nombre, código único y dirección; estado activo; métricas verificadas por período (ventas, compras, utilidad, unidades), sucursal seleccionada y acceso a traslados. Permisos administrativos frente a acceso operativo.
- Almacenes dependientes de una sucursal; no confundir ubicación física con sucursal contable.
- Traslados con identificadores de sucursal estables, existencias origen suficientes, tránsito separado de stock vendible, recepción única por destino y conservación del lote, vencimiento y costo. Registro auditable.
- Ventas, facturas, pedidos/reservas, compras/recepciones, devoluciones, cierres/cajas, movimientos e inventario atribuidos al ámbito de origen. Devoluciones y reimpresiones se vinculan al documento original; no reasignar históricos al cambiar selector.
- La vista Todas las sucursales es solo consolidación autorizada, nunca un ámbito de escritura.

## Transición y seguridad
- Confirmado por Melissa: asignar existencias existentes y sus referencias a la sede principal DIFARMÁS. Sucursales nuevas arrancan en cero. No inferir saldos de otras sedes a partir de nombres o notas. Cualquier historial sin evidencia de ámbito se identifica como legado no asignado hasta reconciliar.
- Verificar copia recuperable aislada, pre/post conteos de productos, unidades, lotes, costos, vencimientos, fotos y usuarios, documentos y correlativos. No duplicar stock ni resetear consecutivos.
- Registro y asignaciones centrales protegidos por RLS/funciones con auth.uid y permisos actuales. Identificadores inmutables; editar nombres no rompe documentos. Impedir desactivar sucursal con movimientos pendientes, salvo procedimiento explícito.
- Los endpoints antiguos no deben permitir escribir un ámbito global cuando se active el modo multisucursal. Activación bajo bandera y validación de servidor; clientes antiguos deben fallar de manera segura. El caché, revisiones y borradores tienen clave por cuenta y sucursal. No cargar datos de otras sucursales sin permisos.
- Conservar reglas FEFO, stock no negativo, consistencia fiscal/financiera y confirmación ante fallos de red. No habilitar una función que simule aislamiento de sucursales y permita escrituras en un inventario global.
- Pruebas aisladas primero; no usar inventario real para simular movimientos. Probar dos cuentas y dos sucursales en paralelo, escritura conflictiva, venta/compra/devolución, recepción de traslado duplicada, reserva de pedido, rechazo de acceso no autorizado, conciliación consolidada, impresión y salida/cambio de usuario.

## Fases de entrega
1. Contratos y registro central, permisos por sede, asignación inicial reconciliada en fixture y modo no activado.
2. Contexto de sucursal y operaciones de stock, lotes y traslados con invariantes transaccionales y pruebas backend.
3. Contexto de ventas, compras, reservas, pagos, cierres, historia y reportes; compatibilidad de rutas optimizadas y numeración fiscal.
4. Interfaz estilo Modular, pruebas de navegador en varios perfiles y dispositivos, restauración aislada y aceptación Testing; solo entonces activar en Testing. Producción permanece intacta.
