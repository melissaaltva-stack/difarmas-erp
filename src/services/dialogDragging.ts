// Shared screen-only mouse interaction for native and legacy modal windows.
import {resizeEdge,resizeDialogRect,moveDialogRect,type Edge,type DialogRect} from './dialogGeometry';
const MODAL='dialog,[aria-modal="true"],.modal,.modal-card,.product-edit-modal,.orders-pending-modal,.pos-cash-closure-modal,.pos-cash-movement-modal,.pos-receivables-modal';
const HEADER='.modal-head,.modal-header,.dialog-head,.dialog-header,.customer-form-header,.customer-detail-header,.inventory-detail-head,.invoice-history-heading,.invoice-ai-modal-header,.pos-receivables-modal-head,.pos-cash-closure-header,.pos-cash-movement-header,.medication-modal-header,.orders-pending-modal-header,.purchase-detail-heading,.purchase-pricing-header,.returns-modal-head,[data-farmi-drag-handle]';
const INTERACTIVE='button,input,textarea,select,option,a[href],label,[contenteditable="true"],[role="button"],[role="link"],[role="switch"],[role="checkbox"],[role="combobox"],[tabindex]:not([tabindex="-1"])';
type Gesture={modal:HTMLElement;handle:HTMLElement;pointer:number;x:number;y:number;rect:DialogRect;edge:Edge|null;moved:boolean};
const desktop=()=>window.matchMedia('screen and (min-width:761px) and (any-pointer:fine)').matches&&!window.matchMedia('(max-width:1000px) and (max-height:500px)').matches;
const offset=(el:HTMLElement,axis:'x'|'y')=>parseFloat(el.style.getPropertyValue('--farmi-drag-'+axis))||0;
function reset(modal:HTMLElement){
 for(const attr of ['data-farmi-moved','data-farmi-sized','data-farmi-dragging','data-farmi-resizing','data-farmi-resize-edge'])modal.removeAttribute(attr);
 for(const prop of ['--farmi-drag-x','--farmi-drag-y','--farmi-dialog-custom-width','--farmi-dialog-custom-height','--farmi-resize-cursor'])modal.style.removeProperty(prop);
 // This one older dialog has its own touch positioning handler.
 if(modal.matches('.sales-expiry-config-dialog'))for(const prop of ['inset','margin','left','top'])modal.style.removeProperty(prop);
}
function findModal(target:Element):HTMLElement|null{
 const modal=target.closest<HTMLElement>(MODAL);
 if(!modal||!modal.closest('#root .app')||modal.matches('.modal-backdrop,[class$="-backdrop"],[aria-modal="false"],dialog:not([open])'))return null;
 return modal;
}
function findHandle(target:Element,modal:HTMLElement):HTMLElement|null{
 const known=target.closest<HTMLElement>(HEADER);
 if(known&&modal.contains(known)&&findModal(known)===modal)return known;
 const header=target.closest<HTMLElement>('header');
 if(header&&header.parentElement===modal)return header;
 const id=modal.getAttribute('aria-labelledby')?.split(/\s+/)[0];
 const title=(id?document.getElementById(id):null)??modal.querySelector<HTMLElement>('h1,h2,h3');
 if(!title||!modal.contains(title)||findModal(title)!==modal)return null;
 const parent=title.parentElement;
 if(parent&&parent!==modal&&parent.parentElement===modal&&parent.contains(target))return parent;
 return title.contains(target)?title:null;
}
function cursor(edge:Edge){return edge+'-resize';}
function place(modal:HTMLElement,next:DialogRect,resize:boolean){
 if(resize){
  modal.setAttribute('data-farmi-sized','');
  modal.style.setProperty('--farmi-dialog-custom-width',next.width+'px');
  modal.style.setProperty('--farmi-dialog-custom-height',next.height+'px');
 }
 modal.setAttribute('data-farmi-moved','');
 // Read the new centered/flex/native dialog position after changing size.
 // Translate only by the difference; preserve its original CSS positioning.
 const current=modal.getBoundingClientRect();
 modal.style.setProperty('--farmi-drag-x',offset(modal,'x')+next.left-current.left+'px');
 modal.style.setProperty('--farmi-drag-y',offset(modal,'y')+next.top-current.top+'px');
}
export function installDialogDragging(){
 let gesture:Gesture|null=null,suppress:HTMLElement|null=null,hover:HTMLElement|null=null;
 const clearHover=()=>{if(hover){hover.removeAttribute('data-farmi-resize-edge');hover.style.removeProperty('--farmi-resize-cursor');hover=null;}};
 const finish=()=>{const current=gesture;gesture=null;if(!current)return;current.modal.removeAttribute('data-farmi-dragging');current.modal.removeAttribute('data-farmi-resizing');try{if(current.handle.hasPointerCapture(current.pointer))current.handle.releasePointerCapture(current.pointer);}catch{/* unmounted */}clearHover();};
 const setHover=(modal:HTMLElement,edge:Edge)=>{if(hover!==modal)clearHover();hover=modal;modal.setAttribute('data-farmi-resize-edge',edge);modal.style.setProperty('--farmi-resize-cursor',cursor(edge));};
 document.addEventListener('pointerdown',event=>{
  suppress=null;
  if(!desktop()||event.button!==0||event.pointerType!=='mouse'||!event.isPrimary||!(event.target instanceof Element))return;
  const target=event.target,modal=findModal(target);
  if(!modal||target.closest(INTERACTIVE))return;
  const rect=modal.getBoundingClientRect();
  if(rect.width<=0||rect.height<=0||event.clientX<rect.left||event.clientX>rect.right||event.clientY<rect.top||event.clientY>rect.bottom)return;
  const edge=resizeEdge(rect,event.clientX,event.clientY),handle=edge?modal:findHandle(target,modal);
  if(!handle)return;
  finish();gesture={modal,handle,pointer:event.pointerId,x:event.clientX,y:event.clientY,rect,edge,moved:false};
  try{handle.setPointerCapture(event.pointerId);}catch{gesture=null;return;}
  if(edge)setHover(modal,edge);
  // Prevent a local drag handler and the shared handler from both moving a window.
  event.preventDefault();event.stopPropagation();
 },true);
 document.addEventListener('pointermove',event=>{
  const current=gesture;
  if(!current){
   if(!desktop()||event.pointerType!=='mouse'||!(event.target instanceof Element)){clearHover();return;}
   const modal=findModal(event.target),edge=modal&&!event.target.closest(INTERACTIVE)?resizeEdge(modal.getBoundingClientRect(),event.clientX,event.clientY):null;
   if(modal&&edge)setHover(modal,edge);else clearHover();return;
  }
  if(event.pointerId!==current.pointer)return;
  if(!current.modal.isConnected||!(event.buttons&1)){finish();return;}
  const dx=event.clientX-current.x,dy=event.clientY-current.y;
  if(!current.moved&&Math.hypot(dx,dy)<4)return;
  current.moved=true;
  const w=document.documentElement.clientWidth,h=window.innerHeight;
  current.modal.setAttribute(current.edge?'data-farmi-resizing':'data-farmi-dragging','');
  const next=current.edge?resizeDialogRect(current.rect,current.edge,dx,dy,w,h):moveDialogRect(current.rect,dx,dy,w,h);
  place(current.modal,next,!!current.edge);
  event.preventDefault();event.stopPropagation();
 },true);
 document.addEventListener('pointerup',event=>{if(gesture?.pointer!==event.pointerId)return;if(gesture.moved){suppress=gesture.modal;event.preventDefault();event.stopPropagation();}finish();},true);
 document.addEventListener('pointercancel',event=>{if(gesture?.pointer===event.pointerId)finish();},true);
 document.addEventListener('lostpointercapture',event=>{if(gesture?.pointer===event.pointerId)finish();},true);
 document.addEventListener('click',event=>{const modal=suppress;suppress=null;if(modal&&event.target instanceof Node&&modal.contains(event.target)){event.preventDefault();event.stopPropagation();}},true);
 document.addEventListener('dblclick',event=>{
  if(!desktop()||!(event.target instanceof Element)||event.target.closest(INTERACTIVE))return;
  const modal=findModal(event.target);if(modal&&findHandle(event.target,modal)){finish();reset(modal);event.preventDefault();event.stopPropagation();}
 },true);
 // Keyboard reset is scoped to the current focused modal.
 document.addEventListener('keydown',event=>{
  if(!desktop()||!event.altKey||!event.shiftKey||event.key.toLowerCase()!=='r'||!(event.target instanceof Element))return;
  const modal=findModal(event.target);if(modal){finish();reset(modal);event.preventDefault();event.stopPropagation();}
 },true);
 document.addEventListener('close',event=>{if(event.target instanceof HTMLDialogElement&&!event.target.open){if(gesture?.modal===event.target)finish();if(hover===event.target)clearHover();reset(event.target);}},true);
 window.addEventListener('blur',()=>{finish();clearHover();});
 window.addEventListener('resize',()=>{finish();clearHover();document.querySelectorAll<HTMLElement>('[data-farmi-moved],[data-farmi-sized]').forEach(reset);});
}
