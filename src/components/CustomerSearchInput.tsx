import {FarmiInput} from './FarmiFields';
import {nextComboOption} from '../services/comboboxNavigation';
import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { Search, UserPlus } from 'lucide-react';
import type { Customer } from '../domain/types';

type Props = {
 customers: Customer[];
 query: string;
 onQueryChange: (value:string)=>void;
 open: boolean;
 onOpenChange: (open:boolean)=>void;
 onSelect: (customer:Customer|null)=>void;
 onRegisterNew?: ()=>void;
 onUseUnregistered?: (name:string)=>void;
 disabled?: boolean;
 id: string;
 placeholder?: string;
 label?: string;
 includeConsumerFinal?: boolean;
 children?: ReactNode;
};

const normalize=(value:string)=>value.normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLocaleLowerCase('es').replace(/[^a-z0-9]/g,'');

export function CustomerSearchInput({customers,query,onQueryChange,open,onOpenChange,onSelect,onRegisterNew,onUseUnregistered,id,placeholder='Buscar por nombre, código o RTN',includeConsumerFinal=false,disabled=false,label,children}:Props){
 const matches=useMemo(()=>{
  const needle=normalize(query);
  return customers.filter(customer=>customer.active!==false)
   .filter(customer=>!needle||[customer.name,customer.code??'',customer.rtn??'',customer.documentNumber??''].some(value=>normalize(value).includes(needle)))
   .slice(0,8);
 },[customers,query]);
 const showConsumerFinal=includeConsumerFinal&&(!normalize(query)||normalize('Consumidor Final').includes(normalize(query))||normalize(query).includes(normalize('Consumidor Final')));
 const occasionalName=onUseUnregistered&&query.trim()&&normalize(query)!==normalize('Consumidor Final')&&!matches.some(customer=>normalize(customer.name)===normalize(query))?query.trim():'';
 const [keyboardId,setKeyboardId]=useState<string|null>(null);
 const consumerId=id+'-consumer';
 const customerId=(customer:Customer)=>id+'-customer-'+customer.id;
 const occasionalId=id+'-unregistered';
 const optionIds=[...(showConsumerFinal?[consumerId]:[]),...matches.map(customerId),...(occasionalName?[occasionalId]:[])];
 const activeId=open&&keyboardId&&optionIds.includes(keyboardId)?keyboardId:undefined;
 const close=()=>{setKeyboardId(null);onOpenChange(false);};
 const choose=(optionId:string)=>{
  if(optionId===consumerId)onSelect(null);
  else if(optionId===occasionalId&&occasionalName&&onUseUnregistered)onUseUnregistered(occasionalName);
  else {const selected=matches.find(customer=>customerId(customer)===optionId);if(selected)onSelect(selected);}
  close();
 };
 useEffect(()=>{
  if(!open||!activeId)return;
  const menu=document.getElementById(id+'-results'),option=document.getElementById(activeId);
  if(!menu||!option)return;
  const bounds=menu.getBoundingClientRect(),row=option.getBoundingClientRect();
  if(row.bottom>bounds.bottom)menu.scrollTop+=row.bottom-bounds.bottom;
  else if(row.top<bounds.top)menu.scrollTop-=bounds.top-row.top;
 },[open,activeId,id]);
 return <div className="invoice-customer-select-row customer-search-row">
  <div className="customer-search-picker">
   {label&&<label className="field-label" htmlFor={id}>{label}</label>}
   <div className="invoice-search customer-search-control">
    <Search size={17}/>
    <FarmiInput id={id} type="text" autoComplete="off" role="combobox" aria-autocomplete="list" aria-expanded={open} aria-controls={open?id+'-results':undefined} value={query} placeholder={placeholder} disabled={disabled}
     aria-activedescendant={activeId}
     onFocus={()=>{setKeyboardId(null);onOpenChange(true);}} onBlur={close} onChange={event=>{setKeyboardId(null);onQueryChange(event.target.value);onOpenChange(true);}}
     onKeyDown={event=>{
      if(event.nativeEvent.isComposing||event.metaKey||event.ctrlKey||event.altKey)return;
      if(event.key==='Escape'&&open){event.preventDefault();event.stopPropagation();close();return;}
      if(event.key==='ArrowDown'||event.key==='ArrowUp'){
       if(!optionIds.length)return;
       event.preventDefault();onOpenChange(true);
       setKeyboardId(nextComboOption(optionIds,activeId,event.key==='ArrowDown'?1:-1)??null);return;
      }
      if(event.key==='Enter'&&open){
       if(activeId){event.preventDefault();choose(activeId);}
       else if(occasionalName&&onUseUnregistered){event.preventDefault();choose(occasionalId);}
       else if(!onRegisterNew&&matches.length===1){event.preventDefault();choose(customerId(matches[0]));}
      }
     }}/>
   </div>
   {open&&<div id={id+'-results'} className="customer-search-results" role="listbox" aria-label="Clientes encontrados">
    {showConsumerFinal&&<button type="button" role="option" id={consumerId} tabIndex={-1} data-keyboard-active={activeId===consumerId?true:undefined} aria-selected={activeId?activeId===consumerId:normalize(query)===normalize('Consumidor Final')} className="customer-search-option" onMouseDown={event=>event.preventDefault()} onClick={()=>choose(consumerId)}>
     <strong>Consumidor Final</strong><small>Cliente sin registro</small>
    </button>}
    {matches.map(customer=><button type="button" role="option" id={customerId(customer)} tabIndex={-1} data-keyboard-active={activeId===customerId(customer)?true:undefined} aria-selected={activeId?activeId===customerId(customer):normalize(query)===normalize(customer.name)} className="customer-search-option" key={customer.id} onMouseDown={event=>event.preventDefault()} onClick={()=>choose(customerId(customer))}>
     <strong>{customer.name}</strong>
     <small>{[customer.code?'Código: '+customer.code:'',customer.rtn?'RTN: '+customer.rtn:''].filter(Boolean).join(' · ')||'Cliente registrado'}</small>
    </button>)}
    {occasionalName&&onUseUnregistered&&<button type="button" role="option" id={occasionalId} tabIndex={-1} data-keyboard-active={activeId===occasionalId?true:undefined} aria-selected={activeId===occasionalId} className="customer-search-option" onMouseDown={event=>event.preventDefault()} onClick={()=>choose(occasionalId)}>
     <strong>Usar nombre sin registrar</strong><small>{occasionalName} · Solo en esta factura</small>
    </button>}
    {!occasionalName&&!showConsumerFinal&&matches.length===0&&<div className="customer-search-empty">{onRegisterNew?'No se encontraron clientes. Puedes registrar uno nuevo.':'No se encontraron clientes activos.'}</div>}
   </div>}
  </div>
  {onRegisterNew&&<button data-farmi-action="confirm" className="icon-btn register-customer-icon" type="button" aria-label="Registrar nuevo cliente" title="Registrar nuevo cliente" onMouseDown={event=>event.preventDefault()} onClick={()=>{onOpenChange(false);onRegisterNew();}}><UserPlus size={17}/></button>}
  {children}
 </div>;
}
