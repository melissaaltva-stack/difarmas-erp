import {useEffect,useRef,useState,type FormEvent} from 'react';
import {Pencil,Save,X} from 'lucide-react';
import type {Product} from '../domain/types';
import {normalizePosProductEdit,type PosProductEdit} from '../services/posProductEdit';
import {FarmiInput} from './FarmiFields';
import {FarmiButton} from './FarmiButton';
import './pos-product-edit.css';

export function PosProductEditDialog({product,products,canEdit,onClose,onSave,inCart}:{product:Product;products:Product[];canEdit:boolean;onClose:()=>void;onSave:(changes:PosProductEdit)=>Promise<boolean>;inCart:boolean}){
 const dialog=useRef<HTMLDialogElement>(null),lock=useRef(false);
 const [form,setForm]=useState({name:product.name,code:product.code??'',laboratory:product.laboratory??'',category:product.category??'',presentation:product.presentation??'',retail:String(product.retail??0),wholesale:String(product.wholesale??0)});
 const [busy,setBusy]=useState(false),[error,setError]=useState('');
 const priceProtected=Boolean(product.promotion?.active||product.unitInventoryEnabled||product.priceIncludesTax);
 useEffect(()=>{const el=dialog.current;if(el&&!el.open)el.showModal();return()=>{if(el?.open)el.close();};},[]);
 const close=()=>{if(lock.current)return;dialog.current?.close();onClose();};
 async function submit(e:FormEvent){
  e.preventDefault();if(lock.current||!canEdit)return;
  setError('');
  try{
   const changes:PosProductEdit={};
   for(const key of ['name','code','laboratory','category','presentation'] as const)if(form[key]!==String(product[key]??''))changes[key]=form[key];
   if(!priceProtected)for(const key of ['retail','wholesale'] as const)if(form[key]!==String(product[key]??0))changes[key]=form[key].trim()===''?NaN:Number(form[key]);
   const patch=normalizePosProductEdit(product,changes,products);
   if(!Object.keys(patch).length){close();return;}
   lock.current=true;setBusy(true);
   if(await onSave(patch)){dialog.current?.close();onClose();}else setError('No se confirmó la actualización del producto.');
  }catch(cause){setError(cause instanceof Error?cause.message:'No se pudo actualizar el producto.');}
  finally{lock.current=false;setBusy(false);}
 }
 return <dialog ref={dialog} className="modal pos-product-edit-dialog" aria-labelledby="pos-product-edit-title" onCancel={e=>{e.preventDefault();close();}}>
  <form onSubmit={submit} className="pos-product-edit-form">
   <div className="modal-head"><div><h2 id="pos-product-edit-title"><Pencil size={18} aria-hidden="true"/> Editar producto</h2><p className="helper">{product.code||'Sin código'} · Catálogo de inventario</p></div><FarmiButton variant="secondary" size="icon" type="button" aria-label="Cerrar edición de producto" disabled={busy} onClick={close}><X size={18}/></FarmiButton></div>
   <div className="pos-product-edit-fields">
    <label className="pos-product-edit-name">Nombre del producto<FarmiInput autoFocus value={form.name} maxLength={240} required disabled={busy} onChange={e=>setForm(f=>({...f,name:e.target.value}))}/></label>
    {([['code','Código de barras'],['laboratory','Laboratorio'],['category','Categoría'],['presentation','Presentación']] as const).map(([key,label])=><label key={key}>{label}<FarmiInput value={form[key]} maxLength={key==='code'?120:240} disabled={busy} onChange={e=>setForm(f=>({...f,[key]:e.target.value}))}/></label>)}
    <label>Precio minorista (L)<FarmiInput type="number" min="0" step="0.01" value={form.retail} disabled={busy||priceProtected} onChange={e=>setForm(f=>({...f,retail:e.target.value}))}/></label>
    <label>Precio mayorista (L)<FarmiInput type="number" min="0" step="0.01" value={form.wholesale} disabled={busy||priceProtected} onChange={e=>setForm(f=>({...f,wholesale:e.target.value}))}/></label>
   </div>
   {priceProtected&&<p className="helper">Precios de productos con promociones, presentaciones fraccionables o impuestos incluidos se editan en Inventario.</p>}
   <p className="helper">Existencia, costo, impuestos y lotes se mantienen sin cambios.{inCart?' El carrito conservará las cantidades y actualizará los datos y precios vigentes de este producto.':''}</p>
   {!canEdit&&!busy&&<p className="form-error" role="alert">Edición no disponible: revisa tus permisos y sincronización.</p>}
   {error&&<p className="form-error" role="alert">{error}</p>}
   <div className="modal-actions"><FarmiButton type="button" variant="secondary" onClick={close} disabled={busy}>Cancelar</FarmiButton><FarmiButton type="submit" variant="primary" loading={busy} disabled={!canEdit}><Save size={16}/>{busy?'Guardando…':'Guardar cambios'}</FarmiButton></div>
  </form>
 </dialog>;
}
