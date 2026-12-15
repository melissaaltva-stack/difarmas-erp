import {useMemo,useRef,useState} from 'react';
import {AlertTriangle,Plus,Search,X} from 'lucide-react';
import type {Product,InventoryLot,InventoryMovement,InventoryLossReason} from '../domain/types';
import {inventoryLossReasons,inventoryLossRows,prepareInventoryLoss,inventoryLossSimulationOnly,findLossProducts,lossProductIssue,type InventoryLossInput} from '../services/inventoryLoss';
import {FarmiTable} from './FarmiTable';
import {ListPagination,useListPagination} from './ListPagination';
import {ListExportActions} from './ListExportActions';
import {dateKey,localDateKey} from '../utils/dates';
const money=(n:number)=>new Intl.NumberFormat('es-HN',{style:'currency',currency:'HNL'}).format(n);
export function InventoryLosses({products,lots,fefoIds,movements,reservedIds,transferIds,canRegister,onRegister}:{products:Product[];lots:InventoryLot[];fefoIds:number[];movements:InventoryMovement[];reservedIds:number[];transferIds:number[];canRegister:boolean;onRegister?:(input:InventoryLossInput)=>Promise<boolean>}){
 const [search,setSearch]=useState(''),[reasonFilter,setReasonFilter]=useState(''),[month,setMonth]=useState(localDateKey().slice(0,7));
 const [show,setShow]=useState(false),[productSearch,setProductSearch]=useState(''),[productId,setProductId]=useState(''),[lotId,setLotId]=useState(''),[qty,setQty]=useState(''),[reason,setReason]=useState<InventoryLossReason>('Vencimiento'),[note,setNote]=useState(''),[error,setError]=useState(''),[busy,setBusy]=useState(false),[uncertain,setUncertain]=useState(false);
 const lock=useRef(false),attempt=useRef('');
 const simulation=inventoryLossSimulationOnly();
 const [simulationNotice,setSimulationNotice]=useState('');
 const all=useMemo(()=>inventoryLossRows(movements),[movements]);
 const filtered=all.filter(m=>(!month||dateKey(m.date).slice(0,7)===month)&&(!reasonFilter||m.loss.reason===reasonFilter)&&[m.productName,m.loss.lotCode,m.loss.reason,m.loss.note,m.loss.id].join(' ').toLocaleLowerCase('es-HN').includes(search.trim().toLocaleLowerCase('es-HN')));
 const page=useListPagination(filtered,JSON.stringify([search,month,reasonFilter]));
 const total=filtered.reduce((sum,m)=>sum+m.loss.totalCost,0),expired=filtered.filter(m=>m.loss.reason==='Vencimiento').reduce((sum,m)=>sum+m.loss.totalCost,0);
 const product=products.find(p=>String(p.id)===productId),tracked=product?fefoIds.includes(product.id):false;
 const productLots=lots.filter(l=>l.productId===product?.id&&l.quantityRemaining>0),lot=productLots.find(l=>l.id===lotId);
 const candidates=useMemo(()=>findLossProducts(products,productSearch),[products,productSearch]);
 const candidatePage=useListPagination(candidates,productSearch,50);
 const productIssue=product?lossProductIssue(product):'';
 const chooseProduct=(value:string)=>{setProductId(value);setLotId('');setQty('');};
 const cost=lot?.unitCost??product?.cost??0,expiry=lot?.expiry??product?.expiry??'';
 const input:InventoryLossInput|null=product&&!productIssue?{id:attempt.current,productId:product.id,lotId:tracked?lotId||undefined:undefined,quantity:Number(qty),reason,note,expectedStock:product.stock,expectedLotStock:lot?.quantityRemaining,expectedCost:cost,expectedExpiry:expiry}:null;
 const plan=input?prepareInventoryLoss(input,{products,lots,fefoIds,movements,reservedIds,transferIds,actorId:'preview',now:new Date(),nextMovementId:()=>0}):null;
 const open=()=>{attempt.current=crypto.randomUUID();setProductId('');setProductSearch('');setLotId('');setQty('');setReason('Vencimiento');setNote('');setError('');setSimulationNotice('');setShow(true);};
 const save=async()=>{
  if(lock.current||uncertain||!canRegister||!onRegister||!input||!plan?.ok)return;
  if(simulation){setSimulationNotice('Simulación completada: '+input.quantity+' unidades · '+money(plan.movement.loss!.totalCost)+' de pérdida al costo. No se guardó ni descontó inventario.');setShow(false);return;}
  if(!window.confirm('¿Autorizar la baja definitiva de '+input.quantity+' unidades por '+reason+'? No se registrará un pago ni una salida de caja.'))return;
  lock.current=true;setBusy(true);setError('');
  try{
   if(await onRegister(input)){setShow(false);}
   else{setUncertain(true);setError('No se confirmó la baja. Recarga y verifica el historial antes de repetir.');}
  }catch{setUncertain(true);setError('No se confirmó la baja. Recarga y verifica el historial antes de repetir.');}
  finally{lock.current=false;setBusy(false);}
 };
 return <section className="card inventory-lots-kardex">
  <div className="card-title"><h3><AlertTriangle size={18}/> Pérdidas y bajas de inventario</h3><button className="primary" type="button" disabled={!canRegister||uncertain} onClick={open}><Plus size={16}/> Registrar pérdida</button></div>
  {simulation&&<p className="helper">Vista de Testing: permite simular la baja sin modificar existencias, Kardex ni finanzas. El guardado queda pendiente de validación del servidor.</p>}
  {simulationNotice&&<p role="status" className="invoice-notice">{simulationNotice}</p>}
  {!canRegister&&<p className="helper">Solo un administrador activo con inventario sincronizado puede autorizar una baja.</p>}
  {uncertain&&<p className="form-error" role="alert">Baja sin confirmación. Recarga y revisa el historial antes de registrar otra.</p>}
  <div className="expiry-summary"><div><small>Pérdidas al costo</small><strong>{money(total)}</strong><span>{filtered.length} registros</span></div><div><small>Unidades perdidas</small><strong>{filtered.reduce((sum,m)=>sum+m.quantity,0)}</strong></div><div><small>Por vencimiento</small><strong>{money(expired)}</strong></div></div>
  <div className="inventory-toolbar"><div className="search"><Search size={17}/><input aria-label="Buscar pérdidas" value={search} onChange={e=>setSearch(e.target.value)} placeholder="Producto, lote o referencia"/></div><label>Mes<input type="month" value={month} onChange={e=>setMonth(e.target.value)}/></label><label>Motivo<select value={reasonFilter} onChange={e=>setReasonFilter(e.target.value)}><option value="">Todos</option>{inventoryLossReasons.map(r=><option key={r}>{r}</option>)}</select></label><button className="secondary" type="button" onClick={()=>{setSearch('');setReasonFilter('');setMonth('');}}>Limpiar filtros</button><ListExportActions title="Pérdidas de inventario" rows={filtered} columns={[{title:'Fecha',value:r=>r.date},{title:'Producto',value:r=>r.productName},{title:'Lote',value:r=>r.loss.lotCode},{title:'Motivo',value:r=>r.loss.reason},{title:'Cantidad',value:r=>r.quantity},{title:'Costo pérdida',value:r=>r.loss.totalCost},{title:'Referencia',value:r=>r.loss.id}]}/></div>
  <ListPagination {...page} position="top"/><div className="table-wrap"><FarmiTable><thead><tr><th>Fecha</th><th>Producto / lote</th><th>Motivo</th><th>Cantidad</th><th>Pérdida al costo</th><th>Observación / referencia</th></tr></thead><tbody>{page.rows.map(m=><tr key={m.id}><td>{new Date(m.date).toLocaleDateString('es-HN')}</td><td>{m.productName}<small>{m.loss.lotCode||'Sin lote'}</small></td><td>{m.loss.reason}</td><td>{m.quantity}</td><td>{money(m.loss.totalCost)}</td><td>{m.loss.note}<small>{m.loss.id}</small></td></tr>)}{!filtered.length&&<tr><td colSpan={6}>No hay pérdidas registradas para estos filtros.</td></tr>}</tbody></FarmiTable></div><ListPagination {...page}/>
  {show&&<div className="modal-backdrop" role="presentation"><section className="modal" role="dialog" aria-modal="true" aria-label="Registrar pérdida" style={{width:'min(640px, calc(100vw - 32px))'}}><div className="modal-head"><h2>Registrar pérdida</h2><button className="icon-btn" type="button" aria-label="Cerrar" disabled={busy} onClick={()=>setShow(false)}><X size={18}/></button></div>
   <div className="form-grid"><label>Buscar producto<input autoFocus aria-label="Buscar producto para baja" value={productSearch} disabled={busy||uncertain} onChange={e=>{setProductSearch(e.target.value);chooseProduct('');candidatePage.setPage(1);}} placeholder="Nombre, código, presentación, laboratorio o lote"/></label><label>Producto<select aria-label="Producto" value={productId} disabled={busy||uncertain} onChange={e=>chooseProduct(e.target.value)}><option value="">{candidates.length?'Seleccionar producto':'Sin resultados'}</option>{product&&!candidatePage.rows.some(p=>p.id===product.id)&&<option value={product.id}>{product.name}</option>}{candidatePage.rows.map(p=><option key={p.id} value={p.id}>{p.name} · {p.code} · Stock: {p.stock}{lossProductIssue(p)?' · '+lossProductIssue(p):''}</option>)}</select></label><div style={{gridColumn:'1/-1'}}><p className="helper" role="status">{candidates.length} productos encontrados. {candidates.length===0?'Revisa el código o nombre del producto.':'Selecciona el producto en la lista.'}</p>{candidatePage.pages>1&&<ListPagination {...candidatePage} pageSize={50} disabled={busy||uncertain}/>}</div>{productIssue&&<p className="form-error" role="alert" style={{gridColumn:'1/-1'}}>{productIssue}</p>}
   {tracked&&!productIssue&&<label>Lote<select aria-label="Lote" value={lotId} disabled={busy||uncertain} onChange={e=>{setLotId(e.target.value);setQty('');}}><option value="">Seleccionar lote</option>{productLots.map(l=><option key={l.id} value={l.id}>{l.lotCode} · {l.expiry} · {l.quantityRemaining} uds.</option>)}</select></label>}
   <label>Motivo<select aria-label="Motivo de pérdida" value={reason} disabled={busy||uncertain} onChange={e=>setReason(e.target.value as InventoryLossReason)}>{inventoryLossReasons.map(r=><option key={r}>{r}</option>)}</select></label><label>Cantidad en unidades base<input type="number" min="1" step="1" value={qty} disabled={busy||uncertain} onChange={e=>setQty(e.target.value)}/></label><label>Vencimiento<input readOnly value={expiry||'Sin fecha'}/></label><label>Costo por unidad<input readOnly value={product?money(cost):'—'}/></label><label style={{gridColumn:'1/-1'}}>Observaciones<textarea required maxLength={500} value={note} disabled={busy||uncertain} onChange={e=>setNote(e.target.value)}/></label></div>
   <div className="summary-line"><span>Pérdida al costo</span><strong>{plan?.ok?money(plan.movement.loss!.totalCost):'—'}</strong></div>{plan?.ok&&plan.movement.loss?.potentialSalesValue!==undefined&&<><div className="summary-line"><span>Valor potencial de venta</span><strong>{money(plan.movement.loss.potentialSalesValue)}</strong></div><div className="summary-line"><span>Margen potencial no obtenido</span><strong>{money(plan.movement.loss.potentialSalesValue-plan.movement.loss.totalCost)}</strong></div></>}<p className="helper">La baja no genera un gasto de caja ni asiento contable automático en esta versión.</p>
   {product&&!productIssue&&tracked&&!productLots.length&&<p role="alert" className="form-error">No hay lotes disponibles. Revisa la conciliación FEFO.</p>}{error?<p role="alert" className="form-error">{error}</p>:input&&qty&&note&&plan&&!plan.ok?<p role="alert" className="form-error">{plan.error}</p>:null}
   <div className="modal-actions"><button className="secondary" disabled={busy} type="button" onClick={()=>setShow(false)}>Cancelar</button><button type="button" className="primary" disabled={busy||uncertain||!canRegister||!plan?.ok} onClick={()=>void save()}>{busy?'Confirmando…':simulation?'Simular baja':'Autorizar baja'}</button></div></section></div>}
 </section>;
}
