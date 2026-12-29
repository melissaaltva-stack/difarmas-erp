import {useId,useLayoutEffect,useMemo,useRef,useState} from 'react';
import {UserPlus,ChevronDown} from 'lucide-react';
import {FarmiInput} from './FarmiFields';
import {FarmiButton} from './FarmiButton';
import {directoryMatches} from '../services/directorySearch';
import {nextComboOption} from '../services/comboboxNavigation';
import {dropdownPlacement} from '../services/dropdownModel';
import type {Supplier} from '../domain/types';
import './PurchaseSupplierInput.css';

const nameKey=(text:string)=>text.trim().toLocaleLowerCase('es-HN');
type Props={suppliers:Supplier[];value:string;onChange:(value:string)=>void;onSelect:(supplier:Supplier)=>void;onCreate:()=>void;disabled:boolean};
export function PurchaseSupplierInput({suppliers,value,onChange,onSelect,onCreate,disabled}:Props){
 const id=useId(),listId=id+'-list',root=useRef<HTMLDivElement>(null),input=useRef<HTMLInputElement>(null),menu=useRef<HTMLDivElement>(null);
 const [open,setOpen]=useState(false),[showAll,setShowAll]=useState(false),[highlight,setHighlight]=useState<string|null>(null);
 const selected=suppliers.find(s=>s.active&&nameKey(s.name)===nameKey(value));
 const matches=useMemo(()=>suppliers.filter(s=>s.active&&directoryMatches([s.code,s.name,s.contact,s.rtn],showAll?'':value)),[suppliers,value,showAll]);
 const optionId=(supplier:Supplier)=>id+'-supplier-'+supplier.id;
 const choices=matches.map(optionId),active=open&&highlight&&choices.includes(highlight)?highlight:undefined;
 const close=()=>{setOpen(false);setHighlight(null);setShowAll(false);};
 const reveal=()=>{if(disabled||open)return;setShowAll(Boolean(selected));setHighlight(null);setOpen(true);};
 const choose=(supplier:Supplier)=>{onSelect(supplier);close();};
 // A top-layer popover is anchored to the input, not clipped by cards or scroll
 // containers. Keyboard focus remains on the native combobox.
 useLayoutEffect(()=>{
  if(!open||disabled){if(disabled&&open)close();return;}
  const field=input.current,popup=menu.current,container=root.current;
  if(!field||!popup||!container)return;
  if(typeof popup.showPopover==='function'){try{popup.showPopover();}catch{/* fixed-position fallback */}}
  const position=()=>{
   const r=field.getBoundingClientRect(),vh=Math.min(window.innerHeight,window.visualViewport?.height??window.innerHeight);
   if(r.bottom<0||r.top>vh||!field.getClientRects().length){close();return;}
   const vw=document.documentElement.clientWidth;
   const place=dropdownPlacement({...r,left:r.left,top:r.top,right:r.right,bottom:r.bottom,width:Math.max(r.width,Math.min(340,vw-16))},vw,vh,300);
   if(place.maxHeight<34){close();return;}
   Object.assign(popup.style,{left:place.left+'px',top:place.top+'px',width:place.width+'px',maxHeight:place.maxHeight+'px'});
   if(place.up)popup.style.top=Math.max(8,r.top-4-popup.getBoundingClientRect().height)+'px';
  };
  const outside=(event:PointerEvent)=>{if(event.target instanceof Node&&!container.contains(event.target))close();};
  const focusOutside=(event:FocusEvent)=>{if(event.target instanceof Node&&!container.contains(event.target))close();};
  const scroll=(event:Event)=>{if(event.target instanceof Node&&popup.contains(event.target))return;position();};
  position();const observer=new ResizeObserver(position);observer.observe(popup);observer.observe(field);window.addEventListener('resize',position);window.visualViewport?.addEventListener('resize',position);
  document.addEventListener('scroll',scroll,true);document.addEventListener('pointerdown',outside,true);document.addEventListener('focusin',focusOutside,true);
  return ()=>{observer.disconnect();window.removeEventListener('resize',position);window.visualViewport?.removeEventListener('resize',position);document.removeEventListener('scroll',scroll,true);document.removeEventListener('pointerdown',outside,true);document.removeEventListener('focusin',focusOutside,true);try{popup.hidePopover?.();}catch{/* already hidden */}};
 },[open,disabled]);
 useLayoutEffect(()=>{
  if(!active||!menu.current)return;
  const row=document.getElementById(active);if(!row)return;
  const r=row.getBoundingClientRect(),box=menu.current.getBoundingClientRect();
  if(r.bottom>box.bottom)menu.current.scrollTop+=r.bottom-box.bottom;
  else if(r.top<box.top)menu.current.scrollTop-=box.top-r.top;
 },[active]);
 return <div className="purchase-supplier-label" ref={root}>
  <label htmlFor={id}>Proveedor</label>
  <div className="purchase-supplier-field">
   <div className="purchase-supplier-search-wrap">
    <FarmiInput id={id} ref={input} type="text" role="combobox" autoComplete="off" aria-label="Buscar proveedor" aria-autocomplete="list" aria-expanded={open} aria-controls={open?listId:undefined} aria-activedescendant={active} value={value} title={value||undefined} disabled={disabled} placeholder="Buscar proveedor..."
     onFocus={reveal} onClick={reveal} onChange={e=>{setShowAll(false);setHighlight(null);onChange(e.target.value);setOpen(true);}}
     onKeyDown={e=>{
      if(e.nativeEvent.isComposing||e.ctrlKey||e.metaKey||e.altKey)return;
      if(e.key==='Escape'&&open){e.preventDefault();e.stopPropagation();close();return;}
      if(e.key==='Tab'){close();return;}
      if(e.key==='ArrowDown'||e.key==='ArrowUp'){
       e.preventDefault();e.stopPropagation();
       const nextChoices=!open&&selected?suppliers.filter(s=>s.active).map(optionId):choices;
       reveal();setHighlight(nextComboOption(nextChoices,active,e.key==='ArrowDown'?1:-1)??null);return;
      }
      if(e.key==='Enter'&&open){
       e.preventDefault();e.stopPropagation();const target=active?matches.find(s=>optionId(s)===active):matches.length===1?matches[0]:matches.find(s=>selected?.id===s.id);
       if(target)choose(target);
      }
     }}/>
    <button type="button" className="purchase-supplier-expand" title="Mostrar proveedores" aria-label="Mostrar proveedores" tabIndex={-1} disabled={disabled} onMouseDown={e=>e.preventDefault()} onClick={()=>{if(open)close();else{input.current?.focus({preventScroll:true});setShowAll(true);setOpen(true);}}}><ChevronDown size={14}/></button>
   </div>
   <FarmiButton variant="secondary" actionTone="none" type="button" aria-label="Nuevo proveedor" title="Nuevo proveedor" className="secondary purchase-new-supplier-icon" disabled={disabled} onClick={()=>{close();onCreate();}}><UserPlus size={16}/><span>Proveedor</span></FarmiButton>
  </div>
  {open&&<div ref={menu} popover="manual" className="purchase-supplier-results purchase-supplier-popover" id={listId} role="listbox" aria-label="Proveedores encontrados">
   {matches.map(item=><button type="button" role="option" tabIndex={-1} id={optionId(item)} aria-selected={active?active===optionId(item):selected?.id===item.id} key={item.id} onMouseDown={e=>e.preventDefault()} onClick={()=>choose(item)}><strong>{item.name}</strong><small>{[item.code?'Código: '+item.code:'',item.rtn?'RTN: '+item.rtn:'',item.contact].filter(Boolean).join(' · ')||'Proveedor registrado'}</small></button>)}
   {!matches.length&&<div className="purchase-supplier-no-results" role="status">No se encontraron proveedores activos. Puedes registrar uno nuevo.</div>}
  </div>}
  {value.trim()&&suppliers.length>0&&!selected&&<small className="purchase-supplier-hint" role="status">Selecciona un proveedor activo de la lista.</small>}
 </div>;
}
