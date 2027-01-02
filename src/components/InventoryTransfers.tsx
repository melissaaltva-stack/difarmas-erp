import {inventoryTransferScope} from '../services/inventoryTransferScope';
import {FarmiInput,FarmiSelect} from './FarmiFields';
import {FarmiButton} from './FarmiButton';
import {FarmiTable,useColumnFilters} from './FarmiTable';
import {spanishTextProps} from '../services/spanishAccents';
import {ListPagination,useListPagination} from './ListPagination';
import { useEffect, useState, type FormEvent } from 'react';
import { ArrowLeftRight, CheckCircle2, Package, Truck } from 'lucide-react';
import type { InventoryTransfer, Product, BranchConfig, WarehouseConfig } from '../domain/types';
import { ListExportActions } from './ListExportActions';

const dateLabel=(value:string)=>new Date(value).toLocaleString('es-HN');
export function InventoryTransfers({products,transfers,onCreate,onReceive,canWrite,branches,warehouses}:{products:Product[];transfers:InventoryTransfer[];branches:BranchConfig[];warehouses:WarehouseConfig[];onCreate:(origin:string,destination:string,productId:number,quantity:number,note:string)=>InventoryTransfer|null;onReceive:(id:string)=>boolean;canWrite:boolean}){
  const locationOptions=[...branches.filter(branch=>branch.active).map(branch=>({value:branch.name,label:branch.name})),...warehouses.filter(warehouse=>warehouse.active).map(warehouse=>{const branch=branches.find(item=>item.id===warehouse.branchId);return {value:branch?`${branch.name} / ${warehouse.name}`:warehouse.name,label:branch?`${branch.name} / ${warehouse.name}`:warehouse.name};})];
  const [origin,setOrigin]=useState('');
  const [destination,setDestination]=useState('');
  const [productId,setProductId]=useState<number>(products.find(p=>p.itemType!=='Servicio')?.id??0);
  const [quantity,setQuantity]=useState('1');
  const [note,setNote]=useState('');
  const [error,setError]=useState('');
  useEffect(()=>{if(!products.some(p=>p.id===productId&&p.itemType!=='Servicio'))setProductId(products.find(p=>p.itemType!=='Servicio')?.id??0);},[products,productId]);
  const product=products.find(p=>p.id===productId);
  const pending=transfers.filter(t=>t.status==='En tránsito');
  const scope=inventoryTransferScope(origin,destination,branches,warehouses);
  const submit=(event:FormEvent)=>{event.preventDefault();setError('');if(scope==='cross-branch'){setError('No se permiten traslados entre sucursales hasta contar con inventario independiente.');return;}if(!locationOptions.some(item=>item.value===origin)||!locationOptions.some(item=>item.value===destination)){setError('Selecciona el origen y el destino desde las ubicaciones registradas en Configuración.');return;}const created=onCreate(origin,destination,productId,Number(quantity),note);if(!created){setError('No se pudo crear el traslado. Verifica el stock, la cantidad, el lote disponible y las ubicaciones.');return;}setQuantity('1');setNote('');};
  return <div className="inventory-tab-panel inventory-transfers-panel">
    <p className="supplier-return-footnote" role="status"><strong>Inventario global:</strong> las existencias no están separadas por sucursal ni almacén. Los traslados entre sucursales identificadas están bloqueados; este registro solo permite control de ubicaciones físicas, no saldos independientes.</p><div className="inventory-transfer-summary"><div><small>En tránsito</small><strong>{pending.length}</strong></div><div><small>Traslados registrados</small><strong>{transfers.length}</strong></div></div>
    <form className="card inventory-transfer-form" onSubmit={submit}>
      <div className="card-title"><div><h3>Nuevo traslado</h3><p>Registra la salida y confirma cuando llegue a su destino.</p></div><ArrowLeftRight size={20}/></div>
      <datalist id="inventory-transfer-locations">{locationOptions.map(item=><option key={item.value} value={item.value}/>)}</datalist><div className="inventory-transfer-locations"><label>Ubicación de origen<FarmiInput list="inventory-transfer-locations" value={origin} onChange={e=>setOrigin(e.target.value)} required maxLength={160} placeholder="Buscar sucursal o almacén..." autoComplete="off"/></label><label>Ubicación de destino<FarmiInput list="inventory-transfer-locations" value={destination} onChange={e=>setDestination(e.target.value)} required maxLength={160} placeholder="Buscar sucursal o almacén..." autoComplete="off"/></label></div>
      <div className="inventory-transfer-product-row"><label>Producto<FarmiSelect value={productId} onChange={e=>setProductId(Number(e.target.value))} required>{products.filter(p=>p.itemType!=='Servicio').map(p=><option key={p.id} value={p.id}>{p.name} · stock {p.stock}</option>)}</FarmiSelect></label><label>Cantidad<FarmiInput type="number" min="1" step="1" max={product?.stock??1} value={quantity} onChange={e=>setQuantity(e.target.value)} required/></label></div>
      {product&&<p className="inventory-transfer-stock"><Package size={15}/> Disponible para traslado: <strong>{product.stock}</strong>{product.unitInventoryEnabled?' '+(product.baseUnitName||'unidades'):''}</p>}
      <label>Observación (opcional)<FarmiInput value={note} {...spanishTextProps(value=>setNote(value))} maxLength={240} placeholder="Motivo o referencia"/></label>
      {scope==='cross-branch'&&<p className="inventory-transfer-error" role="alert">No se permiten traslados entre sucursales hasta habilitar existencias independientes.</p>}{error&&<p className="inventory-transfer-error" role="alert">{error}</p>}
      <div className="modal-actions"><FarmiButton variant="primary" type="submit" className="primary" disabled={scope==='cross-branch'||!canWrite||!product||locationOptions.length===0||!locationOptions.some(item=>item.value===origin)||!locationOptions.some(item=>item.value===destination)||Number(quantity)<1||Number(quantity)>product.stock||origin===destination}><Truck size={16}/> Registrar salida</FarmiButton></div>
      {locationOptions.length===0&&<p className="inventory-transfer-note">Primero registra y activa sucursales y almacenes en Configuración.</p>}{!canWrite&&<p className="inventory-transfer-note">Espera a que el sistema esté sincronizado para registrar traslados.</p>}
    </form>
    <InventoryTransferHistory transfers={transfers} onReceive={onReceive} canWrite={canWrite}/>
  </div>;
}
export function InventoryTransferHistory({transfers,onReceive,canWrite}:{transfers:InventoryTransfer[];onReceive:(id:string)=>boolean;canWrite:boolean}){
 const transferColumns=useColumnFilters(transfers,{'Número / fecha':t=>t.number,'Producto':t=>t.productName,'Ruta':t=>t.origin+' → '+t.destination,'Cantidad':t=>t.quantity,'Estado':t=>t.status});
 const pagination=useListPagination(transferColumns.rows,transferColumns.key);
  return <div className="card table-wrap inventory-transfer-history"><div className="card-title"><div><h3>Historial de traslados</h3><p data-farmi-description="">Consulta las salidas entre sucursales y almacenes, su estado y la recepción.</p></div><ListExportActions title="Historial de traslados" rows={transferColumns.rows} columns={[{title:'Número',value:t=>t.number},{title:'Fecha',value:t=>dateLabel(t.createdAt)},{title:'Producto',value:t=>t.productName},{title:'Origen',value:t=>t.origin},{title:'Destino',value:t=>t.destination},{title:'Cantidad',value:t=>t.quantity},{title:'Estado',value:t=>t.status},{title:'Recibido',value:t=>t.receivedAt?dateLabel(t.receivedAt):'—'}]}/><ArrowLeftRight size={20}/></div><ListPagination {...pagination} position="top"/><div className="table-scroll"><FarmiTable columnFilters={transferColumns.headers}><thead><tr><th>Número / fecha</th><th>Producto</th><th>Ruta</th><th>Cantidad</th><th>Estado</th><th>Acción</th></tr></thead><tbody>{pagination.rows.map(t=><tr key={t.id}><td><strong>{t.number}</strong><small>{dateLabel(t.createdAt)}</small></td><td>{t.productName}<small>{t.note||'Sin observación'}</small></td><td>{t.origin}<small>→ {t.destination}</small></td><td>{t.quantity}</td><td><span className={t.status==='Recibido'?'inventory-transfer-status received':'inventory-transfer-status'}>{t.status}</span></td><td>{t.status==='En tránsito'?<FarmiButton variant="secondary" type="button" className="secondary inventory-transfer-receive" disabled={!canWrite} onClick={()=>{if(!onReceive(t.id))window.alert('No se pudo confirmar la recepción. Verifica la sincronización.')}}><CheckCircle2 size={15}/> Recibir</FarmiButton>:<small>{t.receivedAt?dateLabel(t.receivedAt):'—'}</small>}</td></tr>)}{transferColumns.rows.length===0&&<tr><td colSpan={6}>Todavía no hay traslados registrados.</td></tr>}</tbody></FarmiTable></div><ListPagination {...pagination} position="bottom"/></div>;
}
