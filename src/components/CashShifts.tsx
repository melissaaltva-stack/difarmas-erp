import {calculateCashDenominations,HNL_BANKNOTES} from '../services/cashDenominations';
import {useEffect,useRef,useState} from 'react';
import {Wallet,LockKeyhole,RefreshCw,X,History} from 'lucide-react';
import {FarmiButton} from './FarmiButton';
import {FarmiInput,FarmiTextarea} from './FarmiFields';
import {getCashShiftStatus,parseShiftAmount,type CashShiftStatus} from '../services/cashShifts';
import {useCashShifts,type CashShiftController} from '../hooks/useCashShifts';
import './cash-shifts.css';

const money=(n:number)=>new Intl.NumberFormat('es-HN',{style:'currency',currency:'HNL'}).format(n);
const date=(s:string)=>new Date(s).toLocaleString('es-HN',{timeZone:'America/Tegucigalpa',dateStyle:'short',timeStyle:'short'});

export function CashShiftPanel({cash,locked=false,onHistory}:{cash:CashShiftController;locked?:boolean;onHistory:()=>void}){
 const [opening,setOpening]=useState('');
 const [counted,setCounted]=useState('');
 const [note,setNote]=useState('');
 const [countByDenomination,setCountByDenomination]=useState(false);
 const [bills,setBills]=useState<Record<string,string>>({});const [coins,setCoins]=useState('');
 const openingRequest=useRef<string|null>(null);
 const current=cash.status?.current??null;
 const priorId=useRef<string|null>(null);
 useEffect(()=>{if(priorId.current!==current?.id){setCounted('');setNote('');setCountByDenomination(false);setBills({});setCoins('');priorId.current=current?.id??null;}},[current?.id]);
 const amount=parseShiftAmount(opening),denominations=countByDenomination?calculateCashDenominations(bills,coins):null,count=countByDenomination?denominations?.total??null:parseShiftAmount(counted);
 const submitOpen=async()=>{if(amount===null||locked||cash.busy)return;const id=openingRequest.current??crypto.randomUUID();openingRequest.current=id;if(await cash.open(id,amount)){openingRequest.current=null;setOpening('');}};
 const submitClose=async()=>{if(!current||count===null||locked||cash.busy)return;if(await cash.close(current.id,count,note.trim(),denominations?.count)){setCounted('');setNote('');}};
 if(!cash.configured)return <p className="helper">Los turnos de caja no están habilitados en este entorno.</p>;
 return <section className="cash-shift-panel" aria-label="Turnos de caja">
  <div className="cash-shift-status"><Wallet size={21}/><div><strong>{!cash.status?'Caja sin verificar':!cash.status.enabled?'Turnos pendientes de activación':current?'Caja abierta':'Caja cerrada'}</strong><small>{current?'Abierta '+date(current.openedAt):'La facturación en POS requiere un turno abierto.'}</small></div><FarmiButton variant="secondary" size="icon" type="button" aria-label="Actualizar estado de caja" disabled={cash.busy} onClick={()=>void cash.refresh(false)}><RefreshCw size={17}/></FarmiButton></div>
  {cash.error&&<p className="form-error" role="alert">{cash.error}</p>}
  {locked&&<p className="helper" role="status">Finaliza o revisa el cobro pendiente antes de cambiar de turno.</p>}
  {cash.status?.enabled&&cash.status.canOpen&&(!current?<form className="cash-shift-form" onSubmit={e=>{e.preventDefault();void submitOpen();}}>
    <label>Fondo inicial de efectivo (L)<FarmiInput aria-label="Fondo inicial de efectivo" placeholder="0.00" inputMode="decimal" value={opening} onChange={e=>{openingRequest.current=null;setOpening(e.target.value);}} disabled={locked||cash.busy}/></label>
    <FarmiButton variant="primary" type="submit" disabled={amount===null||locked||cash.busy}>{cash.busy?'Abriendo caja…':'Confirmar apertura de caja'}</FarmiButton>
    <small>Ingresa el dinero físico que tienes ahora. Las ventas de turnos anteriores no se vuelven a contar.</small>
   </form>:<>
    <div className="cash-shift-metrics">
     <div><span>Fondo inicial</span><strong>{money(current.opening)}</strong></div><div><span>Entradas</span><strong>{money(current.incoming)}</strong></div>
     <div><span>Salidas</span><strong>{money(current.outgoing)}</strong></div><div><span>Ventas POS</span><strong>{current.posSales}</strong></div>
     <div className="cash-shift-expected"><span>Efectivo esperado</span><strong>{money(current.expected)}</strong></div>
    </div>
    <form className="cash-shift-form" onSubmit={e=>{e.preventDefault();void submitClose();}}>
     <label className="cash-shift-count-option"><FarmiInput type="checkbox" checked={countByDenomination} onChange={e=>setCountByDenomination(e.target.checked)} disabled={locked||cash.busy}/> Contar por denominación</label>
     {countByDenomination?<div className="cash-shift-bills">{HNL_BANKNOTES.map(n=><label key={n}>L {n}<FarmiInput type="number" min="0" step="1" inputMode="numeric" aria-label={'Billetes de '+n+' lempiras'} value={bills[n]??''} onChange={e=>setBills(current=>({...current,[n]:e.target.value}))} disabled={locked||cash.busy}/></label>)}<label>Monedas (L)<FarmiInput type="number" min="0" step="0.01" inputMode="decimal" value={coins} onChange={e=>setCoins(e.target.value)} disabled={locked||cash.busy}/></label><div className="summary-line"><span>Efectivo contado</span><strong>{count===null?'—':money(count)}</strong></div></div>:<label>Efectivo contado (L)<FarmiInput aria-label="Efectivo contado" placeholder="0.00" inputMode="decimal" value={counted} onChange={e=>setCounted(e.target.value)} disabled={locked||cash.busy}/></label>}
     {count!==null&&<div className="summary-line"><span>Diferencia prevista</span><strong>{money(count-current.expected)}</strong></div>}
     <label>Observaciones (opcional)<FarmiTextarea aria-label="Observaciones de cierre" rows={2} maxLength={500} value={note} onChange={e=>setNote(e.target.value)} disabled={locked||cash.busy}/></label>
     <FarmiButton variant="primary" type="submit" disabled={count===null||locked||cash.busy}>{cash.busy?'Cerrando turno…':'Confirmar cierre de turno'}</FarmiButton>
     <small>Al cerrar, el servidor reconcilia los movimientos del turno. Para facturar otra vez, abre un nuevo turno.</small>
    </form>
   </>)}
  {cash.status?.enabled&&<div className="cash-shift-history-action"><FarmiButton variant="secondary" type="button" onClick={onHistory} disabled={cash.busy}><History size={16}/> Historial de turnos</FarmiButton></div>}
 </section>;
}

function CashShiftHistoryDialog({canReview,onClose}:{canReview:boolean;onClose:()=>void}){
 const dialog=useRef<HTMLDialogElement>(null),closeButton=useRef<HTMLButtonElement>(null);
 const [company,setCompany]=useState(false);
 const [revision,setRevision]=useState(0);
 const [result,setResult]=useState<CashShiftStatus|null>(null);
 const [loading,setLoading]=useState(true);
 const [error,setError]=useState('');
 const dismiss=()=>{dialog.current?.close();onClose();};
 useEffect(()=>{const d=dialog.current;if(d&&!d.open){d.showModal();closeButton.current?.focus({preventScroll:true});}return()=>{if(d?.open)d.close();};},[]);
 useEffect(()=>{
  let cancelled=false;
  // A history query must not change the live POS controller's current shift.
  setLoading(true);setError('');setResult(null);
  void getCashShiftStatus(company&&canReview).then(next=>{
   if(cancelled)return;
   if(!next.enabled||(company&&!next.canReview)){setError('No tienes autorización para consultar este historial.');return;}
   setResult(next);
  }).catch(()=>{if(!cancelled)setError('No se pudo consultar el historial de turnos. Reintenta.');}).finally(()=>{if(!cancelled)setLoading(false);});
  return()=>{cancelled=true;};
 },[company,canReview,revision]);
 return <dialog ref={dialog} className="modal cash-shift-dialog cash-shift-history-dialog" aria-label="Historial de turnos" onCancel={e=>{e.preventDefault();dismiss();}}>
  <div className="modal-head"><h2><History size={18}/> Historial de turnos</h2><FarmiButton ref={closeButton} variant="secondary" size="icon" aria-label="Cerrar historial de turnos" type="button" onClick={dismiss}><X size={20}/></FarmiButton></div>
  <div className="cash-shift-history">
   <div className="cash-shift-history-head"><strong>{company?'Todos los usuarios':'Mis turnos'}</strong><div className="cash-shift-history-controls">{canReview&&<FarmiButton variant="secondary" type="button" aria-pressed={company} disabled={loading} onClick={()=>{setLoading(true);setResult(null);setCompany(!company);}}>{company?'Mis turnos':'Todos los usuarios'}</FarmiButton>}<FarmiButton variant="secondary" size="icon" type="button" aria-label="Actualizar historial de turnos" disabled={loading} onClick={()=>setRevision(v=>v+1)}><RefreshCw size={16}/></FarmiButton></div></div>
   {loading?<p className="helper" role="status">Consultando turnos…</p>:error?<p className="form-error" role="alert">{error}</p>:result?.history.length===0?<p className="helper">Todavía no hay turnos registrados.</p>:result&&<div className="cash-shift-history-list">{result.history.map(row=><article key={row.id}><div><strong>{row.closedAt?'Cerrado':'Abierto'} · {date(row.openedAt)}</strong><small>{row.ownerName}{row.closedAt?' · Cierre '+date(row.closedAt):''}</small></div><div><span>Inicial {money(row.opening)}</span><span>Esperado {money(row.expected)}</span>{row.counted!==null&&<span>Contado {money(row.counted)}</span>}{row.difference!==null&&<strong>Diferencia {money(row.difference)}</strong>}</div></article>)}</div>}
  </div>
 </dialog>;
}

export function CashShiftDialog({cash,locked,onClose}:{cash:CashShiftController;locked:boolean;onClose:()=>void}){
 const dialog=useRef<HTMLDialogElement>(null);
 const [history,setHistory]=useState(false);
 useEffect(()=>{const d=dialog.current;if(d&&!d.open){d.showModal();const opening=d.querySelector<HTMLInputElement>('input[aria-label="Fondo inicial de efectivo"]');if(opening&&!opening.disabled)opening.focus({preventScroll:true});}return()=>{if(d?.open)d.close();};},[]);
 return <><dialog ref={dialog} className="modal cash-shift-dialog" aria-label="Turnos de caja" onCancel={e=>{e.preventDefault();if(!cash.busy)onClose();}}><div className="modal-head"><h2><LockKeyhole size={18}/> {cash.status?.enabled&&cash.status.canOpen&&!cash.status.current?"Apertura de caja":"Turnos de caja"}</h2><FarmiButton variant="secondary" size="icon" aria-label="Cerrar ventana de turnos" type="button" disabled={cash.busy} onClick={onClose}><X size={20}/></FarmiButton></div><CashShiftPanel cash={cash} locked={locked} onHistory={()=>setHistory(true)}/></dialog>{history&&<CashShiftHistoryDialog canReview={!!cash.status?.canReview} onClose={()=>setHistory(false)}/>}</>;
}

export function CashShiftFinanceView({userId,demoMode,remoteReady,synced}:{userId:string;demoMode:boolean;remoteReady:boolean;synced:boolean}){
 const cash=useCashShifts(userId,demoMode,remoteReady);
 const [history,setHistory]=useState(false);
 return <><div className="content"><div className="card"><h2>Turnos de caja</h2><CashShiftPanel cash={cash} locked={!synced} onHistory={()=>setHistory(true)}/><p className="helper">Los cierres diarios anteriores siguen disponibles en Historial de cierres.</p></div></div>{history&&<CashShiftHistoryDialog canReview={!!cash.status?.canReview} onClose={()=>setHistory(false)}/>}</>;
}
