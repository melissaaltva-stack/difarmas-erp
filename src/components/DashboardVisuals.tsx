import {useId,useState} from 'react';
import {FarmiSelect} from './FarmiFields';
import {ArrowDownRight,ArrowUpRight,ChartNoAxesCombined,Info,type LucideIcon} from 'lucide-react';
import {compareDashboardValue,documentPaymentDistribution,type DashboardPoint} from '../services/dashboardPeriod';
import type {SaleRecord} from '../domain/types';
const money=(value:number)=>new Intl.NumberFormat('es-HN',{style:'currency',currency:'HNL',maximumFractionDigits:2}).format(value);
const short=(key:string)=>new Date(key+'T12:00:00Z').toLocaleDateString('es-HN',{day:'2-digit',month:'short',timeZone:'UTC'});
function smooth(points:[number,number][]):string{
 return points.map(([x,y],i)=>{if(!i)return `M${x} ${y}`;const [a,b]=points[i-1],d=(x-a)*.42;return `C${a+d} ${b} ${x-d} ${y} ${x} ${y}`;}).join(' ');
}
function Sparkline({values}:{values:number[]}){
 const id=useId(),min=Math.min(...values),max=Math.max(...values),range=max-min||1;
 const points=values.length===1?[[0,18],[100,18]] as [number,number][]:values.map((v,i)=>[100*i/(values.length-1),29-(v-min)/range*23] as [number,number]);
 const path=smooth(points);
 return <svg className="dashboard-spark" viewBox="0 0 100 36" aria-hidden="true"><defs><linearGradient id={id} x1="0" y1="0" x2="0" y2="1"><stop stopColor="currentColor" stopOpacity=".22"/><stop offset="1" stopColor="currentColor" stopOpacity=".02"/></linearGradient></defs><path d={`${path} L100 36 H0 Z`} fill={`url(#${id})`}/><path d={path} fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"/></svg>;
}
export function DashboardMetric({title,icon:Icon,value,previous,series,note,tone}:{title:string;icon:LucideIcon;value:number;previous:number;series:number[];note:string;tone:string}){
 const change=compareDashboardValue(value,previous),TrendIcon=change!==null&&change<0?ArrowDownRight:ArrowUpRight;
 return <article className="card metric modular-dashboard-metric" data-tone={tone}><div className="metric-top"><Icon size={19} aria-hidden="true"/><span>{title}</span></div><strong className={value<0?'loss':undefined}>{money(value)}</strong>
  <div className="dashboard-metric-bottom"><span className="dashboard-comparison" data-change={change===null||change===0?'neutral':change<0?'down':'up'} title="Respecto al periodo anterior de igual duración">{change!==null&&change!==0&&<TrendIcon size={14} aria-hidden="true"/>}{change===null?'Sin base':`${change>0?'+':''}${change.toLocaleString('es-HN',{maximumFractionDigits:1})}%`}</span><Sparkline values={series}/></div><small>{note}</small>
 </article>;
}
export function DashboardTrend({points,showPurchases,mode,onMode,grouping,onGrouping}:{points:DashboardPoint[];showPurchases:boolean;mode:'line'|'bars';onMode:(m:'line'|'bars')=>void;grouping:'day'|'week';onGrouping:(m:'day'|'week')=>void}){
 const [selectedDay,setSelectedDay]=useState<string|null>(null),index=points.findIndex(p=>p.day===selectedDay),selected=index<0?points.length-1:index,point=points[selected];
 const gradient=useId(),buyGradient=useId();
 const values=points.flatMap(p=>showPurchases&&mode==='line'?[p.revenue,p.purchases]:[p.revenue]),peak=Math.max(0,...values),floor=Math.min(0,...values),range=peak-floor||1;
 const y=(v:number)=>100*(peak-v)/range,zero=y(0),x=(i:number)=>(i+.5)*600/points.length;
 const series=(key:'revenue'|'purchases')=>smooth(points.map((p,i)=>[x(i),y(p[key])*1.8]));
 const label=(p:DashboardPoint)=>short(p.day)+(p.end!==p.day?' – '+short(p.end):'');
 return <article className="card weekly-sales modular-dashboard-trend"><div className="weekly-heading"><div><h3>{showPurchases?'Ventas y compras':'Evolución de ventas'}</h3><span>Ventas netas {showPurchases?'y compras recibidas':''}</span></div><div className="dashboard-chart-controls"><label className="dashboard-chart-picker"><ChartNoAxesCombined size={15} aria-hidden="true"/><FarmiSelect aria-label="Agrupar gráfico" value={grouping} onChange={e=>onGrouping(e.target.value as 'day'|'week')}><option value="day">Diario</option><option value="week">Semanal</option></FarmiSelect></label><FarmiSelect aria-label="Tipo de gráfico" value={mode} onChange={e=>onMode(e.target.value as 'line'|'bars')}><option value="line">Líneas</option><option value="bars">Barras</option></FarmiSelect></div></div>
  <div className="dashboard-chart-meta"><div className="dashboard-chart-legend"><span><i className="sale-dot"/>Ventas</span>{showPurchases&&mode==='line'&&<span><i className="buy-dot"/>Compras</span>}</div><div className="weekly-amount" aria-live="polite"><span>{label(point)}</span><strong className={point.revenue<0?'loss':undefined}>{money(point.revenue)}</strong>{showPurchases&&mode==='line'&&<small>{money(point.purchases)} compras</small>}</div></div>
  <div className="dashboard-chart-body"><div className="dashboard-y-axis" aria-hidden="true">{(peak===floor?[0,0,0,0,0]:[peak,peak-range/4,peak-range/2,peak-range*3/4,floor]).map((v,i)=><span key={i}>{v>=1000||v<=-1000?`${(v/1000).toLocaleString('es-HN',{maximumFractionDigits:1})}k`:v.toLocaleString('es-HN',{maximumFractionDigits:1})}</span>)}</div>
  <div className={'weekly-plot modular-weekly-plot'+(points.length>14?' dense':'')} style={{gridTemplateColumns:`repeat(${points.length},minmax(0,1fr))`}} role="group" aria-label="Consultar ventas por día">
   <div className="weekly-baseline" style={{bottom:Math.abs(floor)/range*100+'%'}}/>
   {mode==='line'&&peak!==floor&&<svg className="dashboard-line-svg" viewBox="0 0 600 180" preserveAspectRatio="none" aria-hidden="true"><defs><linearGradient id={gradient} x1="0" x2="0" y1="0" y2="1"><stop stopColor="var(--dashboard-sale)" stopOpacity=".19"/><stop offset="1" stopColor="var(--dashboard-sale)" stopOpacity=".02"/></linearGradient><linearGradient id={buyGradient} x1="0" x2="0" y1="0" y2="1"><stop stopColor="var(--dashboard-buy)" stopOpacity=".15"/><stop offset="1" stopColor="var(--dashboard-buy)" stopOpacity=".02"/></linearGradient></defs>{(showPurchases?['revenue','purchases'] as const:['revenue'] as const).map(key=>{const d=series(key),color=key==='revenue'?'var(--dashboard-sale)':'var(--dashboard-buy)';return <g key={key}><path d={`${d} V${zero*1.8} H${x(0)} Z`} fill={`url(#${key==='revenue'?gradient:buyGradient})`}/><path d={d} fill="none" stroke={color} strokeWidth="2.6" vectorEffect="non-scaling-stroke" strokeLinejoin="round" strokeLinecap="round"/><circle cx={x(selected)} cy={y(point[key])*1.8} r="4" fill={color} stroke="var(--farmi-ui-paper)" strokeWidth="1.5"/></g>})}<path d={`M${x(selected)} 0 V180`} stroke="var(--farmi-ui-caption)" strokeDasharray="4 4" opacity=".6" vectorEffect="non-scaling-stroke"/></svg>}
   {points.map((p,i)=><button type="button" key={p.day} aria-pressed={i===selected} title={`${label(p)}: ${money(p.revenue)}${showPurchases?' · Compras '+money(p.purchases):''}`} aria-label={label(p)+': '+money(p.revenue)} onClick={()=>setSelectedDay(p.day)} onPointerEnter={e=>{if(e.pointerType==='mouse')setSelectedDay(p.day);}}>
    {mode==='bars'&&<span className={p.revenue>=0?'weekly-bar':'weekly-bar negative'} style={{bottom:(Math.min(p.revenue,0)-floor)/range*100+'%',height:Math.abs(p.revenue)/range*100+'%'}}/>}<span className="weekly-day" data-tick={i===0||i===points.length-1||i%Math.max(1,Math.ceil(points.length/6))===0?'true':'false'}>{i===points.length-1&&p.day===p.end?'Hoy':p.day.slice(8)}</span>
   </button>)}{peak===floor&&<span className="weekly-empty">Sin movimientos en el periodo</span>}
  </div></div>
 </article>;
}
export function DashboardPayments({sales}:{sales:SaleRecord[]}){
 const {total,count,methods}=documentPaymentDistribution(sales),[selected,setSelected]=useState<string|null>(null);
 const active=methods.find(m=>m.method===selected),colors=['var(--dashboard-sale)','var(--dashboard-buy)','var(--dashboard-orange)','var(--dashboard-blue)','var(--dashboard-purple)'];let offset=0;
 return <article className="card modular-dashboard-payments" role="region" aria-label="Métodos de pago"><div className="card-title"><h3>Métodos de pago</h3><Info size={18} aria-hidden="true"/></div><p className="payment-subtitle">Importe de facturas emitidas, incluido crédito</p><div className="dashboard-ring"><svg viewBox="0 0 180 180" aria-hidden="true"><circle cx="90" cy="90" r="74" stroke="var(--farmi-ui-line)" fill="none" strokeWidth="23"/>{methods.map((m,i)=>{const start=offset;offset+=m.percent;return <circle key={m.method} cx="90" cy="90" r="74" pathLength="100" transform="rotate(-90 90 90)" stroke={colors[i%colors.length]} strokeWidth="23" fill="none" strokeDasharray={`${Math.max(0,m.percent-(m.percent===100?0:.45))} 100`} strokeDashoffset={-start} opacity={active&&active.method!==m.method?0.55:1}/>})}</svg><div className="dashboard-ring-label" aria-live="polite"><strong>{active?money(active.amount):count}</strong><span>{active?active.method:count===1?'venta':'ventas'}</span></div></div>
  {methods.length?<div className="dashboard-payment-grid">{methods.map((m,i)=><button type="button" key={m.method} aria-pressed={selected===m.method} aria-label={`${m.method}: ${money(m.amount)}`} onClick={()=>setSelected(selected===m.method?null:m.method)}><span><i style={{background:colors[i%colors.length]}}/>{m.method}</span><b>{m.percent.toLocaleString('es-HN',{maximumFractionDigits:1})}%</b></button>)}</div>:<p className="dashboard-payment-empty">Sin ventas emitidas en el periodo</p>}<small className="payment-total">Total emitido: {money(total)} · No representa el efectivo cobrado.</small>
 </article>;
}
