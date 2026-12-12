// Desktop enhancement of the actual native select; no replacement of the
// form control, option values, disabled rules, validation or React handlers.
import {filterDropdownOptions,moveDropdownIndex,dropdownPlacement,dropdownKind,type DropdownOption} from './dropdownModel';
const eligible=(el:EventTarget|null):el is HTMLSelectElement=>el instanceof HTMLSelectElement&&!!el.closest('#root .app')&&!el.matches(':disabled,[multiple],[data-native-select]')&&el.size<=1&&!el.closest('[inert]')&&el.getClientRects().length>0;
const desktop=()=>window.matchMedia('(min-width:761px) and (hover:hover) and (pointer:fine)').matches;
const read=(select:HTMLSelectElement):DropdownOption[]=>Array.from(select.options,(o,index)=>{
 const group=o.parentElement instanceof HTMLOptGroupElement?o.parentElement:null;
 return {index,label:o.label,value:o.value,group:group?.label??'',disabled:o.disabled||!!group?.disabled,hidden:Boolean(o.hidden||group?.hidden)};
});
const make=<K extends keyof HTMLElementTagNameMap>(tag:K,cls:string)=>{const el=document.createElement(tag);el.className=cls;return el;};
let sequence=0;
export function installFarmiDropdown(){
 if(typeof HTMLElement.prototype.showPopover!=='function')return;
 let active:{select:HTMLSelectElement;popup:HTMLElement;close:(focus?:boolean)=>void;position:()=>void}|null=null;
 function open(select:HTMLSelectElement):boolean{
  if(active?.select===select){active.close(true);return true;}
  active?.close(false);
  if(!eligible(select)||!desktop())return false;
  const initial=read(select);if(!initial.some(o=>!o.hidden))return false;
  const id='farmi-dropdown-'+(++sequence);
  const popup=make('div','farmi-dropdown-popup');popup.setAttribute('popover','manual');popup.id=id;
  const label=select.getAttribute('aria-label')||Array.from(select.labels??[]).map(l=>l.textContent?.trim()??'').filter(Boolean).join(' ')||'Seleccionar opción';
  const list=make('div','farmi-dropdown-list');list.id=id+'-list';list.setAttribute('role','listbox');list.setAttribute('aria-label',label);
  const kind=dropdownKind(select.id+' '+label);
  const searchable=initial.filter(o=>!o.hidden).length>7;
  const search=searchable?make('input','farmi-dropdown-search'):null;
  if(search){search.type='search';search.placeholder='Buscar opción...';search.autocomplete='off';search.setAttribute('role','combobox');search.setAttribute('aria-label','Buscar en '+label);search.setAttribute('aria-expanded','true');search.setAttribute('aria-autocomplete','list');search.setAttribute('aria-controls',list.id);const wrap=make('div','farmi-dropdown-search-wrap');wrap.append(search);popup.append(wrap);}
  else{list.tabIndex=-1;}
  popup.append(list);
  let rows:DropdownOption[]=[],current=select.selectedIndex,closed=false;
  const host=select.closest('dialog[open]')??select.closest('#root .app');
  if(!host)return false;
  host.append(popup);
  const oldExpanded=select.getAttribute('aria-expanded'),oldControls=select.getAttribute('aria-controls');
  const restore=(name:string,value:string|null)=>{if(value===null)select.removeAttribute(name);else select.setAttribute(name,value);};
  const paint=()=>{
   for(const node of list.querySelectorAll<HTMLElement>('[role="option"]'))node.classList.toggle('is-active',Number(node.dataset.optionIndex)===current);
   const item=list.querySelector<HTMLElement>('[data-option-index="'+current+'"]');
   const target=search??list;
   if(item){target.setAttribute('aria-activedescendant',item.id);const r=item.getBoundingClientRect(),l=list.getBoundingClientRect();if(r.top<l.top)list.scrollTop-=l.top-r.top;else if(r.bottom>l.bottom)list.scrollTop+=r.bottom-l.bottom;}else target.removeAttribute('aria-activedescendant');
  };
  function choose(index:number){
   const item=read(select).find(o=>o.index===index);
   if(!eligible(select)||!item||item.disabled||item.hidden)return;
   const previous=select.selectedIndex;
   close(true);
   if(previous===index)return;
   select.selectedIndex=index;
   select.dispatchEvent(new Event('input',{bubbles:true}));
   select.dispatchEvent(new Event('change',{bubbles:true}));
  }
  function render(){
   rows=filterDropdownOptions(read(select),search?.value??'');list.replaceChildren();
   let lastGroup='';
   for(const o of rows){
    if(o.group!==lastGroup){lastGroup=o.group;if(o.group){const heading=make('div','farmi-dropdown-group');heading.textContent=o.group;heading.setAttribute('role','presentation');list.append(heading);}}
    const button=make('button','farmi-dropdown-option');button.type='button';button.id=id+'-option-'+o.index;button.dataset.optionIndex=String(o.index);
    button.setAttribute('role','option');button.setAttribute('aria-selected',String(o.index===select.selectedIndex));button.disabled=o.disabled;button.tabIndex=-1;
    if(kind){const icon=make('span','farmi-dropdown-option-icon');icon.dataset.kind=kind;icon.setAttribute('aria-hidden','true');button.append(icon);}
    const text=make('span','farmi-dropdown-option-label');text.textContent=o.label||'—';button.append(text);
    if(o.index===select.selectedIndex){const check=make('span','farmi-dropdown-check');check.textContent='✓';check.setAttribute('aria-hidden','true');button.append(check);}
    button.addEventListener('click',()=>choose(o.index));list.append(button);
   }
   if(!rows.length){const empty=make('div','farmi-dropdown-empty');empty.textContent='No se encontraron opciones';empty.setAttribute('role','status');list.append(empty);}
   if(!rows.some(o=>o.index===current&&!o.disabled))current=rows.find(o=>!o.disabled)?.index??-1;
   paint();
  }
  function position(){
   if(closed)return;
   if(!eligible(select)||!desktop()){close(false);return;}
   const r=select.getBoundingClientRect(),vw=document.documentElement.clientWidth,vh=window.innerHeight;
   if(r.bottom<0||r.top>vh||r.right<0||r.left>vw){close(false);return;}
   const p=dropdownPlacement(r,vw,vh);
   if(p.maxHeight<40){close(false);return;}
   Object.assign(popup.style,{left:p.left+'px',top:p.top+'px',width:p.width+'px',maxHeight:p.maxHeight+'px'});
   // Above the anchor, use the actual measured height rather than leaving a gap.
   if(p.up)popup.style.top=Math.max(8,r.top-4-popup.getBoundingClientRect().height)+'px';
  }
  const outside=(e:PointerEvent)=>{if(e.target instanceof Node&&!popup.contains(e.target)&&!select.contains(e.target))close(false);};
  const focusOutside=(e:FocusEvent)=>{if(e.target instanceof Node&&!popup.contains(e.target)&&e.target!==select)close(false);};
  const scroll=(e:Event)=>{if(e.target instanceof Node&&popup.contains(e.target))return;position();};
  const key=(e:KeyboardEvent)=>{
   if(e.key==='Escape'){e.preventDefault();e.stopPropagation();close(true);return;}
   if(e.key==='Tab'){close(true);return;}
   const indices=rows.filter(o=>!o.disabled).map(o=>o.index);
   if(e.key==='ArrowDown'||e.key==='ArrowUp'||(!search&&(e.key==='Home'||e.key==='End'))){
    e.preventDefault();e.stopPropagation();current=e.key==='Home'?(indices[0]??-1):e.key==='End'?(indices[indices.length-1]??-1):moveDropdownIndex(indices,current,e.key==='ArrowDown'?1:-1);paint();
   }else if(e.key==='Enter'||(!search&&e.key===' ')){e.preventDefault();e.stopPropagation();if(current>=0)choose(current);}
  };
  const observer=new MutationObserver(()=>{if(!eligible(select))close(false);else{render();position();}});
  const disconnect=new MutationObserver(()=>{if(!select.isConnected||!eligible(select))close(false);});
  function close(focus=false){
   if(closed)return;closed=true;
   observer.disconnect();disconnect.disconnect();
   document.removeEventListener('pointerdown',outside,true);document.removeEventListener('focusin',focusOutside,true);window.removeEventListener('resize',position);document.removeEventListener('scroll',scroll,true);
   select.removeEventListener('change',closeOnChange);select.removeAttribute('data-farmi-dropdown-open');restore('aria-expanded',oldExpanded);restore('aria-controls',oldControls);
   if(active?.select===select)active=null;
   try{popup.hidePopover();}catch{/* already closed by browser */}
   popup.remove();if(focus&&select.isConnected&&!select.disabled)select.focus({preventScroll:true});
  }
  const closeOnChange=()=>close(false);
  active={select,popup,close,position};
  try{popup.showPopover();}catch{close(false);return false;}
  select.setAttribute('data-farmi-dropdown-open','true');select.setAttribute('aria-expanded','true');select.setAttribute('aria-controls',list.id);
  document.addEventListener('pointerdown',outside,true);document.addEventListener('focusin',focusOutside,true);window.addEventListener('resize',position);document.addEventListener('scroll',scroll,true);
  select.addEventListener('change',closeOnChange);popup.addEventListener('keydown',key);search?.addEventListener('input',()=>{current=-1;render();position();});
  observer.observe(select,{subtree:true,childList:true,characterData:true,attributes:true,attributeFilter:['disabled','hidden','label','value','selected']});
  disconnect.observe(document.body,{subtree:true,childList:true});render();position();
  if(!closed){(search??list).focus({preventScroll:true});paint();}
  return !closed;
 }
 // Native mobile/assistive technology controls and multiple selection stay native.
 document.addEventListener('mousedown',e=>{
  if(e.button!==0||!desktop()||!eligible(e.target))return;
  e.target.focus({preventScroll:true});if(open(e.target))e.preventDefault();
 },true);
 document.addEventListener('keydown',e=>{
  if(!desktop()||!eligible(e.target)||e.ctrlKey||e.metaKey||e.shiftKey)return;
  if(e.key===' '||e.key==='Enter'||(e.altKey&&e.key==='ArrowDown')){if(open(e.target)){e.preventDefault();e.stopPropagation();}}
 },true);
 window.addEventListener('blur',()=>active?.close(false));
}
