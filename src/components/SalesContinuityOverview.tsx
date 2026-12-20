import {FarmiButton} from './FarmiButton';
import {useEffect,useMemo,useState} from 'react';
import {CalendarDays,RefreshCw} from 'lucide-react';
import type {SaleRecord,SaleAdjustmentRecord} from '../domain/types';
import type {HistoricalFinancialData} from '../services/historicalFinancialReport';
import {businessDateKey,salesEvents} from '../services/reportingService';
import {continuityMonths,validContinuityData} from '../services/salesContinuity';
import {requireSupabase} from '../services/supabaseClient';
import {FarmiTable} from './FarmiTable';
import {ListPagination,useListPagination} from './ListPagination';
const money=(n:number)=>new Intl.NumberFormat('es-HN',{style:'currency',currency:'HNL'}).format(n);
export function SalesContinuityOverview({sales,adjustments}:{sales:SaleRecord[];adjustments:SaleAdjustmentRecord[]}){
 const today=businessDateKey(new Date());
 const [data,setData]=useState<HistoricalFinancialData|null>(null),[error,setError]=useState(''),[busy,setBusy]=useState(true),[retry,setRetry]=useState(0);
 useEffect(()=>{const abort=new AbortController();let alive=true;setBusy(true);setData(null);setError('');void(async()=>{try{const {data:v,error:e}=await requireSupabase().rpc('farmi_historical_financial_report',{p_from:'2024-08-24',p_to:today}).abortSignal(abort.signal);if(e)throw e;if(!validContinuityData(v))throw Error('Respuesta histórica inválida');if(alive)setData(v);}catch(e){if(alive)setError(e instanceof Error?e.message:'No se pudo consultar la evolución mensual.');}finally{if(alive)setBusy(false);}})();return()=>{alive=false;abort.abort();};},[today,retry]);
 const rows=useMemo(()=>data?continuityMonths(data,salesEvents(sales,adjustments)):[],[data,sales,adjustments]);
 const page=useListPagination(rows,String(retry),12);
 return <section className="card" aria-label="Evolución mensual de ventas"><div className="card-title"><div><h3><CalendarDays size={17}/> Evolución mensual de ventas</h3></div><FarmiButton variant="secondary" type="button" className="secondary" disabled={busy} onClick={()=>setRetry(n=>n+1)}><RefreshCw size={15}/> Actualizar</FarmiButton></div>
 {busy&&<p role="status">Consultando ventas anteriores…</p>}{error&&<p role="alert" className="form-error">{error}</p>}
 {data&&<><p className="muted">Ventas sin ISV y utilidad bruta. Se distinguen las operaciones anteriores de toda la empresa y las de esta cuenta en Farmi; no se suman mientras existan correlativos en conflicto. No modifica caja, inventario ni contabilidad. {data.totals.zero_cost} líneas anteriores tienen costo cero.</p>
 <ListPagination {...page} pageSize={12} position="top"/><div className="table-wrap"><FarmiTable><thead><tr>{['Mes','Ventas anteriores','Utilidad anterior','Ventas Farmi (cuenta)','Utilidad Farmi (cuenta)'].map(h=><th key={h}>{h}</th>)}</tr></thead><tbody>{page.rows.map(r=><tr key={r.period}><td>{r.period}</td><td>{r.historical?money(r.historical.revenue):'—'}</td><td>{r.historical?money(r.historical.profit):'—'}</td><td>{money(r.currentRevenue)}</td><td>{money(r.currentProfit)}</td></tr>)}{!rows.length&&<tr><td colSpan={5}>Sin ventas en el período.</td></tr>}</tbody></FarmiTable></div><ListPagination {...page} pageSize={12} position="bottom"/></>}
 </section>;
}
