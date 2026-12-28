/** Visual semantic actions only: never used to authorize or execute an operation.
 * Keep navigation, tabs, choices, scanner and quantity controls independent. */
export const EXECUTIVE_ACTION_PALETTE={
 confirm:'#0c5144',edit:'#244575',export:'#126576',print:'#345062',
 warning:'#784711',neutral:'#4b5563',danger:'#982730'
} as const;
export type FarmiActionTone=keyof typeof EXECUTIVE_ACTION_PALETTE;
export type FarmiActionPreference=FarmiActionTone|'none';
type ActionContext={
 label?:string;title?:string;variant?:'primary'|'secondary'|'outline'|'danger';
 className?:string;role?:string;pressed?:boolean;actionTone?:FarmiActionPreference;
};
const normalize=(value:string|undefined)=>String(value??'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().replace(/^\s*[+↑↓]\s*/,'').trim();
function classify(text:string):FarmiActionTone|undefined{
 if(!text)return;
 // Explicit verbs before generic words. Viewing deleted items is not deleting.
 if(/^(?:confirmar baja|anular|eliminar|borrar|rechazar|rechazado|descartar|revertir|vaciar detalle|retirar)(?:\b|$)/.test(text))return 'danger';
 if(/^quitar\s+seleccion\b/.test(text))return 'neutral';
 if(/^quitar(?:\b|$)/.test(text))return 'danger';
 if(/^(?:abrir devoluciones|cambios y devoluciones|devolver|devoluci[oó]n(?:es)?|registrar devolucion|registrar perdida|revisar baja|simular baja|desactivar|suspender|pausar|fraccionar|registrar ajuste)(?:\b|$)/.test(text))return 'warning';
 if(/^(?:descargar|exportar|guardar (?:pdf|excel|archivo)|preparar pdf|compartir pdf|enviar por (?:correo|whatsapp)|abrir whatsapp|mas formatos de descarga|pdf|excel)(?:\b|$)/.test(text))return 'export';
 if(/^(?:imprimir|imprimiendo|reimprimir|estado de cuenta|recibo|ver\s*\/\s*imprimir)(?:\b|$)/.test(text))return 'print';
 if(/^(?:editar|actualizar|modificar|asignar|vincular|abrir para editar|configurar prioridad|cargar desde excel|importar)(?:\b|$)/.test(text))return 'edit';
 if(/^(?:nuevo|nueva|crear|agregar|guardar|guardando|registrar|confirmar|confirmando|cobrar|pagar|facturar|emitir|recibir|aprobar|autorizar|reautorizar|activar|reactivar|restaurar|completar|aplicar|generar|enviar invitacion|preparar pedido|preparar borrador|contar|cambio recibido|nota de credito)(?:\b|$)/.test(text))return 'confirm';
 if(/^(?:cancelar|cerrar|volver|listo|eliminados|ver|ocultar|consultar|consultando|buscar|limpiar|restablecer|reintentar|detectar impresoras|historial|detalle|cambiar de usuario|cambiar factura|recuperar contrasena|marcar|copiar|abandonar solicitud|reconectar|cuentas por cobrar|movimiento de caja|cierre diario)(?:\b|$)/.test(text))return 'neutral';
 return undefined;
}
export function resolveFarmiActionTone(context:ActionContext):FarmiActionTone|undefined{
 if(context.actionTone)return context.actionTone==='none'?undefined:context.actionTone;
 if(/^(tab|menuitem|menuitemcheckbox|menuitemradio|switch|checkbox|radio|option)$/.test(context.role??''))return;
 const cls=context.className??'';
 if(/(?:^|\s)(?:pager-\S+|nav(?:-\S+)?|inventory-tab|orders-pending-shortcut|farmi-module-setting-link|farmi-search-clear)(?:\s|$)/.test(cls))return;
 const label=normalize(context.label),title=normalize(context.title);
 const matched=classify(label)||classify(title);
 // A toggle is a control, except the explicit business status changes.
 if(context.pressed&&!/^(?:desactivar|activar|reactivar)\b/.test(label))return;
 if(/(?:^|\s)action-edit(?:\s|$)/.test(cls))return 'edit';
 if(context.variant==='danger'&&matched!=='warning')return 'danger';
 if(matched)return matched;
 // An unlabelled primary operation keeps its established confirmation role.
 return context.variant==='primary'?'confirm':undefined;
}
