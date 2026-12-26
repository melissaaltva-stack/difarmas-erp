import {InvoiceEmail} from './InvoiceEmail';
import {InvoiceWhatsApp} from './InvoiceWhatsApp';
import {FarmiSelect,FarmiInput} from './FarmiFields';
import {FarmiButton} from './FarmiButton';
import {HistoricalSales} from './HistoricalSales';
import {ListPagination} from './ListPagination';
import {FarmiTable} from './FarmiTable';
import {FarmiFilterBar,FarmiFilterField} from './FarmiFilters';
import {OrderPrintDialog} from './OrderPrintDialog';
import {useState,useRef,useEffect,useMemo} from 'react';
import {ReceiptText,ShoppingBag,ClipboardList,ChevronRight,Printer,Search,X,FolderOpen} from 'lucide-react';
import type {SaleRecord,OrderRecord,ErpSettings,Product,Customer} from '../domain/types';
import {type PosHistoryReader,type PosHistoryPage} from '../services/posHistoryPage';
import {recoveryRevision,sharedInventoryEnabled} from '../services/remoteErpState';
import {localDateKey} from '../utils/dates';
import {buildDocumentHistory,invoiceHistoryRow,type HistoryFilter,type DocumentHistoryRow} from '../services/documentHistory';
import {posReceiptData,standardData,standardInvoiceLayout,printInvoiceDocument,savedOrderPrintData,type LayoutData} from '../services/printLayout';
import {fiscalRegistryEnabled} from '../services/fiscalRegistryClient';
import {prepareFiscalInvoicePrint} from '../services/fiscalPrintPreparation';
import {publishFloatingFeedback} from '../services/floatingAlerts';

const money=(n:number)=>new Intl.NumberFormat('es-HN',{style:'currency',currency:'HNL'}).format(n);
type Format='ticket'|'carta';
const PAGE_SIZE=25;
export function DocumentHistory({historicalAccess=false,sales,orders,settings,products,customers,onClose,userId,remote,reader}:{historicalAccess?:boolean;reader:PosHistoryReader;userId:string;remote:boolean;sales:SaleRecord[];orders:OrderRecord[];settings:ErpSettings;products:Product[];customers:Customer[];onClose:()=>void}){
 const [origin,setOrigin]=useState<'current'|'historical'>('current');
 const showHistorical=historicalAccess&&origin==='historical';
 const [filter,setFilter]=useState<HistoryFilter>('all');
 const [from,setFrom]=useState(()=>localDateKey().slice(0,7)+'-01'),[to,setTo]=useState(()=>localDateKey());
 const [search,setSearch]=useState(''),[page,setPage]=useState(1);
 const [selectedKey,setSelectedKey]=useState<string|null>(null);
 const [format,setFormat]=useState<Format|''>('');
 const [orderPrint,setOrderPrint]=useState<LayoutData|null>(null);
 const [printing,setPrinting]=useState(false),[error,setError]=useState('');
 const busy=useRef(false);
 const revision=remote&&sharedInventoryEnabled()?recoveryRevision(userId):null;
 const [legacy,setLegacy]=useState(false),[result,setResult]=useState<{key:string;data:PosHistoryPage}|null>(null),[readError,setReadError]=useState<{key:string;message:string}|null>(null),[retry,setRetry]=useState(0);
 // POS-only keeps the existing bounded server reader; the combined list uses the
 // full operational snapshot already authorized and loaded by the ERP.
 const server=filter==='pos'&&Boolean(revision)&&!legacy;
 const key=JSON.stringify([revision,from,to,search,page,retry]);
 const previousSearch=useRef(search);
 useEffect(()=>{
  if(!server||!revision||showHistorical)return;
  let cancelled=false;
  const typed=search!==previousSearch.current;previousSearch.current=search;
  const request=()=>{void reader.read(revision,from,to,search,page).then(data=>{
   if(cancelled)return;if(data===null){setLegacy(true);return;}setReadError(null);setResult({key,data});
  }).catch(cause=>{if(!cancelled)setReadError({key,message:cause instanceof Error?cause.message:'No se pudo consultar el historial.'});});};
  const timer=typed&&search.trim()?window.setTimeout(request,150):null;
  if(timer===null)request();
  return()=>{cancelled=true;if(timer!==null)window.clearTimeout(timer);};
 },[server,revision,from,to,search,page,key,reader,showHistorical]);
 const filtered=useMemo(()=>server?[]:buildDocumentHistory(sales,orders,filter,from,to,search),[server,sales,orders,filter,from,to,search]);
 const ready=result?.key===key?result.data:null;
 const pageError=server&&readError?.key===key?readError.message:'';
 const loading=!showHistorical&&server&&!ready&&!pageError;
 const preview=server&&revision&&!ready&&!pageError?reader.peek(revision,from,to,search,page):null;
 const display=ready??preview;
 const total=server?(display?.total??0):filtered.length;
 const pageCount=Math.max(1,Math.ceil(total/PAGE_SIZE)),currentPage=server?(display?.page??page):Math.min(page,pageCount);
 const visible=server?(display?.rows??[]).map(invoiceHistoryRow):filtered.slice((currentPage-1)*PAGE_SIZE,currentPage*PAGE_SIZE);
 const selected=loading||showHistorical?undefined:visible.find(r=>r.key===selectedKey);
 const standardPaper:Format=standardInvoiceLayout(settings).paper==='carta'?'carta':'ticket';
 const select=(row:DocumentHistoryRow)=>{setSelectedKey(row.key);setFormat(row.kind==='invoice'?(row.standard?standardPaper:row.sale.posReceipt?.format??''):'');setError('');};
 const reprint=async(row:DocumentHistoryRow,chosen?:Format|'',base=false)=>{
  if(busy.current)return;
  setError('');
  if(row.kind==='order'){setOrderPrint(savedOrderPrintData(row.order,settings,customers));return;}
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
 const details=selected?.kind==='order'?selected.order.items.map(i=>({name:i.name,qty:i.qty,unit:i.saleUnit||i.presentation,price:i.price,discount:0,tax:i.taxEnabled?Number(i.taxRate??15):0,amount:i.price*i.qty})):selected?.kind==='invoice'?(selected.sale.items??[]).map(i=>({name:i.productName,qty:i.qty,unit:i.unit,price:i.baseUnitPrice??i.unitPrice,discount:Number(i.discountPercent??0),tax:Number(i.taxPercent??0),amount:i.lineTotal??i.revenue})):[];
 return <><div className="invoice-history-overlay" role="presentation" onMouseDown={e=>{if(e.target===e.currentTarget&&!printing&&!orderPrint)onClose();}}>
  <section className={"card invoice-history invoice-history-modal pos-invoice-history-modal unified-document-history"+(selected?" is-detail":" is-list")} aria-busy={loading} role="dialog" aria-modal="true" aria-label="Historial de documentos">
   <div className="invoice-history-heading"><div><h3>Historial de documentos</h3><span>{showHistorical?'Consulta histórica':loading?(preview?'Actualizando…':'Consultando…'):total+' registros'}</span></div><FarmiButton variant="secondary" size="icon" className="icon-button" type="button" aria-label="Cerrar historial" disabled={printing||!!orderPrint} onClick={onClose}><X size={18}/></FarmiButton></div>
   {error&&<p className="form-error" role="alert">{error}</p>}
   {historicalAccess&&!selected&&<label>Origen de los documentos<FarmiSelect aria-label="Origen de los documentos" value={origin} onChange={e=>{setOrigin(e.target.value as 'current'|'historical');setSelectedKey(null);setPage(1);setError('');}}><option value="current">Registrados en Farmi</option><option value="historical">Ventas anteriores a Farmi</option></FarmiSelect></label>}
   {showHistorical?<HistoricalSales compact/>:selected?<><div className="invoice-detail-meta"><div><small>{selected.source}</small><strong>{selected.number}</strong></div><div><small>Estado</small><strong>{selected.status}</strong></div><div><small>Fecha</small><strong>{new Date(selected.date).toLocaleString('es-HN')}</strong></div><div><small>Cliente</small><strong>{selected.customer}</strong></div><div><small>Forma de pago</small><strong>{selected.payment}</strong></div><div><small>RTN</small><strong>{selected.rtn||'—'}</strong></div><div><small>Vendedor</small><strong>{(selected.kind==='invoice'?selected.sale.seller:selected.order.printDetails?.seller)||'—'}</strong></div><div><small>Teléfono</small><strong>{(selected.kind==='invoice'?selected.sale.customerPhone:selected.order.printDetails?.customerPhone)||'—'}</strong></div><div><small>Dirección</small><strong>{(selected.kind==='invoice'?selected.sale.customerAddress:selected.order.printDetails?.customerAddress)||'—'}</strong></div></div>
    {selected.kind==='order'&&selected.order.status==='Facturado'&&selected.order.invoiceId!==undefined&&<p className="helper">Factura asociada: {sales.find(s=>s.id===selected.order.invoiceId)?.invoiceNumber??'V-'+selected.order.invoiceId}</p>}
    <div className="table-wrap invoice-detail-table"><FarmiTable><thead><tr><th>Producto</th><th>Cantidad</th><th>Precio unitario</th>{selected.kind==='invoice'&&<><th>Descuento</th><th>ISV</th></>}<th>Importe</th></tr></thead><tbody>{details.map((item,i)=><tr key={i}><td>{item.name}</td><td>{item.qty} {item.unit||''}</td><td>{money(item.price)}</td>{selected.kind==='invoice'&&<><td>{item.discount}%</td><td>{item.tax}%</td></>}<td>{money(item.amount)}</td></tr>)}</tbody></FarmiTable></div>
    {selected.kind==='invoice'&&selected.standard&&<div className="invoice-detail-totals"><p><span>Subtotal</span><strong>{money(selected.total+(selected.sale.discountTotal??0)-(selected.sale.taxTotal??0))}</strong></p><p><span>Descuento</span><strong>{money(selected.sale.discountTotal??0)}</strong></p><p><span>ISV</span><strong>{money(selected.sale.taxTotal??0)}</strong></p></div>}<div className="grand"><span>Total</span><strong>{money(selected.total)}</strong></div>
    {selected.kind==='invoice'&&<label>Formato de impresión<FarmiSelect aria-label="Formato de reimpresión de factura" value={format} onChange={e=>setFormat(e.target.value as Format|'')} disabled={printing}><option value="">Seleccionar formato</option><option value="ticket">Ticket (80 mm)</option><option value="carta">Tamaño carta</option></FarmiSelect></label>}
    <div className="modal-actions"><FarmiButton variant="secondary" className="secondary" type="button" disabled={printing} onClick={()=>{setSelectedKey(null);setError('');}}>Volver al historial</FarmiButton>{selected.kind==="invoice"&&<><InvoiceEmail key={selected.key} sale={selected.sale} customers={customers} settings={settings} userId={userId} remote={remote} disabled={printing}/><InvoiceWhatsApp key={selected.key+'-whatsapp'} sale={selected.sale} customers={customers} settings={settings} disabled={printing}/></>}<FarmiButton variant="primary" className="primary" type="button" disabled={printing||(selected.kind==='invoice'&&!format)} onClick={()=>void reprint(selected,format)}><Printer size={15}/> Reimprimir {selected.kind==='order'?'pedido':'factura'}</FarmiButton>{selected.kind==='invoice'&&selected.standard&&<FarmiButton variant="secondary" className="secondary" type="button" disabled={printing} onClick={()=>void reprint(selected,undefined,true)}><Printer size={14}/> Imprimir con plantilla base</FarmiButton>}</div></>:<>
    <FarmiFilterBar label="Filtros del historial de documentos" className="sales-history-filters"><FarmiFilterField label="Tipo de documento" icon="type"><FarmiSelect value={filter} onChange={e=>{setFilter(e.target.value as HistoryFilter);setPage(1);setSelectedKey(null);}}><option value="all">Todos</option><option value="invoice">Facturas</option><option value="order">Pedidos</option><option value="pos">Facturas POS</option><option value="standard">Facturas estándar</option></FarmiSelect></FarmiFilterField>
    <FarmiFilterField label="Desde" icon="date"><FarmiInput type="date" value={from} max={to||undefined} onChange={e=>{setFrom(e.target.value);setPage(1);}}/></FarmiFilterField><FarmiFilterField label="Hasta" icon="date"><FarmiInput type="date" value={to} min={from||undefined} onChange={e=>{setTo(e.target.value);setPage(1);}}/></FarmiFilterField><div className="invoice-history-filter-actions"><FarmiButton variant="secondary" className="secondary" type="button" onClick={()=>reset('today')}>Hoy</FarmiButton><FarmiButton variant="secondary" className="secondary" type="button" onClick={()=>reset('month')}>Este mes</FarmiButton><FarmiButton variant="secondary" className="secondary" type="button" onClick={()=>reset('all')}>Todo el historial</FarmiButton></div></FarmiFilterBar>
    <div className="farmi-filter-search-row"><div className="invoice-search"><Search size={17}/><FarmiInput aria-label="Buscar documento" value={search} onChange={e=>{setSearch(e.target.value);setPage(1);}} placeholder="Buscar por número, cliente o producto"/></div></div>
    <ListPagination {...pagination} position="top" className="invoice-history-pagination"/>
    <div className="table-wrap sales-history-table-wrap">
     <FarmiTable className="farmi-sales-history-table" role="table" aria-label="Documentos registrados">
      <colgroup><col style={{width:'23%'}}/><col style={{width:'18%'}}/><col style={{width:'13%'}}/><col style={{width:'14%'}}/><col style={{width:'10%'}}/><col style={{width:'12%'}}/><col style={{width:'10%'}}/></colgroup>
      <thead role="rowgroup"><tr role="row"><th role="columnheader" scope="col">Movimiento</th><th role="columnheader" scope="col">Cliente</th><th role="columnheader" scope="col">Fecha</th><th role="columnheader" scope="col">Método</th><th role="columnheader" scope="col">Estado</th><th role="columnheader" scope="col" className="sales-history-amount">Monto</th><th role="columnheader" scope="col">Acciones</th></tr></thead>
      <tbody role="rowgroup">{visible.map(r=>{
       const Icon=r.kind==='order'?ClipboardList:r.standard?ReceiptText:ShoppingBag;
       return <tr role="row" key={r.key} className="sales-history-row" data-interactive={!printing&&!loading} onClick={e=>{
        // Keep the action buttons independent; clicking a record only opens its details.
        if(printing||loading||!(e.target instanceof Element)||e.target.closest('button,a,input,select')||window.getSelection()?.toString())return;
        select(r);
       }}>
        <td role="cell" className="sales-history-document" data-label="Movimiento"><div className="sales-history-movement"><span className="sales-history-icon" data-source={r.kind==='order'?'order':r.standard?'standard':'pos'}><Icon size={19} aria-hidden="true"/></span><span><strong>{r.source}</strong><small>{r.number}</small></span></div></td>
        <td role="cell" className="sales-history-customer" data-label="Cliente">{r.customer}</td>
        <td role="cell" className="sales-history-date" data-label="Fecha"><time dateTime={r.date}>{new Date(r.date).toLocaleDateString('es-HN')}<small>{new Date(r.date).toLocaleTimeString('es-HN',{hour:'numeric',minute:'2-digit'})}</small></time></td>
        <td role="cell" className="sales-history-payment" data-label="Método">{r.payment}</td>
        <td role="cell" className="sales-history-status" data-label="Estado"><span className={'pill '+(r.status==='Pendiente'?'warning':'success')}>{r.status}</span></td>
        <td role="cell" className="sales-history-amount" data-label="Monto"><strong>{money(r.total)}</strong></td>
        <td role="cell" className="sales-history-tools"><div className="invoice-history-actions"><FarmiButton variant="secondary" size="icon" className="icon-btn" type="button" title="Reimprimir" aria-label="Reimprimir" disabled={printing||loading} onClick={()=>void reprint(r,r.kind==='invoice'?(r.standard?standardPaper:r.sale.posReceipt?.format):undefined)}><Printer size={16}/></FarmiButton><FarmiButton variant="secondary" size="icon" className="icon-btn" type="button" title="Ver detalle" aria-label="Ver detalle" disabled={printing||loading} onClick={()=>select(r)}><ChevronRight size={18}/></FarmiButton></div></td>
       </tr>;
      })}{loading?(preview?null:<tr><td colSpan={7} role="status">Consultando documentos…</td></tr>):pageError?<tr><td colSpan={7}><p role="alert">{pageError}</p><FarmiButton variant="secondary" className="secondary" type="button" onClick={()=>setRetry(n=>n+1)}>Reintentar</FarmiButton></td></tr>:!visible.length&&<tr><td colSpan={7}><div className="sales-history-empty"><FolderOpen size={28} aria-hidden="true"/>No hay documentos para los filtros seleccionados.</div></td></tr>}</tbody>
     </FarmiTable>
    </div>
    <ListPagination {...pagination} position="bottom" className="invoice-history-pagination"/></>}
  </section>
 </div>{orderPrint&&<OrderPrintDialog settings={settings} data={orderPrint} onClose={()=>setOrderPrint(null)}/>}</>;
}
