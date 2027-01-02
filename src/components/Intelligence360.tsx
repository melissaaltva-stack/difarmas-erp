import {useNotificationNavigation,type NotificationNavigation} from '../hooks/useNotificationNavigation';
import {FarmiInput,FarmiSelect} from './FarmiFields';
import {FarmiButton} from './FarmiButton';
import {FarmiTable} from './FarmiTable';
import {useMemo,useState,type ReactNode} from 'react';
import {AlertTriangle,Award,BarChart3,Boxes,CalendarClock,ChartPie,BriefcaseBusiness,History,Search,Target,TrendingUp,UsersRound} from 'lucide-react';
import type {Customer,InventoryLot,Product,SaleAdjustmentRecord,SaleRecord} from '../domain/types';
import {businessDateKey} from '../services/reportingService';
import {buildIntelligence360} from '../services/intelligence360';
import {buildComparableProfitability,type ProfitabilitySpan} from '../services/comparableProfitability';
import {ListPagination,useListPagination} from './ListPagination';
import {HistoricalDemandSimulation} from './HistoricalDemandSimulation';
import {SellerCommissions} from './SellerCommissions';
const money=(n:number)=>new Intl.NumberFormat('es-HN',{style:'currency',currency:'HNL',maximumFractionDigits:2}).format(n);
const pct=(n:number|null)=>n===null?'—':(n*100).toFixed(1)+'%';
type DetailTab='profit'|'rotation'|'expiry'|'margins'|'clients';
type Tab='overview'|DetailTab|'commissions'|'historical'|'company';
export function Intelligence360({notificationNavigation,companyManagement,historicalSimulation=false,products,sales,adjustments,customers,lots,fefoIds,monthlyGoal,remoteReady,onInventory,onCustomers}:{notificationNavigation?:NotificationNavigation;companyManagement?:ReactNode;historicalSimulation?:boolean;products:Product[];sales:SaleRecord[];adjustments:SaleAdjustmentRecord[];customers:Customer[];lots:InventoryLot[];fefoIds:number[];monthlyGoal:number;remoteReady:boolean;onInventory:()=>void;onCustomers:()=>void}){
 const today=businessDateKey(new Date());
 const model=useMemo(()=>buildIntelligence360({products,sales,adjustments,customers,lots,fefoIds,today,monthlyGoal}),[products,sales,adjustments,customers,lots,fefoIds,today,monthlyGoal]);
 const [tab,setTab]=useState<Tab>('overview'),[search,setSearch]=useState('');
 const [profitMonth,setProfitMonth]=useState(today.slice(0,7)),[profitSpan,setProfitSpan]=useState<ProfitabilitySpan>(6);
 const [visited,setVisited]=useState({commissions:false,historical:false,company:false});
 const selectedTab=(tab==='historical'&&!historicalSimulation)||(tab==='company'&&!companyManagement)?'overview':tab;
 const comparison=useMemo(()=>selectedTab==='profit'?buildComparableProfitability({sales,adjustments,products,today,month:profitMonth,span:profitSpan}):null,[selectedTab,sales,adjustments,products,today,profitMonth,profitSpan]);
 const open=(next:Tab)=>{setTab(next);setSearch('');if(next==='commissions'||next==='historical'||next==='company')setVisited(v=>({...v,[next]:true}));};
 useNotificationNavigation(notificationNavigation,route=>{
  if(route.section!=='margins')return;
  open('margins');setSearch(products.find(p=>p.id===route.recordId)?.name??'');
 });

 const tables=useMemo<Record<DetailTab,{headers:string[];rows:{id:string;name:string;cells:string[]}[]}>>(()=>({
  profit:{headers:['Producto','Unidades netas','Ventas netas','Costo de ventas','Utilidad bruta','Margen bruto'],rows:(comparison?.products??[]).map(r=>({id:String(r.id),name:r.name,cells:[String(r.units),money(r.revenue),money(r.cost),money(r.profit),pct(r.margin)]}))},
  rotation:{headers:['Producto','Existencia','Valor al costo'],rows:model.slow.map(r=>({id:String(r.id),name:r.name,cells:[String(r.stock),r.value===null?'Sin conciliar':money(r.value)]}))},
  expiry:{headers:['Producto','Lote','Vencimiento','Existencia','Valor al costo'],rows:model.expiryRows.map(r=>({id:r.key,name:r.name,cells:[r.lot||'—',r.date,String(r.stock),money(r.value)]}))},
  margins:{headers:['Producto','Margen minorista','Margen mayorista'],rows:model.margins.map(r=>({id:String(r.id),name:r.name,cells:[pct(r.retail),pct(r.wholesale)]}))},
  clients:{headers:['Cliente','Última compra registrada'],rows:model.inactive.map(r=>({id:String(r.id),name:r.name,cells:[r.last]}))}
 }),[model,comparison]);
 const table=selectedTab in tables?tables[selectedTab as DetailTab]:null;
 const rows=useMemo(()=>table?.rows.filter(r=>(r.name??'').toLocaleLowerCase('es-HN').includes(search.trim().toLocaleLowerCase('es-HN')))??[],[table,search]);
 const pagination=useListPagination(rows,JSON.stringify([selectedTab,search,comparison?.current.month]));
 const max=Math.max(1,...model.trend.map(r=>Math.abs(r.revenue)),monthlyGoal);
 const cards=[{title:'Margen bruto del mes',value:pct(model.monthTotals.margin),detail:'Ventas netas de ISV y devoluciones',Icon:TrendingUp},{title:'Inventario sin venta neta (90 días)',value:money(model.capital),detail:'Según el historial de esta cuenta',Icon:Boxes},{title:'Proyección de ventas del mes',value:model.projection===null?'—':money(model.projection),detail:'Ritmo diario observado; no es una garantía',Icon:Target},{title:'Riesgo por vencimiento',value:money(model.expiryValue),detail:'Vencidos y próximos 120 días',Icon:AlertTriangle}];
 const tabs=[{id:'overview',name:'Resumen',detail:'Indicadores y proyecciones',Icon:BarChart3},{id:'profit',name:'Rentabilidad',detail:'Ventas y utilidad por producto',Icon:TrendingUp},{id:'rotation',name:'Rotación',detail:'Existencias y capital inmovilizado',Icon:Boxes},{id:'expiry',name:'Vencimientos',detail:'Riesgos por fecha de vencimiento',Icon:CalendarClock},{id:'margins',name:'Márgenes',detail:'Margen minorista y mayorista',Icon:ChartPie},{id:'clients',name:'Clientes inactivos',detail:'Clientes sin compra reciente',Icon:UsersRound},{id:'commissions',name:'Comisiones',detail:'Resultados por vendedor',Icon:Award},...(companyManagement?[{id:'company',name:'Gestión empresarial',detail:'Gestión y análisis del negocio',Icon:BriefcaseBusiness}]:[]),...(historicalSimulation?[{id:'historical',name:'Rotación histórica',detail:'Demanda y rotación histórica',Icon:History}]:[])] as {id:Tab;name:string;detail:string;Icon:typeof BarChart3}[];
 return <div className="content intelligence360-page">
  <nav className="inventory-tabs-bar standard-invoice-shortcuts intelligence360-nav" aria-label="Secciones de Inteligencia 360">{tabs.map(({id,name,detail,Icon})=><button type="button" title={detail} className={'orders-pending-shortcut inventory-tab'+(selectedTab===id?' active':'')} aria-label={name} aria-pressed={selectedTab===id} key={id} onClick={()=>open(id)}><span className="orders-pending-shortcut-icon"><Icon size={18} aria-hidden="true"/></span><span className="orders-pending-shortcut-copy"><strong>{name}</strong><small>{detail}</small></span></button>)}</nav>
  {!remoteReady?<p className="muted" role="status">Cargando datos…</p>:<>
  {selectedTab==='overview'&&<section aria-label="Resumen de Inteligencia 360" className="intelligence360-overview">
  <div className="grid metrics farmi-shared-metrics intelligence360-summary-metrics">{cards.map(({title,value,detail,Icon})=><article className="card metric" key={title}><span className="farmi-metric-label"><Icon size={16}/>{title}</span><strong>{value}</strong><small>{detail}</small></article>)}</div>
  <div className="intelligence360-panels"><section className="card"><div className="card-title"><h3>Ventas netas · últimos seis meses</h3></div><div className="intelligence360-chart">{model.trend.map(r=><div key={r.month} className="intelligence360-bar-row"><span>{r.month}</span><div className="intelligence360-track"><div style={{width:Math.max(0,Math.abs(r.revenue)/max*100)+'%',background:r.revenue<0?'#b45353':undefined}}/></div><strong>{money(r.revenue)}</strong></div>)}</div><p className="muted">Meta mensual: {money(monthlyGoal)} · Mes actual: {money(model.monthTotals.revenue)}</p></section>
  <section className="card"><div className="card-title"><h3>Recomendaciones comerciales</h3></div><div className="intelligence360-recs">
  <FarmiButton variant="secondary" type="button" className="secondary" onClick={()=>open('rotation')}><Boxes size={17}/><span>Revisar {model.slow.length} productos sin venta neta en 90 días</span></FarmiButton>
  <FarmiButton variant="secondary" type="button" className="secondary" onClick={()=>open('margins')}><TrendingUp size={17}/><span>Revisar {model.margins.length} productos bajo margen objetivo (40% / 20%)</span></FarmiButton>
  <FarmiButton variant="secondary" type="button" className="secondary" onClick={()=>open('expiry')}><AlertTriangle size={17}/><span>Revisar {model.expiryRows.length} registros de vencimiento</span></FarmiButton>
  <FarmiButton variant="secondary" type="button" className="secondary" onClick={()=>open('clients')}><UsersRound size={17}/><span>Contactar {model.inactive.length} clientes sin compra registrada en 60 días</span></FarmiButton></div></section></div>
  {(!model.hasRotationData||model.missingDetail>0||model.unreconciled>0)&&<p className="settings-hint"><AlertTriangle size={16}/> {!model.hasRotationData?'El historial no permite confirmar una cobertura completa de 90 días. ':''}{model.missingDetail?model.missingDetail+' ventas sin detalle de productos. ':''}{model.unreconciled?model.unreconciled+' productos sin conciliación de lotes; su valor no se incluye en el capital estimado.':''}</p>}
  <p className="muted intelligence360-scope">Ventas de esta cuenta · Inventario disponible en la sesión · {today}</p></section>}
  {table&&<section role="region" className="card intelligence360-detail" aria-labelledby="intelligence360-detail-title"><div className="card-title"><h3 id="intelligence360-detail-title">{selectedTab==='margins'?'Márgenes de precios':tabs.find(t=>t.id===selectedTab)?.name}</h3></div>{comparison&&<ProfitabilityComparison comparison={comparison} today={today} span={profitSpan} onMonth={setProfitMonth} onSpan={setProfitSpan}/>}<div className="farmi-filter-toolbar intelligence360-toolbar"><div className="search"><Search size={16}/><FarmiInput aria-label="Buscar registro" placeholder="Buscar por nombre" value={search} onChange={e=>setSearch(e.target.value)}/></div><span className="count">{rows.length} registros</span><FarmiButton variant="secondary" type="button" className="secondary" onClick={selectedTab==='clients'?onCustomers:onInventory}>{selectedTab==='clients'?'Ver clientes':'Ver inventario'}</FarmiButton></div>
  <ListPagination {...pagination} position="top"/><div className="table-wrap"><FarmiTable><thead><tr>{table.headers.map(h=><th key={h}>{h}</th>)}</tr></thead><tbody>{pagination.rows.map(r=><tr key={r.id}><td>{r.name}</td>{r.cells.map((c,i)=><td key={i}>{c}</td>)}</tr>)}{!rows.length&&<tr><td colSpan={table.headers.length}>Sin registros para mostrar.</td></tr>}</tbody></FarmiTable></div><ListPagination {...pagination} position="bottom"/>{selectedTab==='margins'&&<p className="muted">Los márgenes de precios son teóricos (precio menos costo, dividido entre precio); no representan utilidad neta.</p>}{selectedTab==='rotation'&&(!model.hasRotationData||model.missingDetail>0||model.unreconciled>0)&&<p className="settings-hint"><AlertTriangle size={16}/> {!model.hasRotationData?'El historial no permite confirmar una cobertura completa de 90 días. ':''}{model.missingDetail?model.missingDetail+' ventas sin detalle de productos. ':''}{model.unreconciled?model.unreconciled+' productos sin conciliación de lotes; su valor no se incluye en el capital estimado.':''}</p>}</section>}
  {historicalSimulation&&visited.historical&&<div className="intelligence360-section" hidden={selectedTab!=='historical'}><HistoricalDemandSimulation products={products} lots={lots} fefoIds={fefoIds} mode="rotation"/></div>}
  {companyManagement&&visited.company&&<div className="intelligence360-section" hidden={selectedTab!=='company'}>{companyManagement}</div>}
  {visited.commissions&&<div className="intelligence360-section" hidden={selectedTab!=='commissions'}><SellerCommissions sales={sales} adjustments={adjustments} today={today}/></div>}
  </>}
 </div>;
}

function ProfitabilityComparison({comparison,today,span,onMonth,onSpan}:{comparison:ReturnType<typeof buildComparableProfitability>;today:string;span:ProfitabilitySpan;onMonth:(month:string)=>void;onSpan:(span:ProfitabilitySpan)=>void}){
 const {current,previous,timeline,revenueChange,profitChange,detailDifference,missingAdjustmentDetail}=comparison;
 const label=(period:typeof current)=>period.from+' al '+period.to;
 const change=(value:number|null)=>value===null?'':` · ${value>0?'+':''}${value.toFixed(1)}%`;
 const fmt=(value:number|undefined)=>value===undefined?'Sin registros':money(value);
 const cards=[
  {title:'Ventas netas',value:fmt(current.summary?.revenue),prior:fmt(previous.summary?.revenue),delta:revenueChange},
  {title:'Costo de ventas',value:fmt(current.summary?.cost),prior:fmt(previous.summary?.cost),delta:null},
  {title:'Utilidad bruta',value:fmt(current.summary?.profit),prior:fmt(previous.summary?.profit),delta:profitChange},
  {title:'Margen bruto',value:current.summary?pct(current.summary.margin):'Sin registros',prior:previous.summary?pct(previous.summary.margin):'Sin registros',delta:null}
 ];
 const warningCount=(period:typeof current)=>period.missingDetail+period.orphanAdjustments+period.taxWarnings;
 return <>
  <div className="grid metrics farmi-shared-metrics intelligence360-summary-metrics">{cards.map(card=><article className="card metric" key={card.title}><span className="farmi-metric-label">{card.title}</span><strong>{card.value}</strong><small>Anterior: {card.prior}{change(card.delta)}</small></article>)}</div>
    <div className="farmi-filter-toolbar intelligence360-toolbar">
   <label>Mes de análisis <FarmiInput type="month" aria-label="Mes de análisis" value={current.month} min="1900-01" max={today.slice(0,7)} onChange={e=>{if(e.target.value)onMonth(e.target.value)}}/></label>
   <label>Horizonte de meses <FarmiSelect aria-label="Horizonte de meses" value={span} onChange={e=>onSpan(Number(e.target.value) as ProfitabilitySpan)}>{[3,6,12].map(n=><option key={n} value={n}>{n} meses</option>)}</FarmiSelect></label>
  </div>
  <p className="muted">Período: {label(current)} · Comparación anterior: {label(previous)}. Si el mes está en curso, se compara con el mismo día del mes anterior (o su último día cuando es más corto).</p>

  <div className="card-title"><h4>Evolución mensual ({span} meses)</h4></div>
  <div className="table-wrap"><FarmiTable><thead><tr>{['Mes','Ventas netas','Costo de ventas','Utilidad bruta','Margen bruto'].map(h=><th key={h}>{h}</th>)}</tr></thead><tbody>{timeline.map(period=><tr key={period.month}><td>{period.month}{period.month===today.slice(0,7)&&period.to.slice(8,10)!==String(new Date(Date.UTC(Number(period.month.slice(0,4)),Number(period.month.slice(5,7)),0)).getUTCDate()).padStart(2,'0')?' (parcial)':''}</td><td>{fmt(period.summary?.revenue)}</td><td>{period.summary?money(period.summary.cost):'—'}</td><td>{period.summary?money(period.summary.profit):'—'}</td><td>{pct(period.summary?.margin??null)}</td></tr>)}</tbody></FarmiTable></div>
  <p className="muted">Ventas disponibles de esta cuenta; no consolidado. Los meses sin registros no confirman que no hubo actividad. La evolución muestra meses completos salvo el mes en curso. Utilidad bruta antes de gastos operativos.</p>
  {timeline.some(period=>warningCount(period)>0)||warningCount(previous)>0?<p className="settings-hint"><AlertTriangle size={16}/> Los períodos con ventas sin detalle, ajustes sin factura vinculada o advertencias fiscales requieren conciliación. Actual: {warningCount(current)} · Anterior: {warningCount(previous)}.</p>:null}
  <div className="card-title"><h4>Rentabilidad por producto · {current.month}</h4></div>
  {(missingAdjustmentDetail>0||detailDifference&&(detailDifference.revenue!==0||detailDifference.profit!==0))&&<p className="settings-hint"><AlertTriangle size={16}/> El detalle disponible no permite atribuir todos los importes a productos. {missingAdjustmentDetail} ajustes sin detalle completo. Diferencia neta de ventas: {money(detailDifference?.revenue??0)} · Utilidad: {money(detailDifference?.profit??0)}.</p>}
 </>;
}
