// Delegated desktop dialog dragging. Keep document flow, modal focus and
// existing open/close semantics unchanged; no business or persistence writes.
const MODAL = 'dialog,[role="dialog"],.modal,.modal-card,.product-edit-modal,.orders-pending-modal,.pos-cash-closure-modal,.pos-cash-movement-modal,.pos-receivables-modal';
const HEADER = '.modal-head,.modal-header,.dialog-head,.dialog-header,.customer-form-header,.customer-detail-header,.inventory-detail-head,.invoice-history-heading,.invoice-ai-modal-header,.pos-receivables-modal-head,.pos-cash-closure-header,.pos-cash-movement-header,.medication-modal-header,.orders-pending-modal-header,.purchase-detail-heading,.purchase-pricing-header,.returns-modal-head,[data-farmi-drag-handle]';
const INTERACTIVE = 'button,input,textarea,select,option,a[href],label,[contenteditable="true"],[role="button"],[role="link"],[role="switch"],[role="checkbox"],[role="combobox"],[tabindex]:not([tabindex="-1"])';
type Drag = { modal: HTMLElement; handle: HTMLElement; pointer: number; x: number; y: number; offsetX: number; offsetY: number; rect: DOMRect; moved: boolean };
const margin = 8;
const clamp = (value:number,min:number,max:number) => Math.min(Math.max(value,Math.min(min,max)),Math.max(min,max));
function reset(modal:HTMLElement){
 modal.removeAttribute('data-farmi-moved');
 modal.style.removeProperty('--farmi-drag-x');
 modal.style.removeProperty('--farmi-drag-y');
}
function findModal(target:Element):HTMLElement|null {
 const modal=target.closest<HTMLElement>(MODAL);
 return modal && modal.closest('#root .app') && !modal.matches('.modal-backdrop,[class$="-backdrop"]') ? modal : null;
}
function findHandle(target:Element,modal:HTMLElement):HTMLElement|null {
 const known=target.closest<HTMLElement>(HEADER);
 if(known&&modal.contains(known)&&findModal(known)===modal)return known;
 const header=target.closest<HTMLElement>('header');
 if(header&&header.parentElement===modal)return header;
 // Some legacy dialogs have only a title, without a standard header class.
 const id=modal.getAttribute('aria-labelledby')?.split(/\s+/)[0];
 const title=(id?document.getElementById(id):null)??modal.querySelector<HTMLElement>('h1,h2,h3');
 if(!title||!modal.contains(title)||findModal(title)!==modal)return null;
 const parent=title.parentElement;
 if(parent&&parent!==modal&&parent.parentElement===modal&&parent.contains(target))return parent;
 return title.contains(target)?title:null;
}
export function installDialogDragging(){
 let drag:Drag|null=null;
 let suppress:HTMLElement|null=null;
 const finish=()=>{
  const current=drag;drag=null;
  if(!current)return;
  current.modal.removeAttribute('data-farmi-dragging');
  if(current.handle.hasPointerCapture(current.pointer))current.handle.releasePointerCapture(current.pointer);
 };
 document.addEventListener('pointerdown',event=>{
  suppress=null;
  if(event.button!==0||event.pointerType!=='mouse'||!event.isPrimary||!(event.target instanceof Element))return;
  const target=event.target;
  const modal=findModal(target);
  if(!modal||target.closest(INTERACTIVE))return;
  const handle=findHandle(target,modal);
  if(!handle)return;
  const rect=modal.getBoundingClientRect();
  if(rect.width<=0||rect.height<=0)return;
  finish();
  drag={modal,handle,pointer:event.pointerId,x:event.clientX,y:event.clientY,offsetX:parseFloat(modal.style.getPropertyValue('--farmi-drag-x'))||0,offsetY:parseFloat(modal.style.getPropertyValue('--farmi-drag-y'))||0,rect,moved:false};
  try{handle.setPointerCapture(event.pointerId);}catch{drag=null;return;}
  event.preventDefault();
 },true);
 document.addEventListener('pointermove',event=>{
  const current=drag;if(!current||event.pointerId!==current.pointer)return;
  if(!current.modal.isConnected||!(event.buttons&1)){finish();return;}
  const dx=event.clientX-current.x,dy=event.clientY-current.y;
  if(!current.moved&&Math.hypot(dx,dy)<4)return;
  current.moved=true;
  const r=current.rect,w=document.documentElement.clientWidth,h=window.innerHeight;
  // A normal-sized window stays entirely inside the screen. Oversized
  // legacy windows keep their title and at least part of the window visible.
  const minX=r.width<=w-2*margin?margin-r.left:Math.min(96,r.width)-r.right;
  const maxX=r.width<=w-2*margin?w-margin-r.right:w-Math.min(96,r.width)-r.left;
  const minY=margin-r.top;
  const maxY=r.height<=h-2*margin?h-margin-r.bottom:h-48-r.top;
  current.modal.style.setProperty('--farmi-drag-x',clamp(dx,minX,maxX)+current.offsetX+'px');
  current.modal.style.setProperty('--farmi-drag-y',clamp(dy,minY,maxY)+current.offsetY+'px');
  current.modal.setAttribute('data-farmi-moved','');
  current.modal.setAttribute('data-farmi-dragging','');
  event.preventDefault();
 },true);
 document.addEventListener('pointerup',event=>{
  if(!drag||event.pointerId!==drag.pointer)return;
  if(drag.moved)suppress=drag.modal;
  finish();
 },true);
 document.addEventListener('pointercancel',event=>{if(drag?.pointer===event.pointerId)finish();},true);
 document.addEventListener('lostpointercapture',event=>{if(drag?.pointer===event.pointerId)finish();},true);
 document.addEventListener('click',event=>{
  if(!suppress)return;
  const modal=suppress;suppress=null;
  if(event.target instanceof Node&&modal.contains(event.target)){event.preventDefault();event.stopPropagation();}
 },true);
 document.addEventListener('close',event=>{
  if(event.target instanceof HTMLDialogElement&&!event.target.open){if(drag?.modal===event.target)finish();reset(event.target);}
 },true);
 window.addEventListener('blur',finish);
 window.addEventListener('resize',()=>{finish();document.querySelectorAll<HTMLElement>('[data-farmi-moved]').forEach(reset);});
}
