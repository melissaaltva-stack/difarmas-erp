import {FarmiInput,FarmiSelect} from './FarmiFields';
import {FarmiButton} from './FarmiButton';
import { useEffect, useId, useRef, useState } from 'react';
import { X, Truck, Save } from 'lucide-react';
import type { Supplier } from '../domain/types';

type SupplierDraft = Omit<Supplier, 'id'>;

export function QuickSupplierModal({title='Nuevo proveedor',description,onSave,onCreated,onClose}:{
  title?:string;
  description?:string;
  onSave:(draft:SupplierDraft)=>Promise<Supplier>;
  onCreated:(supplier:Supplier)=>void;
  onClose:()=>void;
}) {
  const [form,setForm]=useState<SupplierDraft>({
    name:'',contact:'',phone:'',email:'',rtn:'',address:'',paymentTerms:'Contado',notes:'',active:true,
  });
  const [error,setError]=useState('');
  const [saving,setSaving]=useState(false);
  const dialogRef=useRef<HTMLDialogElement>(null);
  const nameRef=useRef<HTMLInputElement>(null);
  const titleId=useId();

  useEffect(()=>{
    const dialog=dialogRef.current;
    if(!dialog)return;
    dialog.showModal();
    nameRef.current?.focus();
    return ()=>dialog.close();
  },[]);

  const close=()=>{
    if(saving)return;
    dialogRef.current?.close();
    onClose();
  };

  const save=async()=>{
    if(saving)return;
    setError('');
    setSaving(true);
    try{
      const supplier=await onSave(form);
      dialogRef.current?.close();
      onCreated(supplier);
    }catch(error){
      setError(error instanceof Error?error.message:'No se pudo guardar el proveedor.');
    }finally{
      setSaving(false);
    }
  };

  return <dialog ref={dialogRef} className="modal purchase-new-supplier-modal" aria-labelledby={titleId}
    onCancel={event=>{event.preventDefault();close();}}
    onClick={event=>{
      if(event.target!==event.currentTarget||saving)return;
      const {left,right,top,bottom}=event.currentTarget.getBoundingClientRect();
      if(event.clientX<left||event.clientX>right||event.clientY<top||event.clientY>bottom)close();
    }}>
    <div className="customer-form-header">
      <div className="customer-form-title-icon"><Truck size={22}/></div>
      <div><h2 id={titleId}>{title}</h2>{description&&<p>{description}</p>}</div>
      <FarmiButton variant="secondary" size="icon" type="button" className="icon-btn" onClick={close} disabled={saving} aria-label="Cerrar"><X size={18}/></FarmiButton>
    </div>
    <fieldset className="purchase-new-supplier-form" disabled={saving}>
      <label>Nombre del proveedor *<FarmiInput ref={nameRef} value={form.name} onChange={e=>setForm({...form,name:e.target.value})} placeholder="Nombre comercial"/></label>
      <label>Persona de contacto<FarmiInput value={form.contact} onChange={e=>setForm({...form,contact:e.target.value})} placeholder="Nombre del contacto"/></label>
      <label>Teléfono<FarmiInput type="tel" value={form.phone} onChange={e=>setForm({...form,phone:e.target.value})} placeholder="Teléfono o WhatsApp"/></label>
      <label>Correo electrónico<FarmiInput type="email" value={form.email} onChange={e=>setForm({...form,email:e.target.value})} placeholder="correo@empresa.com"/></label>
      <label>RTN<FarmiInput value={form.rtn} onChange={e=>setForm({...form,rtn:e.target.value})} placeholder="RTN"/></label>
      <label>Condiciones de pago<FarmiSelect value={form.paymentTerms} onChange={e=>setForm({...form,paymentTerms:e.target.value})}>
        <option value="Contado">Contado</option>
        {[7,15,30,45,60].map(days=><option key={days} value={`Crédito a ${days} días`}>Crédito a {days} días</option>)}
      </FarmiSelect></label>
      <label className="purchase-new-supplier-address">Dirección<FarmiInput value={form.address} onChange={e=>setForm({...form,address:e.target.value})} placeholder="Dirección del proveedor"/></label>
    </fieldset>
    {error&&<p className="form-error" role="alert">{error}</p>}
    <div className="modal-actions">
      <FarmiButton variant="secondary" type="button" className="secondary" onClick={close} disabled={saving}>Cancelar</FarmiButton>
      <FarmiButton variant="primary" type="button" className="primary" data-farmi-enter-default="true" onClick={()=>void save()} disabled={saving}><Save size={16} aria-hidden="true"/>{saving?'Guardando…':'Guardar proveedor'}</FarmiButton>
    </div>
  </dialog>;
}
