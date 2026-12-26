# Configuración por módulo (referencia Odoo)
Melissa quiere editar y configurar cada módulo desde Configuración. Odoo separa ajustes generales de ajustes por aplicación (documentación oficial Odoo 19, General settings, POS Workflow, Accounting Settings). Farmi adopta el patrón, no copia la identidad.
- Centro de configuración con índice searchable de módulos autorizados, separado por familias, editor a la derecha; adaptable a móvil; conservar pestañas generales existentes.
- Cada aplicación tiene ajustes personales de presentación con herencia general, persistencia por usuario/navegador y efecto real en tablas/descripciones/paginación compatible. No cambiar permisos por ocultación de UI.
- Ajustes ERP existentes: Dashboard días/metas, notificaciones, catálogos de inventario editables, accesos a formatos específicos por cuenta, pagos, datos fiscales, impresoras, usuarios y sucursales. Marcar contexto compartido y evitar afirmar persistencia global si el backend es por cuenta. No duplicar catálogos ni inventar toggles de funciones inexistentes.
- Conservar datos, permisos, SAR, diseños por usuario, no habilitar sedes pendientes ni cambiar modos fiscales. Testing solamente.
