import { useEffect, useState, type FormEvent } from 'react';
import { ArrowLeftRight, CheckCircle2, Package, Truck } from 'lucide-react';
import type { InventoryTransfer, Product } from '../domain/types';

const dateLabel=(value:string)=>new Date(value).toLocaleString('es-HN');
export function InventoryTransfers({products,transfers,onCreate,onReceive,canWrite}:{products:Product[];transfers:InventoryTransfer[];onCreate:(origin:string,destination:string,productId:number,quantity:number,note:string)=>InventoryTransfer|null;onReceive:(id:string)=>boolean;canWrite:boolean}){
  const [origin,setOrigin]=useState('Bodega principal');
  const [destination,setDestination]=useState('Sucursal');
  const [productId,setProductId]=useState<number>(products.find(p=>p.itemType!=='Servicio')?.id??0);
  const [quantity,setQuantity]=useState('1');
  const [note,setNote]=useState('');
  const [error,setError]=useState('');
  useEffect(()=>{if(!products.some(p=>p.id===productId&&p.itemType!=='Servicio'))setProductId(products.find(p=>p.itemType!=='Servicio')?.id??0);},[products,productId]);
  const product=products.find(p=>p.id===productId);
  const pending=transfers.filter(t=>t.status==='En tránsito');
  const submit=(event:FormEvent)=>{event.preventDefault();setError('');const created=onCreate(origin,destination,productId,Number(quantity),note);if(!created){setError('No se pudo crear el traslado. Verifica el stock, la cantidad, el lote disponible y las ubicaciones.');return;}setQuantity('1');setNote('');};
  return <div className="inventory-tab-panel inventory-transfers-panel">
    <div className="inventory-transfer-summary"><div><small>En tránsito</small><strong>{pending.length}</strong></div><div><small>Traslados registrados</small><strong>{transfers.length}</strong></div></div>
    <form className="card inventory-transfer-form" onSubmit={submit}>
      <div className="card-title"><div><h3>Nuevo traslado</h3><p>Registra la salida y confirma cuando llegue a su destino.</p></div><ArrowLeftRight size={20}/></div>
      <div className="inventory-transfer-locations"><label>Ubicación de origen<input value={origin} onChange={e=>setOrigin(e.target.value)} required maxLength={80} placeholder="Bodega principal"/></label><label>Ubicación de destino<input value={destination} onChange={e=>setDestination(e.target.value)} required maxLength={80} placeholder="Sucursal"/></label></div>
      <div className="inventory-transfer-product-row"><label>Producto<select value={productId} onChange={e=>setProductId(Number(e.target.value))} required>{products.filter(p=>p.itemType!=='Servicio').map(p=><option key={p.id} value={p.id}>{p.name} · stock {p.stock}</option>)}</select></label><label>Cantidad<input type="number" min="1" step="1" max={product?.stock??1} value={quantity} onChange={e=>setQuantity(e.target.value)} required/></label></div>
      {product&&<p className="inventory-transfer-stock"><Package size={15}/> Disponible para traslado: <strong>{product.stock}</strong>{product.unitInventoryEnabled?' '+(product.baseUnitName||'unidades'):''}</p>}
      <label>Observación (opcional)<input value={note} onChange={e=>setNote(e.target.value)} maxLength={240} placeholder="Motivo o referencia"/></label>
      {error&&<p className="inventory-transfer-error" role="alert">{error}</p>}
      <div className="modal-actions"><button type="submit" className="primary" disabled={!canWrite||!product||Number(quantity)<1||Number(quantity)>product.stock||origin.trim().toLowerCase()===destination.trim().toLowerCase()}><Truck size={16}/> Registrar salida</button></div>
      {!canWrite&&<p className="inventory-transfer-note">Espera a que el sistema esté sincronizado para registrar traslados.</p>}
    </form>
    <div className="card table-wrap"><div className="card-title"><div><h3>Historial de traslados</h3><p>Los traslados pendientes mantienen la cantidad fuera del stock disponible hasta su recepción.</p></div><HistoryIcon/></div><div className="table-scroll"><table><thead><tr><th>Número / fecha</th><th>Producto</th><th>Ruta</th><th>Cantidad</th><th>Estado</th><th>Acción</th></tr></thead><tbody>{transfers.map(t=><tr key={t.id}><td><strong>{t.number}</strong><small>{dateLabel(t.createdAt)}</small></td><td>{t.productName}<small>{t.note||'Sin observación'}</small></td><td>{t.origin}<small>→ {t.destination}</small></td><td>{t.quantity}</td><td><span className={t.status==='Recibido'?'inventory-transfer-status received':'inventory-transfer-status'}>{t.status}</span></td><td>{t.status==='En tránsito'?<button type="button" className="secondary inventory-transfer-receive" disabled={!canWrite} onClick={()=>{if(!onReceive(t.id))setError('No se pudo confirmar la recepción. Verifica la sincronización.')}}><CheckCircle2 size={15}/> Recibir</button>:<small>{t.receivedAt?dateLabel(t.receivedAt):'—'}</small>}</td></tr>)}{transfers.length===0&&<tr><td colSpan={6}>Todavía no hay traslados registrados.</td></tr>}</tbody></table></div></div>
  </div>;
}
function HistoryIcon(){return <ArrowLeftRight size={20}/>;}
