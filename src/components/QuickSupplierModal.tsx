import { RecordFormHeader, RecordFormFooter } from './RecordForm';
import { useEffect, useId, useRef, useState } from 'react';
import { Truck, CreditCard } from 'lucide-react';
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

  return <dialog ref={dialogRef} className="modal customer-modal customer-form-modal farmi-record-form purchase-new-supplier-modal" aria-labelledby={titleId}
    onCancel={event=>{event.preventDefault();close();}}
    onClick={event=>{
      if(event.target!==event.currentTarget||saving)return;
      const {left,right,top,bottom}=event.currentTarget.getBoundingClientRect();
      if(event.clientX<left||event.clientX>right||event.clientY<top||event.clientY>bottom)close();
    }}>
    <RecordFormHeader kind="supplier" title={title==='Nuevo proveedor'?'Registrar nuevo proveedor':title} description={description||'Datos generales, contacto y condiciones de pago.'} titleId={titleId} onClose={close} disabled={saving}/>
    <fieldset className="farmi-record-fieldset" disabled={saving}>
      <div className="customer-form-top">
        <label className="customer-form-field"><span>RTN</span><input value={form.rtn} onChange={e=>setForm({...form,rtn:e.target.value})} placeholder="RTN"/></label>
        <label className="customer-form-field"><span>Nombre comercial *</span><input ref={nameRef} value={form.name} onChange={e=>setForm({...form,name:e.target.value})} placeholder="Nombre comercial"/></label>
      </div>
      <div className="customer-form-layout">
        <div className="customer-form-main"><section className="customer-form-section"><h3><Truck size={17}/> Información general y contacto</h3><div className="customer-form-grid">
          <label className="customer-form-field customer-form-full"><span>Persona de contacto</span><input value={form.contact} onChange={e=>setForm({...form,contact:e.target.value})} placeholder="Nombre del contacto"/></label>
          <label className="customer-form-field"><span>Teléfono / WhatsApp</span><input type="tel" value={form.phone} onChange={e=>setForm({...form,phone:e.target.value})} placeholder="Teléfono o WhatsApp"/></label>
          <label className="customer-form-field"><span>Correo electrónico</span><input type="email" value={form.email} onChange={e=>setForm({...form,email:e.target.value})} placeholder="correo@empresa.com"/></label>
          <label className="customer-form-field customer-form-full"><span>Dirección</span><input value={form.address} onChange={e=>setForm({...form,address:e.target.value})} placeholder="Dirección del proveedor"/></label>
        </div></section></div>
        <aside className="customer-form-sidebar"><section className="customer-form-section customer-payment-section"><h3><CreditCard size={17}/> Términos de pago</h3>
          <label className="customer-form-field"><span>Condiciones de pago</span><select value={form.paymentTerms} onChange={e=>setForm({...form,paymentTerms:e.target.value})}><option value="Contado">Contado</option>{[7,15,30,45,60].map(days=><option key={days} value={`Crédito a ${days} días`}>Crédito a {days} días</option>)}</select></label>
        </section></aside>
      </div>
    </fieldset>
    {error&&<p className="form-error" role="alert">{error}</p>}
    <RecordFormFooter onClose={close} onSave={()=>void save()} saveLabel="Guardar proveedor" saving={saving}/>
  </dialog>;
}
