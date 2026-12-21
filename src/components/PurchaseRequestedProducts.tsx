import {FarmiInput,FarmiSelect} from './FarmiFields';
import {FarmiButton} from './FarmiButton';
import {FarmiTable} from './FarmiTable';
import {memo,useEffect,useMemo,useRef,useState} from 'react';
import {Search,X,Plus} from 'lucide-react';
import type {MissingProductRequest} from '../domain/types';
import './purchase-requested-products.css';

const normalize=(value:string)=>value.normalize('NFD').replace(/[\u0300-\u036f]/g,'').trim().toLocaleLowerCase('es-HN');
const formatDate=(value:string)=>{const date=new Date(value);return Number.isNaN(date.getTime())?'—':date.toLocaleDateString('es-HN');};
const pageSize=10;

export const PurchaseRequestedProducts=memo(function PurchaseRequestedProducts({open,onClose,requests,ready,onSearchProduct,onAddRequests,addedRequestIds=[],disabled=false}:{open:boolean;onClose:()=>void;requests:readonly MissingProductRequest[];ready:boolean;onSearchProduct:(name:string)=>void;onAddRequests?:(requests:MissingProductRequest[])=>boolean;addedRequestIds?:readonly number[];disabled?:boolean}){
 const dialogRef=useRef<HTMLDialogElement>(null);
 useEffect(()=>{
  if(!open)return;
  const dialog=dialogRef.current;
  if(!dialog)return;
  if(!dialog.open)dialog.showModal();
  return ()=>{if(dialog.open)dialog.close();};
 },[open]);
 const close=()=>{dialogRef.current?.close();onClose();};
 const [query,setQuery]=useState('');
 const [status,setStatus]=useState<MissingProductRequest['status']|'all'>('all');
 const [page,setPage]=useState(1);
 const [selected,setSelected]=useState<number[]>([]);
 useEffect(()=>{if(!open)setSelected([]);},[open]);
 const filtered=useMemo(()=>{
  const term=normalize(query);
  return requests.filter(r=>(status==='all'||r.status===status)&&(!term||normalize([r.name,r.presentation,r.notes].join(' ')).includes(term))).sort((a,b)=>String(b.requestedAt).localeCompare(String(a.requestedAt))||b.id-a.id);
 },[requests,query,status]);
 const pages=Math.max(1,Math.ceil(filtered.length/pageSize));
 const currentPage=Math.min(page,pages);
 const rows=filtered.slice((currentPage-1)*pageSize,currentPage*pageSize);
 const eligible=(r:MissingProductRequest)=>r.status==='Pendiente'&&Boolean(r.name.trim())&&Number.isSafeInteger(r.quantity)&&r.quantity>0&&r.quantity<=1000000&&!addedRequestIds.includes(r.id);
 const chosen=requests.filter(r=>eligible(r)&&selected.includes(r.id));
 const visibleEligible=rows.filter(eligible);
 const allVisible=visibleEligible.length>0&&visibleEligible.every(r=>selected.includes(r.id));
 const togglePage=()=>setSelected(current=>allVisible?current.filter(id=>!visibleEligible.some(r=>r.id===id)):[...new Set([...current,...visibleEligible.map(r=>r.id)])]);
 if(!open)return null;
 return <dialog ref={dialogRef} className="modal purchase-requested-products" id="purchase-requested-content" aria-labelledby="purchase-requested-heading" onCancel={event=>{event.preventDefault();close();}} onClick={event=>{
  if(event.target!==event.currentTarget)return;
  const rect=event.currentTarget.getBoundingClientRect();
  if(event.clientX<rect.left||event.clientX>rect.right||event.clientY<rect.top||event.clientY>rect.bottom)close();
 }}>
  <div className="modal-head purchase-requested-head">
   <h2 id="purchase-requested-heading" className="purchase-requested-heading">Productos solicitados</h2>
   <FarmiButton variant="secondary" size="icon" type="button" className="icon-btn" onClick={close} aria-label="Cerrar productos solicitados"><X size={18}/></FarmiButton>
  </div>
  <div className="purchase-requested-content">
   {!ready?<p role="status">Datos pendientes de sincronización o sin acceso.</p>:<>
    <div className="purchase-requested-filters">
     <div className="search"><Search size={16}/><FarmiInput aria-label="Buscar productos solicitados" placeholder="Buscar producto, presentación o nota..." value={query} onChange={e=>{setQuery(e.target.value);setPage(1);}}/></div>
     <FarmiSelect aria-label="Estado de solicitud" value={status} onChange={e=>{setStatus(e.target.value as typeof status);setPage(1);}}><option value="all">Todos los estados</option><option value="Pendiente">Pendientes</option><option value="Comprado">Comprados</option><option value="Descartado">Descartados</option></FarmiSelect>
    </div>
    {pages>1&&<nav className="purchase-list-pagination farmi-list-pagination farmi-pagination-top" data-pagination-position="top" aria-label="Paginación superior"><FarmiButton variant="secondary" className="secondary" type="button" disabled={currentPage<=1} onClick={()=>setPage(currentPage-1)}>Anterior</FarmiButton><span>Página {currentPage} de {pages}</span><FarmiButton variant="secondary" className="secondary" type="button" disabled={currentPage>=pages} onClick={()=>setPage(currentPage+1)}>Siguiente</FarmiButton></nav>}<div className="purchase-requested-table-wrap"><FarmiTable className="purchase-record-table"><thead><tr>{onAddRequests&&<th className="purchase-requested-select"><FarmiInput type="checkbox" aria-label="Seleccionar pendientes de esta página" checked={allVisible} disabled={disabled||!visibleEligible.length} onChange={togglePage}/></th>}<th>Fecha</th><th>Producto</th><th>Presentación</th><th>Cantidad</th><th>Observaciones</th><th>Estado</th><th>Acción</th></tr></thead><tbody>
     {rows.map(r=><tr key={r.id}>{onAddRequests&&<td className="purchase-requested-select"><FarmiInput type="checkbox" aria-label={'Seleccionar '+r.name} checked={selected.includes(r.id)&&eligible(r)} disabled={disabled||!eligible(r)} onChange={e=>{const checked=e.target.checked;setSelected(current=>checked?[...new Set([...current,r.id])]:current.filter(id=>id!==r.id));}}/></td>}<td>{formatDate(r.requestedAt)}</td><td><strong>{r.name}</strong></td><td>{r.presentation||'—'}</td><td>{r.quantity}</td><td>{r.notes||'—'}</td><td>{r.status}{addedRequestIds.includes(r.id)&&<small className="purchase-requested-added">En el documento</small>}</td><td><FarmiButton variant="secondary" className="secondary purchase-requested-search" type="button" disabled={disabled||!r.name.trim()} onClick={()=>{close();onSearchProduct(r.name);}} aria-label={'Buscar '+r.name+' en el catálogo'}><Search size={14}/> Buscar</FarmiButton></td></tr>)}
     {!rows.length&&<tr><td colSpan={onAddRequests?8:7}>{requests.length?'No hay solicitudes para estos filtros.':'No hay productos solicitados registrados.'}</td></tr>}
    </tbody></FarmiTable></div>
    {onAddRequests&&<div className="purchase-requested-footer"><span>{chosen.length} {chosen.length===1?'producto seleccionado':'productos seleccionados'}</span><FarmiButton variant="primary" type="button" className="primary" disabled={disabled||!chosen.length} onClick={()=>{if(onAddRequests(chosen)){setSelected([]);close();}}}><Plus size={16}/> Agregar a la orden ({chosen.length})</FarmiButton></div>}
    {pages>1&&<nav className="purchase-list-pagination farmi-list-pagination farmi-pagination-bottom" data-pagination-position="bottom" aria-label="Paginación inferior"><FarmiButton variant="secondary" className="secondary" type="button" disabled={currentPage<=1} onClick={()=>setPage(currentPage-1)}>Anterior</FarmiButton><span>Página {currentPage} de {pages}</span><FarmiButton variant="secondary" className="secondary" type="button" disabled={currentPage>=pages} onClick={()=>setPage(currentPage+1)}>Siguiente</FarmiButton></nav>}
   </>}
  </div>
 </dialog>;
});
