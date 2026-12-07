import {useMemo,useState} from 'react';
import {AlertTriangle,BarChart3,Boxes,Target,TrendingUp,UsersRound} from 'lucide-react';
import type {Customer,InventoryLot,Product,SaleAdjustmentRecord,SaleRecord} from '../domain/types';
import {businessDateKey} from '../services/reportingService';
import {buildIntelligence360} from '../services/intelligence360';
import {ListPagination,useListPagination} from './ListPagination';
import {HistoricalDemandSimulation} from './HistoricalDemandSimulation';
import {SellerCommissions} from './SellerCommissions';
const money=(n:number)=>new Intl.NumberFormat('es-HN',{style:'currency',currency:'HNL',maximumFractionDigits:2}).format(n);
const pct=(n:number|null)=>n===null?'—':(n*100).toFixed(1)+'%';
type Tab='profit'|'rotation'|'expiry'|'margins'|'clients';
export function Intelligence360({historicalSimulation=false,products,sales,adjustments,customers,lots,fefoIds,monthlyGoal,remoteReady,onInventory,onCustomers}:{historicalSimulation?:boolean;products:Product[];sales:SaleRecord[];adjustments:SaleAdjustmentRecord[];customers:Customer[];lots:InventoryLot[];fefoIds:number[];monthlyGoal:number;remoteReady:boolean;onInventory:()=>void;onCustomers:()=>void}){
 const today=businessDateKey(new Date());
 const model=useMemo(()=>buildIntelligence360({products,sales,adjustments,customers,lots,fefoIds,today,monthlyGoal}),[products,sales,adjustments,customers,lots,fefoIds,today,monthlyGoal]);
 const [tab,setTab]=useState<Tab>('profit'),[search,setSearch]=useState('');
 const tables=useMemo<Record<Tab,{headers:string[];rows:{id:string;name:string;cells:string[]}[]}>>(()=>({
  profit:{headers:['Producto','Unidades netas','Ventas netas','Utilidad bruta'],rows:model.topProducts.map(r=>({id:String(r.id),name:r.name,cells:[String(r.units),money(r.revenue),money(r.profit)]}))},
  rotation:{headers:['Producto','Existencia','Valor al costo'],rows:model.slow.map(r=>({id:String(r.id),name:r.name,cells:[String(r.stock),r.value===null?'Sin conciliar':money(r.value)]}))},
  expiry:{headers:['Producto','Lote','Vencimiento','Existencia','Valor al costo'],rows:model.expiryRows.map(r=>({id:r.key,name:r.name,cells:[r.lot||'—',r.date,String(r.stock),money(r.value)]}))},
  margins:{headers:['Producto','Margen minorista','Margen mayorista'],rows:model.margins.map(r=>({id:String(r.id),name:r.name,cells:[pct(r.retail),pct(r.wholesale)]}))},
  clients:{headers:['Cliente','Última compra registrada'],rows:model.inactive.map(r=>({id:String(r.id),name:r.name,cells:[r.last]}))}
 }),[model]);
 const table=tables[tab],rows=table.rows.filter(r=>r.name.toLocaleLowerCase('es-HN').includes(search.trim().toLocaleLowerCase('es-HN')));
 const pagination=useListPagination(rows,JSON.stringify([tab,search]));
 const max=Math.max(1,...model.trend.map(r=>Math.abs(r.revenue)),monthlyGoal);
 const cards=[{title:'Margen bruto del mes',value:pct(model.monthTotals.margin),detail:'Ventas netas de ISV y devoluciones',Icon:TrendingUp},{title:'Inventario sin venta neta (90 días)',value:money(model.capital),detail:'Según el historial de esta cuenta',Icon:Boxes},{title:'Proyección de ventas del mes',value:model.projection===null?'—':money(model.projection),detail:'Ritmo diario observado; no es una garantía',Icon:Target},{title:'Riesgo por vencimiento',value:money(model.expiryValue),detail:'Vencidos y próximos 120 días',Icon:AlertTriangle}];
 const tabs:{id:Tab;name:string}[]=[{id:'profit',name:'Rentabilidad'},{id:'rotation',name:'Rotación'},{id:'expiry',name:'Vencimientos'},{id:'margins',name:'Márgenes de precios'},{id:'clients',name:'Clientes inactivos'}];
 return <div className="content intelligence360-page">
  <div className="card-title"><div><p>Ventas de esta cuenta · Inventario disponible en la sesión · {today}</p></div><BarChart3 size={20}/></div>
  {!remoteReady?<p className="muted" role="status">Cargando datos…</p>:<>
  <div className="grid metrics farmi-shared-metrics">{cards.map(({title,value,detail,Icon})=><article className="card metric" key={title}><span className="farmi-metric-label"><Icon size={16}/>{title}</span><strong>{value}</strong><small>{detail}</small></article>)}</div>
  <div className="intelligence360-panels"><section className="card"><div className="card-title"><h3>Ventas netas · últimos seis meses</h3></div><div className="intelligence360-chart">{model.trend.map(r=><div key={r.month} className="intelligence360-bar-row"><span>{r.month}</span><div className="intelligence360-track"><div style={{width:Math.max(0,Math.abs(r.revenue)/max*100)+'%',background:r.revenue<0?'#b45353':undefined}}/></div><strong>{money(r.revenue)}</strong></div>)}</div><p className="muted">Meta mensual: {money(monthlyGoal)} · Mes actual: {money(model.monthTotals.revenue)}</p></section>
  <section className="card"><div className="card-title"><h3>Recomendaciones comerciales</h3></div><div className="intelligence360-recs">
  <button type="button" className="secondary" onClick={()=>{setTab('rotation');setSearch('');}}><Boxes size={17}/><span>Revisar {model.slow.length} productos sin venta neta en 90 días</span></button>
  <button type="button" className="secondary" onClick={()=>{setTab('margins');setSearch('');}}><TrendingUp size={17}/><span>Revisar {model.margins.length} productos bajo margen objetivo (40% / 20%)</span></button>
  <button type="button" className="secondary" onClick={()=>{setTab('expiry');setSearch('');}}><AlertTriangle size={17}/><span>Revisar {model.expiryRows.length} registros de vencimiento</span></button>
  <button type="button" className="secondary" onClick={()=>{setTab('clients');setSearch('');}}><UsersRound size={17}/><span>Contactar {model.inactive.length} clientes sin compra registrada en 60 días</span></button></div></section></div>
  {(!model.hasRotationData||model.missingDetail>0||model.unreconciled>0)&&<p className="settings-hint"><AlertTriangle size={16}/> {!model.hasRotationData?'El historial no permite confirmar una cobertura completa de 90 días. ':''}{model.missingDetail?model.missingDetail+' ventas sin detalle de productos. ':''}{model.unreconciled?model.unreconciled+' productos sin conciliación de lotes; su valor no se incluye en el capital estimado.':''}</p>}
  <section className="card intelligence360-detail"><div className="settings-tabs" role="tablist">{tabs.map(t=><button type="button" key={t.id} className={tab===t.id?'active':''} onClick={()=>{setTab(t.id);setSearch('');}}>{t.name}</button>)}</div><div className="farmi-filter-toolbar"><input aria-label="Buscar registro" placeholder="Buscar por nombre" value={search} onChange={e=>setSearch(e.target.value)}/><span>{rows.length} registros</span><button type="button" className="secondary" onClick={tab==='clients'?onCustomers:onInventory}>{tab==='clients'?'Ver clientes':'Ver inventario'}</button></div>
  <div className="table-wrap"><table><thead><tr>{table.headers.map(h=><th key={h}>{h}</th>)}</tr></thead><tbody>{pagination.rows.map(r=><tr key={r.id}><td>{r.name}</td>{r.cells.map((c,i)=><td key={i}>{c}</td>)}</tr>)}{!rows.length&&<tr><td colSpan={table.headers.length}>Sin registros para mostrar.</td></tr>}</tbody></table></div><ListPagination {...pagination}/></section>
  {historicalSimulation&&<HistoricalDemandSimulation products={products} lots={lots} fefoIds={fefoIds} mode="rotation"/>}
  <SellerCommissions sales={sales} adjustments={adjustments} today={today}/>
  <p className="muted">Los márgenes de precios son teóricos (precio menos costo, dividido entre precio); no representan utilidad neta. Los indicadores no consolidan ventas de otras cuentas.</p></>}
 </div>;
}
