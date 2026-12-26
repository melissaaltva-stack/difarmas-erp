/** Only navigation commands: never save, charge, print or delete via a global key. */
export const moduleShortcuts=[
 ['Digit1','1','dashboard','Dashboard'],
 ['Digit2','2','ventas','Ventas / POS'],
 ['Digit3','3','facturacion_estandar','Facturación estándar'],
 ['Digit4','4','inventario','Inventario'],
 ['Digit5','5','clientes','Clientes'],
 ['Digit6','6','purchase-new','Nueva compra'],
 ['Digit7','7','finance-resumen','Finanzas'],
 ['Digit8','8','reportes','Reportes'],
 ['Digit9','9','configuracion','Configuración']
] as const;
type ShortcutKey=Pick<KeyboardEvent,'key'|'code'|'altKey'|'shiftKey'|'ctrlKey'|'metaKey'|'repeat'|'isComposing'|'defaultPrevented'>;
export function moduleShortcut(event:ShortcutKey):string|undefined{
 if(event.defaultPrevented||event.repeat||event.isComposing||!event.altKey||!event.shiftKey||event.ctrlKey||event.metaKey)return;
 return moduleShortcuts.find(([code])=>code===event.code)?.[2];
}
export function editableShortcutTarget(target:EventTarget|null):boolean{
 return target instanceof Element&&!!target.closest('input,textarea,select,[contenteditable]:not([contenteditable="false"]),[role="textbox"],[role="combobox"]');
}
export function hasBlockingShortcutSurface(doc:Document=document):boolean{
 return Array.from(doc.querySelectorAll<HTMLElement>('dialog[open],[role="dialog"],.modal-backdrop,.farmi-dropdown-popup,.farmi-calendar-popup,[aria-modal="true"],.mobile-menu-open')).some(el=>el.getClientRects().length>0&&!el.closest('[inert],[data-workspace-inactive="true"],[hidden]')&&getComputedStyle(el).visibility!=='hidden');
}
