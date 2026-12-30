import {InvoiceEmail} from './InvoiceEmail';
import {InternalCreditNote} from './InternalCreditNote';
import {InvoiceWhatsApp} from './InvoiceWhatsApp';
import {FarmiSelect,FarmiInput} from './FarmiFields';
import {FarmiButton} from './FarmiButton';
import {HistoricalSales} from './HistoricalSales';
import {ListPagination} from './ListPagination';
import {FarmiTable} from './FarmiTable';
import {FarmiFilterBar,FarmiFilterField} from './FarmiFilters';
import {OrderPrintDialog} from './OrderPrintDialog';
import {IssuedDocumentSheet} from './IssuedDocumentSheet';
import {DocumentPaperPreview} from './DocumentPaperPreview';
import {useState,useRef,useEffect,useMemo,useCallback} from 'react';
import {ReceiptText,ShoppingBag,ClipboardList,ChevronRight,Printer,Search,X,FolderOpen,Check,RotateCcw,CircleMinus,Eye,FileText} from 'lucide-react';
import type {SaleRecord,OrderRecord,ErpSettings,Product,Customer,QuoteRecord} from '../domain/types';
import {createPosHistoryReader,type PosHistoryReader,type PosHistoryPage} from '../services/posHistoryPage';
import {recoveryRevision,sharedInventoryEnabled} from '../services/remoteErpState';
import {localDateKey} from '../utils/dates';
import {buildAuthorizedHistory,historyFilterOptions,invoiceHistoryRow,type HistoryAccess,type HistoryFilter,type DocumentHistoryRow,type QuoteHistoryRow} from '../services/documentHistory';
import {posReceiptData,standardData,standardInvoiceLayout,layoutFor,printInvoiceDocument,printDocument,savedOrderPrintData,type LayoutData} from '../services/printLayout';
import {fiscalRegistryEnabled} from '../services/fiscalRegistryClient';
import {prepareFiscalInvoicePrint} from '../services/fiscalPrintPreparation';
import {publishFloatingFeedback} from '../services/floatingAlerts';
import {useDocumentHistorySources} from './DocumentHistoryContext';
import {quoteFinancials,quoteDocumentData} from '../services/quoteDocument';

const money=(n:number)=>new Intl.NumberFormat('es-HN',{style:'currency',currency:'HNL'}).format(n);
type Format='ticket'|'carta';
const PAGE_SIZE=25;
type HistoryRow=DocumentHistoryRow|QuoteHistoryRow;
const EMPTY_SALES:SaleRecord[]=[],EMPTY_ORDERS:OrderRecord[]=[],EMPTY_QUOTES:QuoteRecord[]=[];
export function DocumentHistory({historicalAccess=false,sales:localSales=EMPTY_SALES,orders:localOrders=EMPTY_ORDERS,settings,products,customers,onClose,userId:localUserId='',remote:localRemote=false,reader:externalReader,onAdjust,scope,quotes:localQuotes=EMPTY_QUOTES,quoteTotal:customQuoteTotal,quoteDocument:customQuoteDocument}:{historicalAccess?:boolean;reader?:PosHistoryReader;userId?:string;remote?:boolean;sales?:SaleRecord[];orders?:OrderRecord[];settings:ErpSettings;products:Product[];customers:Customer[];onClose:()=>void;onAdjust?:(saleId:number,type:"Anulación"|"Devolución parcial")=>void;scope?:'order'|'quote';quotes?:QuoteRecord[];quoteTotal?:(q:QuoteRecord)=>number;quoteDocument?:(q:QuoteRecord)=>LayoutData}){
 const sources=useDocumentHistorySources();
 const sales=sources?.sales??localSales,orders=sources?.orders??localOrders,quotes=sources?.quotes??localQuotes,userId=sources?.userId??localUserId,remote=sources?.remote??localRemote;
 // The current workspace supplies only authorized records. Independent mounts
 // retain their original scope and cannot claim access to other modules.
 const access=useMemo<HistoryAccess>(()=>sources?.access??{pos:!scope,standard:!scope,order:scope!=='quote',quote:scope==='quote'},[sources?.access,scope]);
 const filterOptions=useMemo(()=>historyFilterOptions(access),[access]);
 const fallbackReader=useMemo(()=>createPosHistoryReader(),[userId,remote]);
 const reader=externalReader??(sources&&access.pos?fallbackReader:undefined);
 const quoteTotal=useCallback((q:QuoteRecord)=>customQuoteTotal?customQuoteTotal(q):quoteFinancials(q.lines,q.discount,products,settings.billingInfo?.isvRate??15).total,[customQuoteTotal,products,settings.billingInfo?.isvRate]);
 const quoteDocument=useCallback((q:QuoteRecord)=>customQuoteDocument?customQuoteDocument(q):quoteDocumentData(q,settings,products,customers),[customQuoteDocument,settings,products,customers]);
 const [creditOpen,setCreditOpen]=useState(false);
 const [origin,setOrigin]=useState<'current'|'historical'>('current');
 const showHistorical=!scope&&historicalAccess&&origin==='historical';
 const [requestedFilter,setFilter]=useState<HistoryFilter>(scope??'all');
 const filter=filterOptions.some(option=>option.value===requestedFilter)?requestedFilter:'all';
 const [from,setFrom]=useState(()=>localDateKey().slice(0,7)+'-01'),[to,setTo]=useState(()=>localDateKey());
 const [search,setSearch]=useState(''),[page,setPage]=useState(1);
 const [selectedKey,setSelectedKey]=useState<string|null>(null);
 const [format,setFormat]=useState<Format|''>('');
 const [showPaper,setShowPaper]=useState(false),[paperRetry,setPaperRetry]=useState(0);
 const [orderPrint,setOrderPrint]=useState<LayoutData|null>(null);
 const [printing,setPrinting]=useState(false),[error,setError]=useState('');
 const busy=useRef(false);
 const revision=remote&&sharedInventoryEnabled()?recoveryRevision(userId):null;
 const [legacy,setLegacy]=useState(false),[result,setResult]=useState<{key:string;data:PosHistoryPage}|null>(null),[readError,setReadError]=useState<{key:string;message:string}|null>(null),[retry,setRetry]=useState(0);
 // POS-only keeps the existing bounded server reader; the combined list uses the
 // full operational snapshot already authorized and loaded by the ERP.
 const server=access.pos&&filter==='pos'&&Boolean(revision)&&!!reader&&!legacy;
 const key=JSON.stringify([revision,from,to,search,page,retry]);
 const previousSearch=useRef(search);
 useEffect(()=>{
  if(!server||!revision||!reader||showHistorical)return;
  let cancelled=false;
  const typed=search!==previousSearch.current;previousSearch.current=search;
  const request=()=>{void reader.read(revision,from,to,search,page).then(data=>{
   if(cancelled)return;if(data===null){setLegacy(true);return;}setReadError(null);setResult({key,data});
  }).catch(cause=>{if(!cancelled)setReadError({key,message:cause instanceof Error?cause.message:'No se pudo consultar el historial.'});});};
  const timer=typed&&search.trim()?window.setTimeout(request,150):null;
  if(timer===null)request();
  return()=>{cancelled=true;if(timer!==null)window.clearTimeout(timer);};
 },[server,revision,from,to,search,page,key,reader,showHistorical]);
 const filtered=useMemo<HistoryRow[]>(()=>server?[]:buildAuthorizedHistory(sales,orders,quotes,access,filter,from,to,search,quoteTotal),[server,sales,orders,quotes,access,filter,from,to,search,quoteTotal]);
 const ready=result?.key===key?result.data:null;
 const pageError=server&&readError?.key===key?readError.message:'';
 const loading=!showHistorical&&server&&!ready&&!pageError;
 const preview=server&&revision&&reader&&!ready&&!pageError?reader.peek(revision,from,to,search,page):null;
 const display=ready??preview;
 const total=server?(display?.total??0):filtered.length;
 const pageCount=Math.max(1,Math.ceil(total/PAGE_SIZE)),currentPage=server?(display?.page??page):Math.min(page,pageCount);
 const visible=server?(display?.rows??[]).map(invoiceHistoryRow):filtered.slice((currentPage-1)*PAGE_SIZE,currentPage*PAGE_SIZE);
 const selected=loading||showHistorical?undefined:visible.find(r=>r.key===selectedKey);
 const standardPaper:Format=standardInvoiceLayout(settings).paper==='carta'?'carta':'ticket';
 const select=(row:HistoryRow)=>{
  const initial=row.kind==='invoice'?(row.standard?standardPaper:row.sale.posReceipt?.format??''):'';
  setSelectedKey(row.key);setFormat(initial);setShowPaper(initial==='carta');setError('');
 };
 const selectedSale=selected?.kind==='invoice'?selected.sale:undefined;
 const selectedStandard=selected?.kind==='invoice'&&selected.standard;
 const paperRequest=useMemo(()=>selectedSale&&showPaper&&format?{sale:selectedSale,standard:selectedStandard,format,settings,products,remote,userId,revision,paperRetry}:null,[selectedSale,selectedStandard,showPaper,format,settings,products,remote,userId,revision,paperRetry]);
 const [paperResult,setPaperResult]=useState<{request:typeof paperRequest;data?:LayoutData;error?:string}|null>(null);
 useEffect(()=>{
  if(!paperRequest)return;
  let active=true;
  const {sale,standard,settings,products,remote,userId}=paperRequest;
  const data=standard?standardData(sale,settings,products):posReceiptData(sale,settings,products);
  const work=fiscalRegistryEnabled()?prepareFiscalInvoicePrint(data,sale,{remote,userId}):Promise.resolve(data);
  void work.then(data=>{if(active)setPaperResult({request:paperRequest,data});}).catch(cause=>{if(active)setPaperResult({request:paperRequest,error:cause instanceof Error?cause.message:'No se pudo preparar la vista previa.'});});
  return()=>{active=false;};
 },[paperRequest]);
 const prepared=paperRequest&&paperResult?.request===paperRequest?paperResult:null;
 const paperLayout=useMemo(()=>paperRequest?paperRequest.standard?standardInvoiceLayout(paperRequest.settings,paperRequest.format):layoutFor(paperRequest.settings,paperRequest.format==='ticket'?'pos-ticket':'pos-letter'):null,[paperRequest]);
 const quoteLayout=useMemo(()=>selected?.kind==='quote'?layoutFor(settings,'quote'):null,[selected?.kind,settings]);
 const quotePreview=useMemo(()=>selected?.kind==='quote'&&quoteDocument?quoteDocument(selected.quote):null,[selected,quoteDocument]);
 const previewLayout=paperLayout??quoteLayout;
 const paperPending=!!paperRequest&&!prepared?.data;
 const changeFormat=(next:Format|'')=>{setFormat(next);setShowPaper(!!next);setError('');};

 const reprint=async(row:HistoryRow,chosen?:Format|'',base=false)=>{
  if(busy.current)return;
  setError('');
  if(row.kind==='order'){setOrderPrint(savedOrderPrintData(row.order,settings,customers));return;}
  if(row.kind==='quote'){if(!quoteDocument)return;if(selected?.key!==row.key){select(row);return;}busy.current=true;setPrinting(true);try{await printDocument(settings,'quote',quoteDocument(row.quote));publishFloatingFeedback('info','Impresión enviada','Cotización preparada para impresión.');}catch(cause){setError(cause instanceof Error?cause.message:'No se pudo imprimir la cotización.');}finally{busy.current=false;setPrinting(false);}return;}
  if(!chosen&&!base){select(row);return;}
  busy.current=true;setPrinting(true);
  try{
   let data=row.standard?standardData(row.sale,settings,products):posReceiptData(row.sale,settings,products);
   if(fiscalRegistryEnabled())data=await prepareFiscalInvoicePrint(data,row.sale,{remote,userId});
   const result=row.standard?await printInvoiceDocument(settings,base?'factura':'standard',data,base?undefined:chosen||standardPaper):await printInvoiceDocument(settings,chosen==='ticket'?'pos-ticket':'pos-letter',data);
   publishFloatingFeedback('info','Impresión enviada',result?'Factura enviada a '+result.printer+'.':'Impresión abierta.');
  }catch(cause){setError(cause instanceof Error?cause.message:'No se pudo imprimir la factura.');}
  finally{busy.current=false;setPrinting(false);}
 };
 const reset=(range:'today'|'month'|'all')=>{const today=localDateKey();setFrom(range==='all'?'':range==='today'?today:today.slice(0,7)+'-01');setTo(range==='all'?'':today);setSearch('');setPage(1);setSelectedKey(null);};
 const summary=loading?(preview?'Actualizando…':'Consultando…'):total?((currentPage-1)*PAGE_SIZE+1)+'–'+Math.min(currentPage*PAGE_SIZE,total)+' de '+total:'0 registros';
 const pagination={page:currentPage,pages:pageCount,total,pageSize:PAGE_SIZE,setPage,disabled:loading||Boolean(pageError),showEmpty:true,summary};
 const previewHeading=useRef<HTMLHeadingElement>(null);
 const historyList=useRef<HTMLElement>(null);
 const listFocus=useRef<string|null>(null);
 useEffect(()=>{if(scope)historyList.current?.querySelector<HTMLButtonElement>('[aria-label="Cerrar historial"]')?.focus({preventScroll:true});},[scope]);
 const returnToList=()=>{listFocus.current=selected?.key??null;setSelectedKey(null);setError('');};
 useEffect(()=>{
  if(selected){previewHeading.current?.focus({preventScroll:true});}
  else if(listFocus.current){
   const key=listFocus.current;listFocus.current=null;
   historyList.current?.querySelector<HTMLElement>('[data-history-key="'+CSS.escape(key)+'"] button[aria-label="Ver detalle"]')?.focus({preventScroll:true});
  }
 },[selected?.key]);
 const canAdjust=selected?.kind==='invoice'&&!!onAdjust&&sales.some(s=>s.id===selected.sale.id&&Boolean(s.items?.length));
 const creditSale=selected?.kind==='invoice'?sales.find(s=>s.id===selected.sale.id&&s.invoiceNumber===selected.sale.invoiceNumber&&Boolean(s.items?.length)):undefined;
 const creditNotes=sources?.creditNotes;
 const showCredit=Boolean(!scope&&creditSale?.invoiceNumber&&creditNotes&&(creditNotes.canWrite||creditNotes.adjustments.some(a=>a.saleId===creditSale.id)));
 const linkedInvoice=selected?.kind==='order'&&selected.order.status==='Facturado'&&selected.order.invoiceId!==undefined?(sales.find(s=>s.id===selected.order.invoiceId)?.invoiceNumber??'V-'+selected.order.invoiceId):undefined;
 return <><div className="invoice-history-overlay" role="presentation" onMouseDown={e=>{if(e.target===e.currentTarget&&!printing&&!orderPrint){if(selected)returnToList();else onClose();}}}>
  <section ref={historyList} className="card invoice-history invoice-history-modal pos-invoice-history-modal unified-document-history is-list" aria-busy={loading} role={selected?undefined:'dialog'} aria-modal={selected?undefined:true} aria-label="Historial de documentos" aria-hidden={selected?true:undefined} inert={!!selected} onKeyDown={e=>{if(e.key==='Escape'&&!selected&&!printing&&!orderPrint&&!e.defaultPrevented){e.stopPropagation();e.preventDefault();onClose();}}}>
   <div className="invoice-history-heading"><div><h3>Historial de documentos</h3><span>{showHistorical?'Consulta histórica':loading?(preview?'Actualizando…':'Consultando…'):total+' registros'}</span></div><FarmiButton variant="secondary" size="icon" className="icon-button" type="button" aria-label="Cerrar historial" disabled={printing||!!orderPrint} onClick={onClose}><X size={18}/></FarmiButton></div>
   {!selected&&error&&<p className="form-error" role="alert">{error}</p>}
   {!scope&&historicalAccess&&<label>Origen de los documentos<FarmiSelect aria-label="Origen de los documentos" value={origin} onChange={e=>{setOrigin(e.target.value as 'current'|'historical');setSelectedKey(null);setPage(1);setError('');}}><option value="current">Registrados en Farmi</option><option value="historical">Ventas anteriores a Farmi</option></FarmiSelect></label>}
   {showHistorical?<HistoricalSales compact/>:<>
    <div className="farmi-filter-search-row"><div className="invoice-search"><Search size={17}/><FarmiInput aria-label="Buscar documento" value={search} onChange={e=>{setSearch(e.target.value);setPage(1);}} placeholder="Buscar por número, cliente o producto"/></div></div>
    <FarmiFilterBar label="Filtros del historial de documentos" className="sales-history-filters"><FarmiFilterField label="Tipo de documento" icon="type"><FarmiSelect aria-label="Tipo de documento" value={filter} disabled={printing||!!orderPrint} onChange={e=>{const next=e.target.value as HistoryFilter;if(!filterOptions.some(o=>o.value===next))return;setFilter(next);setPage(1);setSelectedKey(null);setError('');}}>{filterOptions.map(option=><option key={option.value} value={option.value}>{option.label}</option>)}</FarmiSelect></FarmiFilterField>
    <FarmiFilterField label="Desde" icon="date"><FarmiInput type="date" value={from} max={to||undefined} onChange={e=>{setFrom(e.target.value);setPage(1);}}/></FarmiFilterField><FarmiFilterField label="Hasta" icon="date"><FarmiInput type="date" value={to} min={from||undefined} onChange={e=>{setTo(e.target.value);setPage(1);}}/></FarmiFilterField><div className="invoice-history-filter-actions"><FarmiButton variant="secondary" className="secondary" type="button" onClick={()=>reset('today')}>Hoy</FarmiButton><FarmiButton variant="secondary" className="secondary" type="button" onClick={()=>reset('month')}>Este mes</FarmiButton><FarmiButton variant="secondary" className="secondary" type="button" onClick={()=>reset('all')}>Todo el historial</FarmiButton></div></FarmiFilterBar>

    <ListPagination {...pagination} position="top" className="invoice-history-pagination"/>
    <div className="table-wrap sales-history-table-wrap">
     <FarmiTable className="farmi-sales-history-table" role="table" aria-label="Documentos registrados">
      <colgroup><col style={{width:'23%'}}/><col style={{width:'18%'}}/><col style={{width:'13%'}}/><col style={{width:'14%'}}/><col style={{width:'10%'}}/><col style={{width:'12%'}}/><col style={{width:'10%'}}/></colgroup>
      <thead role="rowgroup"><tr role="row"><th role="columnheader" scope="col">Movimiento</th><th role="columnheader" scope="col">Cliente</th><th role="columnheader" scope="col">Fecha</th><th role="columnheader" scope="col">Método</th><th role="columnheader" scope="col">Estado</th><th role="columnheader" scope="col" className="sales-history-amount">Monto</th><th role="columnheader" scope="col">Acciones</th></tr></thead>
      <tbody role="rowgroup">{visible.map(r=>{
       const Icon=r.kind==='order'?ClipboardList:r.kind==='quote'?FileText:r.standard?ReceiptText:ShoppingBag;
       return <tr role="row" key={r.key} className="sales-history-row" data-history-key={r.key} data-interactive={!printing&&!loading} onClick={e=>{
        // Keep the action buttons independent; clicking a record only opens its details.
        if(printing||loading||!(e.target instanceof Element)||e.target.closest('button,a,input,select')||window.getSelection()?.toString())return;
        select(r);
       }}>
        <td role="cell" className="sales-history-document" data-label="Movimiento"><div className="sales-history-movement"><span className="sales-history-icon" data-source={r.kind==='order'?'order':r.kind==='quote'?'quote':r.standard?'standard':'pos'}><Icon size={19} aria-hidden="true"/></span><span><strong>{r.source}</strong><small>{r.number}</small></span></div></td>
        <td role="cell" className="sales-history-customer" data-label="Cliente">{r.customer}</td>
        <td role="cell" className="sales-history-date" data-label="Fecha"><time dateTime={r.date}>{new Date(r.date.length===10?r.date+'T12:00:00':r.date).toLocaleDateString('es-HN')}{r.date.length>10&&<small>{new Date(r.date).toLocaleTimeString('es-HN',{hour:'numeric',minute:'2-digit'})}</small>}</time></td>
        <td role="cell" className="sales-history-payment" data-label="Método">{r.payment}</td>
        <td role="cell" className="sales-history-status" data-label="Estado"><span className={'pill '+(['Pendiente','Vencida'].includes(r.status)?'warning':'success')}>{r.status}</span></td>
        <td role="cell" className="sales-history-amount" data-label="Monto"><strong>{money(r.total)}</strong></td>
        <td role="cell" className="sales-history-tools"><div className="invoice-history-actions"><FarmiButton variant="secondary" size="icon" className="icon-btn" type="button" title="Reimprimir" aria-label="Reimprimir" disabled={printing||loading} onClick={()=>void reprint(r,r.kind==='invoice'?(r.standard?standardPaper:r.sale.posReceipt?.format):undefined)}><Printer size={16}/></FarmiButton><FarmiButton variant="secondary" size="icon" className="icon-btn" type="button" title="Ver detalle" aria-label="Ver detalle" disabled={printing||loading} onClick={()=>select(r)}><ChevronRight size={18}/></FarmiButton></div></td>
       </tr>;
      })}{loading?(preview?null:<tr><td colSpan={7} role="status">Consultando documentos…</td></tr>):pageError?<tr><td colSpan={7}><p role="alert">{pageError}</p><FarmiButton variant="secondary" className="secondary" type="button" onClick={()=>setRetry(n=>n+1)}>Reintentar</FarmiButton></td></tr>:!visible.length&&<tr><td colSpan={7}><div className="sales-history-empty"><FolderOpen size={28} aria-hidden="true"/>No hay documentos para los filtros seleccionados.</div></td></tr>}</tbody>
     </FarmiTable>
    </div>
    <ListPagination {...pagination} position="bottom" className="invoice-history-pagination"/></>}
  </section>
  {selected&&<div className="issued-document-overlay" role="presentation" onMouseDown={e=>{if(e.target===e.currentTarget&&!printing&&!orderPrint)returnToList();}}>
    <section className={"card issued-document-preview"+(previewLayout&&previewLayout.paper!=='ticket'?" is-paper-wide":"")} role="dialog" aria-modal="true" aria-label="Historial de documentos" onKeyDown={e=>{if(e.key==='Escape'&&!e.defaultPrevented&&!printing&&!orderPrint&&!(e.target instanceof Element&&e.target.closest('dialog[open]'))){e.stopPropagation();e.preventDefault();returnToList();}}}>
     <header className="issued-document-header"><h3 ref={previewHeading} tabIndex={-1}>{selected.kind==='order'?'Pedido':selected.kind==='quote'?'Cotización':paperLayout?.paper==='carta'||selected.standard?'Factura':'Ticket'} {selected.number}</h3><FarmiButton variant="secondary" size="icon" className="icon-button" type="button" aria-label="Cerrar historial" disabled={printing||!!orderPrint} onClick={onClose}><X size={18}/></FarmiButton></header>
     <div className="issued-document-body" role="region" aria-label="Documento emitido" tabIndex={0}>
      {paperRequest&&paperLayout?<>{prepared?.data?<DocumentPaperPreview layout={paperLayout} data={prepared.data}/>:prepared?.error?<div className="document-paper-error"><p className="form-error" role="alert">{prepared.error}</p><FarmiButton variant="secondary" type="button" onClick={()=>setPaperRetry(value=>value+1)}>Reintentar vista previa</FarmiButton></div>:<p role="status" className="document-paper-loading">Preparando formato de impresión…</p>}</>:selected.kind==='quote'?(quoteLayout&&quotePreview?<><DocumentPaperPreview layout={quoteLayout} data={quotePreview}/><p className="issued-document-note">Cotización comercial; importes calculados con los datos guardados y la configuración actual.</p></>:<p role="alert">No se pudo preparar la cotización.</p>):<IssuedDocumentSheet row={selected} settings={settings} associatedInvoice={linkedInvoice}/>}
      {error&&<p className="form-error" role="alert">{error}</p>}
     </div>
     <footer className="issued-document-footer">
      {selected.kind==='invoice'&&<div className="issued-document-format-row"><label className="issued-document-format">Formato de impresión<FarmiSelect aria-label="Formato de reimpresión de factura" value={format} onChange={e=>changeFormat(e.target.value as Format|'')} disabled={printing}><option value="">Seleccionar formato</option><option value="ticket">Ticket (80 mm)</option><option value="carta">Tamaño carta</option></FarmiSelect></label>{format&&<FarmiButton variant="secondary" type="button" aria-pressed={showPaper} disabled={printing} onClick={()=>setShowPaper(value=>!value)}><Eye size={15}/>{showPaper?'Detalle original':'Vista de impresión'}</FarmiButton>}</div>}
      <div className="issued-document-actions">
       {showCredit&&<FarmiButton variant="primary" actionTone="confirm" type="button" disabled={printing||!creditNotes?.ready} onClick={()=>setCreditOpen(true)}><FileText size={16}/>Nota de crédito interna</FarmiButton>}
       {canAdjust&&selected.kind==='invoice'&&<><FarmiButton variant="secondary" type="button" disabled={printing} onClick={()=>onAdjust?.(selected.sale.id,'Anulación')}><CircleMinus size={16}/>Anular</FarmiButton><FarmiButton variant="secondary" type="button" disabled={printing} onClick={()=>onAdjust?.(selected.sale.id,'Devolución parcial')}><RotateCcw size={16}/>Devolver</FarmiButton></>}
       <FarmiButton variant="secondary" type="button" disabled={printing||(selected.kind==='invoice'&&(!format||paperPending))} onClick={()=>void reprint(selected,format)}><Printer size={16}/> Reimprimir {selected.kind==='order'?'pedido':selected.kind==='quote'?'cotización':'factura'}</FarmiButton>
      </div>
      {selected.kind==='invoice'&&<div className="issued-document-actions issued-document-share"><InvoiceEmail key={selected.key} sale={selected.sale} customers={customers} settings={settings} userId={userId} remote={remote} disabled={printing}/><InvoiceWhatsApp key={selected.key+'-whatsapp'} sale={selected.sale} customers={customers} settings={settings} disabled={printing}/>{selected.standard&&<FarmiButton variant="secondary" type="button" disabled={printing} onClick={()=>void reprint(selected,undefined,true)}><Printer size={14}/> Imprimir con plantilla base</FarmiButton>}</div>}
      <div className="issued-document-bottom"><FarmiButton variant="primary" type="button" aria-label="Volver al historial" disabled={printing||!!orderPrint} onClick={returnToList}><Check size={16}/> Listo</FarmiButton></div>
     </footer>
    </section>
   </div>}
 </div>{creditOpen&&creditSale&&creditNotes&&<InternalCreditNote sale={creditSale} history={creditNotes.adjustments} receivable={creditNotes.receivables.find(r=>r.saleId===creditSale.id)} settings={settings} products={products} lots={creditNotes.lots} managed={creditNotes.fefoProductIds} userId={userId} ready={creditNotes.ready} canWrite={creditNotes.canWrite} record={creditNotes.record} onClose={()=>setCreditOpen(false)}/>} {orderPrint&&<OrderPrintDialog settings={settings} data={orderPrint} onClose={()=>setOrderPrint(null)}/>}</>;
}
