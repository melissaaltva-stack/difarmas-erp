import {useEffect,useId,useMemo,useRef,useState} from 'react';
import {ChevronDown,Check,Plus,Search} from 'lucide-react';
import type {Supplier} from '../domain/types';

const normalize=(value:string)=>value.normalize('NFD').replace(/[\u0300-\u036f]/g,'').trim().toLocaleLowerCase('es-HN');
type Option={name:string;detail:string;search:string};
export function ProductSupplierPicker({suppliers,value,onChange,disabled=false,onRegister}:{suppliers:Supplier[];value:string;onChange:(name:string)=>void;disabled?:boolean;onRegister?:()=>void}){
 const id=useId(),listId=id+'-options';
 const [open,setOpen]=useState(false),[query,setQuery]=useState<string|null>(null),[active,setActive]=useState(-1);
 const input=useRef<HTMLInputElement>(null),list=useRef<HTMLDivElement>(null);
 const options=useMemo(()=>{
  const seen=new Set<string>(),rows:Option[]=[];
  for(const s of [...suppliers].filter(s=>s.active!==false&&s.name.trim()).sort((a,b)=>a.name.localeCompare(b.name,'es-HN'))){
   const key=normalize(s.name);if(seen.has(key))continue;seen.add(key);
   const detail=[s.code,s.rtn,s.phone].filter(Boolean).join(' · ');
   rows.push({name:s.name,detail,search:normalize([s.name,detail].join(' '))});
  }
  if(value.trim()&&!seen.has(normalize(value)))rows.unshift({name:value,detail:'Proveedor actual (fuera del registro activo)',search:normalize(value)});
  return rows;
 },[suppliers,value]);
 const matches=useMemo(()=>options.filter(o=>!query||o.search.includes(normalize(query))),[options,query]);
 const choices:Option[]=[{name:'',detail:'',search:''},...matches];
 const close=()=>{setOpen(false);setQuery(null);setActive(-1);};
 const select=(name:string)=>{onChange(name);close();};
 useEffect(()=>{if(disabled){setOpen(false);setQuery(null);setActive(-1);}},[disabled]);
 useEffect(()=>{if(open&&active>=0)list.current?.querySelector('[data-option-index="'+active+'"]')?.scrollIntoView({block:'nearest'});},[active,open]);
 return <div className="product-supplier-field product-supplier-picker" onBlur={e=>{if(!e.currentTarget.contains(e.relatedTarget))close();}}>
  <label htmlFor={id}>Proveedor</label>
  <div className="product-supplier-control">
   <div className="product-supplier-combobox">
    <Search size={15} aria-hidden="true"/>
    <input ref={input} id={id} type="text" role="combobox" aria-autocomplete="list" aria-expanded={open} aria-controls={listId} aria-activedescendant={open&&active>=0?listId+'-'+active:undefined} value={query??value} placeholder="Buscar proveedor..." autoComplete="off" disabled={disabled}
     onFocus={()=>setOpen(true)} onChange={e=>{setQuery(e.target.value);setOpen(true);setActive(-1);}}
     onKeyDown={e=>{if(e.key==='Escape'){e.preventDefault();e.stopPropagation();close();}else if(e.key==='ArrowDown'||e.key==='ArrowUp'){e.preventDefault();setOpen(true);setActive(i=>e.key==='ArrowDown'?Math.min(choices.length-1,i+1):Math.max(0,i<0?choices.length-1:i-1));}else if(e.key==='Enter'&&open){e.preventDefault();const choice=active>=0?choices[active]:matches.length===1?matches[0]:undefined;if(choice)select(choice.name);}}}/>
    <button type="button" className="product-supplier-toggle" aria-label={open?'Cerrar lista de proveedores':'Mostrar proveedores'} disabled={disabled} onMouseDown={e=>e.preventDefault()} onClick={()=>{if(open)close();else{input.current?.focus();setOpen(true);}}}><ChevronDown size={16} aria-hidden="true"/></button>
   </div>
   <button type="button" className="primary" aria-label="Nuevo proveedor" title={onRegister?'Nuevo proveedor':'Tu usuario no puede registrar proveedores'} disabled={disabled||!onRegister} onClick={()=>{close();onRegister?.();}}><Plus size={16} aria-hidden="true"/></button>
  </div>
  {open&&<div ref={list} id={listId} className="product-supplier-options" role="listbox" aria-label="Proveedores registrados">
   {choices.map((o,i)=><div key={o.name||'none'} id={listId+'-'+i} data-option-index={i} role="option" aria-selected={normalize(o.name)===normalize(value)} className={'product-supplier-option'+(active===i?' keyboard-active':'')} onMouseDown={e=>e.preventDefault()} onClick={()=>select(o.name)}><span><strong>{o.name||'Sin proveedor'}</strong>{o.detail&&<small>{o.detail}</small>}</span>{normalize(o.name)===normalize(value)&&<Check size={15} aria-hidden="true"/>}</div>)}
   {!matches.length&&<p className="product-supplier-empty">No se encontraron proveedores. {onRegister?'Puedes registrar uno con el botón +.':''}</p>}
  </div>}
 </div>;
}
