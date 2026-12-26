import {FarmiInput,FarmiSelect,FarmiTextarea} from './FarmiFields';
import {FarmiButton} from './FarmiButton';
import {DirectorySearchToolbar} from './DirectorySearchToolbar';
import {directoryMatches} from '../services/directorySearch';
import {FarmiFilterBar,FarmiFilterField} from './FarmiFilters';
import {FarmiTable,useColumnFilters} from './FarmiTable';
import {spanishTextProps} from '../services/spanishAccents';
import {ListPagination,useListPagination} from './ListPagination';
import { useEffect, useMemo, useRef, useState } from 'react';
import { ListExportActions } from './ListExportActions';
import type { Dispatch, SetStateAction } from 'react';
import { Truck, Pencil, X, Save, CheckCircle2, Ban, FileText, CreditCard } from 'lucide-react';
import type { Product, Supplier, SupplierReturnRecord, PurchaseRecord, PurchaseCostHistoryEntry } from '../domain/types';
import { SupplierReturns } from './SupplierReturns';
import { nextSupplierCode } from '../services/supplierCodeService';
type SupplierForm = Omit<Supplier, 'id' | 'code'>;
const emptySupplier = (): SupplierForm => ({ name:'', contact:'', phone:'', email:'', rtn:'', address:'', paymentTerms:'Contado', notes:'', active:true });
export function Suppliers({suppliers,setSuppliers,products,purchases,costHistory,records,setRecords,onDispatch,onResolve}:{suppliers:Supplier[];setSuppliers:Dispatch<SetStateAction<Supplier[]>>;products:Product[];purchases:PurchaseRecord[];costHistory:PurchaseCostHistoryEntry[];records:SupplierReturnRecord[];setRecords:Dispatch<SetStateAction<SupplierReturnRecord[]>>;onDispatch:(record:SupplierReturnRecord)=>boolean;onResolve:(record:SupplierReturnRecord,status:SupplierReturnRecord['status'])=>boolean}) {
  const lastSupplierId = useRef(0);
  const nextSupplierId = () => {
    const highestStoredId = suppliers.reduce((highest,supplier)=>Math.max(highest,Number(supplier.id)||0),0);
    const nextId = Math.max(Date.now(),highestStoredId,lastSupplierId.current)+1;
    lastSupplierId.current=nextId;
    return nextId;
  };
  const [query,setQuery]=useState(''); const [statusFilter,setStatusFilter]=useState<'todos'|'activos'|'inactivos'>('todos'); const [viewing,setViewing]=useState<Supplier|null>(null); const [modalOpen,setModalOpen]=useState(false); const [editing,setEditing]=useState<Supplier|null>(null); const [form,setForm]=useState<SupplierForm>(emptySupplier()); const [error,setError]=useState('');
  const visibleBase=useMemo(()=>suppliers.filter(s=>(statusFilter==='todos'||(statusFilter==='activos'?s.active:!s.active))&&directoryMatches([s.code,s.name,s.contact,s.phone,s.rtn,s.email,s.address],query)),[suppliers,query,statusFilter]);
 const supplierColumns=useColumnFilters(visibleBase,{'Código':s=>s.code,'Proveedor':s=>s.name,'Contacto':s=>s.contact,'Teléfono / correo':s=>[s.phone,s.email].filter(Boolean).join(' · '),'RTN':s=>s.rtn,'Condiciones':s=>s.paymentTerms||'Contado','Estado':s=>s.active?'Activo':'Inactivo'});
 const visible=supplierColumns.rows;
 const pagination=useListPagination(visible,JSON.stringify([query,statusFilter,supplierColumns.key]));
  const rowClickTimer=useRef<ReturnType<typeof setTimeout>|null>(null);
  const cancelRowClick=()=>{if(rowClickTimer.current!==null){clearTimeout(rowClickTimer.current);rowClickTimer.current=null;}};
  useEffect(()=>()=>{if(rowClickTimer.current!==null){clearTimeout(rowClickTimer.current);rowClickTimer.current=null;}},[]);
  const start=(s?:Supplier)=>{cancelRowClick();setViewing(null);setEditing(s??null);setForm(s?{name:s.name,contact:s.contact,phone:s.phone,email:s.email,rtn:s.rtn,address:s.address,paymentTerms:s.paymentTerms,notes:s.notes,active:s.active}:emptySupplier());setError('');setModalOpen(true);};
  const save=()=>{if(!form.name.trim()){setError('El nombre del proveedor es obligatorio.');return;}if(suppliers.some(s=>s.name.trim().toLowerCase()===form.name.trim().toLowerCase()&&s.id!==editing?.id)){setError('Ya existe un proveedor con ese nombre.');return;}const normalizedRtn=Array.from(form.rtn).filter(char=>char>='0'&&char<='9').join('');if(normalizedRtn&&suppliers.some(s=>Array.from(String(s.rtn??'')).filter(char=>char>='0'&&char<='9').join('')===normalizedRtn&&s.id!==editing?.id)){setError('Este RTN ya está registrado en otro proveedor.');return;}if(editing)setSuppliers(current=>current.map(s=>s.id===editing.id?{...form,id:editing.id,code:s.code,name:form.name.trim()}:s));else setSuppliers(current=>[{...form,id:nextSupplierId(),code:nextSupplierCode(current),name:form.name.trim()},...current]);setModalOpen(false);setEditing(null);setError('');};
  const field=(key:keyof SupplierForm,label:string,placeholder:string,type='text',full=false)=><label className={'customer-form-field'+(full?' customer-form-full':'')}><span>{label}</span><FarmiInput autoFocus={key==='name'} type={type} value={String(form[key]??'')} placeholder={placeholder} onChange={e=>setForm(f=>({...f,[key]:e.target.value}))}/></label>;
  return <div className="content suppliers-page directory-page" id="suppliers-panel">
    <FarmiFilterBar label="Filtros de proveedores"><FarmiFilterField label="Estado" icon="status"><FarmiSelect aria-label="Filtrar proveedores por estado" value={statusFilter} onChange={e=>setStatusFilter(e.target.value as typeof statusFilter)}><option value="todos">Todos</option><option value="activos">Activo</option><option value="inactivos">Inactivo</option></FarmiSelect></FarmiFilterField><FarmiButton variant="secondary" type="button" className="secondary" onClick={()=>{setStatusFilter('todos');setQuery('');supplierColumns.clearAll();pagination.setPage(1);}}>Limpiar filtros</FarmiButton></FarmiFilterBar>
    <DirectorySearchToolbar label="Buscar proveedores" clearLabel="Limpiar búsqueda de proveedores" placeholder="Buscar por código, proveedor, contacto, teléfono o RTN..." value={query} onChange={setQuery} count={visible.length+' de '+suppliers.length+' proveedores'} createLabel="Nuevo proveedor" onCreate={()=>start()}/>
    <div className="inventory-alerts directory-metrics">
      <div className="card alert-card"><Truck size={18}/><div><strong>{suppliers.length} registrados</strong><small>Todos los proveedores guardados en el ERP.</small></div></div>
      <div className="card alert-card"><CheckCircle2 size={18}/><div><strong>{suppliers.filter(s=>s.active).length} activos</strong><small>Disponibles para futuras operaciones.</small></div></div>
      <div className="card alert-card"><Ban size={18}/><div><strong>{suppliers.filter(s=>!s.active).length} inactivos</strong><small>Se conservan sus datos e historial.</small></div></div>
    </div>
    <div className="customer-list-export"><ListExportActions title="Listado de proveedores" rows={visible} columns={[{title:'Código',value:s=>s.code??''},{title:'Proveedor',value:s=>s.name},{title:'Contacto',value:s=>s.contact},{title:'Teléfono',value:s=>s.phone},{title:'Correo',value:s=>s.email},{title:'RTN',value:s=>s.rtn},{title:'Condiciones',value:s=>s.paymentTerms||'Contado'},{title:'Estado',value:s=>s.active?'Activo':'Inactivo'}]}/></div><ListPagination {...pagination} position="top"/><div className="card table-wrap customer-table-wrap directory-table"><FarmiTable columnFilters={supplierColumns.headers}><thead><tr><th>Código</th><th>Proveedor</th><th>Contacto</th><th>Teléfono / correo</th><th>RTN</th><th>Condiciones</th><th>Estado</th><th>Acciones</th></tr></thead><tbody>{pagination.rows.map(s=><tr key={s.id} className="customer-clickable-row" tabIndex={0} aria-label={"Ver información de "+s.name+". Doble clic para editar."} onClick={e=>{if((e.target as HTMLElement).closest("button,a,input,select,textarea,label"))return;cancelRowClick();rowClickTimer.current=setTimeout(()=>{rowClickTimer.current=null;setViewing(s);},350);}} onDoubleClick={e=>{if((e.target as HTMLElement).closest("button,a,input,select,textarea,label"))return;start(s);}} onKeyDown={e=>{if(e.target===e.currentTarget&&(e.key==="Enter"||e.key===" ")){e.preventDefault();cancelRowClick();setViewing(s);}}} title="Clic para ver información · Doble clic para editar"><td><span className="customer-code">{s.code||'—'}</span></td><td><div className="product-cell"><div className="customer-avatar"><Truck size={18}/></div><div><span className="customer-name-link">{s.name}</span><small>{s.address||'Sin dirección registrada'}</small></div></div></td><td>{s.contact||'—'}</td><td>{s.phone||'—'}<small>{s.email||'Sin correo'}</small></td><td>{s.rtn||'—'}</td><td><span className="customer-term">{s.paymentTerms||'Contado'}</span></td><td><span className={s.active?'stock':'stock low'}>{s.active?'Activo':'Inactivo'}</span></td><td><div className="supplier-actions" onClick={e=>{cancelRowClick();e.stopPropagation();}} onDoubleClick={e=>e.stopPropagation()} onKeyDown={e=>e.stopPropagation()}><FarmiButton variant="secondary" size="icon" type="button" className="icon-btn" title="Editar proveedor" aria-label={'Editar '+s.name} onClick={()=>start(s)}><Pencil size={16}/></FarmiButton><FarmiButton variant="secondary" size="icon" type="button" className="icon-btn" title={s.active?'Desactivar proveedor':'Activar proveedor'} aria-label={(s.active?'Desactivar ':'Activar ')+s.name} onClick={()=>setSuppliers(current=>current.map(x=>x.id===s.id?{...x,active:!x.active}:x))}>{s.active?<Ban size={16}/>:<CheckCircle2 size={16}/>}</FarmiButton></div></td></tr>)}{!visible.length&&<tr><td colSpan={8}><div className="empty"><Truck size={30}/><strong>{suppliers.length?'No se encontraron proveedores':'Aún no hay proveedores registrados'}</strong><p>{suppliers.length?'Cambia o limpia los filtros para ver más resultados.':'Pulsa “Nuevo proveedor” para registrar el primero.'}</p></div></td></tr>}</tbody></FarmiTable></div><ListPagination {...pagination} position="bottom"/>
    {viewing&&<div className="modal-backdrop" onMouseDown={e=>{if(e.target===e.currentTarget)setViewing(null);}}>
      <section className="modal directory-detail-modal supplier-detail-modal" role="dialog" aria-modal="true" aria-labelledby="supplier-detail-title">
        <header className="customer-detail-header">
          <div className="customer-detail-avatar"><Truck size={18}/></div>
          <div><h2 id="supplier-detail-title">{viewing.name}</h2><p>{viewing.code||'Sin código'} · Información del proveedor</p></div>
          <div className="directory-detail-header-actions">
            <FarmiButton variant="secondary" size="icon" type="button" className="icon-btn" title="Editar proveedor" aria-label="Editar proveedor" onClick={()=>{const supplier=viewing;setViewing(null);start(supplier);}}><Pencil size={16}/></FarmiButton>
            <FarmiButton variant="secondary" size="icon" type="button" className="icon-btn" onClick={()=>setViewing(null)} aria-label="Cerrar"><X size={18}/></FarmiButton>
          </div>
        </header>
        <div className="customer-detail-grid">
          <div><small>Persona de contacto</small><strong>{viewing.contact||'—'}</strong></div>
          <div><small>Teléfono / WhatsApp</small><strong>{viewing.phone||'—'}</strong></div>
          <div><small>Correo electrónico</small><strong>{viewing.email||'—'}</strong></div>
          <div><small>RTN</small><strong>{viewing.rtn||'—'}</strong></div>
          <div className="customer-detail-full"><small>Dirección</small><strong>{viewing.address||'—'}</strong></div>
          <div><small>Condiciones de pago</small><strong>{viewing.paymentTerms||'Contado'}</strong></div>
          <div><small>Estado</small><strong><span className={viewing.active?'stock':'stock low'}>{viewing.active?'Activo':'Inactivo'}</span></strong></div>
          <div className="customer-detail-full"><small>Notas</small><strong className="customer-detail-notes">{viewing.notes||'—'}</strong></div>
        </div>
      </section>
    </div>}
    {modalOpen&&<div className="modal-backdrop customer-form-backdrop" onMouseDown={e=>{if(e.target===e.currentTarget)setModalOpen(false);}}>
      <section className="modal customer-modal customer-form-modal supplier-form-modal" role="dialog" aria-modal="true" aria-labelledby="supplier-modal-title">
        <div className="customer-form-header"><div className="customer-form-title-icon"><Truck size={22}/></div><div><h2 id="supplier-modal-title">{editing?'Editar proveedor':'Nuevo proveedor'}</h2><p data-farmi-description="">Administra datos de contacto, información fiscal y condiciones de pago.</p></div><FarmiButton variant="secondary" size="icon" type="button" className="icon-btn" onClick={()=>setModalOpen(false)} aria-label="Cerrar"><X size={18}/></FarmiButton></div>
        <div className="customer-form-top"><label className="customer-form-field"><span>Código de proveedor</span><FarmiInput readOnly aria-label="Código de proveedor asignado automáticamente" value={editing?.code??nextSupplierCode(suppliers)}/></label>{field('name','Nombre comercial *','Nombre de la droguería o distribuidora')}</div>
        <div className="customer-form-layout">
          <div className="customer-form-main">
            <section className="customer-form-section"><h3><Truck size={17}/> Información del proveedor</h3><div className="customer-form-grid">{field('contact','Persona de contacto','Nombre del representante')}{field('rtn','RTN','Registro Tributario Nacional')}{field('phone','Teléfono / WhatsApp','Número de contacto','tel')}{field('email','Correo electrónico','compras@empresa.com','email')}{field('address','Dirección','Dirección del proveedor','text',true)}</div></section>
            <section className="customer-form-section customer-form-observations"><h3><FileText size={17}/> Observaciones</h3><label className="customer-form-field"><span>Notas</span><FarmiTextarea rows={3} value={form.notes} placeholder="Horario, descuentos, contacto alternativo..." {...spanishTextProps(value=>setForm(f=>({...f,notes:value})))}/></label></section>
          </div>
          <aside className="customer-form-sidebar">
            <section className="customer-form-section"><label className="customer-form-field"><span>Estado</span><FarmiSelect aria-label="Estado" value={form.active?'Activo':'Inactivo'} onChange={e=>setForm({...form,active:e.target.value==='Activo'})}><option>Activo</option><option>Inactivo</option></FarmiSelect></label></section>
            <section className="customer-form-section customer-payment-section"><h3><CreditCard size={17}/> Términos de pago</h3><div className="customer-form-grid"><label className="customer-form-field"><span>Condiciones de pago</span><FarmiSelect aria-label="Condiciones de pago" value={form.paymentTerms==='Contado'?'Contado':'Credito'} onChange={e=>setForm({...form,paymentTerms:e.target.value==='Contado'?'Contado':'Crédito a 30 días'})}><option value="Contado">Contado</option><option value="Credito">Crédito</option></FarmiSelect></label>{form.paymentTerms!=='Contado'&&<label className="customer-form-field"><span>Días de crédito</span><FarmiSelect aria-label="Días de crédito" value={(form.paymentTerms.match(/(7|15|30|45|60)\s*días?/i)||[])[1]||'30'} onChange={e=>setForm({...form,paymentTerms:'Crédito a '+e.target.value+' días'})}><option value="7">7 días</option><option value="15">15 días</option><option value="30">30 días</option><option value="45">45 días</option><option value="60">60 días</option></FarmiSelect></label>}</div></section>
          </aside>
        </div>
        {error&&<p className="form-error" role="alert">{error}</p>}
        <div className="customer-form-footer"><FarmiButton variant="secondary" type="button" className="secondary" onClick={()=>setModalOpen(false)}>Cancelar</FarmiButton><FarmiButton variant="primary" type="button" className="primary" data-farmi-enter-default="true" onClick={save}><Save size={16}/> Guardar proveedor</FarmiButton></div>
      </section>
    </div>}
    
  </div>;
}
