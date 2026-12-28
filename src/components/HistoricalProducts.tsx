import {ListPagination} from './ListPagination';
import {FarmiInput} from './FarmiFields';
import {FarmiButton} from './FarmiButton';
import {SummaryIndicatorIcon} from './SummaryIndicatorIcon';
import {useEffect,useRef,useState} from 'react';
import {Package,Search} from 'lucide-react';
import {requireSupabase} from '../services/supabaseClient';
type Row={source_code:string;product_name:string;unit:string;quantity:number;cost:number;subtotal:number;tax:number;total:number;profit:number;lines:number;zero_cost_lines:number;negative_profit_lines:number;match_status:string;inventory_product_id:string|null};
type Result={count:number;linked:number;lines:number;invoices:number;quantity:number;cost:number;subtotal:number;tax:number;total:number;profit:number;zero_cost_lines:number;negative_profit_lines:number;rows:Row[]};
const initial={from:'2024-08-24',to:'2026-12-07',search:''};
const money=(n:number)=>new Intl.NumberFormat('es-HN',{style:'currency',currency:'HNL'}).format(n);
const fmt=(n:number)=>n.toLocaleString('es-HN',{maximumFractionDigits:2});
export function HistoricalProducts(){
 const [filters,setFilters]=useState(initial),[applied,setApplied]=useState(initial),[page,setPage]=useState(0),[data,setData]=useState<Result|null>(null),[busy,setBusy]=useState(true),[error,setError]=useState('');
 const seq=useRef(0);
 useEffect(()=>{const n=++seq.current,c=new AbortController();setBusy(true);setError('');setData(null);void(async()=>{try{const {data:v,error:e}=await requireSupabase().rpc('farmi_historical_product_report',{p_from:applied.from,p_to:applied.to,p_search:applied.search.trim(),p_offset:page*25}).abortSignal(c.signal);if(e)throw e;if(!v||![v.count,v.linked,v.lines,v.invoices,v.quantity,v.cost,v.subtotal,v.tax,v.total,v.profit,v.zero_cost_lines,v.negative_profit_lines].every(Number.isFinite)||!Array.isArray(v.rows))throw Error('Respuesta histórica inválida');if(n===seq.current){
  // A record may have left the filtered result while this page was open.
  const lastIndex=Math.max(0,Math.ceil(v.count/25)-1);
  if(page>lastIndex){setPage(lastIndex);return;}
  setData(v);}}catch(e){if(n===seq.current)setError((e as Error).message||'No se pudo consultar el detalle histórico.');}finally{if(n===seq.current)setBusy(false);}})();return()=>{seq.current++;c.abort();};},[applied,page]);
 return <section className="card" ><div className="card-title"><div><h3>Rentabilidad histórica por producto · Pruebas</h3><p>Costos e impuestos del reporte original · Solo lectura.</p></div><Package size={20}/></div>
 {data&&<div className="grid metrics farmi-shared-metrics">{[['Productos',fmt(data.count)],['Vinculados',fmt(data.linked)],['Ventas sin ISV',money(data.subtotal)],['Costo histórico',money(data.cost)],['Utilidad bruta',money(data.profit)],['Margen bruto',data.subtotal>0?fmt(data.profit/data.subtotal*100)+' %':'—']].map(([label,value])=><article className="card metric" key={label}><SummaryIndicatorIcon label={label}/><span>{label}</span><strong>{value}</strong></article>)}</div>}
    <form className="farmi-filter-grid farmi-ordered-controls" onSubmit={e=>{e.preventDefault();setPage(0);setApplied({...filters});}}><label className="farmi-page-search-first">Producto o código<FarmiInput maxLength={100} value={filters.search} onChange={e=>setFilters(f=>({...f,search:e.target.value}))}/></label>
 <label>Desde<FarmiInput type="date" required value={filters.from} onChange={e=>setFilters(f=>({...f,from:e.target.value}))}/></label>
 <label>Hasta<FarmiInput type="date" required min={filters.from} value={filters.to} onChange={e=>setFilters(f=>({...f,to:e.target.value}))}/></label>

 <FarmiButton variant="primary" className="primary" type="submit" disabled={busy||!filters.from||!filters.to||filters.from>filters.to}><Search size={16}/> Consultar</FarmiButton><FarmiButton variant="secondary" className="secondary" type="button" disabled={busy} onClick={()=>{setFilters(initial);setApplied({...initial});setPage(0);}}>Limpiar</FarmiButton></form>
 {error&&<p role="alert" className="form-error">{error}</p>}{busy&&<p role="status">Consultando productos históricos…</p>}{data&&<>
 <p className="muted">{fmt(data.lines)} líneas · {fmt(data.invoices)} facturas · {fmt(data.zero_cost_lines)} líneas con costo cero · {fmt(data.negative_profit_lines)} con utilidad negativa. La utilidad reportada puede estar sobreestimada si faltan costos.</p>
 <div className="table-wrap"><table><thead><tr>{['Producto / código anterior','Presentación','Cantidad','Ventas sin ISV','Costo histórico','Utilidad','Margen','Vinculación'].map(h=><th key={h}>{h}</th>)}</tr></thead><tbody>{data.rows.map(r=><tr key={r.source_code}><td><strong>{r.product_name}</strong><small style={{display:'block'}}>{r.source_code}</small></td><td>{r.unit}</td><td>{fmt(r.quantity)}</td><td>{money(r.subtotal)}</td><td>{money(r.cost)}</td><td>{money(r.profit)}</td><td>{r.subtotal>0?fmt(r.profit/r.subtotal*100)+' %':'—'}</td><td>{r.match_status}</td></tr>)}{!data.rows.length&&<tr><td colSpan={8}>Sin productos para esta consulta.</td></tr>}</tbody></table></div>
 <ListPagination position="bottom" page={page+1} pages={Math.max(1,Math.ceil(data.count/25))} total={data.count} pageSize={25} setPage={n=>setPage(n-1)} showEmpty disabled={busy} label="Paginación por producto"/></>}
 <p className="muted">La vinculación exige nombre y presentación únicos. Los productos pendientes conservan sus datos históricos y no intervienen en ajustes de existencias ni recomendaciones operativas.</p></section>;
}
