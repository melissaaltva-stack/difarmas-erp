import {eligibleSupplierReturnLots} from '../services/supplierReturnLots';
import {FarmiSelect,FarmiInput} from './FarmiFields';
import {FarmiFilterField} from './FarmiFilters';
import {FarmiButton} from './FarmiButton';
import {businessDateKey} from '../services/reportingService';
import {FarmiTable} from './FarmiTable';
import {ListPagination,useListPagination} from './ListPagination';
import { useEffect, useRef, useState } from 'react';
import type { Dispatch, SetStateAction } from 'react';
import { ClipboardList, PackageMinus, Plus, Printer } from 'lucide-react';
import type { Product, Supplier, SupplierReturnRecord,SupplierReturnReplacementInput, SupplierReturnItem, PurchaseRecord, PurchaseCostHistoryEntry, InventoryLot } from '../domain/types';
import { ListExportActions } from './ListExportActions';

const money=(value:number)=>new Intl.NumberFormat('es-HN',{style:'currency',currency:'HNL',maximumFractionDigits:2}).format(value);

export function SupplierReturns({initialContext,products,suppliers,purchases,costHistory,records,lots,fefoProductIds,supplierLotReturnsEnabled,onCreate,onDispatch,onResolve}:{initialContext?:{productName:string;lotCode:string;expiry:string;supplier:string};products:Product[];suppliers:Supplier[];purchases:PurchaseRecord[];costHistory:PurchaseCostHistoryEntry[];records:SupplierReturnRecord[];lots:InventoryLot[];fefoProductIds:number[];supplierLotReturnsEnabled:boolean;onCreate:(record:SupplierReturnRecord)=>Promise<boolean>;onDispatch:(record:SupplierReturnRecord)=>Promise<boolean>;onResolve:(record:SupplierReturnRecord,status:SupplierReturnRecord['status'],receipt?:SupplierReturnReplacementInput)=>Promise<boolean>}) {
  const [supplier,setSupplier]=useState(()=>suppliers.find(s=>s.active&&s.name.trim().toLocaleLowerCase()===initialContext?.supplier.trim().toLocaleLowerCase())?.name??'');
  const [purchaseReference,setPurchaseReference]=useState('');
  const [lineId,setLineId]=useState('');
  const [lotId,setLotId]=useState('');
  const [busy,setBusy]=useState(false);
  const [replacementRecord,setReplacementRecord]=useState<SupplierReturnRecord|null>(null);
  const [receipt,setReceipt]=useState<SupplierReturnReplacementInput>({lotCode:'',expiry:'',document:''});
  const operationLock=useRef(false);
  const [quantity,setQuantity]=useState('1');
  const [reason,setReason]=useState(initialContext?(initialContext.expiry&&initialContext.expiry<businessDateKey(new Date())?'Producto vencido':'Vencimiento próximo'):'Producto dañado');
  const [notes,setNotes]=useState('');
  const [filter,setFilter]=useState('Todos');
  const [notice,setNotice]=useState('');
  const lastSupplierReturnId=useRef(0);
  const nextSupplierReturnId=()=>{const highestStoredId=records.reduce((highest,record)=>Math.max(highest,Number(record.id)||0),0);const nextId=Math.max(Date.now(),highestStoredId,lastSupplierReturnId.current)+1;lastSupplierReturnId.current=nextId;return nextId;};
  const supplierPurchases=purchases.filter(p=>p.supplier.trim().toLocaleLowerCase()===supplier.trim().toLocaleLowerCase());
  const selectedPurchase=supplierPurchases.find(p=>String(p.id)===purchaseReference);
  const purchaseLines=selectedPurchase?costHistory.filter(entry=>entry.purchaseId===selectedPurchase.id):[];
  const selectedPurchaseLine=purchaseLines.find(entry=>String(entry.id)===lineId);
  const selected=products.find(p=>p.id===selectedPurchaseLine?.productId);
  const isFefo=Boolean(selected&&fefoProductIds.includes(selected.id));
  const availableLots=selectedPurchase?eligibleSupplierReturnLots(selectedPurchase,costHistory,lots).filter(c=>c.line.id===selectedPurchaseLine?.id):[];
  const selectedLot=availableLots.find(c=>c.lot.id===lotId)?.lot;
  const alreadyReturned=selectedPurchaseLine&&selectedPurchase?records.filter(record=>(record.purchaseReference===String(selectedPurchase.id)||record.purchaseReference===selectedPurchase.invoiceNumber)&&record.supplier.trim().toLocaleLowerCase()===selectedPurchase.supplier.trim().toLocaleLowerCase()).flatMap(record=>record.items).filter(item=>item.productId===selectedPurchaseLine.productId&&(!item.purchaseCostHistoryId||item.purchaseCostHistoryId===selectedPurchaseLine.id)).reduce((sum,item)=>sum+item.quantity,0):0;
  const remainingInvoiceQty=Math.max(0,(selectedPurchaseLine?.quantity??0)-alreadyReturned);
  const maxReturnQty=Math.min(selected?.stock??0,remainingInvoiceQty,isFefo?(selectedLot?.quantityRemaining??0):Infinity);
  const validQty=Number(quantity);
  const resetSelection=()=>{setLineId('');setLotId('');};
  const run=async(action:()=>Promise<boolean>)=>{
    if(operationLock.current)return false;
    operationLock.current=true;setBusy(true);setNotice('');
    try{return await action();}catch{return false;}finally{operationLock.current=false;setBusy(false);}
  };
  const create=async()=>{
    setNotice('');
    if(!supplier.trim()||!selectedPurchase||!selectedPurchaseLine||!selected||!Number.isInteger(validQty)||validQty<1||validQty>maxReturnQty||!reason.trim()||(isFefo&&(!supplierLotReturnsEnabled||!selectedLot))){
      setNotice('Selecciona factura, línea de compra y cantidad disponible. Los productos FEFO requieren un lote identificado de esa recepción.');
      return;
    }
    const item:SupplierReturnItem={productId:selected.id,productName:selected.name,code:selected.code,quantity:validQty,unitCost:selectedPurchaseLine.unitCost,reason,purchaseCostHistoryId:selectedPurchaseLine.id,...(selectedLot?{lotId:selectedLot.id}:{})};
    const record:SupplierReturnRecord={id:nextSupplierReturnId(),supplier:supplier.trim(),purchaseReference:purchaseReference.trim(),date:new Date().toISOString(),status:'Pendiente',items:[item],totalCost:item.quantity*item.unitCost,reason,notes:notes.trim()};
    if(!await run(()=>onCreate(record))){setNotice('No se confirmó el registro. Verifica sincronización, historial de devoluciones y lote antes de repetir.');return;}
    setPurchaseReference('');resetSelection();setQuantity('1');setNotes('');
    setNotice('Devolución registrada como pendiente. El inventario no se modifica hasta confirmar la salida al proveedor.');
  };
  const updateStatus=async(record:SupplierReturnRecord,status:SupplierReturnRecord['status'],replacement?:SupplierReturnReplacementInput)=>{
    if(await run(()=>onResolve(record,status,replacement))){setReplacementRecord(null);setNotice(status==='Nota de crédito recibida'?'Nota de crédito aplicada al saldo pendiente de la factura vinculada.':status==='Cambio recibido'?'Reposición registrada en inventario.':'Devolución marcada como rechazada sin cambios en inventario ni cuentas por pagar.');}
    else setNotice('No se confirmó la operación. Consulta el historial y la sincronización antes de repetir. Las notas de crédito requieren saldo pendiente de la factura vinculada.');
  };
  const dispatch=async(record:SupplierReturnRecord)=>{
    if(record.status!=='Pendiente')return;
    if(await run(()=>onDispatch(record)))setNotice('Salida registrada y descontada del inventario.');
    else setNotice('No se confirmó la salida. Verifica existencia, lote exacto, historial y sincronización antes de repetir.');
  };
  const printReturn=(record:SupplierReturnRecord)=>{
    const popup=window.open('','_blank','width=900,height=700');
    if(!popup){setNotice('Permite las ventanas emergentes para imprimir la devolución.');return;}
    const esc=(value:unknown)=>String(value??'').replace(/[&<>"']/g,ch=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[ch]??ch));
    const rows=record.items.map(item=>'<tr><td>'+esc(item.code||'—')+'</td><td>'+esc(item.productName)+'</td><td>'+esc((item.reason||record.reason)+(item.lotId?' · Lote '+(lots.find(l=>l.id===item.lotId)?.lotCode??item.lotId):''))+'</td><td>'+item.quantity+'</td><td>'+money(item.unitCost)+'</td><td>'+money(item.quantity*item.unitCost)+'</td></tr>').join('');
    popup.document.write('<!doctype html><html lang="es"><head><meta charset="utf-8"><title>Devolución a proveedor</title><style>body{font-family:Arial,sans-serif;color:#222;padding:28px}h1{font-size:22px;margin-bottom:4px}p{margin:7px 0}.brand{font-size:12px;color:#555;margin-bottom:22px}.meta{display:grid;grid-template-columns:1fr 1fr;gap:8px;margin:22px 0}table{width:100%;border-collapse:collapse;margin-top:18px}th,td{border:1px solid #bbb;padding:8px;text-align:left;font-size:12px}th{background:#f1f4f3}.total{text-align:right;font-weight:bold;margin-top:18px}.signatures{display:flex;gap:60px;margin-top:70px}.signatures div{border-top:1px solid #555;text-align:center;flex:1;padding-top:8px;font-size:12px}@media print{button{display:none}}</style></head><body><div class="brand">DIFARMÁS · CONTROL DE PROVEEDORES</div><h1>Solicitud de cambio / devolución a proveedor</h1><p>Documento interno de control de devolución</p><div class="meta"><div><b>N.º de devolución:</b> DEV-'+esc(record.id)+'</div><div><b>Fecha:</b> '+esc(new Date(record.date).toLocaleString('es-HN'))+'</div><div><b>Proveedor:</b> '+esc(record.supplier)+'</div><div><b>Factura / referencia:</b> '+esc(record.purchaseReference||'—')+'</div><div><b>Estado:</b> '+esc(record.status)+'</div><div><b>Motivo:</b> '+esc(record.reason)+'</div></div><FarmiTable><thead><tr><th>Código</th><th>Producto</th><th>Motivo</th><th>Cantidad</th><th>Costo unitario</th><th>Total</th></tr></thead><tbody>'+rows+'</tbody></FarmiTable><div class="total">Total de costo: '+money(record.totalCost)+'</div><p><b>Observaciones:</b> '+esc(record.notes||'—')+'</p><div class="signatures"><div>Entregado por</div><div>Recibido por proveedor</div></div><script>window.onload=()=>window.print();</script></body></html>');
    popup.document.close();
  };
  const visible=records.filter(r=>filter==='Todos'||r.status===filter);
 const pagination=useListPagination(visible,filter);
  return <div className="supplier-returns-content">
    
    <div className="card supplier-return-form-card"><div className="card-title"><div><h3><PackageMinus size={17}/> Nueva devolución</h3><p>La salida de inventario solo se registra al confirmar el envío.</p></div></div>
      <div className="form-grid supplier-return-form-grid">
        {initialContext&&<p className="settings-hint" role="status">{initialContext.productName} · Lote {initialContext.lotCode||'Sin registrar'} · Vence {initialContext.expiry||'Sin fecha'} · Proveedor: {initialContext.supplier||'Sin registrar'}. Selecciona la factura real y verifica el lote antes de registrar la devolución.</p>}
        <label>Proveedor<FarmiSelect value={supplier} onChange={e=>{setSupplier(e.target.value);setPurchaseReference('');resetSelection();}}><option value="">Seleccionar proveedor</option>{suppliers.filter(s=>s.active).map(s=><option key={s.id} value={s.name}>{s.name}</option>)}</FarmiSelect></label>
        <label>Factura de compra<FarmiSelect value={purchaseReference} onChange={e=>{setPurchaseReference(e.target.value);resetSelection();}} disabled={!supplier}><option value="">Seleccionar factura de compra</option>{supplierPurchases.map(p=><option key={p.id} value={String(p.id)}>{p.invoiceNumber?.trim()||`Compra #${p.id}`} · {new Date(p.date).toLocaleDateString("es-HN")}</option>)}</FarmiSelect>{supplier&&supplierPurchases.length===0&&<small className="helper">No hay compras registradas para este proveedor.</small>}</label>
        <label>Producto / línea de compra<FarmiSelect value={lineId} onChange={e=>{setLineId(e.target.value);setLotId('');}} disabled={!selectedPurchase||busy}><option value="">Seleccionar línea de compra</option>{purchaseLines.map(line=>{const p=products.find(p=>p.id===line.productId);return p?<option key={line.id} value={line.id}>{p.name} · {line.lotCode?'Lote '+line.lotCode+' · ':''}{money(line.unitCost)} · Facturado: {line.quantity}</option>:null;})}</FarmiSelect>{supplier&&purchaseReference&&!purchaseLines.length&&<small className="helper">La factura no tiene detalle de compra disponible.</small>}</label>
        {isFefo&&<label>Lote exacto de la recepción<FarmiSelect value={lotId} onChange={e=>setLotId(e.target.value)} disabled={!supplierLotReturnsEnabled||busy}><option value="">Seleccionar lote</option>{availableLots.map(({lot})=><option key={lot.id} value={lot.id}>{lot.lotCode} · Vence {lot.expiry} · Disponible {lot.quantityRemaining}</option>)}</FarmiSelect><small className="helper">{!supplierLotReturnsEnabled?'Las devoluciones FEFO están protegidas hasta verificar la actualización del servidor.':!availableLots.length?'No existe un lote con origen inequívoco en esta factura. No se puede devolver automáticamente.':'Solo se descontará el lote seleccionado de esta factura.'}</small></label>}
        <label>Cantidad<FarmiInput type="number" min="1" max={maxReturnQty||1} step="1" value={quantity} onChange={e=>setQuantity(e.target.value)}/>{selected&&<small className="helper">Pendiente de devolver: {remainingInvoiceQty} · Stock disponible: {selected.stock} · Costo de factura: {money(selectedPurchaseLine?.unitCost??0)}</small>}</label>
        <label>Motivo<FarmiSelect value={reason} onChange={e=>setReason(e.target.value)}><option>Producto dañado</option><option>Producto vencido</option><option>Vencimiento próximo</option><option>Error de despacho</option><option>Producto incorrecto</option><option>Retiro de producto</option><option>Otro</option></FarmiSelect></label>
        <label>Observaciones<FarmiInput value={notes} onChange={e=>setNotes(e.target.value)} placeholder="Lote, vencimiento, acuerdo con proveedor…"/></label>
      </div>
      {notice&&<p className={notice.startsWith('No se pudo')||notice.startsWith('Revisa')?'form-error':'helper'} role="status">{notice}</p>}
      <div className="supplier-return-form-actions"><FarmiButton variant="primary" className="primary" type="button" disabled={busy||(isFefo&&(!supplierLotReturnsEnabled||!selectedLot))} onClick={()=>void create()}><Plus size={16}/> Registrar devolución</FarmiButton></div>
    </div>
    {replacementRecord&&<section className="card" aria-label="Recepción de reemplazo por lote"><div className="card-title"><div><h3>Recepción de reemplazo por lote</h3><p>Proveedor: {replacementRecord.supplier} · {replacementRecord.items[0].productName} · {replacementRecord.items[0].quantity} unidad(es). No genera una compra ni una cuenta por pagar nueva.</p></div></div><div className="form-grid">
      <label>Lote recibido<FarmiInput value={receipt.lotCode} onChange={e=>setReceipt(r=>({...r,lotCode:e.target.value}))} maxLength={80}/></label>
      <label>Vencimiento recibido<FarmiInput value={receipt.expiry} type="date" onChange={e=>setReceipt(r=>({...r,expiry:e.target.value}))}/></label>
      <label>Documento de reemplazo del proveedor<FarmiInput value={receipt.document} onChange={e=>setReceipt(r=>({...r,document:e.target.value}))} maxLength={160}/></label>
      </div><div className="modal-actions"><FarmiButton variant="secondary" type="button" disabled={busy} onClick={()=>setReplacementRecord(null)}>Cancelar</FarmiButton><FarmiButton variant="primary" type="button" disabled={busy||!receipt.lotCode.trim()||!receipt.expiry||!receipt.document.trim()} onClick={()=>void updateStatus(replacementRecord,'Cambio recibido',receipt)}>Confirmar recepción de reemplazo</FarmiButton></div></section>}
    <section className="card supplier-return-history"><div className="card-title"><div><h3><ClipboardList size={17}/> Historial de devoluciones</h3><p>{records.length} registro(s)</p></div><ListExportActions title="Historial de devoluciones" rows={visible} columns={[{title:'Fecha',value:r=>new Date(r.date).toLocaleDateString('es-HN')},{title:'Proveedor',value:r=>r.supplier},{title:'Referencia',value:r=>r.purchaseReference||'—'},{title:'Productos',value:r=>r.items.map(i=>i.productName+' ('+i.quantity+')').join('; ')},{title:'Cantidad',value:r=>r.items.reduce((sum,i)=>sum+i.quantity,0)},{title:'Costo',value:r=>r.totalCost},{title:'Estado',value:r=>r.status}]}/><FarmiFilterField label="Estado" icon="status"><FarmiSelect aria-label="Filtrar por estado" value={filter} onChange={e=>setFilter(e.target.value)}><option>Todos</option><option>Pendiente</option><option>Enviado al proveedor</option><option>Cambio recibido</option><option>Nota de crédito recibida</option><option>Rechazado</option></FarmiSelect></FarmiFilterField></div>
      <ListPagination {...pagination} position="top"/>{visible.length===0?<div className="cart-empty">No hay devoluciones para mostrar.</div>:<div className="table-wrap"><FarmiTable><thead><tr><th>Fecha</th><th>Proveedor</th><th>Referencia</th><th>Producto / motivo</th><th>Cantidad</th><th>Costo</th><th>Estado / acción</th></tr></thead><tbody>{pagination.rows.map(r=><tr key={r.id}><td>{new Date(r.date).toLocaleDateString('es-HN')}</td><td>{r.supplier}</td><td>{r.purchaseReference||'—'}</td><td>{r.items.map(i=><div key={i.productId}><strong>{i.productName}</strong><small>{i.reason}{i.lotId?' · Lote '+(lots.find(l=>l.id===i.lotId)?.lotCode??i.lotId):''}{r.notes ? ' · '+r.notes : ''}{r.replacement?' · Reemplazo '+r.replacement.lotCode+' · '+r.replacement.document:''}</small></div>)}</td><td>{r.items.reduce((sum,i)=>sum+i.quantity,0)}</td><td>{money(r.totalCost)}</td><td><span className="pill">{r.status}</span><div className="table-actions"><FarmiButton variant="secondary" className="secondary" type="button" onClick={()=>printReturn(r)}><Printer size={14}/> Imprimir</FarmiButton>{r.status==='Pendiente'&&<FarmiButton variant="secondary" className="secondary" type="button" disabled={busy||(r.items.some(i=>fefoProductIds.includes(i.productId))&&(!supplierLotReturnsEnabled||r.items.some(i=>fefoProductIds.includes(i.productId)&&(!i.lotId||!i.purchaseCostHistoryId))))} onClick={()=>void dispatch(r)}>Confirmar salida</FarmiButton>}{r.status==='Enviado al proveedor'&&<><FarmiButton variant="secondary" className="secondary" type="button" disabled={busy||(r.items.some(i=>fefoProductIds.includes(i.productId))&&(!supplierLotReturnsEnabled||r.items.length!==1||!r.items[0].lotId||!r.items[0].purchaseCostHistoryId))} onClick={()=>{if(r.items.some(i=>fefoProductIds.includes(i.productId))){setReceipt({lotCode:'',expiry:'',document:''});setReplacementRecord(r);}else void updateStatus(r,'Cambio recibido');}}>Cambio recibido</FarmiButton><FarmiButton variant="secondary" className="secondary" type="button" disabled={busy} onClick={()=>void updateStatus(r,'Nota de crédito recibida')}>Nota de crédito</FarmiButton><FarmiButton variant="secondary" className="secondary" type="button" disabled={busy} onClick={()=>void updateStatus(r,'Rechazado')}>Rechazado</FarmiButton></>}</div></td></tr>)}</tbody></FarmiTable></div>}<ListPagination {...pagination} position="bottom"/>
    </section>
    <p className="supplier-return-footnote">Las devoluciones FEFO se vinculan a la recepción original y su lote exacto. Las devoluciones históricas sin evidencia de origen requieren conciliación. La reposición FEFO requiere documento del proveedor, lote recibido y vencimiento vigente; no genera una compra o deuda adicional.</p>
  </div>;
}
