import {FarmiSelect,FarmiInput} from './FarmiFields';
import {FarmiFilterField} from './FarmiFilters';
import {FarmiButton} from './FarmiButton';
import {businessDateKey} from '../services/reportingService';
import {FarmiTable} from './FarmiTable';
import {ListPagination,useListPagination} from './ListPagination';
import { useEffect, useRef, useState } from 'react';
import type { Dispatch, SetStateAction } from 'react';
import { ClipboardList, PackageMinus, Plus, Printer } from 'lucide-react';
import type { Product, Supplier, SupplierReturnRecord, SupplierReturnItem, PurchaseRecord, PurchaseCostHistoryEntry } from '../domain/types';
import { ListExportActions } from './ListExportActions';

const money=(value:number)=>new Intl.NumberFormat('es-HN',{style:'currency',currency:'HNL',maximumFractionDigits:2}).format(value);

export function SupplierReturns({initialContext,products,suppliers,purchases,costHistory,records,setRecords,onDispatch,onResolve}:{initialContext?:{productName:string;lotCode:string;expiry:string;supplier:string};products:Product[];suppliers:Supplier[];purchases:PurchaseRecord[];costHistory:PurchaseCostHistoryEntry[];records:SupplierReturnRecord[];setRecords:Dispatch<SetStateAction<SupplierReturnRecord[]>>;onDispatch:(record:SupplierReturnRecord)=>boolean;onResolve:(record:SupplierReturnRecord,status:SupplierReturnRecord['status'])=>boolean}) {
  const [supplier,setSupplier]=useState(()=>suppliers.find(s=>s.active&&s.name.trim().toLocaleLowerCase()===initialContext?.supplier.trim().toLocaleLowerCase())?.name??'');
  const [purchaseReference,setPurchaseReference]=useState('');
  const [productId,setProductId]=useState('');
  const [quantity,setQuantity]=useState('1');
  const [reason,setReason]=useState(initialContext?(initialContext.expiry&&initialContext.expiry<businessDateKey(new Date())?'Producto vencido':'Vencimiento próximo'):'Producto dañado');
  const [notes,setNotes]=useState('');
  const [filter,setFilter]=useState('Todos');
  const [notice,setNotice]=useState('');
  const dispatchLocks=useRef<Set<number>>(new Set());
  const lastSupplierReturnId=useRef(0);
  const nextSupplierReturnId=()=>{const highestStoredId=records.reduce((highest,record)=>Math.max(highest,Number(record.id)||0),0);const nextId=Math.max(Date.now(),highestStoredId,lastSupplierReturnId.current)+1;lastSupplierReturnId.current=nextId;return nextId;};
  useEffect(()=>{dispatchLocks.current.clear();},[records]);
  const supplierPurchases=purchases.filter(p=>p.supplier.trim().toLocaleLowerCase()===supplier.trim().toLocaleLowerCase());
  const selectedPurchase=supplierPurchases.find(p=>String(p.id)===purchaseReference);
  const purchaseLines=selectedPurchase?costHistory.filter(entry=>entry.purchaseId===selectedPurchase.id):[];
  const supplierProducts=purchaseLines.map(entry=>products.find(p=>p.id===entry.productId)).filter((p):p is Product=>Boolean(p));
  const selected=supplierProducts.find(p=>String(p.id)===productId);
  const selectedPurchaseLine=purchaseLines.find(entry=>entry.productId===selected?.id);
  const alreadyReturned=selectedPurchaseLine&&selectedPurchase?records.filter(record=>record.purchaseReference===String(selectedPurchase.id)&&record.supplier.trim().toLocaleLowerCase()===selectedPurchase.supplier.trim().toLocaleLowerCase()&&record.status!=='Rechazado').flatMap(record=>record.items).filter(item=>item.productId===selectedPurchaseLine.productId).reduce((sum,item)=>sum+item.quantity,0):0;
  const remainingInvoiceQty=Math.max(0,(selectedPurchaseLine?.quantity??0)-alreadyReturned);
  const maxReturnQty=Math.min(selected?.stock??0,remainingInvoiceQty);
  const validQty=Number(quantity);
  const create=()=>{
    setNotice('');
    if(!supplier.trim()||!selectedPurchase||!selectedPurchaseLine||!selected||!Number.isInteger(validQty)||validQty<1||validQty>maxReturnQty||!reason.trim()){
      setNotice('Selecciona una factura con historial, un producto de esa factura y una cantidad dentro de lo comprado y disponible.');
      return;
    }
    const item:SupplierReturnItem={productId:selected.id,productName:selected.name,code:selected.code,quantity:validQty,unitCost:selectedPurchaseLine.unitCost,reason};
    const record:SupplierReturnRecord={id:nextSupplierReturnId(),supplier:supplier.trim(),purchaseReference:purchaseReference.trim(),date:new Date().toISOString(),status:'Pendiente',items:[item],totalCost:item.quantity*item.unitCost,reason,notes:notes.trim()};
    setRecords(current=>[record,...current]);
    setPurchaseReference('');setProductId('');setQuantity('1');setNotes('');
    setNotice('Devolución registrada como pendiente. El inventario no se modifica hasta confirmar la salida al proveedor.');
  };
  const updateStatus=(record:SupplierReturnRecord,status:SupplierReturnRecord['status'])=>{if(onResolve(record,status)){setNotice(status==='Nota de crédito recibida'?'Nota de crédito aplicada al saldo pendiente de la factura vinculada.':status==='Cambio recibido'?'Reposición registrada en inventario.':'Devolución marcada como rechazada sin cambios en inventario ni cuentas por pagar.');}else{setNotice(status==='Nota de crédito recibida'?'No se aplicó: la nota de crédito solo puede reducir una factura con saldo pendiente en cuentas por pagar. Las compras de contado o ya pagadas requieren registrar el crédito del proveedor por separado.':'No se pudo completar la operación. Verifica el estado y los datos de la devolución.');}};
  const dispatch=(record:SupplierReturnRecord)=>{
    if(record.status!=='Pendiente'||dispatchLocks.current.has(record.id))return;
    dispatchLocks.current.add(record.id);
    if(onDispatch(record)){setRecords(current=>current.map(row=>row.id===record.id?{...row,status:'Enviado al proveedor'}:row));setNotice('Salida registrada y descontada del inventario.');}
    else {dispatchLocks.current.delete(record.id);setNotice('No se pudo registrar la salida. Verifica el stock disponible y la sincronización.');}
  };
  const printReturn=(record:SupplierReturnRecord)=>{
    const popup=window.open('','_blank','width=900,height=700');
    if(!popup){setNotice('Permite las ventanas emergentes para imprimir la devolución.');return;}
    const esc=(value:unknown)=>String(value??'').replace(/[&<>"']/g,ch=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[ch]??ch));
    const rows=record.items.map(item=>'<tr><td>'+esc(item.code||'—')+'</td><td>'+esc(item.productName)+'</td><td>'+esc(item.reason||record.reason)+'</td><td>'+item.quantity+'</td><td>'+money(item.unitCost)+'</td><td>'+money(item.quantity*item.unitCost)+'</td></tr>').join('');
    popup.document.write('<!doctype html><html lang="es"><head><meta charset="utf-8"><title>Devolución a proveedor</title><style>body{font-family:Arial,sans-serif;color:#222;padding:28px}h1{font-size:22px;margin-bottom:4px}p{margin:7px 0}.brand{font-size:12px;color:#555;margin-bottom:22px}.meta{display:grid;grid-template-columns:1fr 1fr;gap:8px;margin:22px 0}table{width:100%;border-collapse:collapse;margin-top:18px}th,td{border:1px solid #bbb;padding:8px;text-align:left;font-size:12px}th{background:#f1f4f3}.total{text-align:right;font-weight:bold;margin-top:18px}.signatures{display:flex;gap:60px;margin-top:70px}.signatures div{border-top:1px solid #555;text-align:center;flex:1;padding-top:8px;font-size:12px}@media print{button{display:none}}</style></head><body><div class="brand">DIFARMÁS · CONTROL DE PROVEEDORES</div><h1>Solicitud de cambio / devolución a proveedor</h1><p>Documento interno de control de devolución</p><div class="meta"><div><b>N.º de devolución:</b> DEV-'+esc(record.id)+'</div><div><b>Fecha:</b> '+esc(new Date(record.date).toLocaleString('es-HN'))+'</div><div><b>Proveedor:</b> '+esc(record.supplier)+'</div><div><b>Factura / referencia:</b> '+esc(record.purchaseReference||'—')+'</div><div><b>Estado:</b> '+esc(record.status)+'</div><div><b>Motivo:</b> '+esc(record.reason)+'</div></div><FarmiTable><thead><tr><th>Código</th><th>Producto</th><th>Motivo</th><th>Cantidad</th><th>Costo unitario</th><th>Total</th></tr></thead><tbody>'+rows+'</tbody></FarmiTable><div class="total">Total de costo: '+money(record.totalCost)+'</div><p><b>Observaciones:</b> '+esc(record.notes||'—')+'</p><div class="signatures"><div>Entregado por</div><div>Recibido por proveedor</div></div><script>window.onload=()=>window.print();</script></body></html>');
    popup.document.close();
  };
  const visible=records.filter(r=>filter==='Todos'||r.status===filter);
 const pagination=useListPagination(visible,filter);
  return <div className="supplier-returns-content">
    
    <div className="card supplier-return-form-card"><div className="card-title"><div><h3><PackageMinus size={17}/> Nueva devolución</h3><p>La salida de inventario solo se registra al confirmar el envío.</p></div></div>
      <div className="form-grid supplier-return-form-grid">
        {initialContext&&<p className="settings-hint" role="status">{initialContext.productName} · Lote {initialContext.lotCode||'Sin registrar'} · Vence {initialContext.expiry||'Sin fecha'} · Proveedor: {initialContext.supplier||'Sin registrar'}. Selecciona la factura real y verifica el lote antes de registrar la devolución.</p>}
        <label>Proveedor<FarmiSelect value={supplier} onChange={e=>{setSupplier(e.target.value);setPurchaseReference('');setProductId("");}}><option value="">Seleccionar proveedor</option>{suppliers.filter(s=>s.active).map(s=><option key={s.id} value={s.name}>{s.name}</option>)}</FarmiSelect></label>
        <label>Factura de compra<FarmiSelect value={purchaseReference} onChange={e=>setPurchaseReference(e.target.value)} disabled={!supplier}><option value="">Seleccionar factura de compra</option>{supplierPurchases.map(p=><option key={p.id} value={String(p.id)}>{p.invoiceNumber?.trim()||`Compra #${p.id}`} · {new Date(p.date).toLocaleDateString("es-HN")}</option>)}</FarmiSelect>{supplier&&supplierPurchases.length===0&&<small className="helper">No hay compras registradas para este proveedor.</small>}</label>
        <label>Producto<FarmiSelect value={productId} onChange={e=>setProductId(e.target.value)} disabled={!supplier}><option value="">Seleccionar producto</option>{supplierProducts.map(p=>{const line=purchaseLines.find(entry=>entry.productId===p.id);return <option key={p.id} value={p.id}>{p.name} · Facturado: {line?.quantity??0} · Stock: {p.stock}</option>;})}</FarmiSelect>{supplier&&purchaseReference&&!supplierProducts.length&&<small className="helper">Esta factura no tiene detalle de productos disponible. No se puede validar la devolución contra ella.</small>}</label>
        <label>Cantidad<FarmiInput type="number" min="1" max={maxReturnQty||1} step="1" value={quantity} onChange={e=>setQuantity(e.target.value)}/>{selected&&<small className="helper">Pendiente de devolver: {remainingInvoiceQty} · Stock disponible: {selected.stock} · Costo de factura: {money(selectedPurchaseLine?.unitCost??0)}</small>}</label>
        <label>Motivo<FarmiSelect value={reason} onChange={e=>setReason(e.target.value)}><option>Producto dañado</option><option>Producto vencido</option><option>Vencimiento próximo</option><option>Error de despacho</option><option>Producto incorrecto</option><option>Retiro de producto</option><option>Otro</option></FarmiSelect></label>
        <label>Observaciones<FarmiInput value={notes} onChange={e=>setNotes(e.target.value)} placeholder="Lote, vencimiento, acuerdo con proveedor…"/></label>
      </div>
      {notice&&<p className={notice.startsWith('No se pudo')||notice.startsWith('Revisa')?'form-error':'helper'} role="status">{notice}</p>}
      <div className="supplier-return-form-actions"><FarmiButton variant="primary" className="primary" type="button" onClick={create}><Plus size={16}/> Registrar devolución</FarmiButton></div>
    </div>
    <section className="card supplier-return-history"><div className="card-title"><div><h3><ClipboardList size={17}/> Historial de devoluciones</h3><p>{records.length} registro(s)</p></div><ListExportActions title="Historial de devoluciones" rows={visible} columns={[{title:'Fecha',value:r=>new Date(r.date).toLocaleDateString('es-HN')},{title:'Proveedor',value:r=>r.supplier},{title:'Referencia',value:r=>r.purchaseReference||'—'},{title:'Productos',value:r=>r.items.map(i=>i.productName+' ('+i.quantity+')').join('; ')},{title:'Cantidad',value:r=>r.items.reduce((sum,i)=>sum+i.quantity,0)},{title:'Costo',value:r=>r.totalCost},{title:'Estado',value:r=>r.status}]}/><FarmiFilterField label="Estado" icon="status"><FarmiSelect aria-label="Filtrar por estado" value={filter} onChange={e=>setFilter(e.target.value)}><option>Todos</option><option>Pendiente</option><option>Enviado al proveedor</option><option>Cambio recibido</option><option>Nota de crédito recibida</option><option>Rechazado</option></FarmiSelect></FarmiFilterField></div>
      <ListPagination {...pagination} position="top"/>{visible.length===0?<div className="cart-empty">No hay devoluciones para mostrar.</div>:<div className="table-wrap"><FarmiTable><thead><tr><th>Fecha</th><th>Proveedor</th><th>Referencia</th><th>Producto / motivo</th><th>Cantidad</th><th>Costo</th><th>Estado / acción</th></tr></thead><tbody>{pagination.rows.map(r=><tr key={r.id}><td>{new Date(r.date).toLocaleDateString('es-HN')}</td><td>{r.supplier}</td><td>{r.purchaseReference||'—'}</td><td>{r.items.map(i=><div key={i.productId}><strong>{i.productName}</strong><small>{i.reason}{r.notes ? ' · '+r.notes : ''}</small></div>)}</td><td>{r.items.reduce((sum,i)=>sum+i.quantity,0)}</td><td>{money(r.totalCost)}</td><td><span className="pill">{r.status}</span><div className="table-actions"><FarmiButton variant="secondary" className="secondary" type="button" onClick={()=>printReturn(r)}><Printer size={14}/> Imprimir</FarmiButton>{r.status==='Pendiente'&&<FarmiButton variant="secondary" className="secondary" type="button" onClick={()=>dispatch(r)}>Confirmar salida</FarmiButton>}{r.status==='Enviado al proveedor'&&<><FarmiButton variant="secondary" className="secondary" type="button" onClick={()=>updateStatus(r,'Cambio recibido')}>Cambio recibido</FarmiButton><FarmiButton variant="secondary" className="secondary" type="button" onClick={()=>updateStatus(r,'Nota de crédito recibida')}>Nota de crédito</FarmiButton><FarmiButton variant="secondary" className="secondary" type="button" onClick={()=>updateStatus(r,'Rechazado')}>Rechazado</FarmiButton></>}</div></td></tr>)}</tbody></FarmiTable></div>}<ListPagination {...pagination} position="bottom"/>
    </section>
    <p className="supplier-return-footnote">Los movimientos se registran por producto y costo promedio; no se asignan a un lote específico.</p>
  </div>;
}
