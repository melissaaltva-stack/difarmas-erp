import {useEffect,useRef,useState} from 'react';
import {FarmiButton} from './FarmiButton';
import {FarmiInput,FarmiTextarea} from './FarmiFields';
import {FarmiTable} from './FarmiTable';
import type {SaleRecord,SaleAdjustmentRecord,Receivable,ErpSettings,Product,InventoryLot} from '../domain/types';
import {creditRemaining,creditCanRestock,prepareInternalCredit,internalCreditRecord,confirmedInternalCredit,internalCreditHtml,internalCreditAttemptKey,type CreditSelection} from '../services/internalCreditNote';
import {printSheetHtml} from '../services/documentDesign';
import {X,Printer} from 'lucide-react';
import './internal-credit-note.css';
const money=(n:number)=>new Intl.NumberFormat('es-HN',{style:'currency',currency:'HNL'}).format(n);
type Props={sale:SaleRecord;history:SaleAdjustmentRecord[];receivable?:Receivable;settings:ErpSettings;products:Product[];lots:InventoryLot[];managed:number[];userId:string;ready:boolean;canWrite:boolean;record:(a:SaleAdjustmentRecord)=>Promise<boolean>;onClose:()=>void};
export function InternalCreditNote({sale,history,receivable,settings,products,lots,managed,userId,ready,canWrite,record,onClose}:Props){
 const ref=useRef<HTMLDialogElement>(null),busy=useRef(false);
 const key=internalCreditAttemptKey(userId,sale.id);
 const [pending,setPending]=useState<number|null>(()=>{try{const raw=localStorage.getItem(key);if(raw===null)return null;const id=Number(raw);return Number.isSafeInteger(id)&&id>0?id:-1;}catch{return -1;}});
 const [selection,setSelection]=useState<CreditSelection>({}),[reason,setReason]=useState(''),[cashConfirmed,setCashConfirmed]=useState(false),[saving,setSaving]=useState(false),[notice,setNotice]=useState(''),[printing,setPrinting]=useState(false);
 const linked=history.filter(a=>a.saleId===sale.id);
 const confirmed=pending!==null&&linked.some(a=>a.id===pending);
 useEffect(()=>{const d=ref.current;if(d&&!d.open)d.showModal();return()=>{if(d?.open)d.close();};},[]);
 useEffect(()=>{if(confirmed&&ready){try{localStorage.removeItem(key);setPending(null);setSelection({});setReason('');setCashConfirmed(false);setNotice('Nota de crédito interna registrada. Puedes imprimirla desde el historial de esta factura.');}catch{setNotice('Ajuste guardado. No se pudo limpiar el bloqueo local; verifica el historial antes de repetir.');}}},[confirmed,ready,key]);
 let proposal:ReturnType<typeof prepareInternalCredit>|undefined,error='';
 try{proposal=prepareInternalCredit(sale,history,selection,receivable);}catch(e){error=e instanceof Error?e.message:'No se pudo conciliar la factura.';}
 const change=(id:number,patch:Partial<CreditSelection[number]>)=>{setSelection(current=>({...current,[id]:{...(current[id]??{quantity:0,returnToStock:false}),...patch}}));setCashConfirmed(false);};
 const close=()=>{if(!busy.current&&!printing)onClose();};
 const submit=async()=>{
  if(busy.current||pending!==null||!ready||!canWrite||!proposal||!reason.trim()||(proposal.cashRefund>0&&!cashConfirmed))return;
  busy.current=true;setSaving(true);setNotice('');
  try{
   if(Object.entries(selection).some(([id,item])=>item.quantity>0&&item.returnToStock&&!creditCanRestock(sale,Number(id),products,lots,managed)))throw new Error('Un producto o lote no puede reingresar a inventario. Revisa las existencias y el vencimiento.');
   const id=history.reduce((max,a)=>Math.max(max,a.id),Date.now())+1;
   const candidate=internalCreditRecord(sale,history,selection,reason,id,new Date().toISOString(),receivable);
   // Persist the attempt before sending: an uncertain response cannot produce a
   // new ID or another credit after reload until the history is reconciled.
   if(localStorage.getItem(key)!==null)throw new Error('Existe un intento pendiente para esta factura.');
   localStorage.setItem(key,String(id));setPending(id);
   const ok=await record(candidate);
   if(!ok)setNotice('No se confirmó el ajuste. Verifica la sincronización y el historial antes de repetir.');
   else setNotice('Ajuste confirmado. Esperando el registro para imprimir.');
  }catch(e){setNotice(e instanceof Error?e.message:'No se confirmó el ajuste.');}finally{busy.current=false;setSaving(false);}
 };
 const discard=()=>{if(!ready||saving||confirmed||pending===null)return;if(!window.confirm('Confirma que revisaste el historial sincronizado y que este intento no fue registrado. Solo se elimina el bloqueo local; no se modifica ningún documento.'))return;try{localStorage.removeItem(key);setPending(null);setNotice('Bloqueo retirado tras revisión.');}catch{setNotice('No se pudo retirar el bloqueo local.');}};
 const print=async(a:SaleAdjustmentRecord)=>{if(printing||!ready||!confirmedInternalCredit(sale,a,history))return;setPrinting(true);try{await printSheetHtml(internalCreditHtml(sale,a,history,settings.businessName||'DIFARMÁS'),'Nota de crédito interna');}catch{setNotice('No se pudo abrir la impresión. El ajuste guardado permanece intacto.');}finally{setPrinting(false);}};
 return <dialog ref={ref} className="modal farmi-internal-credit-note" aria-labelledby="internal-credit-heading" onCancel={e=>{e.preventDefault();close();}}><header className="modal-head"><div><h2 id="internal-credit-heading">Nota de crédito interna</h2><small>Factura {sale.invoiceNumber} · {sale.customer||'Consumidor final'}</small></div><FarmiButton variant="secondary" size="icon" aria-label="Cerrar nota de crédito" type="button" disabled={saving||printing} onClick={close}><X size={18}/></FarmiButton></header>
 <div className="farmi-credit-scroll" role="region" aria-label="Detalle de nota de crédito" tabIndex={0}><p className="farmi-operation-warning">Documento interno, no fiscal. Una sola operación de devolución ajusta el saldo y el inventario; no apliques otra nota en Cuentas por cobrar por la misma devolución.</p>
 {linked.length>0&&<section><h3>Notas y devoluciones registradas</h3><div className="table-wrap farmi-credit-history"><FarmiTable><thead><tr><th>Referencia interna</th><th>Motivo</th><th>Total</th><th>Documento</th></tr></thead><tbody>{linked.map(a=><tr key={a.id}><td data-label="Referencia interna">NC-INT-{a.id}</td><td data-label="Motivo">{a.reason}</td><td data-label="Total" className="farmi-credit-money">{money(a.amount)}</td><td data-label="Documento">{confirmedInternalCredit(sale,a,history)?<FarmiButton variant="secondary" type="button" disabled={!ready||printing} onClick={()=>void print(a)}><Printer size={15}/> Imprimir nota interna</FarmiButton>:<small>Requiere conciliación</small>}</td></tr>)}</tbody></FarmiTable></div></section>}
 {pending!==null&&!confirmed&&<div className="farmi-operation-warning" role="alert">Hay un intento pendiente. No se permite otro ajuste hasta verificar el historial sincronizado. <FarmiButton variant="secondary" type="button" disabled={!ready||saving} onClick={discard}>Retirar bloqueo tras verificar</FarmiButton></div>}
 {canWrite&&<><h3>Productos a devolver</h3><div className="table-wrap farmi-credit-products"><FarmiTable><thead><tr><th>Producto</th><th>Disponibles</th><th>Cantidad a devolver</th><th>Reingresar</th></tr></thead><tbody>{(sale.items??[]).map((line,index)=>{
 const remaining=creditRemaining(sale,history,line.productId),entry=selection[line.productId],stockable=creditCanRestock(sale,line.productId,products,lots,managed);
 return <tr key={index}><td data-label="Producto"><strong>{line.productName}</strong><small>ISV {line.taxPercent??'—'}%</small></td><td data-label="Disponibles">{remaining}</td><td data-label="Cantidad a devolver"><FarmiInput type="number" min="0" max={remaining} step="1" aria-label={'Cantidad a devolver de '+line.productName} value={entry?.quantity||''} disabled={!ready||saving||pending!==null||!remaining} onChange={e=>change(line.productId,{quantity:Number(e.target.value)})}/></td><td data-label="Reingresar"><FarmiInput type="checkbox" aria-label={'Reingresar '+line.productName+' al inventario'} checked={entry?.returnToStock??false} disabled={!stockable||!entry?.quantity||saving||pending!==null} onChange={e=>change(line.productId,{returnToStock:e.target.checked})}/></td></tr>;
 })}</tbody></FarmiTable></div><small>Marca reingreso únicamente si el producto y lote pueden volver a venderse. Si no, el ajuste no incrementa stock.</small>
 <label>Motivo de devolución<FarmiTextarea value={reason} maxLength={500} placeholder="Motivo obligatorio" disabled={saving||pending!==null} onChange={e=>setReason(e.target.value)}/></label>
 {proposal?<div className="farmi-credit-amounts" role="group" aria-label="Resumen de nota"><span>Base neta</span><strong>{money(proposal.netAmount)}</strong><span>ISV</span><strong>{money(proposal.taxAmount)}</strong><b>Total nota</b><strong>{money(proposal.amount)}</strong><span>Reducción de deuda</span><strong>{money(proposal.debtReduction)}</strong><span>Reembolso en efectivo</span><strong>{money(proposal.cashRefund)}</strong><span>Reembolso pendiente (no pagado)</span><strong>{money(proposal.refundPending)}</strong></div>:<p className="helper">{error}</p>}
 {proposal&&proposal.cashRefund>0&&<label className="inline-check"><FarmiInput type="checkbox" checked={cashConfirmed} onChange={e=>setCashConfirmed(e.target.checked)} disabled={saving||pending!==null}/> Confirmo que entregué {money(proposal.cashRefund)} en efectivo al cliente.</label>}
 </>}
 {notice&&<p role="status">{notice}</p>}</div><footer className="modal-actions"><FarmiButton variant="secondary" type="button" disabled={saving||printing} onClick={close}>Cerrar</FarmiButton>{canWrite&&<FarmiButton variant="primary" type="button" disabled={!ready||saving||pending!==null||!proposal||!reason.trim()||Boolean(proposal.cashRefund&&!cashConfirmed)} onClick={()=>void submit()}>{saving?'Confirmando ajuste…':'Registrar nota de crédito interna'}</FarmiButton>}</footer></dialog>;
}
