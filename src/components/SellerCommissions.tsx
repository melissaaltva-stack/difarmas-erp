import {FarmiInput} from './FarmiFields';
import {FarmiButton} from './FarmiButton';
import {SummaryIndicatorIcon} from './SummaryIndicatorIcon';
import {useMemo,useState} from 'react';
import {Award,Download} from 'lucide-react';
import type {SaleRecord,SaleAdjustmentRecord} from '../domain/types';
import {buildSellerCommissions} from '../services/sellerCommissions';
import {csvCell} from '../services/reportingService';
import {ListPagination,useListPagination} from './ListPagination';
const money=(n:number)=>new Intl.NumberFormat('es-HN',{style:'currency',currency:'HNL'}).format(n);
export function SellerCommissions({sales,adjustments,today}:{sales:SaleRecord[];adjustments:SaleAdjustmentRecord[];today:string}){
 const [month,setMonth]=useState(today.slice(0,7)),[rate,setRate]=useState(''),[goal,setGoal]=useState(''),[search,setSearch]=useState('');
 const pct=Number(rate),target=Number(goal);
 const valid=/^\d{4}-(0[1-9]|1[0-2])$/.test(month)&&Number.isFinite(pct)&&pct>=0&&pct<=100&&Number.isFinite(target)&&target>=0;
 const model=useMemo(()=>valid?buildSellerCommissions(sales,adjustments,month,pct,target):null,[sales,adjustments,month,pct,target,valid]);
 const rows=useMemo(()=>model?.rows.filter(r=>r.seller.toLocaleLowerCase('es-HN').includes(search.trim().toLocaleLowerCase('es-HN')))??[],[model,search]);
 const pagination=useListPagination(rows,JSON.stringify([month,search]));
 function download(){
  const data=[['Vendedor','Facturas','Ventas sin ISV','Devoluciones y anulaciones','Base neta','Tasa %','Comisión estimada','Meta individual','Avance %'],...rows.map(r=>[r.seller,r.invoices,r.netSales,r.adjustments,r.base,pct,r.commission,target,r.goalProgress===null?'':(r.goalProgress*100).toFixed(2)])];
  const blob=new Blob(['\ufeff'+data.map(row=>row.map(csvCell).join(',')).join('\r\n')],{type:'text/csv;charset=utf-8'});
  const url=URL.createObjectURL(blob),link=document.createElement('a');link.href=url;link.download='farmi-comisiones-'+month+'.csv';document.body.appendChild(link);link.click();link.remove();setTimeout(()=>URL.revokeObjectURL(url),1000);
 }
 return <section className="card intelligence360-detail">
  <div className="card-title"><div><h3>Comisiones y metas por vendedor</h3><p>Simulación de comisiones sobre ventas netas facturadas de esta cuenta, sin ISV.</p></div><Award size={20}/></div>
  {model&&<>
  <div className="grid metrics farmi-shared-metrics"><div className="card metric"><SummaryIndicatorIcon label="Vendedores con movimientos"/><span>Vendedores con movimientos</span><strong>{model.rows.length}</strong></div><div className="card metric"><SummaryIndicatorIcon label="Comisión estimada total"/><span>Comisión estimada total</span><strong>{rate.trim()?money(model.total):'—'}</strong></div><div className="card metric"><SummaryIndicatorIcon label="Ventas netas sin vendedor"/><span>Ventas netas sin vendedor</span><strong>{money(model.unassigned)}</strong></div></div>
  <div className="farmi-filter-toolbar"><FarmiInput aria-label="Buscar vendedor" placeholder="Buscar vendedor" value={search} onChange={e=>setSearch(e.target.value)}/><FarmiButton variant="secondary" type="button" className="secondary" disabled={!rate.trim()||!rows.length} onClick={download}><Download size={15}/>Exportar CSV</FarmiButton></div>
  </>}
  <div className="farmi-filter-grid">
   <label>Mes<FarmiInput type="month" value={month} onChange={e=>setMonth(e.target.value)}/></label>
   <label>Comisión (%)<FarmiInput type="number" min="0" max="100" step="0.01" value={rate} placeholder="Ingresa la tasa" onChange={e=>setRate(e.target.value)}/></label>
   <label>Meta individual (L)<FarmiInput type="number" min="0" step="0.01" value={goal} placeholder="Sin meta" onChange={e=>setGoal(e.target.value)}/></label>
  </div>
  {!valid&&<p role="alert">Selecciona un mes válido, una tasa de 0 a 100 y una meta no negativa.</p>}
  {model&&<>
  {model.unmatched>0&&<p role="status">{model.unmatched} ajustes sin factura de origen; no se atribuyen a vendedores.</p>}

  <div className="table-wrap"><table><thead><tr>{['Vendedor','Facturas','Ventas sin ISV','Ajustes','Base neta','Comisión estimada','Avance de meta'].map(h=><th key={h}>{h}</th>)}</tr></thead><tbody>{pagination.rows.map(r=><tr key={r.seller}><td>{r.seller}</td><td>{r.invoices}</td><td>{money(r.netSales)}</td><td>{money(r.adjustments)}</td><td>{money(r.base)}</td><td>{rate.trim()?money(r.commission):'—'}</td><td>{r.goalProgress===null?'—':(r.goalProgress*100).toFixed(1)+'%'}</td></tr>)}{!rows.length&&<tr><td colSpan={7}>Sin movimientos atribuidos a vendedores.</td></tr>}</tbody></table></div><ListPagination {...pagination}/></>}
  <p className="muted">Las devoluciones y anulaciones descuentan la base en el mes del ajuste y pueden producir un saldo negativo. No incluye cobros ni genera pagos de nómina. La tasa y la meta son parámetros de consulta, no una política guardada.</p>
 </section>;
}
