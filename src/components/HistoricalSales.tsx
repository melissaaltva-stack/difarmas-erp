import {useEffect,useRef,useState} from 'react';
import {HistoricalProducts} from './HistoricalProducts';
import {History,RefreshCw,Search} from 'lucide-react';
import {requireSupabase} from '../services/supabaseClient';
type Row={invoice:string;sale_date:string;customer_alias:string;payment_terms:string;total:number;paid:number;balance:number;status:string};
type Result={count:number;total:number;paid:number;balance:number;monthly:{month:string;invoices:number;total:number}[];rows:Row[]};
const initial={from:'2024-08-24',to:'2026-12-07',terms:'',search:''};
const money=(n:number)=>new Intl.NumberFormat('es-HN',{style:'currency',currency:'HNL'}).format(n);
export function HistoricalSales(){
 const [filters,setFilters]=useState(initial),[applied,setApplied]=useState(initial),[page,setPage]=useState(0),[refresh,setRefresh]=useState(0),[data,setData]=useState<Result|null>(null),[busy,setBusy]=useState(true),[error,setError]=useState('');
 const seq=useRef(0);
 useEffect(()=>{const n=++seq.current,c=new AbortController();setBusy(true);setError('');setData(null);void(async()=>{try{const {data:v,error:e}=await requireSupabase().rpc('farmi_historical_sales_report',{p_from:applied.from,p_to:applied.to,p_terms:applied.terms,p_search:applied.search.trim(),p_offset:page*25}).abortSignal(c.signal);if(e)throw e;if(!v||!Number.isSafeInteger(v.count)||v.count<0||![v.total,v.paid,v.balance].every(Number.isFinite)||!Array.isArray(v.monthly)||!Array.isArray(v.rows))throw Error('Respuesta histórica inválida');if(n===seq.current)setData(v);}catch(e){if(n===seq.current)setError((e as Error).message||'No se pudo consultar el historial.');}finally{if(n===seq.current)setBusy(false);}})();return()=>{seq.current++;c.abort();};},[applied,page,refresh]);
 return <><section className="card" style={{margin:12}}><div className="card-title"><div><h3>Historial de ventas importadas · Pruebas</h3><p>Solo lectura · separado de ventas, caja, inventario y contabilidad operativos.</p></div><History size={20}/></div>
 <form className="store-filters" onSubmit={e=>{e.preventDefault();setPage(0);setApplied({...filters});}}>
 <label>Desde<input type="date" required value={filters.from} onChange={e=>setFilters(f=>({...f,from:e.target.value}))}/></label>
 <label>Hasta<input type="date" required min={filters.from} value={filters.to} onChange={e=>setFilters(f=>({...f,to:e.target.value}))}/></label>
 <label>Forma de pago<select value={filters.terms} onChange={e=>setFilters(f=>({...f,terms:e.target.value}))}><option value="">Todas</option>{['CONTADO','TARJETA','TRANSFERENCIA'].map(t=><option key={t}>{t}</option>)}</select></label>
 <label>Factura o cliente<input maxLength={80} value={filters.search} onChange={e=>setFilters(f=>({...f,search:e.target.value}))}/></label>
 <button className="primary" type="submit" disabled={busy||!filters.from||!filters.to||filters.from>filters.to}><Search size={16}/> Consultar</button><button className="secondary" type="button" disabled={busy} onClick={()=>{setFilters(initial);setApplied({...initial});setPage(0);}}>Limpiar</button><button className="secondary" type="button" disabled={busy} onClick={()=>setRefresh(x=>x+1)}><RefreshCw size={15}/> Actualizar</button></form>
 {error&&<p role="alert" className="form-error">{error}</p>}{busy&&<p role="status">Consultando historial…</p>}{data&&<><div className="notification-metrics">{[['Facturas',String(data.count)],['Total facturado',money(data.total)],['Pagado',money(data.paid)],['Saldo',money(data.balance)]].map(([label,value])=><div key={label}><small>{label}</small><strong>{value}</strong></div>)}</div>
 <h4>Ventas por mes</h4><div className="table-wrap"><table><thead><tr><th>Mes</th><th>Facturas</th><th>Total</th></tr></thead><tbody>{data.monthly.map(r=><tr key={r.month}><td>{r.month}</td><td>{r.invoices}</td><td>{money(r.total)}</td></tr>)}</tbody></table></div>
 <h4>Facturas históricas</h4><div className="table-wrap"><table><thead><tr>{['Fecha','Factura','Cliente de prueba','Forma de pago','Total','Pagado','Saldo','Estado'].map(h=><th key={h}>{h}</th>)}</tr></thead><tbody>{data.rows.map(r=><tr key={r.invoice}><td>{r.sale_date}</td><td>{r.invoice}</td><td>{r.customer_alias}</td><td>{r.payment_terms}</td><td>{money(r.total)}</td><td>{money(r.paid)}</td><td>{money(r.balance)}</td><td>{r.status}</td></tr>)}{!data.rows.length&&<tr><td colSpan={8}>Sin facturas para esta consulta.</td></tr>}</tbody></table></div>
 <nav className="farmi-list-pagination" aria-label="Paginación histórica"><span>{data.count? page*25+1:0}–{Math.min((page+1)*25,data.count)} de {data.count}</span><div><button className="secondary" disabled={page===0} onClick={()=>setPage(p=>p-1)}>Anterior</button><button className="secondary" disabled={(page+1)*25>=data.count} onClick={()=>setPage(p=>p+1)}>Siguiente</button></div></nav></>}
 <p className="muted">Historial de facturas de solo lectura. El detalle de costos y utilidades se consulta en el reporte por producto.</p></section><HistoricalProducts/></>;
}
