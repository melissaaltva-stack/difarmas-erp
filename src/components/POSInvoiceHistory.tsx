import {useState,useRef} from 'react';
import {FileText,Printer,Search,X} from 'lucide-react';
import type {SaleRecord,ErpSettings,Product} from '../domain/types';
import {dateKey,localDateKey} from '../utils/dates';
import {salePaymentLabel} from '../services/mixedPaymentService';
import {posReceiptData,printInvoiceDocument} from '../services/printLayout';

const money=(n:number)=>new Intl.NumberFormat('es-HN',{style:'currency',currency:'HNL'}).format(n);
const normalize=(s:string)=>s.normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLocaleLowerCase().trim();
type Format='ticket'|'carta';
export function POSInvoiceHistory({sales,settings,products,onClose}:{sales:SaleRecord[];settings:ErpSettings;products:Product[];onClose:()=>void}){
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
 const posSales=sales.filter(s=>s.type==='minorista'||s.type==='mayorista');
 const filtered=posSales.filter(s=>{const date=dateKey(s.date);return (!from||date>=from)&&(!to||date<=to)&&(!search.trim()||normalize([s.invoiceNumber??'',s.customer??'',s.customerRtn??'',...(s.items??[]).map(i=>i.productName)].join(' ')).includes(normalize(search)));}).sort((a,b)=>new Date(b.date).getTime()-new Date(a.date).getTime());
 const pageSize=25,pageCount=Math.max(1,Math.ceil(filtered.length/pageSize)),currentPage=Math.min(page,pageCount);
 const visible=filtered.slice((currentPage-1)*pageSize,currentPage*pageSize);
 const selected=posSales.find(s=>s.id===selectedId);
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
  <section className="card invoice-history invoice-history-modal" role="dialog" aria-modal="true" aria-label="Historial de facturas POS">
   <div className="invoice-history-heading"><div><h3>Historial de facturas</h3><span>{filtered.length} registros</span></div><button className="icon-button" type="button" aria-label="Cerrar historial" disabled={printing} onClick={onClose}><X size={18}/></button></div>
   {notice&&<p role="status" className="invoice-notice">{notice}</p>}{error&&<p className="form-error" role="alert">{error}</p>}
   {selected?<><div className="invoice-detail-meta"><div><small>Factura</small><strong>{selected.invoiceNumber||'V-'+selected.id}</strong></div><div><small>Fecha</small><strong>{new Date(selected.date).toLocaleString('es-HN')}</strong></div><div><small>Cliente</small><strong>{selected.customer||'Consumidor final'}</strong></div><div><small>Forma de pago</small><strong>{salePaymentLabel(selected)}</strong></div><div><small>RTN</small><strong>{selected.customerRtn||'—'}</strong></div></div>
    <div className="table-wrap invoice-detail-table"><table><thead><tr><th>Producto</th><th>Cantidad</th><th>Precio unitario</th><th>Importe</th></tr></thead><tbody>{(selected.items??[]).map((item,i)=><tr key={i}><td>{item.productName}</td><td>{item.qty} {item.unit||''}</td><td>{money(item.unitPrice)}</td><td>{money(item.lineTotal??item.revenue)}</td></tr>)}</tbody></table></div>
    <div className="grand"><span>Total</span><strong>{money(selected.total)}</strong></div>
    <label>Formato de impresión<select value={format} onChange={e=>setFormat(e.target.value as Format|'')} disabled={printing}><option value="">Seleccionar formato</option><option value="ticket">Ticket (80 mm)</option><option value="carta">Tamaño carta</option></select></label>
    <div className="modal-actions"><button className="secondary" type="button" disabled={printing} onClick={()=>{setSelectedId(null);setNotice('');setError('');}}>Volver al historial</button><button className="primary" type="button" disabled={printing||!format} onClick={()=>void reprint(selected,format)}><Printer size={15}/> Reimprimir factura</button></div></>:<>
   <div className="invoice-history-filters"><label>Desde<input type="date" value={from} max={to||undefined} onChange={e=>{setFrom(e.target.value);setPage(1);}}/></label><label>Hasta<input type="date" value={to} min={from||undefined} onChange={e=>{setTo(e.target.value);setPage(1);}}/></label><div className="search"><Search size={17}/><input aria-label="Buscar factura" value={search} onChange={e=>{setSearch(e.target.value);setPage(1);}} placeholder="Buscar por factura, cliente o producto..."/></div><div className="invoice-history-filter-actions"><button className="secondary" type="button" onClick={()=>{setFrom(localDateKey().slice(0,7)+'-01');setTo(localDateKey());setSearch('');setPage(1);}}>Este mes</button><button className="secondary" type="button" onClick={()=>{setFrom('');setTo('');setSearch('');setPage(1);}}>Todo el historial</button></div></div>
   <div className="table-wrap"><table><thead><tr><th>Factura</th><th>Fecha</th><th>Cliente</th><th>Pago</th><th>Total</th><th>Acciones</th></tr></thead><tbody>{visible.map(s=><tr key={s.id}><td>{s.invoiceNumber||'V-'+s.id}</td><td>{new Date(s.date).toLocaleString('es-HN')}</td><td>{s.customer||'Consumidor final'}</td><td>{salePaymentLabel(s)}</td><td>{money(s.total)}</td><td><div className="invoice-history-actions"><button className="secondary" type="button" disabled={printing} onClick={()=>void reprint(s,s.posReceipt?.format)}><Printer size={14}/> Reimprimir</button><button className="secondary" type="button" disabled={printing} onClick={()=>select(s)}><FileText size={14}/> Ver detalle</button></div></td></tr>)}{!visible.length&&<tr><td colSpan={6}>No hay facturas para los filtros seleccionados.</td></tr>}</tbody></table></div>
   <div className="invoice-history-pagination"><span>{filtered.length?((currentPage-1)*pageSize+1)+'–'+Math.min(currentPage*pageSize,filtered.length)+' de '+filtered.length:'0 registros'}</span><div><button className="secondary" type="button" disabled={currentPage<=1} onClick={()=>setPage(currentPage-1)}>Anterior</button><span>Página {currentPage} de {pageCount}</span><button className="secondary" type="button" disabled={currentPage>=pageCount} onClick={()=>setPage(currentPage+1)}>Siguiente</button></div></div></>}
  </section>
 </div>;
}
