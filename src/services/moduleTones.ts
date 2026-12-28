/** Stable monochromatic families. Modules and their nested workspaces use
 * the same shade independently of menu order, role or the chosen A/B/C skin. */
export type ModuleTone='overview'|'notices'|'pos'|'documents'|'inventory'|'customers'|'purchases'|'analytics'|'channels'|'finance'|'assistance'|'system';
const tones:Record<string,ModuleTone>={
 dashboard:'overview',notificaciones:'notices',ventas:'pos',facturacion:'documents',facturacion_estandar:'documents',pedidos:'documents',cotizaciones:'documents',redes_sociales:'documents',
 inventario:'inventory',clientes:'customers',crm_comercial:'customers',cuentas_cobrar:'customers',compras:'purchases',proveedores:'purchases',logistica:'purchases',
 inteligencia_360:'analytics',auditoria_operaciones:'analytics',reportes:'analytics',farmi_movil:'channels',tienda_online:'channels',
 finanzas:'finance',cuentas_pagar:'finance',contabilidad:'finance',asistente_ia:'assistance',farmi_doctor:'assistance',rrhh:'system',configuracion:'system',
};
export function moduleTone(id:string):ModuleTone{
 if(id.startsWith('product:')||id.startsWith('inventory-'))return 'inventory';
 if(id.startsWith('customer:'))return 'customers';
 if(id.startsWith('purchase-'))return 'purchases';
 if(id.startsWith('finance-'))return 'finance';
 return Object.prototype.hasOwnProperty.call(tones,id)?tones[id]:'system';
}
