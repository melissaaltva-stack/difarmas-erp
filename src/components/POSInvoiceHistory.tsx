import {HistoricalSales} from './HistoricalSales';
import {ListPagination} from './ListPagination';
import {FarmiTable} from './FarmiTable';
import {useState,useRef,useEffect,useMemo} from 'react';
import {FileText,Printer,Search,X} from 'lucide-react';
import type {SaleRecord,ErpSettings,Product} from '../domain/types';
import {type PosHistoryReader,type PosHistoryPage} from '../services/posHistoryPage';
import {recoveryRevision,sharedInventoryEnabled} from '../services/remoteErpState';
import {dateKey,localDateKey} from '../utils/dates';
import {salePaymentLabel} from '../services/mixedPaymentService';
import {posReceiptData,printInvoiceDocument} from '../services/printLayout';

const money=(n:number)=>new Intl.NumberFormat('es-HN',{style:'currency',currency:'HNL'}).format(n);
const normalize=(s:string)=>s.normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLocaleLowerCase().trim();
type Format='ticket'|'carta';
export function POSInvoiceHistory({historicalAccess=false,sales,settings,products,onClose,userId,remote,reader}:{historicalAccess?:boolean;reader:PosHistoryReader;userId:string;remote:boolean;sales:SaleRecord[];settings:ErpSettings;products:Product[];onClose:()=>void}){
 const [origin,setOrigin]=useState<'current'|'historical'>('current');
 const showHistorical=historicalAccess&&origin==='historical';
 const [from,setFrom]=useState(()=>localDateKey().slice(0,7)+'-01');
 const [to,setTo]=useState(()=>localDateKey());
 const [search,setSearch]=useState('');
 const [page,setPage]=useState(1);
 const [selectedId,setSelectedId]=useState<number|null>(null);
 const [format,setFormat]=useState<Format|''>('');
 const [printing,setPrinting]=useState(false);
 const [notice,setNotice]=useState('');
 const [error,setError]=useState('');
 const busy=useRef(false);
 const revision=remote&&sharedInventoryEnabled()?recoveryRevision(userId):null;
 const [legacy,setLegacy]=useState(false),[result,setResult]=useState<{key:string;data:PosHistoryPage}|null>(null),[readError,setReadError]=useState<{key:string;message:string}|null>(null),[retry,setRetry]=useState(0);
 const server=Boolean(revision)&&!legacy;
 const key=JSON.stringify([revision,from,to,search,page,retry]);
 const previousSearch=useRef(search);
 useEffect(()=>{
  if(!server||!revision||showHistorical)return;
  let cancelled=false;
  const typed=search!==previousSearch.current;previousSearch.current=search;
  const request=()=>{void reader.read(revision,from,to,search,page).then(data=>{
   if(cancelled)return;if(data===null){setLegacy(true);return;}setReadError(null);setResult({key,data});
  }).catch(cause=>{if(!cancelled)setReadError({key,message:cause instanceof Error?cause.message:'No se pudo consultar el historial.'});});};
  // Only free-text typing is debounced. Open, dates, reset, retry and pages are immediate.
  const timer=typed&&search.trim()?window.setTimeout(request,150):null;
  if(timer===null)request();
  return()=>{cancelled=true;if(timer!==null)window.clearTimeout(timer);};
 },[server,revision,from,to,search,page,key,reader,showHistorical]);
 const filtered=useMemo(()=>server?[]:sales.filter(s=>s.type==='minorista'||s.type==='mayorista').filter(s=>{const date=dateKey(s.date);return (!from||date>=from)&&(!to||date<=to)&&(!search.trim()||normalize([s.invoiceNumber??'',s.customer??'',s.customerRtn??'',...(s.items??[]).map(i=>i.productName)].join(' ')).includes(normalize(search)));}).sort((a,b)=>new Date(b.date).getTime()-new Date(a.date).getTime()),[server,sales,from,to,search]);
 const ready=result?.key===key?result.data:null;
 const pageError=readError?.key===key?readError.message:'';
 const loading=!showHistorical&&server&&!ready&&!pageError;
 const preview=server&&revision&&!ready&&!pageError?reader.peek(revision,from,to,search,page):null;
 const display=ready??preview;
 const total=server?(display?.total??0):filtered.length;
 const pageSize=25,pageCount=Math.max(1,Math.ceil(total/pageSize)),currentPage=server?(display?.page??page):Math.min(page,pageCount);
 const visible=server?(display?.rows??[]):filtered.slice((currentPage-1)*pageSize,currentPage*pageSize);
 const selected=loading||showHistorical?undefined:visible.find(s=>s.id===selectedId);
 const select=(sale:SaleRecord)=>{setSelectedId(sale.id);setFormat(sale.posReceipt?.format??'');setNotice('');setError('');};
 const reprint=async(sale:SaleRecord,chosen?:Format|'')=>{
  if(busy.current)return;
  if(!chosen){select(sale);return;}
  busy.current=true;setPrinting(true);setNotice('');setError('');
  try{const result=await printInvoiceDocument(settings,chosen==='ticket'?'pos-ticket':'pos-letter',posReceiptData(sale,settings,products));setNotice(result?'Factura enviada a '+result.printer+'.':'Impresión abierta.');}
  catch(cause){setError(cause instanceof Error?cause.message:'No se pudo imprimir la factura.');}
  finally{busy.current=false;setPrinting(false);}
 };
 return <div className="invoice-history-overlay" role="presentation" onMouseDown={e=>{if(e.target===e.currentTarget&&!printing)onClose();}}>
  <section className={"card invoice-history invoice-history-modal pos-invoice-history-modal"+(selected?" is-detail":" is-list")} aria-busy={loading} role="dialog" aria-modal="true" aria-label="Historial de facturas POS">
   <div className="invoice-history-heading"><div><h3>Historial de facturas</h3><span>{showHistorical?'Consulta histórica':loading?(preview?'Actualizando…':'Consultando…'):total+' registros'}</span></div><button className="icon-button" type="button" aria-label="Cerrar historial" disabled={printing} onClick={onClose}><X size={18}/></button></div>
   {notice&&<p role="status" className="invoice-notice">{notice}</p>}{error&&<p className="form-error" role="alert">{error}</p>}
   {historicalAccess&&!selected&&<label>Origen de las facturas<select aria-label="Origen de las facturas" value={origin} onChange={e=>{setOrigin(e.target.value as 'current'|'historical');setSelectedId(null);setNotice('');setError('');}}><option value="current">Registradas en Farmi</option><option value="historical">Anteriores a Farmi</option></select></label>}
   {showHistorical?<HistoricalSales compact/>:selected?<><div className="invoice-detail-meta"><div><small>Factura</small><strong>{selected.invoiceNumber||'V-'+selected.id}</strong></div><div><small>Fecha</small><strong>{new Date(selected.date).toLocaleString('es-HN')}</strong></div><div><small>Cliente</small><strong>{selected.customer||'Consumidor final'}</strong></div><div><small>Forma de pago</small><strong>{salePaymentLabel(selected)}</strong></div><div><small>RTN</small><strong>{selected.customerRtn||'—'}</strong></div></div>
    <div className="table-wrap invoice-detail-table"><FarmiTable><thead><tr><th>Producto</th><th>Cantidad</th><th>Precio unitario</th><th>Importe</th></tr></thead><tbody>{(selected.items??[]).map((item,i)=><tr key={i}><td>{item.productName}</td><td>{item.qty} {item.unit||''}</td><td>{money(item.unitPrice)}</td><td>{money(item.lineTotal??item.revenue)}</td></tr>)}</tbody></FarmiTable></div>
    <div className="grand"><span>Total</span><strong>{money(selected.total)}</strong></div>
    <label>Formato de impresión<select value={format} onChange={e=>setFormat(e.target.value as Format|'')} disabled={printing}><option value="">Seleccionar formato</option><option value="ticket">Ticket (80 mm)</option><option value="carta">Tamaño carta</option></select></label>
    <div className="modal-actions"><button className="secondary" type="button" disabled={printing} onClick={()=>{setSelectedId(null);setNotice('');setError('');}}>Volver al historial</button><button data-farmi-action="print" className="primary" type="button" disabled={printing||!format} onClick={()=>void reprint(selected,format)}><Printer size={15}/> Reimprimir factura</button></div></>:<>
   <div className="invoice-history-filters"><label>Desde<input type="date" value={from} max={to||undefined} onChange={e=>{setFrom(e.target.value);setPage(1);}}/></label><label>Hasta<input type="date" value={to} min={from||undefined} onChange={e=>{setTo(e.target.value);setPage(1);}}/></label><div className="search"><Search size={17}/><input aria-label="Buscar factura" value={search} onChange={e=>{setSearch(e.target.value);setPage(1);}} placeholder="Buscar por factura, cliente o producto..."/></div><div className="invoice-history-filter-actions"><button className="secondary" type="button" onClick={()=>{setFrom(localDateKey().slice(0,7)+'-01');setTo(localDateKey());setSearch('');setPage(1);}}>Este mes</button><button className="secondary" type="button" onClick={()=>{setFrom('');setTo('');setSearch('');setPage(1);}}>Todo el historial</button></div></div>
   <ListPagination page={currentPage} pages={pageCount} total={total} pageSize={pageSize} setPage={setPage} disabled={loading||Boolean(pageError)} showEmpty summary={loading?(preview?'Actualizando…':'Consultando…'):total?((currentPage-1)*pageSize+1)+'–'+Math.min(currentPage*pageSize,total)+' de '+total:'0 registros'} position="top" className="invoice-history-pagination"/><div className="table-wrap"><FarmiTable><thead><tr><th>Factura</th><th>Fecha</th><th>Cliente</th><th>Pago</th><th>Total</th><th>Acciones</th></tr></thead><tbody>{visible.map(s=><tr key={s.id}><td>{s.invoiceNumber||'V-'+s.id}</td><td>{new Date(s.date).toLocaleString('es-HN')}</td><td>{s.customer||'Consumidor final'}</td><td>{salePaymentLabel(s)}</td><td>{money(s.total)}</td><td><div className="invoice-history-actions"><button data-farmi-action="print" className="icon-btn" type="button" title="Reimprimir" aria-label="Reimprimir" disabled={printing||loading} onClick={()=>void reprint(s,s.posReceipt?.format)}><Printer size={16}/></button><button data-farmi-action="neutral" className="icon-btn" type="button" title="Ver detalle" aria-label="Ver detalle" disabled={printing||loading} onClick={()=>select(s)}><FileText size={16}/></button></div></td></tr>)}{loading?(preview?null:<tr><td colSpan={6} role="status">Consultando facturas…</td></tr>):pageError?<tr><td colSpan={6}><p role="alert">{pageError}</p><button className="secondary" type="button" onClick={()=>setRetry(n=>n+1)}>Reintentar</button></td></tr>:!visible.length&&<tr><td colSpan={6}>No hay facturas para los filtros seleccionados.</td></tr>}</tbody></FarmiTable></div>
   <ListPagination page={currentPage} pages={pageCount} total={total} pageSize={pageSize} setPage={setPage} disabled={loading||Boolean(pageError)} showEmpty summary={loading?(preview?'Actualizando…':'Consultando…'):total?((currentPage-1)*pageSize+1)+'–'+Math.min(currentPage*pageSize,total)+' de '+total:'0 registros'} position="bottom" className="invoice-history-pagination"/></>}
  </section>
 </div>;
}
