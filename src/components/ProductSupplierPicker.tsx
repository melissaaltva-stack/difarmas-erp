import {FarmiSelect} from './FarmiFields';
import {FarmiButton} from './FarmiButton';
import {useId,useMemo} from 'react';
import {Plus} from 'lucide-react';
import type {Supplier} from '../domain/types';

const normalize=(value:string)=>value.normalize('NFD').replace(/[\u0300-\u036f]/g,'').trim().toLocaleLowerCase('es-HN');
export function ProductSupplierPicker({suppliers,value,onChange,disabled=false,onRegister}:{suppliers:Supplier[];value:string;onChange:(name:string)=>void;disabled?:boolean;onRegister?:()=>void}){
 const id=useId();
 const options=useMemo(()=>{
  const names=new Map<string,string>();
  for(const s of [...suppliers].filter(s=>s.active!==false&&s.name.trim()).sort((a,b)=>a.name.localeCompare(b.name,'es'))){
   const key=normalize(s.name);if(!names.has(key))names.set(key,s.name);
  }
  // Preserve the exact stored name, including historical or inactive suppliers.
  if(value.trim())names.set(normalize(value),value);
  return [...names.values()].sort((a,b)=>a.localeCompare(b,'es'));
 },[suppliers,value]);
 return <div className="product-supplier-field">
  <label htmlFor={id}>Proveedor</label>
  <div className="product-supplier-control">
   <FarmiSelect id={id} style={{flex:'1 1 0',width:0,minWidth:0,maxWidth:'100%',height:34,minHeight:34,boxSizing:'border-box'}} value={value} disabled={disabled} onChange={e=>onChange(e.target.value)}>
    <option value="">Seleccionar proveedor</option>
    {options.map(name=><option key={name} value={name}>{name}</option>)}
   </FarmiSelect>
   <FarmiButton variant="primary" size="icon" type="button" className="primary" aria-label="Nuevo proveedor" title={onRegister?'Nuevo proveedor':'Tu usuario no puede registrar proveedores'} disabled={disabled||!onRegister} onClick={onRegister}><Plus size={16} aria-hidden="true"/></FarmiButton>
  </div>
 </div>;
}
