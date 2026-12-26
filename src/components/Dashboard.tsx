import {DashboardQuickActions,type NavigationCommand} from './NavigationSearch';
import {useMemo,useState} from 'react';
import {FarmiSelect} from './FarmiFields';
import {FarmiButton} from './FarmiButton';
import {DashboardMetric,DashboardTrend,DashboardPayments} from './DashboardVisuals';
import {dashboardPeriod,buildDashboardSeries,groupDashboardSeries,type DashboardPeriodChoice} from '../services/dashboardPeriod';
import {usePersonalPreferences} from './PersonalPreferences';
import './Dashboard.css';
import {dashboardWorkDays} from '../services/systemPreferences';
import {calculateBreakEven} from '../services/breakEven';
import {SalesContinuityOverview} from './SalesContinuityOverview';
import {SummaryIndicatorIcon} from './SummaryIndicatorIcon';
import { businessDateKey, salesEvents, summarizeSales, inventoryValuation, taxAdjustmentWarnings } from '../services/reportingService';
import { AlertTriangle, CalendarDays, DollarSign, CalendarClock, CalendarX, Package, ShoppingCart, TrendingUp, Wallet, Truck, ArrowUpRight, ArrowDownLeft, Plus, RotateCcw } from 'lucide-react';
import type { Product, SaleRecord, Expense, InventoryLot, SaleAdjustmentRecord, PurchaseRecord } from '../domain/types';

const money = (value: number) => new Intl.NumberFormat('es-HN', { style: 'currency', currency: 'HNL', maximumFractionDigits: 2 }).format(value);
export function Dashboard({ quickActions=[], historicalAccess=false, products, sales, saleAdjustments, purchases, expenses, monthlyGoal, fixedExpenses, estimatedMargin, configuredWorkDays, lots, fefoProductIds }: { quickActions?:NavigationCommand[]; historicalAccess?:boolean; products: Product[]; sales: SaleRecord[]; saleAdjustments: SaleAdjustmentRecord[]; purchases?:PurchaseRecord[]; expenses: Expense[]; monthlyGoal: number; fixedExpenses: number; estimatedMargin?:number; configuredWorkDays?:number; lots: InventoryLot[]; fefoProductIds: number[] }) {
  const {dashboard:blocks,chartDays}=usePersonalPreferences();
  const now = new Date();
  const monthKey = businessDateKey(now).slice(0,7);
  const events=salesEvents(sales,saleAdjustments);
  const monthExpenses = expenses.filter(e => businessDateKey(e.date).slice(0,7)===monthKey);
  const monthTotals=summarizeSales(events.filter(e=>businessDateKey(e.date).slice(0,7)===monthKey));
  const salesTotal=monthTotals.revenue;
  const grossProfit=monthTotals.profit;
  const expenseTotal = monthExpenses.reduce((total, expense) => total + expense.amount, 0);
  const netResult = grossProfit - expenseTotal;
  const valuation=inventoryValuation(products,lots,fefoProductIds);
  const inventoryValue=valuation.reduce((total,row)=>total+(row.value??0),0);
  const unreconciled=valuation.filter(row=>!row.reconciled).length;
  const taxWarnings=taxAdjustmentWarnings(sales,saleAdjustments).length;
  const lowStock = products.filter(product => product.stock <= product.minStock);
  const todayKey = businessDateKey(now);
  const salesToday=summarizeSales(events.filter(e=>businessDateKey(e.date)===todayKey)).revenue;
  const yesterdayKey=dashboardPeriod(todayKey,'1').previousTo;
  const salesYesterday=summarizeSales(events.filter(e=>businessDateKey(e.date)===yesterdayKey)).revenue;
  const goal = monthlyGoal;
  const workDays = dashboardWorkDays(configuredWorkDays);
  const dailyGoal = goal / workDays;
  const progress = goal > 0 ? Math.min(100, Math.max(0, (salesTotal / goal) * 100)) : 0;
  const equilibrium=calculateBreakEven(fixedExpenses,salesTotal,grossProfit,estimatedMargin,workDays);
  const breakEvenSales=equilibrium.monthly,breakEvenDaily=equilibrium.daily;
  const equilibriumLabel=(equilibrium.source==='actual'?'Margen real ':'Margen estimado ')+(equilibrium.margin*100).toLocaleString('es-HN',{maximumFractionDigits:2})+'%';
  const goalRemaining = Math.max(0, goal - salesTotal);

  const [periodChoice,setPeriodChoice]=useState<DashboardPeriodChoice|null>(null);
  const [chartMode,setChartMode]=useState<'line'|'bars'>('line');
  const [grouping,setGrouping]=useState<'day'|'week'>('day');
  const [showAllRecent,setShowAllRecent]=useState(false);
  const [recentPage,setRecentPage]=useState(0);
  const choice=periodChoice??String(chartDays) as DashboardPeriodChoice;
  const period=useMemo(()=>dashboardPeriod(todayKey,choice),[todayKey,choice]);
  const dashboard=useMemo(()=>buildDashboardSeries(period,sales,saleAdjustments,purchases??[],expenses),[period,sales,saleAdjustments,purchases,expenses]);
  const points=useMemo(()=>groupDashboardSeries(dashboard.days,grouping==='week'?7:1),[dashboard.days,grouping]);
  const formatDay = (key: string) => new Date(key+'T12:00:00').toLocaleDateString('es-HN', {day:'numeric', month:'long'});
  const selected=dashboard.current,previous=dashboard.previous,hasPurchases=purchases!==undefined;
  const maxRecentPage=Math.max(0,Math.ceil(dashboard.recent.length/20)-1);
  const safePage=Math.min(recentPage,maxRecentPage);
  const showRecent=showAllRecent?dashboard.recent.slice(safePage*20,(safePage+1)*20):dashboard.recent.slice(0,5);
  const newSale=quickActions.find(a=>a.id==='ventas');
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const activeFefoIds = new Set(fefoProductIds);
  const activeLotsByProduct = new Map<number, InventoryLot[]>();
  for (const lot of lots) {
    if (lot.quantityRemaining <= 0 || !activeFefoIds.has(lot.productId)) continue;
    const current = activeLotsByProduct.get(lot.productId) ?? [];
    current.push(lot);
    activeLotsByProduct.set(lot.productId, current);
  }
  const validExpiry = (value: string) => /^\d{4}-\d{2}-\d{2}$/.test(value);
  const daysUntil = (value: string) => {
    const expiryDate = new Date(Number(value.slice(0, 4)), Number(value.slice(5, 7)) - 1, Number(value.slice(8, 10)));
    return Math.round((expiryDate.getTime() - today.getTime()) / 86400000);
  };
  const hasExpiredStock = (product: Product) => activeFefoIds.has(product.id)
    ? (activeLotsByProduct.get(product.id) ?? []).some(lot => validExpiry(lot.expiry) && lot.expiry < todayKey)
    : product.stock > 0 && validExpiry(product.expiry) && product.expiry < todayKey;
  const hasSoonExpiry = (product: Product) => activeFefoIds.has(product.id)
    ? (activeLotsByProduct.get(product.id) ?? []).some(lot => validExpiry(lot.expiry) && daysUntil(lot.expiry) >= 0 && daysUntil(lot.expiry) <= 120)
    : product.stock > 0 && validExpiry(product.expiry) && daysUntil(product.expiry) >= 0 && daysUntil(product.expiry) <= 120;
  const expired = products.filter(hasExpiredStock);
  const expiringSoon = products.filter(hasSoonExpiry);

  const alerts = [
    { title:'Productos vencidos', count:expired.length, Icon:CalendarX, tone:'danger' },
    { title:'Stock bajo', count:lowStock.length, Icon:Package, tone:'warning' },
    { title:'Vencen en 120 días o menos', count:expiringSoon.length, Icon:CalendarClock, tone:'warning' },
  ];
  return <div className="content dashboard-content modular-dashboard">
    <div className="modular-dashboard-heading"><div><h2>Dashboard</h2><span>{period.from===period.to?formatDay(period.to):formatDay(period.from)+' – '+formatDay(period.to)} · {todayKey.slice(0,4)} · Comparación con el periodo anterior</span></div><div className="modular-dashboard-actions"><label className="dashboard-period-control"><CalendarDays size={17} aria-hidden="true"/><FarmiSelect aria-label="Periodo del Dashboard" value={choice} onChange={e=>{setPeriodChoice(e.target.value as DashboardPeriodChoice);setShowAllRecent(false);setRecentPage(0);}}><option value="1">Hoy</option><option value="7">Últimos 7 días</option><option value="14">Últimos 14 días</option><option value="30">Últimos 30 días</option><option value="month">Este mes</option><option value="60">Últimos 60 días</option></FarmiSelect></label>{newSale&&<FarmiButton variant="primary" type="button" onClick={newSale.onSelect}><Plus size={17} aria-hidden="true"/>Nueva venta</FarmiButton>}</div></div>
    {taxWarnings>0&&<p role="status" className="settings-notice">{taxWarnings} devolución(es) vinculadas a facturas con ISV requieren conciliación fiscal; el ajuste registrado no desglosa el impuesto.</p>}
    <section hidden={!blocks.indicators} className="grid metrics dashboard-kpis" aria-label="Indicadores principales">
      <DashboardMetric title="Ventas netas" icon={ShoppingCart} value={selected.revenue} previous={previous.revenue} series={dashboard.days.map(d=>d.revenue)} note={`${selected.saleCount} ventas · sin ISV`} tone="sale"/>
      {hasPurchases?<DashboardMetric title="Compras recibidas" icon={Truck} value={selected.purchases} previous={previous.purchases} series={dashboard.days.map(d=>d.purchases)} note={`${selected.purchaseCount} compras en el periodo`} tone="buy"/>:<DashboardMetric title="Ventas netas del día" icon={TrendingUp} value={salesToday} previous={salesYesterday} series={dashboard.days.map(d=>d.revenue)} note="Ventas de hoy · sin ISV" tone="buy"/>}
      <DashboardMetric title="Utilidad bruta" icon={TrendingUp} value={selected.profit} previous={previous.profit} series={dashboard.days.map(d=>d.profit)} note={`Margen bruto ${selected.margin===null?'No disponible':(selected.margin*100).toFixed(1)+'%'}`} tone="profit"/>
      <DashboardMetric title="Resultado neto" icon={Wallet} value={selected.net} previous={previous.net} series={dashboard.days.map(d=>d.net)} note="Después de gastos del periodo" tone="net"/>
    </section>
    <section hidden={!blocks.trend} className="dashboard-grid modular-dashboard-charts">
      <DashboardTrend points={points} showPurchases={hasPurchases} mode={chartMode} onMode={setChartMode} grouping={grouping} onGrouping={setGrouping}/>
      <DashboardPayments sales={dashboard.selectedSales}/>
    </section>
    <section hidden={!blocks.recent} className="card dashboard-movements"><div className="card-title"><h3>Movimientos recientes</h3>{dashboard.recent.length>5&&<button className="dashboard-text-link" type="button" onClick={()=>{setRecentPage(0);setShowAllRecent(v=>!v);}}>{showAllRecent?'Ver menos':'Ver todos'}</button>}</div>
      {showRecent.length===0?<div className="cart-empty">Sin movimientos registrados en el periodo.</div>:<div className="dashboard-movement-wrap"><table className="farmi-table farmi-table--list dashboard-movement-table" data-farmi-list="true" aria-label="Movimientos recientes"><thead><tr><th>Movimiento</th><th>Cliente / Proveedor</th><th>Fecha</th><th>Método de pago</th><th>Importe</th><th>Utilidad</th></tr></thead><tbody>{showRecent.map(m=>{const Icon=m.kind==='Compra'?ArrowDownLeft:m.kind==='Venta'?ArrowUpRight:RotateCcw;return <tr key={m.id}><td><div className="dashboard-movement-type" data-movement={m.kind==='Compra'?'buy':m.kind==='Venta'?'sale':'adjustment'}><span className="dashboard-movement-icon"><Icon size={17} aria-hidden="true"/></span><div><strong>{m.kind}</strong><small>{m.document}{m.detail?' · '+m.detail:''}</small></div></div></td><td data-label="Cliente / Proveedor">{m.party}</td><td data-label="Fecha"><time dateTime={m.date}>{new Date(businessDateKey(m.date)+'T12:00:00').toLocaleDateString('es-HN',{day:'2-digit',month:'short',year:'numeric'})}</time></td><td data-label="Método de pago">{m.method}</td><td data-label="Importe"><strong className={m.amount<0?'loss':undefined}>{money(m.amount)}</strong></td><td data-label="Utilidad">{m.profit===undefined?'—':money(m.profit)}</td></tr>})}</tbody></table></div>}
      {showAllRecent&&maxRecentPage>0&&<div className="dashboard-recent-pager"><FarmiButton type="button" disabled={safePage===0} onClick={()=>setRecentPage(safePage-1)}>Anterior</FarmiButton><span>{safePage+1} de {maxRecentPage+1}</span><FarmiButton type="button" disabled={safePage>=maxRecentPage} onClick={()=>setRecentPage(safePage+1)}>Siguiente</FarmiButton></div>}
    </section>
    <section hidden={!blocks.progress} className="dashboard-progress account-overview"><div><span className="account-date"><CalendarDays size={15} aria-hidden="true"/> DIFARMÁS · {formatDay(todayKey)} de {todayKey.slice(0,4)}</span><h2>Resumen de esta cuenta</h2><small>Ventas netas del día: {money(salesToday)} · Ventas netas del mes: {money(salesTotal)}</small></div><div className="account-progress"><div><h3>Avance de meta mensual</h3><strong>{goal>0?progress.toFixed(1)+'%':'Sin meta'}</strong></div>{goal>0&&<div className="account-track" role="progressbar" aria-label="Avance de meta mensual" aria-valuemin={0} aria-valuemax={100} aria-valuenow={progress}><div style={{width:progress+'%'}}/></div>}{goal>0&&<small>{money(salesTotal)} de {money(goal)}</small>}</div></section>
    <DashboardQuickActions commands={quickActions}/>
    <section hidden={!blocks.goals} className="dashboard-goals" aria-label="Metas y punto de equilibrio">
      <div className="grid metrics">
        <article className="card metric"><SummaryIndicatorIcon label="Meta mensual"/><span>Meta mensual</span><strong>{money(goal)}</strong><small>{goal>0 ? 'Faltan '+money(goalRemaining) : 'Sin meta configurada'}</small></article>
        <article className="card metric"><SummaryIndicatorIcon label="Meta diaria"/><span>Meta diaria</span><strong>{money(dailyGoal)}</strong><small>Meta distribuida en {workDays} días</small></article>
        <article className="card metric"><SummaryIndicatorIcon label="Punto de equilibrio"/><span>Punto de equilibrio</span><strong>{breakEvenSales===null?'No disponible':money(breakEvenSales)}</strong><small>{equilibriumLabel}{equilibrium.source==='estimated'&&equilibrium.actualMargin!==null&&equilibrium.actualMargin<=0?' · Margen real no positivo':''}</small></article>
        <article className="card metric"><SummaryIndicatorIcon label="Equilibrio diario"/><span>Equilibrio diario</span><strong>{breakEvenDaily===null?'No disponible':money(breakEvenDaily)}</strong><small>{equilibrium.source==='estimated'?'Estimado':'Según margen real'} · {workDays} días</small></article>
      </div>
    </section>

    <section hidden={!blocks.stock&&!blocks.finance} className={"dashboard-grid"+(blocks.stock&&blocks.finance?"":" personal-dashboard-single")}>
      <article hidden={!blocks.stock} className="card stock-overview">
        <div className="card-title"><h3>Alertas operativas</h3><AlertTriangle size={18} aria-hidden="true"/></div>
        {alerts.map(({title,count,Icon,tone})=><div key={title} className="alert stock-line" data-tone={count ? tone : 'neutral'}><Icon size={16} aria-hidden="true"/><strong>{title}</strong><span>{count}</span></div>)}
        <div className="stock-value"><span>Inventario al costo · {products.length} {products.length===1 ? 'producto' : 'productos'}</span><strong>{money(inventoryValue)}</strong></div>
        {unreconciled>0&&<small>Subtotal verificado. Se excluyen {unreconciled} producto(s) con lotes sin conciliar.</small>}
      </article>
      <article hidden={!blocks.finance} className="card">
        <div className="card-title"><div><h3>Resumen financiero del mes</h3><p data-farmi-description="">Movimientos registrados en el mes actual</p></div><DollarSign size={19} aria-hidden="true" /></div>
        <div className="finance-summary">
          <div><span>Gastos</span><strong>{money(expenseTotal)}</strong></div>
          <div><span>Utilidad bruta</span><strong>{money(grossProfit)}</strong></div>
          <div><span>Resultado neto</span><strong className={netResult < 0 ? "loss" : undefined}>{money(netResult)}</strong></div>
        </div>
      </article>
    </section>
    {historicalAccess&&blocks.history&&<SalesContinuityOverview sales={sales} adjustments={saleAdjustments}/>}
  </div>;
}
