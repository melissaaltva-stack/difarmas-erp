import {parseCashAmount,canEditCashMovement,buildCashCorrection,cashMovementCategories,type CashCorrectionScope} from '../services/cashMovementEditing';
import {cashShiftsConfigured,getCashMovementCorrectionScope} from '../services/cashShifts';
import {CashDenominations} from './CashDenominations';
import {calculateCashDenominations,HNL_BANKNOTES} from '../services/cashDenominations';
import {FarmiInput,FarmiSelect,FarmiTextarea} from './FarmiFields';
import {FarmiButton} from './FarmiButton';
import {OperationalSearch} from './OperationalSearch';
import {FinanceHistorySearch} from './FinanceHistorySearch';
import {directoryMatches} from '../services/directorySearch';
import {SalesContinuityOverview} from './SalesContinuityOverview';
import {HistoricalSales} from './HistoricalSales';
import {FarmiFilterBar,FarmiFilterField} from './FarmiFilters';
import {FarmiTable} from './FarmiTable';
import {SummaryIndicatorIcon} from './SummaryIndicatorIcon';
import {spanishTextProps} from '../services/spanishAccents';
import { buildRefundPayment, refundBalance, refundPaid } from '../services/refundPaymentService';
import { businessDateKey } from '../services/reportingService';
import { salesEvents, summarizeSales, receivableBalance } from '../services/reportingService';
import { type SaveFinance, validMoney } from '../services/financeService';
import {ListPagination,useListPagination} from './ListPagination';
import * as React from 'react';
import { ListExportActions } from './ListExportActions';
import { useEffect, useRef, useState } from 'react';
import { Activity, AlertTriangle, DollarSign, ShoppingCart, TrendingUp, Wallet, Search, Plus, Pencil, Package, History, Target, BrainCircuit, Scale, SlidersHorizontal, ShieldCheck, CheckCircle2, Clock3, ListChecks, ReceiptText, WalletCards, ArrowUpDown, Brain, LineChart, BarChart3, Megaphone, ShoppingBag, Award, Boxes, Users, X, Calculator, LayoutDashboard, Printer } from 'lucide-react';
import type { SaleRecord, SaleAdjustmentRecord, Expense, Receivable, Payable, PurchaseRecord, CashClosure, CashMovement, CashOpeningBalance, PaymentTransaction } from '../domain/types';
// Caja utiliza la fecha empresarial de Honduras, igual que PostgreSQL.
const validPayment = (value:number, balance:number) => validMoney(value) && value > 0 && value <= balance;
const currentMonthKey = (d = new Date()) => businessDateKey(d).slice(0,7);
const isCurrentMonth = (date:string) => businessDateKey(date).slice(0,7) === currentMonthKey();

import {salePaymentLabel} from '../services/mixedPaymentService';
import { canWriteFinance, sumSales, sumProfit, sumExpenses, cashExpenses, cashMovementTotals, pendingReceivables, pendingPayables, cashSales, collectedReceivables, supplierPayments, calculateExpectedCash, createCashClosure, addCashMovement } from '../services/financeService';

const money = (value: number) => new Intl.NumberFormat('es-HN', { style: 'currency', currency: 'HNL', maximumFractionDigits: 2 }).format(value);

export function Finance({demoMode=false,historicalAccess=false,section='resumen',hideSectionHeading=false,onOpenHistoricalReport,sales,saleAdjustments,purchases,expenses,setExpenses,receivables,setReceivables,payables,setPayables,closures,setClosures,movements,setMovements,openingBalances,setOpeningBalances,paymentTransactions,setPaymentTransactions,saveFinance,remoteReady,syncStatus}:{demoMode?:boolean;historicalAccess?:boolean;section?:'resumen'|'gastos'|'ventas'|'compras_recibidas'|'cobrar'|'pagar'|'historial_pagos'|'movimientos'|'cierre'|'historial_cierres';hideSectionHeading?:boolean;onOpenHistoricalReport?:()=>void;sales:SaleRecord[];saleAdjustments:SaleAdjustmentRecord[];purchases:PurchaseRecord[];expenses:Expense[];setExpenses:React.Dispatch<React.SetStateAction<Expense[]>>;receivables:Receivable[];setReceivables:React.Dispatch<React.SetStateAction<Receivable[]>>;payables:Payable[];setPayables:React.Dispatch<React.SetStateAction<Payable[]>>;closures:CashClosure[];setClosures:React.Dispatch<React.SetStateAction<CashClosure[]>>;movements:CashMovement[];setMovements:React.Dispatch<React.SetStateAction<CashMovement[]>>;openingBalances:CashOpeningBalance[];setOpeningBalances:React.Dispatch<React.SetStateAction<CashOpeningBalance[]>>;paymentTransactions:PaymentTransaction[];setPaymentTransactions:React.Dispatch<React.SetStateAction<PaymentTransaction[]>>;saveFinance:SaveFinance;remoteReady:boolean;syncStatus:'loading'|'saving'|'synced'|'error'}) {
  const shiftsConfigured=!demoMode&&cashShiftsConfigured();
  const [verifiedCashScope,setVerifiedCashScope]=useState<CashCorrectionScope|null>(null);
  const checkingCorrection=useRef(false);
  const [checkingCashEdit,setCheckingCashEdit]=useState(false);
  const cashScope=shiftsConfigured?verifiedCashScope:{enabled:false,eligibleIds:[]};
  useEffect(()=>{
   if(!shiftsConfigured||section!=='movimientos'||!remoteReady||syncStatus!=='synced'){setVerifiedCashScope(null);return;}
   let active=true,sequence=0;
   const refresh=async()=>{
    const request=++sequence;
    try{const scope=await getCashMovementCorrectionScope();if(active&&request===sequence)setVerifiedCashScope(scope);}
    catch{if(active&&request===sequence)setVerifiedCashScope(null);}
   };
   setVerifiedCashScope(null);void refresh();
   const timer=window.setInterval(()=>{if(document.visibilityState==='visible')void refresh();},20000);
   const focus=()=>void refresh();window.addEventListener('focus',focus);
   return()=>{active=false;window.clearInterval(timer);window.removeEventListener('focus',focus);};
  },[shiftsConfigured,section,remoteReady,syncStatus,movements]);
  const [cashEdit,setCashEdit]=useState<CashMovement|null>(null);const [cashType,setCashType]=useState<CashMovement['type']>('Entrada'),[cashDesc,setCashDesc]=useState(''),[cashAmount,setCashAmount]=useState(''),[cashCategory,setCashCategory]=useState<string>('Otros');
  const [description,setDescription]=useState(''); const [amount,setAmount]=useState(0); const [category,setCategory]=useState('Operación'); const [expensePaymentMethod,setExpensePaymentMethod]=useState<'Efectivo'|'Transferencia'>('Efectivo');
  const [paymentAmount,setPaymentAmount]=useState<Record<number,number>>({}); const [supplierPaymentMethod,setSupplierPaymentMethod]=useState<'Efectivo'|'Transferencia'>('Efectivo'); const [collectionPaymentMethod,setCollectionPaymentMethod]=useState<'Efectivo'|'Transferencia'>('Efectivo');
  const [refundInputs,setRefundInputs]=useState<Record<number,{amount:string;method:'Efectivo'|'Transferencia';reference:string}>>({});
  const [opening,setOpening]=useState(0); const [manualCount,setManualCount]=useState(0); const [note,setNote]=useState('');
  const [countByDenomination,setCountByDenomination]=useState(false);const [billInputs,setBillInputs]=useState<Record<string,string>>({});const [coinsInput,setCoinsInput]=useState('');
  const denominationCount=calculateCashDenominations(billInputs,coinsInput);const counted=countByDenomination?(denominationCount?.total??0):manualCount;
  const validCount=!countByDenomination||denominationCount!==null;

  const [saving,setSaving]=useState(false);const [notice,setNotice]=useState('');const savingRef=useRef(false);
  const [refundOpen,setRefundOpen]=useState(false);
  const refundDialog=useRef<HTMLDialogElement>(null);
  const closeRefund=()=>{if(!savingRef.current)setRefundOpen(false);};
  useEffect(()=>{
    const el=refundDialog.current;
    if(refundOpen&&section==='resumen'&&el&&!el.open)el.showModal();
    return()=>{if(el?.open)el.close();};
  },[refundOpen,section]);
  useEffect(()=>{if(section!=='resumen')setRefundOpen(false);},[section]);
  const canWrite=canWriteFinance(remoteReady,syncStatus)&&!saving;
  const persist=async(patch:Parameters<SaveFinance>[0])=>{if(!canWrite||savingRef.current)return false;savingRef.current=true;setSaving(true);setNotice('Confirmando guardado…');try{const ok=await saveFinance(patch);setNotice(ok?'':'No se confirmó la operación. Verifica la sincronización antes de repetir.');return ok;}catch{setNotice('No se confirmó la operación.');return false;}finally{savingRef.current=false;setSaving(false);}};
  const paymentLocks=useRef<Set<string>>(new Set()); const closingRef=useRef(false); const [isClosing,setIsClosing]=useState(false);
  const lastFinanceIds=useRef({expense:0,movement:0,closure:0,transaction:0});
  const nextFinanceId=(kind:keyof typeof lastFinanceIds.current,rows:{id:number}[])=>{const highest=rows.reduce((max,row)=>Math.max(max,Number(row.id)||0),0);const next=Math.max(Date.now(),highest,lastFinanceIds.current[kind])+1;lastFinanceIds.current[kind]=next;return next;};
  useEffect(()=>{paymentLocks.current.clear();},[receivables,payables,paymentTransactions]);
  useEffect(()=>{closingRef.current=false;setIsClosing(false);},[closures]);
  const today=businessDateKey(new Date());
  const todayOpening=openingBalances.find(item=>item.date===today);
  const openingSaved=Boolean(todayOpening&&todayOpening.amount===opening);
  useEffect(()=>{
    if(todayOpening){setOpening(todayOpening.amount);return;}
    if(closures.length){
      const latest=closures.reduce((a,b)=>new Date(a.date).getTime()>new Date(b.date).getTime()?a:b);
      setOpening(latest.counted);
    }
  },[todayOpening?.date,todayOpening?.amount,closures]);
  const salesSummary=summarizeSales(salesEvents(sales,saleAdjustments));const salesTotal=salesSummary.revenue; const profit=salesSummary.profit; const expenseTotal=sumExpenses(expenses); const cashExpenseTotal=cashExpenses(expenses);
  const receivablePending=pendingReceivables(receivables); const payablePending=pendingPayables(payables);
  const cashSalesTotal=cashSales(sales); const collected=collectedReceivables(receivables); const supplierPaymentsTotal=supplierPayments(payables);
  const cashCollections=receivables.reduce((sum,r)=>{
    const transactions=paymentTransactions.filter(t=>t.type==='Cobro'&&t.accountId===r.id);
    const recorded=transactions.reduce((total,t)=>total+t.amount,0);
    const cash=transactions.filter(t=>(t.paymentMethod??'Efectivo')==='Efectivo'&&!t.cashCollectorId).reduce((total,t)=>total+t.amount,0);
    return sum+Math.max(0,r.paid-recorded)+cash;
  },0);
  const cashSupplierPayments=payables.reduce((sum,r)=>{
    const transactions=paymentTransactions.filter(t=>t.type==='Pago proveedor'&&t.accountId===r.id);
    const recorded=transactions.reduce((total,t)=>total+t.amount,0);
    const cash=transactions.filter(t=>(t.paymentMethod??'Efectivo')==='Efectivo'&&!t.cashCollectorId).reduce((total,t)=>total+t.amount,0);
    return sum+Math.max(0,r.paid-recorded)+cash;
  },0);
  const { incoming: cashMovementIn, outgoing: cashMovementOut } = cashMovementTotals(movements);
  const cashFlow=cashSalesTotal+cashCollections+cashMovementIn-cashExpenseTotal-cashSupplierPayments-purchases.filter(p=>p.paymentMethod==='Efectivo').reduce((sum,p)=>sum+p.total,0)-cashMovementOut;
  const todayClosure=closures.find(closure=>businessDateKey(closure.date)===today);
  const alreadyClosedToday=Boolean(todayClosure);
  const clearCashForm=()=>{setCashEdit(null);setCashType('Entrada');setCashDesc('');setCashAmount('');setCashCategory('Otros');};
  const beginCashEdit=(m:CashMovement)=>{if(!canWrite||!canEditCashMovement(m,movements,closures,new Date(),cashScope))return;setCashEdit(m);setCashType(m.type);setCashDesc(m.description);setCashAmount(m.amount.toFixed(2));setCashCategory(m.category);setNotice('');};
  const submitCash=async()=>{
   if(!canWrite||savingRef.current||checkingCorrection.current)return;
   const now=new Date(),value=parseCashAmount(cashAmount);
   if(closures.some(c=>businessDateKey(c.date)===businessDateKey(now))){setNotice('La caja de hoy está cerrada. No se pueden registrar ni corregir movimientos.');return;}
   if(!cashDesc.trim()||value===null){setNotice('Ingresa una descripción y un monto válido en lempiras (hasta dos decimales).');return;}
   let next:CashMovement[];
   if(cashEdit){
    let scope=cashScope;
    if(shiftsConfigured){
      checkingCorrection.current=true;setCheckingCashEdit(true);
      try{scope=await getCashMovementCorrectionScope();setVerifiedCashScope(scope);}
      catch{scope=null;setVerifiedCashScope(null);}
      finally{checkingCorrection.current=false;setCheckingCashEdit(false);}
      if(!canEditCashMovement(cashEdit,movements,closures,new Date(),scope)){
       setNotice('No se puede corregir: el turno original está cerrado o no se puede verificar que siga abierto. El historial no se modificó.');return;
      }
    }
    const rows=buildCashCorrection(cashEdit,{type:cashType,description:cashDesc,amount:value,category:cashCategory},movements,closures,now,nextFinanceId('movement',movements),nextFinanceId('movement',movements),scope);
    if(!rows){setNotice('No hay cambios válidos o el movimiento ya no puede editarse. Revisa el historial.');return;}
    next=[rows[1],rows[0],...movements];
   }else next=[addCashMovement(cashType,cashDesc.trim(),value,cashCategory,now,nextFinanceId('movement',movements)),...movements];
   if(await persist({cashMovements:next})){clearCashForm();setNotice(cashEdit?'Movimiento corregido. El original queda en el historial.':'Movimiento registrado.');}
  };
  const saveOpening=async()=>{if(!canWrite||alreadyClosedToday||!validMoney(opening))return;await persist({cashOpenings:[...openingBalances.filter(item=>item.date!==today),{date:today,amount:opening,updatedAt:new Date().toISOString()}]});};
  const dayMovementIn=movements.filter(m=>m.category!=='Banco'&&businessDateKey(m.date)===today&&m.type==='Entrada').reduce((a,m)=>a+m.amount,0); const dayMovementOut=movements.filter(m=>m.category!=='Banco'&&businessDateKey(m.date)===today&&m.type==='Salida').reduce((a,m)=>a+m.amount,0);
  const daySales=cashSales(sales.filter(s=>businessDateKey(s.date)===today));
  const dayCollections=receivables.reduce((sum,r)=>{
    const accountTransactions=paymentTransactions.filter(t=>t.type==='Cobro'&&t.accountId===r.id);
    if(accountTransactions.length>0) {
      const recorded=accountTransactions.reduce((total,t)=>total+t.amount,0);
      const legacyUnrecorded=Math.max(0,r.paid-recorded);
      const todayRecorded=accountTransactions.filter(t=>businessDateKey(t.date)===today&&(t.paymentMethod??'Efectivo')==='Efectivo'&&!t.cashCollectorId).reduce((a,t)=>a+t.amount,0);
      return sum+todayRecorded+(r.lastPaymentDate&&businessDateKey(r.lastPaymentDate)===today?legacyUnrecorded:0);
    }
    return sum+(r.lastPaymentDate&&businessDateKey(r.lastPaymentDate)===today?Math.min(r.paid,r.total):0);
  },0);
  const dayExpenses=expenses.filter(e=>businessDateKey(e.date)===today&&(e.paymentMethod??'Efectivo')==='Efectivo').reduce((a,e)=>a+e.amount,0);
  const dayCashPurchases=purchases.filter(p=>businessDateKey(p.date)===today&&p.paymentMethod==='Efectivo').reduce((a,p)=>a+p.total,0);
  const daySupplierPayments=payables.reduce((sum,r)=>{
    const accountTransactions=paymentTransactions.filter(t=>t.type==='Pago proveedor'&&t.accountId===r.id);
    if(accountTransactions.length>0) {
      const recorded=accountTransactions.reduce((total,t)=>total+t.amount,0);
      const legacyUnrecorded=Math.max(0,r.paid-recorded);
      const todayRecorded=accountTransactions.filter(t=>businessDateKey(t.date)===today&&(t.paymentMethod??'Efectivo')==='Efectivo'&&!t.cashCollectorId).reduce((a,t)=>a+t.amount,0);
      return sum+todayRecorded+(r.lastPaymentDate&&businessDateKey(r.lastPaymentDate)===today?legacyUnrecorded:0);
    }
    return sum+(r.lastPaymentDate&&businessDateKey(r.lastPaymentDate)===today?Math.min(r.paid,r.total):0);
  },0);
  const expected=calculateExpectedCash(opening,daySales,dayCollections,dayMovementIn,dayExpenses+dayCashPurchases,daySupplierPayments,dayMovementOut);
  const printClosure=todayClosure??{id:0,date:new Date().toISOString(),opening,cashSales:daySales,collections:dayCollections,expenses:dayExpenses,supplierPayments:daySupplierPayments,purchasesCash:dayCashPurchases,expected,counted,difference:Math.round((counted-expected)*100)/100,note};
  const printOtherMovements=printClosure.expected-printClosure.opening-printClosure.cashSales-printClosure.collections+printClosure.expenses+(printClosure.purchasesCash??0)+printClosure.supplierPayments;
  const addExpense=async()=>{if(!canWrite||!description.trim()||!validMoney(amount)||amount<=0)return;const expense:Expense={id:nextFinanceId('expense',expenses),description:description.trim(),amount,category,date:new Date().toISOString(),paymentMethod:expensePaymentMethod};if(!await persist({expenses:[...expenses,expense]}))return;setDescription('');setAmount(0);};
  const collect=async(r:Receivable)=>{if(!canWrite)return;const lock='Cobro:'+r.id;if(paymentLocks.current.has(lock))return;const balance=receivableBalance(r);const value=paymentAmount[r.id]||0;if(!validPayment(value,balance))return;paymentLocks.current.add(lock);const date=new Date().toISOString();const ok=await persist({receivables:receivables.map(x=>x.id===r.id?{...x,paid:x.paid+value,lastPaymentDate:date}:x),paymentTransactions:[{id:nextFinanceId('transaction',paymentTransactions),type:'Cobro',accountId:r.id,party:r.customer,amount:value,date,paymentMethod:collectionPaymentMethod},...paymentTransactions]});paymentLocks.current.delete(lock);if(!ok)return;setPaymentAmount(current=>({...current,[r.id]:0}));};
  const paySupplier=async(r:Payable)=>{if(!canWrite)return;const lock='Pago proveedor:'+r.id;if(paymentLocks.current.has(lock))return;const balance=Math.max(0,r.total-r.paid);const value=paymentAmount[r.id]||0;if(!validPayment(value,balance))return;paymentLocks.current.add(lock);const date=new Date().toISOString();const ok=await persist({payables:payables.map(x=>x.id===r.id?{...x,paid:x.paid+value,lastPaymentDate:date}:x),paymentTransactions:[{id:nextFinanceId('transaction',paymentTransactions),type:'Pago proveedor',accountId:r.id,party:r.supplier,amount:value,date,paymentMethod:supplierPaymentMethod},...paymentTransactions]});paymentLocks.current.delete(lock);if(!ok)return;setPaymentAmount(current=>({...current,[r.id]:0}));};
  const closeCash=async()=>{if(!canWrite||closingRef.current||alreadyClosedToday||!openingSaved||!validMoney(opening)||!validCount||!validMoney(counted))return;closingRef.current=true;setIsClosing(true);const ok=await persist({cashClosures:[{...createCashClosure(opening,daySales,dayCollections,dayExpenses,daySupplierPayments,expected,counted,note,new Date(),dayCashPurchases,nextFinanceId('closure',closures)),...(countByDenomination&&denominationCount?{cashCount:denominationCount.count}:{})},...closures]});closingRef.current=false;setIsClosing(false);if(!ok)return;setManualCount(0);setBillInputs({});setCoinsInput('');setCountByDenomination(false);setNote('');};
  const obligations=saleAdjustments.filter(a=>(a.refundPending??0)>0);
  const refundInput=(id:number)=>refundInputs[id]??{amount:'',method:'Efectivo' as const,reference:''};
  const updateRefund=(id:number,patch:Partial<ReturnType<typeof refundInput>>)=>setRefundInputs(current=>({...current,[id]:{...refundInput(id),...patch}}));
  const registerRefund=async(a:SaleAdjustmentRecord)=>{
    if(!canWrite||savingRef.current)return;
    const input=refundInput(a.id);
    const movement=buildRefundPayment(a,movements,Number(input.amount),input.method,input.reference,nextFinanceId('movement',movements),new Date(),closures.map(c=>businessDateKey(c.date)));
    if(!movement){setNotice('Revisa el importe, la referencia única y el estado de caja.');return;}
    if(await persist({cashMovements:[movement,...movements]}))updateRefund(a.id,{amount:'',reference:''});
  };
  const [historyQueries,setHistoryQueries]=useState<Record<string,string>>({});
  const queryFor=(key:string)=>historyQueries[key]??'';
  const selectedQuery=queryFor(section);
  const findHistory=<T,>(rows:T[],fields:(row:T)=>readonly unknown[])=>selectedQuery.trim()?rows.filter(row=>directoryMatches(fields(row),selectedQuery)):rows;
  const dateFields=(date:string)=>[date,new Date(date).toLocaleDateString('es-HN')];
  const expenseRows=section==='gastos'?findHistory(expenses.slice().reverse(),e=>[e.description,e.category,e.paymentMethod,...dateFields(e.date)]):expenses;
  const saleRows=section==='ventas'?findHistory(sales.slice().reverse(),x=>[x.invoiceNumber,x.customer||'Contado',salePaymentLabel(x),...dateFields(x.date)]):sales;
  const paymentRows=section==='historial_pagos'?findHistory(paymentTransactions,t=>[t.party,t.type,t.paymentMethod,t.reference,...dateFields(t.date)]):paymentTransactions;
  const movementRows=section==='movimientos'?findHistory(movements,m=>[m.description,m.type,m.category,...dateFields(m.date)]):movements;
  const closureRows=section==='historial_cierres'?findHistory(closures,x=>[x.note,...dateFields(x.date)]):closures;
  const historySearch=(label:string,placeholder:string,count:number,total:number)=><FinanceHistorySearch label={label} placeholder={placeholder} query={selectedQuery} onChange={query=>setHistoryQueries(current=>({...current,[section]:query}))} count={count} total={total}/>;
  const pageKey=JSON.stringify([section,selectedQuery]);
  const expensePage=useListPagination(expenseRows,pageKey);
  const salesPage=useListPagination(saleRows,pageKey);
  const receivablePage=useListPagination(receivables.slice().reverse(),section);
  const payablePage=useListPagination(payables.slice().reverse(),section);
  const paymentPage=useListPagination(paymentRows,pageKey);
  const movementPage=useListPagination(movementRows,pageKey);
  const closurePage=useListPagination(closureRows,pageKey);
  return <div className="content">
  {notice&&<p role="status">{notice}</p>}
  {!canWrite&&syncStatus!=='loading'&&<div className="settings-notice" role="status">{syncStatus==='error'?'Solo lectura: falló la sincronización. Revisa la conexión antes de registrar operaciones.':'Guardando cambios en la nube. Espera a que termine la sincronización.'}</div>}
  {section === 'resumen' && <><p>Alcance: finanzas de esta cuenta, no consolidado empresarial.</p><div className="grid metrics"><article className="card metric"><div className="metric-top"><span>Ventas netas sin ISV</span><ShoppingCart size={20}/></div><strong>{money(salesTotal)}</strong><small>{sales.length} operaciones</small></article><article className="card metric"><div className="metric-top"><span>Utilidad bruta</span><TrendingUp size={20}/></div><strong>{money(profit)}</strong></article><article className="card metric"><div className="metric-top"><span>Por cobrar</span><DollarSign size={20}/></div><strong>{money(receivablePending)}</strong></article><article className="card metric"><div className="metric-top"><span>Por pagar</span><Wallet size={20}/></div><strong>{money(payablePending)}</strong></article></div>
  <div className="grid metrics"><article className="card metric"><div className="metric-top"><span>Flujo de caja</span><Activity size={20}/></div><strong>{money(cashFlow)}</strong><small>Entradas de efectivo − egresos</small></article><article className="card metric"><div className="metric-top"><span>Ventas contado</span><DollarSign size={20}/></div><strong>{money(cashSalesTotal)}</strong></article><article className="card metric"><div className="metric-top"><span>Cobros</span><DollarSign size={20}/></div><strong>{money(collected)}</strong></article><article className="card metric"><div className="metric-top"><span>Pagos proveedores</span><Wallet size={20}/></div><strong>{money(supplierPaymentsTotal)}</strong></article></div></>}
  {section==='resumen'&&<div className="page-intro standard-invoice-shortcuts finance-summary-shortcuts"><button type="button" title="Consultar y registrar reembolsos" className="orders-pending-shortcut" aria-haspopup="dialog" aria-expanded={refundOpen} onClick={()=>setRefundOpen(true)}><span className="orders-pending-shortcut-icon"><ReceiptText size={18}/></span><span className="orders-pending-shortcut-copy"><strong>Reembolsos a clientes</strong><small>Consultar y registrar reembolsos</small></span></button>{onOpenHistoricalReport&&<button type="button" title="Consultar historial" className="orders-pending-shortcut" onClick={onOpenHistoricalReport}><span className="orders-pending-shortcut-icon"><BarChart3 size={18}/></span><span className="orders-pending-shortcut-copy"><strong>Reporte financiero histórico</strong><small>Consultar historial</small></span></button>}</div>}
  {section==='resumen'&&historicalAccess&&<SalesContinuityOverview sales={sales} adjustments={saleAdjustments}/>}
  {section==='resumen'&&refundOpen&&<dialog ref={refundDialog} className="modal finance-refund-dialog" aria-labelledby="finance-refund-title" onCancel={e=>{e.preventDefault();closeRefund();}}><div className="modal-head"><h2 id="finance-refund-title">Reembolsos a clientes</h2><FarmiButton variant="secondary" size="icon" className="icon-btn" type="button" aria-label="Cerrar reembolsos" disabled={saving} onClick={closeRefund}><X size={18}/></FarmiButton></div><section className="finance-refund-content"><div className="card-title"><div><p>Registra únicamente pagos ya efectuados. El registro no envía dinero; el comprobante se conserva por referencia.</p></div></div><p>Saldo pendiente total: <strong>{money(obligations.reduce((n,a)=>n+refundBalance(a,movements),0))}</strong></p>{obligations.length===0?<p>No hay obligaciones registradas.</p>:obligations.map(a=>{const input=refundInput(a.id);const balance=refundBalance(a,movements);return <div className="list-row" key={a.id}><div><strong>{a.invoiceNumber} · {sales.find(s=>s.id===a.saleId)?.customer||'Venta general'}</strong><p>Obligación {money(a.refundPending??0)} · Pagado {money(refundPaid(a.id,movements))} · Saldo {money(balance)}</p></div>{balance>0&&<div className="form-grid"><label>Importe<FarmiInput aria-label={'Importe de reembolso '+a.invoiceNumber} type="number" min="0.01" max={balance} step="0.01" value={input.amount} onChange={e=>updateRefund(a.id,{amount:e.target.value})}/></label><label>Método<FarmiSelect value={input.method} onChange={e=>updateRefund(a.id,{method:e.target.value as 'Efectivo'|'Transferencia'})}><option>Efectivo</option><option>Transferencia</option></FarmiSelect></label><label>Referencia del comprobante<FarmiInput value={input.reference} maxLength={120} onChange={e=>updateRefund(a.id,{reference:e.target.value})}/></label><FarmiButton variant="primary" type="button" className="primary" disabled={!canWrite||!input.reference.trim()||!validPayment(Number(input.amount),balance)} onClick={()=>{if(window.confirm('¿Confirma que el pago ya fue efectuado y el comprobante es correcto?'))void registerRefund(a);}}>Registrar pago realizado</FarmiButton></div>}{movements.filter(m=>m.refundAdjustmentId===a.id).map(m=><small key={m.id}>{businessDateKey(m.date)} · {m.refundPaymentMethod} · {money(m.amount)} · Ref. {m.refundReference}</small>)}</div>})}{notice&&<p role="status">{notice}</p>}</section></dialog>}
  {section === 'gastos' && <div className="finance-grid"><section className="card"><div className="card-title"><div><h3>Registrar gasto</h3><p data-farmi-description="">Alquiler, servicios, personal, impuestos u otros.</p></div><Wallet size={20}/></div><div className="expense-form"><FarmiInput aria-label="Descripción del gasto" value={description} {...spanishTextProps(value=>setDescription(value))} placeholder="Descripción del gasto"/><FarmiInput aria-label="Monto del gasto" type="number" min="0" value={amount||''} onChange={e=>setAmount(Number(e.target.value))} placeholder="Monto"/><FarmiSelect aria-label="Categoría del gasto" value={category} onChange={e=>setCategory(e.target.value)}><option>Operación</option><option>Alquiler</option><option>Servicios</option><option>Personal</option><option>Impuestos</option><option>Otros</option></FarmiSelect><FarmiSelect aria-label="Forma de pago del gasto" value={expensePaymentMethod} onChange={e=>setExpensePaymentMethod(e.target.value as 'Efectivo'|'Transferencia')}><option>Efectivo</option><option>Transferencia</option></FarmiSelect><FarmiButton variant="primary" className="primary" onClick={addExpense} disabled={!canWrite}>Registrar gasto</FarmiButton></div></section>
  <section className="card"><div className="card-title"><div><h3>Últimos gastos</h3><p data-farmi-description="">Control de egresos</p></div><ListExportActions title="Últimos gastos" rows={expenseRows} columns={[{title:"Descripción",value:e=>e.description},{title:"Categoría",value:e=>e.category},{title:"Forma de pago",value:e=>e.paymentMethod||"Efectivo"},{title:"Monto",value:e=>e.amount}]}/></div>{historySearch('Buscar gastos','Descripción, categoría o fecha…',expenseRows.length,expenses.length)}<ListPagination {...expensePage} position="top"/>{expenseRows.length===0?<div className="cart-empty">{expenses.length?'No hay registros que coincidan con la búsqueda.':'Todavía no hay gastos.'}</div>:expensePage.rows.map(e=><div className="expense-row" key={e.id}><div><strong>{e.description}</strong><small>{e.category} · {e.paymentMethod??'Efectivo'}</small></div><strong>{money(e.amount)}</strong></div>)}<ListPagination {...expensePage} position="bottom"/></section></div>}
  {section==='ventas'&&historicalAccess&&<details className="card"><summary>Consultar facturas anteriores a Farmi</summary><HistoricalSales compact/></details>}
  {section === 'ventas' && (<div className="card table-wrap finance-table"><div className="card-title"><div><h3>Ventas registradas</h3><p data-farmi-description="">Historial del POS</p></div><ListExportActions title="Ventas registradas" rows={saleRows} columns={[{title:'Fecha',value:x=>new Date(x.date).toLocaleString('es-HN')},{title:'Cliente',value:x=>x.customer||'Contado'},{title:'Pago',value:x=>salePaymentLabel(x)},{title:'Total',value:x=>x.total},{title:'Utilidad',value:x=>x.profit}]}/></div>{historySearch('Buscar ventas registradas','Cliente, factura, pago o fecha…',saleRows.length,sales.length)}<ListPagination {...salesPage} position="top"/>{saleRows.length===0?<div className="cart-empty">{sales.length?'No hay registros que coincidan con la búsqueda.':'No hay ventas.'}</div>:<FarmiTable><thead><tr><th>Fecha</th><th>Cliente</th><th>Pago</th><th>Total</th><th>Utilidad</th></tr></thead><tbody>{salesPage.rows.map(x=><tr key={x.id}><td>{new Date(x.date).toLocaleString('es-HN')}</td><td>{x.customer||'Contado'}</td><td>{salePaymentLabel(x)}</td><td>{money(x.total)}</td><td>{money(x.profit)}</td></tr>)}</tbody></FarmiTable>}<ListPagination {...salesPage} position="bottom"/></div>)}
  {section === 'compras_recibidas' && <ReceivedPurchases purchases={purchases}/>}
  {section === 'cobrar' && <div className="finance-grid"><section className="card"><div className="card-title"><div><h3>Cuentas por cobrar</h3><p data-farmi-description="">Registra abonos de clientes.</p></div><ListExportActions title="Cuentas por cobrar" rows={receivables.slice().reverse()} columns={[{title:"Cliente",value:r=>r.customer},{title:"Total",value:r=>r.total},{title:"Abonado",value:r=>r.paid},{title:"Saldo",value:r=>Math.max(0,r.total-r.paid)},{title:"Vencimiento",value:r=>r.dueDate}]}/></div><ListPagination {...receivablePage} position="top"/>{receivables.length===0?<div className="cart-empty">No hay cuentas por cobrar.</div>:receivablePage.rows.map(r=>{const balance=Math.max(0,r.total-r.paid);return <div className="expense-row" key={r.id}><div><strong>{r.customer}</strong><small>Saldo {money(balance)} · Vence {new Date(r.dueDate+'T00:00:00').toLocaleDateString('es-HN')}</small></div>{balance>0&&<div className="qty"><FarmiInput type="number" min="0" max={balance} value={paymentAmount[r.id]||''} onChange={e=>setPaymentAmount({...paymentAmount,[r.id]:Number(e.target.value)})}/><FarmiSelect aria-label={'Forma de cobro de '+r.customer} value={collectionPaymentMethod} onChange={e=>setCollectionPaymentMethod(e.target.value as 'Efectivo'|'Transferencia')}><option>Efectivo</option><option>Transferencia</option></FarmiSelect><button onClick={()=>collect(r)} disabled={!canWrite}>Cobrar</button></div>}</div>})}<ListPagination {...receivablePage} position="bottom"/></section></div>}
  {section === 'pagar' && (<section className="card"><div className="card-title"><div><h3>Cuentas por pagar</h3><p data-farmi-description="">Registra pagos a proveedores.</p></div><ListExportActions title="Cuentas por pagar" rows={payables.slice().reverse()} columns={[{title:"Proveedor",value:r=>r.supplier},{title:"Total",value:r=>r.total},{title:"Pagado",value:r=>r.paid},{title:"Saldo",value:r=>Math.max(0,r.total-r.paid)},{title:"Vencimiento",value:r=>r.dueDate}]}/></div><ListPagination {...payablePage} position="top"/>{payables.length===0?<div className="cart-empty">No hay cuentas por pagar.</div>:payablePage.rows.map(r=>{const balance=Math.max(0,r.total-r.paid);return <div className="expense-row" key={r.id}><div><strong>{r.supplier}</strong><small>Saldo {money(balance)} · Vence {new Date(r.dueDate+'T00:00:00').toLocaleDateString('es-HN')}</small></div>{balance>0&&<div className="qty"><FarmiInput type="number" min="0" max={balance} value={paymentAmount[r.id]||''} onChange={e=>setPaymentAmount({...paymentAmount,[r.id]:Number(e.target.value)})}/><FarmiSelect aria-label={'Forma de pago a '+r.supplier} value={supplierPaymentMethod} onChange={e=>setSupplierPaymentMethod(e.target.value as 'Efectivo'|'Transferencia')}><option>Efectivo</option><option>Transferencia</option></FarmiSelect><button onClick={()=>paySupplier(r)} disabled={!canWrite}>Pagar</button></div>}</div>})}<ListPagination {...payablePage} position="bottom"/></section>)}
  {section === 'historial_pagos' && (<section className="card"><div className="card-title"><div><h3>Historial de cobros y pagos</h3><p>Abonos individuales registrados para evitar sumar saldos acumulados como si fueran efectivo del día.</p></div><ListExportActions title="Historial de cobros y pagos" rows={paymentRows} columns={[{title:"Persona / empresa",value:t=>t.party},{title:"Tipo",value:t=>t.type},{title:"Forma de pago",value:t=>t.paymentMethod},{title:"Fecha",value:t=>new Date(t.date).toLocaleString("es-HN")},{title:"Monto",value:t=>t.amount}]}/><Activity size={20}/></div>{historySearch('Buscar cobros y pagos','Cliente, proveedor, referencia o fecha…',paymentRows.length,paymentTransactions.length)}<ListPagination {...paymentPage} position="top"/>{paymentRows.length===0?<div className="cart-empty">{paymentTransactions.length?'No hay registros que coincidan con la búsqueda.':'Todavía no hay cobros o pagos individuales registrados.'}</div>:paymentPage.rows.map(t=><div className="expense-row" key={t.id}><div><strong>{t.party}</strong><small>{t.type}{t.paymentMethod?' · '+t.paymentMethod:''}{t.cashCollectorId?' · Recibido en otra caja':''} · {new Date(t.date).toLocaleString('es-HN')}</small></div><strong>{t.type==='Cobro'?'+':'−'}{money(t.amount)}</strong></div>)}<ListPagination {...paymentPage} position="bottom"/></section>)}
  {section === 'movimientos' && (<section className="card">{!hideSectionHeading&&<div className="card-title"><div><h3>Movimientos de caja</h3></div><Activity size={20}/></div>}
   {alreadyClosedToday&&<p role="status">Caja cerrada hoy. Los movimientos y cierres guardados se conservan sin cambios.</p>}
   {shiftsConfigured&&cashScope===null&&<p role="status">No se pudo verificar el turno original. La edición de movimientos está protegida hasta confirmar el turno con el servidor.</p>}
   {shiftsConfigured&&cashScope?.enabled&&<p role="status">Solo se pueden corregir movimientos vinculados al turno abierto actual. Los de turnos cerrados o sin vínculo confirmado se conservan sin cambios.</p>}
   {cashEdit&&<p role="status">Editando movimiento: {cashEdit.description}. Se conserva el original y se registra la reversión junto al nuevo valor.</p>}
   <form className="expense-form" onSubmit={event=>{event.preventDefault();void submitCash();}}>
   <FarmiSelect data-cash-type="" aria-label="Tipo de movimiento de caja" value={cashType} onChange={e=>setCashType(e.target.value as CashMovement['type'])}><option>Entrada</option><option>Salida</option></FarmiSelect>
   <FarmiInput data-cash-desc="" aria-label="Descripción del movimiento" placeholder="Descripción" value={cashDesc} onChange={e=>setCashDesc(e.target.value)}/>
   <FarmiInput data-cash-amount="" aria-label="Monto del movimiento" type="text" inputMode="decimal" placeholder="L 0.00" value={cashAmount} onChange={e=>setCashAmount(e.target.value)}/>
   <FarmiSelect data-cash-cat="" aria-label="Categoría del movimiento" value={cashCategory} onChange={e=>setCashCategory(e.target.value)}>{cashMovementCategories.map(category=><option key={category}>{category}</option>)}</FarmiSelect>
   <FarmiButton variant="primary" className="primary" type="submit" disabled={!canWrite||alreadyClosedToday||checkingCashEdit}>{cashEdit?'Guardar cambios':'Registrar'}</FarmiButton>{cashEdit&&<FarmiButton variant="secondary" type="button" disabled={saving||checkingCashEdit} onClick={clearCashForm}>Cancelar edición</FarmiButton>}</form>
   {historySearch('Buscar movimientos de caja','Descripción, tipo, categoría o fecha…',movementRows.length,movements.length)}<ListPagination {...movementPage} position="top"/>{!movementRows.length&&<div className="cart-empty">{movements.length?'No hay registros que coincidan con la búsqueda.':'No hay movimientos de caja registrados.'}</div>}
   {movementPage.rows.map(m=>{const corrected=movements.some(row=>row.cashCorrectionOf===m.id);return <div className="expense-row" key={m.id}><div><strong>{m.description}</strong><small>{m.type} · {m.category} · {new Date(m.date).toLocaleDateString('es-HN')}{corrected?' · Movimiento corregido':m.cashCorrectionKind==='reversal'?' · Reversión':m.cashCorrectionKind==='replacement'?' · Corrección registrada':''}</small></div><div className="cash-movement-row-actions"><strong>{m.type==='Entrada'?'+':'-'}{money(m.amount)}</strong>{canEditCashMovement(m,movements,closures,new Date(),cashScope)&&<FarmiButton variant="secondary" size="icon" type="button" aria-label={'Editar movimiento '+m.description} title="Editar movimiento" disabled={!canWrite||cashEdit!==null} onClick={()=>beginCashEdit(m)}><Pencil size={16}/></FarmiButton>}</div></div>;})}<ListPagination {...movementPage} position="bottom"/></section>)}
  {section === 'cierre' && (<div className="cash-closing-page">
    <div className="cash-closing-intro"><div className="cash-closing-date"><span>Fecha de cierre</span><strong>{new Date().toLocaleDateString('es-HN',{weekday:'long',day:'2-digit',month:'long',year:'numeric'})}</strong></div><div className="cash-closing-actions no-print"><FarmiButton variant="secondary" type="button" className="secondary cash-print-button" disabled={!todayClosure} onClick={()=>{if(todayClosure)window.print()}}><Printer size={16}/> Imprimir cierre</FarmiButton></div></div>
    <div className="cash-closing-metrics">{todayClosure?<><article className="cash-closing-metric"><SummaryIndicatorIcon label="Saldo inicial"/><span>Saldo inicial</span><strong>{money(todayClosure.opening)}</strong><small>Guardado</small></article><article className="cash-closing-metric expected"><SummaryIndicatorIcon label="Efectivo esperado"/><span>Efectivo esperado</span><strong>{money(todayClosure.expected)}</strong><small>Guardado</small></article><article className="cash-closing-metric"><SummaryIndicatorIcon label="Efectivo contado"/><span>Efectivo contado</span><strong>{money(todayClosure.counted)}</strong><small>Guardado</small></article><article className="cash-closing-metric"><SummaryIndicatorIcon label="Diferencia de caja"/><span>Diferencia de caja</span><strong>{money(todayClosure.difference)}</strong><small>Cierre confirmado</small></article></>:<>
      <article className="cash-closing-metric"><SummaryIndicatorIcon label="Saldo inicial"/><span>Saldo inicial</span><strong>{money(opening)}</strong><small>Fondo al iniciar el día</small></article>
      <article className="cash-closing-metric positive"><SummaryIndicatorIcon label="Entradas del día"/><span>Entradas del día</span><strong>{money(daySales+dayCollections+dayMovementIn)}</strong><small>Ventas, cobros y entradas manuales</small></article>
      <article className="cash-closing-metric negative"><SummaryIndicatorIcon label="Salidas del día"/><span>Salidas del día</span><strong>{money(dayExpenses+dayCashPurchases+daySupplierPayments+dayMovementOut)}</strong><small>Gastos, compras, pagos y salidas</small></article>
      <article className="cash-closing-metric expected"><SummaryIndicatorIcon label="Efectivo esperado"/><span>Efectivo esperado</span><strong>{money(expected)}</strong><small>Saldo calculado en caja</small></article>
    </>}</div>
    <div className="cash-closing-layout">
      <section className="card cash-closing-breakdown">
        <div className="cash-closing-section-head"><div><h3>Resumen de movimientos</h3><p>{todayClosure?'Importes conservados en el cierre confirmado.':'Solo se consideran operaciones en efectivo registradas para hoy.'}</p></div><span className="cash-closing-status"><CheckCircle2 size={15}/> {todayClosure?'Cierre confirmado':'Datos del día'}</span></div>
        {todayClosure?<div className="cash-closing-group">{[['Ventas de contado',todayClosure.cashSales],['Cobros a clientes',todayClosure.collections],['Gastos en efectivo',todayClosure.expenses],['Compras al contado',todayClosure.purchasesCash??0],['Pagos a proveedores',todayClosure.supplierPayments],['Otros movimientos netos',printOtherMovements]].map(([label,value])=><div className="cash-closing-line" key={String(label)}><span>{label}</span><strong>{money(Number(value))}</strong></div>)}</div>:<><div className="cash-closing-group"><h4><span className="cash-flow-dot in"/> Entradas de efectivo</h4>
          <div className="cash-closing-line"><span>Ventas de contado</span><strong>{money(daySales)}</strong></div>
          <div className="cash-closing-line"><span>Cobros a clientes</span><strong>{money(dayCollections)}</strong></div>
          <div className="cash-closing-line"><span>Otras entradas (incl. cobros externos)</span><strong>{money(dayMovementIn)}</strong></div>
          <div className="cash-closing-subtotal"><span>Total de entradas</span><strong>{money(daySales+dayCollections+dayMovementIn)}</strong></div>
        </div>
        <div className="cash-closing-group"><h4><span className="cash-flow-dot out"/> Salidas de efectivo</h4>
          <div className="cash-closing-line"><span>Gastos pagados en efectivo</span><strong>{money(dayExpenses)}</strong></div>
          <div className="cash-closing-line"><span>Compras al contado</span><strong>{money(dayCashPurchases)}</strong></div>
          <div className="cash-closing-line"><span>Pagos a proveedores</span><strong>{money(daySupplierPayments)}</strong></div>
          <div className="cash-closing-line"><span>Otras salidas de caja</span><strong>{money(dayMovementOut)}</strong></div>
          <div className="cash-closing-subtotal"><span>Total de salidas</span><strong>{money(dayExpenses+dayCashPurchases+daySupplierPayments+dayMovementOut)}</strong></div>
        </div>
        </>}<div className="cash-closing-formula"><span>Saldo inicial + entradas − salidas</span><strong>{money(todayClosure?.expected??expected)}</strong></div>
      </section>
      <section className="card cash-count-card">
        <div className="cash-closing-section-head"><div><h3>Conteo de efectivo</h3><p>{todayClosure?'Consulta el conteo guardado.':'Ingresa el dinero físico que tienes en caja.'}</p></div><Wallet size={21}/></div>
        <label className="cash-field">Saldo inicial de caja<FarmiInput type="number" min="0" step="0.01" value={todayClosure?todayClosure.opening:opening||''} disabled={alreadyClosedToday} onChange={e=>setOpening(Number(e.target.value))} placeholder="Ingresa el efectivo disponible al iniciar el día"/></label>{!todayClosure&&<><FarmiButton variant="secondary" type="button" className="secondary cash-opening-save" onClick={saveOpening} disabled={!canWrite||alreadyClosedToday||!Number.isFinite(opening)||opening<0}>{openingSaved?'Actualizar saldo inicial':'Guardar saldo inicial'}</FarmiButton><small className="cash-closing-footnote">Puedes guardar el saldo al iniciar el día sin realizar el cierre. Quedará disponible para el cálculo de caja.</small></>}
        {!todayClosure&&<label><FarmiInput type="checkbox" checked={countByDenomination} onChange={e=>{if(!e.target.checked&&denominationCount)setManualCount(denominationCount.total);setCountByDenomination(e.target.checked);}}/> Contar billetes por denominación</label>}
        {(countByDenomination||todayClosure?.cashCount)&&<CashDenominations notes={billInputs} coins={coinsInput} onNotes={setBillInputs} onCoins={setCoinsInput} disabled={alreadyClosedToday} saved={todayClosure?.cashCount}/>}
        <label className="cash-field">Efectivo contado<FarmiInput type="number" min="0" step="0.01" value={todayClosure?todayClosure.counted:countByDenomination&&!validCount?'':counted||''} disabled={alreadyClosedToday||countByDenomination} onChange={e=>setManualCount(Number(e.target.value))} placeholder="Escribe el total contado"/></label>
        <div className={`cash-difference ${printClosure.difference===0?'balanced':printClosure.difference>0?'surplus':'shortage'}`}><span>Diferencia de caja</span><strong>{todayClosure||validCount?money(printClosure.difference):'—'}</strong><small>{!todayClosure&&!validCount?'Revisa el conteo de efectivo':printClosure.difference===0?'La caja está cuadrada':printClosure.difference>0?'Hay un sobrante de efectivo':'Hay un faltante de efectivo'}</small></div>
        <label className="cash-field">Observaciones <FarmiTextarea aria-label="Observaciones" value={todayClosure?todayClosure.note??'':note} disabled={alreadyClosedToday} {...spanishTextProps(value=>setNote(value))} placeholder="Agrega una nota si hubo alguna diferencia..." rows={3}/></label>
        <FarmiButton variant="primary" className="primary cash-confirm-btn" onClick={closeCash} disabled={!canWrite||isClosing||alreadyClosedToday||!openingSaved||!validCount||!validMoney(counted)}>{isClosing?'Guardando cierre…':alreadyClosedToday?'Caja cerrada hoy':'Confirmar cierre de caja'}</FarmiButton>
        <small className="cash-closing-footnote">{todayClosure?'El cierre está guardado en el historial.':openingSaved?'Al confirmar, el cierre quedará guardado en el historial.':'Guarda el saldo inicial para habilitar el cierre.'}</small>
      </section>
    </div>
    <div className="cash-closing-print-sheet" aria-hidden="true"><header><div><strong>FARMI · Sistema de gestión</strong><h1>Cierre de caja</h1></div><div className="cash-print-date"><span>Fecha</span><strong>{new Date(printClosure.date).toLocaleString('es-HN')}</strong>{printClosure.id>0&&<small>Folio: {printClosure.id}</small>}</div></header><div className="cash-print-summary"><div><span>Saldo inicial</span><strong>{money(printClosure.opening)}</strong></div><div><span>Efectivo esperado</span><strong>{money(printClosure.expected)}</strong></div><div><span>Efectivo contado</span><strong>{money(printClosure.counted)}</strong></div><div><span>Diferencia</span><strong>{money(printClosure.difference)}</strong></div></div><h2>Detalle de movimientos</h2><table><tbody><tr><th>Ventas de contado</th><td>{money(printClosure.cashSales)}</td></tr><tr><th>Cobros a clientes</th><td>{money(printClosure.collections)}</td></tr><tr><th>Gastos en efectivo</th><td>{money(printClosure.expenses)}</td></tr><tr><th>Compras al contado</th><td>{money(printClosure.purchasesCash??0)}</td></tr><tr><th>Pagos a proveedores</th><td>{money(printClosure.supplierPayments)}</td></tr><tr><th>Otros movimientos netos</th><td>{money(printOtherMovements)}</td></tr></tbody></table>{todayClosure?.cashCount&&<><h2>Conteo por denominación</h2><table><tbody>{HNL_BANKNOTES.map(value=><tr key={value}><th>{money(value)} × {todayClosure.cashCount!.bills[String(value)]??0}</th><td>{money(value*(todayClosure.cashCount!.bills[String(value)]??0))}</td></tr>)}<tr><th>Monedas</th><td>{money(todayClosure.cashCount.coins)}</td></tr></tbody></table></>}<section className="cash-print-observations"><strong>Observaciones</strong><p>{printClosure.note?.trim()||'Sin observaciones'}</p></section><footer>Documento interno de control de efectivo · Generado desde FARMI</footer></div>
  </div>)}
  {section === 'historial_cierres' && (<section className="card"><div className="card-title"><div><h3>Historial de cierres</h3><p data-farmi-description="">Diferencias encontradas por día.</p></div><ListExportActions title="Historial de cierres" rows={closureRows} columns={[{title:"Fecha",value:x=>new Date(x.date).toLocaleDateString("es-HN")},{title:"Esperado",value:x=>x.expected},{title:"Contado",value:x=>x.counted},{title:"Diferencia",value:x=>x.difference},{title:"Observación",value:x=>x.note||"—"}]}/></div>{historySearch('Buscar cierres de caja','Fecha u observaciones…',closureRows.length,closures.length)}<ListPagination {...closurePage} position="top"/>{closureRows.length===0?<div className="cart-empty">{closures.length?'No hay registros que coincidan con la búsqueda.':'Aún no hay cierres.'}</div>:closurePage.rows.map(x=><div className="expense-row" key={x.id}><div><strong>{new Date(x.date).toLocaleDateString('es-HN')}</strong><small>Esperado {money(x.expected)} · Contado {money(x.counted)}{x.purchasesCash!==undefined?' · Compras contado '+money(x.purchasesCash):''}{x.note?' · '+x.note:''}</small></div><strong>{x.difference>=0?'+':''}{money(x.difference)}</strong></div>)}<ListPagination {...closurePage} position="bottom"/></section>)}
  </div>;
}

function ReceivedPurchases({purchases}:{purchases:PurchaseRecord[]}) {
  const [query,setQuery]=useState('');
  const [supplier,setSupplier]=useState('');
  const [payment,setPayment]=useState('');
  const [from,setFrom]=useState('');
  const [to,setTo]=useState('');
  const normalize=(value:string)=>value.normalize('NFD').replace(/[\u0300-\u036f]/g,'').trim().toLocaleLowerCase('es-HN');
  const suppliers=Array.from(new Set(purchases.map(p=>p.supplier).filter(Boolean))).sort((a,b)=>a.localeCompare(b,'es'));
  const term=normalize(query);
  const filtered=purchases.filter(p=>{
    const date=businessDateKey(p.date);
    return (!term||normalize([p.supplier,p.invoiceNumber,p.notes].filter(Boolean).join(' ')).includes(term))
      &&(!supplier||p.supplier===supplier)&&(!payment||p.paymentMethod===payment)
      &&(!from||date>=from)&&(!to||date<=to);
  }).sort((a,b)=>new Date(b.date).getTime()-new Date(a.date).getTime()||b.id-a.id);
  const page=useListPagination(filtered,JSON.stringify([query,supplier,payment,from,to]));
  const total=filtered.reduce((sum,p)=>sum+p.total,0);
  const cash=filtered.filter(p=>p.paymentMethod==='Efectivo').reduce((sum,p)=>sum+p.total,0);
  const credit=filtered.filter(p=>p.paymentMethod==='Crédito').reduce((sum,p)=>sum+p.total,0);
  const formatDate=(date:string)=>new Date(date).toLocaleString('es-HN',{timeZone:'America/Tegucigalpa',day:'2-digit',month:'2-digit',year:'numeric',hour:'2-digit',minute:'2-digit'});
  const clear=()=>{setQuery('');setSupplier('');setPayment('');setFrom('');setTo('');page.setPage(1);};
  return <section className="farmi-received-purchases-page" aria-label="Historial financiero de compras" style={{display:'grid',gap:'var(--farmi-page-gap, 12px)',minWidth:0}}>
    <div className="grid metrics" aria-label="Indicadores de compras filtradas">
      <article className="card metric"><div className="metric-top"><span>Compras recibidas</span><ShoppingCart size={18}/></div><strong>{filtered.length}</strong></article>
      <article className="card metric"><div className="metric-top"><span>Total de compras</span><ReceiptText size={18}/></div><strong>{money(total)}</strong></article>
      <article className="card metric"><div className="metric-top"><span>Compras en efectivo</span><Wallet size={18}/></div><strong>{money(cash)}</strong></article>
      <article className="card metric"><div className="metric-top"><span>Compras a crédito</span><Clock3 size={18}/></div><strong>{money(credit)}</strong></article>
    </div>
    <div className="card farmi-filter-search-row"><OperationalSearch className="purchase-list-filter-search" label="Buscar compras recibidas" clearLabel="Limpiar búsqueda de compras recibidas" placeholder="Buscar proveedor, factura o nota..." value={query} onChange={value=>{setQuery(value);page.setPage(1);}}/></div>
    <FarmiFilterBar label="Filtros de compras recibidas">

      <FarmiFilterField label="Proveedor" icon="supplier"><FarmiSelect aria-label="Proveedor" value={supplier} onChange={e=>{setSupplier(e.target.value);page.setPage(1);}}><option value="">Todos los proveedores</option>{suppliers.map(s=><option key={s}>{s}</option>)}</FarmiSelect></FarmiFilterField>
      <FarmiFilterField label="Forma de pago" icon="payment"><FarmiSelect aria-label="Forma de pago" value={payment} onChange={e=>{setPayment(e.target.value);page.setPage(1);}}><option value="">Todas</option><option>Efectivo</option><option>Transferencia</option><option>Crédito</option></FarmiSelect></FarmiFilterField>
      <FarmiFilterField label="Desde" icon="date"><FarmiInput aria-label="Desde" type="date" value={from} max={to||undefined} onChange={e=>{setFrom(e.target.value);page.setPage(1);}}/></FarmiFilterField>
      <FarmiFilterField label="Hasta" icon="date"><FarmiInput aria-label="Hasta" type="date" value={to} min={from||undefined} onChange={e=>{setTo(e.target.value);page.setPage(1);}}/></FarmiFilterField>
      <FarmiButton variant="secondary" type="button" className="secondary purchase-list-clear" onClick={clear}>Limpiar filtros</FarmiButton>
    </FarmiFilterBar>

    <section className="card table-wrap finance-table">
      <div className="card-title"><div><h3>Historial de compras</h3><p role="status">{filtered.length} {filtered.length===1?'compra encontrada':'compras encontradas'}</p></div><ListExportActions title="Compras recibidas" rows={filtered} columns={[{title:'Fecha de recepción',value:p=>formatDate(p.date)},{title:'Proveedor',value:p=>p.supplier},{title:'N.º de factura',value:p=>p.invoiceNumber||'—'},{title:'Forma de pago',value:p=>p.paymentMethod},{title:'Total',value:p=>p.total}]}/></div>
      <ListPagination {...page} position="top"/>{filtered.length===0?<div className="cart-empty">{purchases.length?'No hay compras que coincidan con los filtros.':'Todavía no hay compras recibidas.'}</div>:<div className="purchase-record-table-wrap"><FarmiTable className="purchase-record-table"><thead><tr><th>Fecha de recepción</th><th>Proveedor</th><th>N.º de factura</th><th>Forma de pago</th><th style={{textAlign:'right'}}>Total</th></tr></thead><tbody>{page.rows.map(p=><tr key={p.id}><td>{formatDate(p.date)}</td><td>{p.supplier||'—'}</td><td>{p.invoiceNumber||'—'}</td><td>{p.paymentMethod}</td><td style={{textAlign:'right'}}><strong>{money(p.total)}</strong></td></tr>)}</tbody></FarmiTable></div>}
      <ListPagination {...page} position="bottom"/>
    </section>
  </section>;
}
