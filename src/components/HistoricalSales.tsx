import {FarmiInput,FarmiSelect} from './FarmiFields';
import {FarmiButton} from './FarmiButton';
import {FarmiTable} from './FarmiTable';
import {ListPagination} from './ListPagination';
import {SummaryIndicatorIcon} from './SummaryIndicatorIcon';
import {useEffect,useRef,useState} from 'react';
import {History,RefreshCw,Search} from 'lucide-react';
import {requireSupabase} from '../services/supabaseClient';
type Row={invoice:string;sale_date:string;customer_alias:string;payment_terms:string;total:number;paid:number;balance:number;status:string};
type Result={count:number;total:number;paid:number;balance:number;monthly:{month:string;invoices:number;total:number}[];rows:Row[]};
const initial={from:'2024-08-24',to:'2026-12-07',terms:'',search:''};
const money=(n:number)=>new Intl.NumberFormat('es-HN',{style:'currency',currency:'HNL'}).format(n);
export function HistoricalSales({compact=false}:{compact?:boolean}={}){
 const [filters,setFilters]=useState(initial),[applied,setApplied]=useState(initial),[page,setPage]=useState(0),[refresh,setRefresh]=useState(0),[data,setData]=useState<Result|null>(null),[busy,setBusy]=useState(true),[error,setError]=useState('');
 const seq=useRef(0);
 useEffect(()=>{const n=++seq.current,c=new AbortController();setBusy(true);setError('');setData(null);void(async()=>{try{const {data:v,error:e}=await requireSupabase().rpc('farmi_historical_sales_report',{p_from:applied.from,p_to:applied.to,p_terms:applied.terms,p_search:applied.search.trim(),p_offset:page*25}).abortSignal(c.signal);if(e)throw e;if(!v||!Number.isSafeInteger(v.count)||v.count<0||![v.total,v.paid,v.balance].every(Number.isFinite)||!Array.isArray(v.monthly)||!Array.isArray(v.rows))throw Error('Respuesta histórica inválida');if(n===seq.current){
  // A record may have left the filtered result while this page was open.
  const lastIndex=Math.max(0,Math.ceil(v.count/25)-1);
  if(page>lastIndex){setPage(lastIndex);return;}
  setData(v);}}catch(e){if(n===seq.current)setError((e as Error).message||'No se pudo consultar el historial.');}finally{if(n===seq.current)setBusy(false);}})();return()=>{seq.current++;c.abort();};},[applied,page,refresh]);
 return <section className={compact?"":"card"} aria-label="Facturas anteriores a Farmi">{!compact&&<div className="card-title"><div><h3>Historial de ventas importadas · Pruebas</h3><p>Solo lectura · separado de ventas, caja, inventario y contabilidad operativos.</p></div><History size={20}/></div>}
 {data&&!compact&&<div className="grid metrics farmi-shared-metrics">{[['Facturas',String(data.count)],['Total facturado',money(data.total)],['Pagado',money(data.paid)],['Saldo',money(data.balance)]].map(([label,value])=><article className="card metric" key={label}><SummaryIndicatorIcon label={label}/><span>{label}</span><strong>{value}</strong></article>)}</div>}
    <form className="farmi-filter-grid farmi-ordered-controls" onSubmit={e=>{e.preventDefault();setPage(0);setApplied({...filters});}}><label className="farmi-page-search-first">Factura o cliente<FarmiInput maxLength={80} value={filters.search} onChange={e=>setFilters(f=>({...f,search:e.target.value}))}/></label>
 <label>Desde<FarmiInput type="date" required value={filters.from} onChange={e=>setFilters(f=>({...f,from:e.target.value}))}/></label>
 <label>Hasta<FarmiInput type="date" required min={filters.from} value={filters.to} onChange={e=>setFilters(f=>({...f,to:e.target.value}))}/></label>
 <label>Forma de pago<FarmiSelect value={filters.terms} onChange={e=>setFilters(f=>({...f,terms:e.target.value}))}><option value="">Todas</option>{['CONTADO','TARJETA','TRANSFERENCIA'].map(t=><option key={t}>{t}</option>)}</FarmiSelect></label>

 <FarmiButton variant="primary" className="primary" type="submit" disabled={busy||!filters.from||!filters.to||filters.from>filters.to}><Search size={16}/> Consultar</FarmiButton><FarmiButton variant="secondary" className="secondary" type="button" disabled={busy} onClick={()=>{setFilters(initial);setApplied({...initial});setPage(0);}}>Limpiar</FarmiButton><FarmiButton variant="secondary" className="secondary" type="button" disabled={busy} onClick={()=>setRefresh(x=>x+1)}><RefreshCw size={15}/> Actualizar</FarmiButton></form>
 {error&&<p role="alert" className="form-error">{error}</p>}{busy&&<p role="status">Consultando historial…</p>}{data&&<>{!compact&&<>
 <h4>Ventas por mes</h4><div className="table-wrap"><table><thead><tr><th>Mes</th><th>Facturas</th><th>Total</th></tr></thead><tbody>{data.monthly.map(r=><tr key={r.month}><td>{r.month}</td><td>{r.invoices}</td><td>{money(r.total)}</td></tr>)}</tbody></table></div></>}
 <h4>Facturas anteriores · Solo lectura</h4><ListPagination pageSize={25} page={page+1} pages={Math.max(1,Math.ceil(data.count/25))} total={data.count} setPage={n=>setPage(n-1)} position="top"/><div className="table-wrap"><FarmiTable><thead><tr>{['Fecha','Factura','Cliente de prueba','Forma de pago','Total','Pagado','Saldo','Estado'].map(h=><th key={h}>{h}</th>)}</tr></thead><tbody>{data.rows.map(r=><tr key={r.invoice}><td>{r.sale_date}</td><td>{r.invoice}</td><td>{r.customer_alias}</td><td>{r.payment_terms}</td><td>{money(r.total)}</td><td>{money(r.paid)}</td><td>{money(r.balance)}</td><td>{r.status}</td></tr>)}{!data.rows.length&&<tr><td colSpan={8}>Sin facturas para esta consulta.</td></tr>}</tbody></FarmiTable></div>
 <ListPagination pageSize={25} page={page+1} pages={Math.max(1,Math.ceil(data.count/25))} total={data.count} setPage={n=>setPage(n-1)} position="bottom"/></>}
 <p className="muted">Historial de facturas de solo lectura. El detalle de costos y utilidades se consulta en el reporte por producto.</p></section>;
}
