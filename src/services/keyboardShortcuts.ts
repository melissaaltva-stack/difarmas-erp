/** Navigation commands are non-commercial; dialog Enter uses explicit opt-ins below. */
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

export function plainEnterKey(event:ShortcutKey):boolean{
 return event.key==='Enter'&&!event.defaultPrevented&&!event.repeat&&!event.isComposing&&!event.altKey&&!event.shiftKey&&!event.ctrlKey&&!event.metaKey;
}
const enterMarker='button[data-farmi-enter-default="true"]';
const dialogSelector='dialog[open],[role="dialog"][aria-modal="true"]';
const nativeOrInteractive='button,a[href],summary,input,textarea,select,[contenteditable]:not([contenteditable="false"]),[role="button"],[role="link"],[role="tab"],[role="option"],[role="menuitem"],[role="checkbox"],[role="switch"],[role="radio"],[role="combobox"],[role="textbox"],[role="slider"],[role="spinbutton"],[role="listbox"],[role="grid"],[role="tree"]';
const visible=(el:HTMLElement)=>el.getClientRects().length>0&&!el.closest('[hidden],[inert],[aria-hidden="true"],[data-workspace-inactive="true"]')&&getComputedStyle(el).visibility==='visible';
const visibleElements=(doc:Document,selector:string)=>Array.from(doc.querySelectorAll<HTMLElement>(selector)).filter(visible);
function singleLeaf(dialogs:HTMLElement[]):HTMLElement|null{
 const leaves=dialogs.filter(candidate=>!dialogs.some(other=>other!==candidate&&candidate.contains(other)));
 return leaves.length===1?leaves[0]:null;
}
function activeEnterDialog(doc:Document):HTMLElement|null{
 // The top layer wins over custom overlay dialogs. Multiple independent
 // open surfaces are ambiguous; fail closed, rather than guess.
 if(visibleElements(doc,'.farmi-dropdown-popup,.farmi-calendar-popup,[role="dialog"][aria-modal="false"],.mobile-menu-open').length)return null;
 const native=visibleElements(doc,'dialog[open]');
 const modal=native.length?singleLeaf(native):singleLeaf(visibleElements(doc,dialogSelector));
 if(!modal||!modal.closest('#root .app'))return null;
 return modal;
}
function explicitDefault(modal:HTMLElement):HTMLButtonElement|null{
 const candidates=Array.from(modal.querySelectorAll<HTMLButtonElement>(enterMarker)).filter(button=>visible(button)&&button.closest(dialogSelector)===modal);
 // Disabled/ambiguous actions are not replaced by another button.
 if(candidates.length!==1)return null;
 return candidates[0];
}
/** Only explicitly marked non-sensitive actions in the active dialog may be
 * invoked from the dialog surface. Native keyboard interaction remains intact. */
export function installDialogEnterShortcut(doc:Document=document):()=>void{
 const win=doc.defaultView;if(!win)return ()=>{};
 let current:HTMLElement|null=null;
 const originalFocus=new WeakMap<HTMLElement,HTMLElement>();
 const syncFocus=()=>{
  const next=activeEnterDialog(doc);
  if(next===current)return;
  const previous=current;current=next;
  if(!next){
   const opener=previous&&originalFocus.get(previous);
   if(previous&&!visible(previous)&&opener&&doc.activeElement===doc.body&&visible(opener)&&!visibleElements(doc,dialogSelector).length)opener.focus({preventScroll:true});
   return;
  }
  if(!explicitDefault(next))return;
  if(!next.hasAttribute('tabindex'))next.tabIndex=-1;
  const focused=doc.activeElement;
  // Don't replace autofocus on a field or the native dialog's focus.
  if(!next.contains(focused)){
   if(focused instanceof HTMLElement&&focused!==doc.body)originalFocus.set(next,focused);
   next.focus({preventScroll:true});
  }
 };
 const observer=new MutationObserver(syncFocus);
 observer.observe(doc.body,{subtree:true,childList:true,attributes:true,attributeFilter:['open','hidden','inert','aria-hidden','data-workspace-inactive','aria-modal']});
 syncFocus();
 const onEnter=(event:KeyboardEvent)=>{
  if(event.key!=='Enter'||event.defaultPrevented||event.isComposing||event.altKey||event.shiftKey||event.ctrlKey||event.metaKey)return;
  const target=event.target;
  if(!(target instanceof HTMLElement))return;
  const modal=activeEnterDialog(doc);
  if(!modal||!modal.contains(target))return;
  const button=explicitDefault(modal);
  if(!button)return;
  // Marked registration forms must not implicitly submit from their
  // single-line input. Keep textarea newlines and custom picker behavior.
  if(target instanceof HTMLInputElement&&target.form&&button.form===target.form&&button.type==='submit'&&!['button','submit','reset','checkbox','radio','file','range','color','date','time','month','week','datetime-local'].includes(target.type)){
   event.preventDefault();return;
  }
  if(target.closest(nativeOrInteractive)||!plainEnterKey(event))return;
  if(button.matches(':disabled,[aria-disabled="true"],[aria-busy="true"],[data-farmi-button="danger"]')||button.closest('[aria-busy="true"]'))return;
  event.preventDefault();
  button.click();
 };
 // Clicking the heading/empty dialog surface returns keyboard focus to the
 // window, without intercepting inputs, buttons, labels or text selection.
 const selectWindow=(event:MouseEvent)=>{
  const target=event.target;
  if(!(target instanceof HTMLElement)||target.closest(nativeOrInteractive+',label'))return;
  const modal=activeEnterDialog(doc);
  if(!modal||!modal.contains(target)||!explicitDefault(modal))return;
  if(target!==modal&&!target.closest('h1,h2,h3,header,[role="heading"],.modal-head,.modal-header,.dialog-head,.dialog-header,.customer-form-header,[data-farmi-drag-handle]'))return;
  if(doc.getSelection()?.isCollapsed===false)return;
  if(!modal.hasAttribute('tabindex'))modal.tabIndex=-1;
  modal.focus({preventScroll:true});
 };
 win.addEventListener('keydown',onEnter);
 doc.addEventListener('click',selectWindow,true);
 return()=>{observer.disconnect();win.removeEventListener('keydown',onEnter);doc.removeEventListener('click',selectWindow,true);};
}
