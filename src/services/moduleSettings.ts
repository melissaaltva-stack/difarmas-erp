import type {Module,PrintDesignKey} from '../domain/types';

export type SettingsTarget='empresa'|'documentos'|'usuarios'|'sistema'|'monedas'|'locations'|'backups'|'preferences'|'appearance';
export type ModuleSettingLink={label:string;detail:string;target:SettingsTarget;format?:PrintDesignKey};
type ModuleSetting={id:Exclude<Module,'configuracion'>;label:string;description:string;group:'Operaciones'|'Gestión'|'Herramientas';links:readonly ModuleSettingLink[]};
const link=(label:string,detail:string,target:SettingsTarget,format?:PrintDesignKey):ModuleSettingLink=>({label,detail,target,format});
const payments=link('Monedas y formas de pago','Catálogos de monedas y medios de pago registrados.','monedas');
const printing=link('Impresoras y numeración','Preferencias de impresión y consecutivos configurados.','sistema');
const roles=link('Usuarios y permisos','Acceso autorizado por cuenta y rol.','usuarios');
const fiscal=link('Datos fiscales y de empresa','Autorización SAR vigente y datos comerciales.','empresa');
const alerts=link('Alertas del sistema','Posición y duración de avisos operativos.','preferences');
const locations=link('Sucursales y almacenes','Directorio central y ubicaciones administrativas.','locations');
const format=(label:string,key:PrintDesignKey)=>link(label,'Diseño editable y guardado para tu cuenta.','documentos',key);

export const moduleSettings:readonly ModuleSetting[]=[
 {id:'dashboard',label:'Dashboard',description:'Metas, indicadores y presentación de tu panel.',group:'Operaciones',links:[link('Días laborales y metas','Cálculos del tablero y objetivos operativos.','preferences'),link('Bloques del Dashboard','Selecciona las tarjetas y el período de gráfica.','appearance')]},
 {id:'notificaciones',label:'Notificaciones',description:'Avisos informativos y advertencias del sistema.',group:'Operaciones',links:[alerts]},
 {id:'ventas',label:'Ventas / POS',description:'Punto de venta, comprobantes, cobros e impresión.',group:'Operaciones',links:[format('Ticket POS (80 mm)','pos-ticket'),format('Factura POS carta','pos-letter'),payments,printing,fiscal]},
 {id:'facturacion_estandar',label:'Facturación estándar',description:'Formatos de factura, numeración y datos fiscales.',group:'Operaciones',links:[format('Formato factura estándar','standard'),format('Plantilla base de factura','factura'),fiscal,printing,payments]},
 {id:'pedidos',label:'Pedidos',description:'Formatos de pedidos y documentos de entrega.',group:'Operaciones',links:[format('Formato habitual de pedidos','order'),format('Ticket de pedidos','order-ticket'),format('Orden de entrega','orden_entrega')]},
 {id:'cotizaciones',label:'Cotizaciones',description:'Diseño de propuestas comerciales.',group:'Operaciones',links:[format('Formato de cotización','quote')]},
 {id:'inventario',label:'Inventario',description:'Catálogos de productos, ubicaciones y visualización del inventario.',group:'Operaciones',links:[locations,alerts]},
 {id:'clientes',label:'Clientes',description:'Acceso a registros de clientes y documentos comerciales.',group:'Operaciones',links:[roles,format('Formato de cotización','quote')]},
 {id:'compras',label:'Compras',description:'Órdenes de compra, pagos y ubicación de recepción.',group:'Operaciones',links:[format('Formato orden de compra','orden_compra'),payments,locations]},
 {id:'proveedores',label:'Proveedores',description:'Acceso a proveedores y condiciones registradas de pago.',group:'Operaciones',links:[roles,payments]},
 {id:'redes_sociales',label:'Redes sociales / Ventas',description:'Organización del espacio de atención comercial.',group:'Operaciones',links:[roles]},
 {id:'finanzas',label:'Finanzas',description:'Configuración de pagos, moneda y control de caja.',group:'Gestión',links:[payments,link('Metas y gastos fijos','Objetivos y punto de equilibrio.','preferences')]},
 {id:'cuentas_cobrar',label:'Cuentas por cobrar',description:'Medios de pago y formatos de notas de crédito o débito.',group:'Gestión',links:[payments,format('Nota de crédito','nota_credito'),format('Nota de débito','nota_debito')]},
 {id:'cuentas_pagar',label:'Cuentas por pagar',description:'Medios de pago, moneda base y documentos de compra.',group:'Gestión',links:[payments,format('Orden de compra','orden_compra')]},
 {id:'contabilidad',label:'Contabilidad',description:'Identidad fiscal, moneda y acceso contable.',group:'Gestión',links:[fiscal,payments,roles]},
 {id:'reportes',label:'Reportes e impresión',description:'Presentación de informes y opciones de impresión.',group:'Gestión',links:[printing,link('Apariencia general','Tipografía, tablas y preferencias generales.','appearance')]},
 {id:'inteligencia_360',label:'Inteligencia 360',description:'Configuración de metas y presentación de indicadores.',group:'Gestión',links:[link('Metas y preferencias','Días operativos y objetivos del negocio.','preferences')]},
 {id:'auditoria_operaciones',label:'Auditoría de operaciones',description:'Seguridad, acceso y presentación del registro de operaciones.',group:'Gestión',links:[roles,link('Copias de seguridad','Respaldo autorizado de los datos.','backups')]},
 {id:'rrhh',label:'Recursos Humanos',description:'Accesos y presentación del módulo de colaboradores.',group:'Gestión',links:[roles]},
 {id:'farmi_movil',label:'Farmi Móvil',description:'Presentación del espacio de trabajo móvil.',group:'Herramientas',links:[link('Apariencia general','Tema y organización del menú.','appearance'),roles]},
 {id:'tienda_online',label:'Tienda en línea',description:'Identidad comercial y permisos de publicación.',group:'Herramientas',links:[fiscal,roles]},
 {id:'asistente_ia',label:'Asistentes IA',description:'Preferencias de visualización y acceso autorizado.',group:'Herramientas',links:[roles]},
 {id:'farmi_doctor',label:'Farmi Doctor',description:'Preferencias de visualización del asistente farmacológico.',group:'Herramientas',links:[roles]}
];
export const configurableModuleIds=moduleSettings.map(m=>m.id);
