import {DashboardQuickActions,type NavigationCommand} from './NavigationSearch';
import {useState} from 'react';
import {usePersonalPreferences} from './PersonalPreferences';
import './Dashboard.css';
import {dashboardWorkDays} from '../services/systemPreferences';
import {calculateBreakEven} from '../services/breakEven';
import {SalesContinuityOverview} from './SalesContinuityOverview';
import {SummaryIndicatorIcon} from './SummaryIndicatorIcon';
import { businessDateKey, salesEvents, summarizeSales, inventoryValuation, taxAdjustmentWarnings } from '../services/reportingService';
import { AlertTriangle, CalendarDays, DollarSign, CalendarClock, CalendarX, Package, ShoppingCart, TrendingUp, Wallet } from 'lucide-react';
import type { Product, SaleRecord, Expense, InventoryLot, SaleAdjustmentRecord } from '../domain/types';
import { localDateKey } from '../utils/dates';

const money = (value: number) => new Intl.NumberFormat('es-HN', { style: 'currency', currency: 'HNL', maximumFractionDigits: 2 }).format(value);
const calendarDays = (count: number, end = new Date()) => Array.from({ length: count }, (_, index) => {
  const day = new Date(end.getFullYear(), end.getMonth(), end.getDate() - (count - index - 1));
  return { key: localDateKey(day), label: day.toLocaleDateString('es-HN', { weekday: 'short' }).replace('.', '').slice(0, 3) };
});

export function Dashboard({ quickActions=[], historicalAccess=false, products, sales, saleAdjustments, expenses, monthlyGoal, fixedExpenses, estimatedMargin, configuredWorkDays, lots, fefoProductIds }: { quickActions?:NavigationCommand[]; historicalAccess?:boolean; products: Product[]; sales: SaleRecord[]; saleAdjustments: SaleAdjustmentRecord[]; expenses: Expense[]; monthlyGoal: number; fixedExpenses: number; estimatedMargin?:number; configuredWorkDays?:number; lots: InventoryLot[]; fefoProductIds: number[] }) {
  const {dashboard:blocks,chartDays}=usePersonalPreferences();
  const now = new Date();
  const monthKey = businessDateKey(now).slice(0,7);
  const events=salesEvents(sales,saleAdjustments);
  const monthSales = sales.filter(s => businessDateKey(s.date).slice(0,7)===monthKey);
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
  const goal = monthlyGoal;
  const workDays = dashboardWorkDays(configuredWorkDays);
  const dailyGoal = goal / workDays;
  const progress = goal > 0 ? Math.min(100, Math.max(0, (salesTotal / goal) * 100)) : 0;
  const equilibrium=calculateBreakEven(fixedExpenses,salesTotal,grossProfit,estimatedMargin,workDays);
  const breakEvenSales=equilibrium.monthly,breakEvenDaily=equilibrium.daily;
  const equilibriumLabel=(equilibrium.source==='actual'?'Margen real ':'Margen estimado ')+(equilibrium.margin*100).toLocaleString('es-HN',{maximumFractionDigits:2})+'%';
  const goalRemaining = Math.max(0, goal - salesTotal);

  const days = calendarDays(chartDays, new Date(todayKey+'T12:00:00'));
  const salesByDay = new Map<string, number>();
  for (const sale of events) {
    const key = businessDateKey(sale.date);
    if (days.some(day => day.key === key)) salesByDay.set(key, (salesByDay.get(key) ?? 0) + sale.revenue);
  }
  const chartValues = days.map(day => salesByDay.get(day.key) ?? 0);
  const peak = Math.max(0, ...chartValues);
  const floor = Math.min(0, ...chartValues);
  const range = peak - floor || 1;
  const [selectedDay, setSelectedDay] = useState<string | null>(null);
  const selectedIndex = days.findIndex(day => day.key === selectedDay);
  const selected = selectedIndex < 0 ? days.length - 1 : selectedIndex;
  const formatDay = (key: string) => new Date(key+'T12:00:00').toLocaleDateString('es-HN', {day:'numeric', month:'long'});
  const recentSales = [...sales].sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime()).slice(0, 7);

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
  return <div className="content dashboard-content">
    <section hidden={!blocks.progress} className="dashboard-progress account-overview">
      <div>
        <span className="account-date"><CalendarDays size={15} aria-hidden="true"/> DIFARMÁS · {formatDay(todayKey)} de {todayKey.slice(0,4)}</span>
        <h2>Resumen de esta cuenta</h2>
      </div>
      <div className="account-progress">
        <div><h3>Avance de meta mensual</h3><strong>{goal > 0 ? progress.toFixed(1)+'%' : 'Sin meta'}</strong></div>
        {goal > 0 && <div className="account-track" role="progressbar" aria-label="Avance de meta mensual" aria-valuemin={0} aria-valuemax={100} aria-valuenow={progress}>
          <div style={{width:progress+'%'}}/>
        </div>}
        {goal>0&&<small>{money(salesTotal)} de {money(goal)}</small>}
      </div>
    </section>

    <DashboardQuickActions commands={quickActions}/>
    {taxWarnings>0&&<p role="status" className="settings-notice">{taxWarnings} devolución(es) vinculadas a facturas con ISV requieren conciliación fiscal; el ajuste registrado no desglosa el impuesto.</p>}
    <section hidden={!blocks.indicators} className="grid metrics dashboard-kpis" aria-label="Indicadores principales">
      <article className="card metric">
        <div className="metric-top"><span>Ventas netas del día</span><ShoppingCart size={19} aria-hidden="true" /></div>
        <strong>{money(salesToday)}</strong>
        <small>{sales.filter(sale => businessDateKey(sale.date) === todayKey).length} operaciones hoy</small>
      </article>
      <article className="card metric">
        <div className="metric-top"><span>Ventas netas del mes</span><TrendingUp size={19} aria-hidden="true" /></div>
        <strong>{money(salesTotal)}</strong>
        <small>{monthSales.length} operaciones este mes</small>
      </article>
      <article className="card metric">
        <div className="metric-top"><span>Utilidad bruta</span><DollarSign size={19} aria-hidden="true" /></div>
        <strong>{money(grossProfit)}</strong>
        <small>Margen bruto {monthTotals.margin===null?'No disponible':(monthTotals.margin*100).toFixed(1)+'%'}</small>
      </article>
      <article className="card metric">
        <div className="metric-top"><span>Resultado neto</span><Wallet size={19} aria-hidden="true" /></div>
        <strong className={netResult < 0 ? "loss" : undefined}>{money(netResult)}</strong>
        <small>Después de gastos del mes</small>
      </article>
    </section>

    <section hidden={!blocks.trend&&!blocks.stock} className={"dashboard-grid"+(blocks.trend&&blocks.stock?"":" personal-dashboard-single")}>
      <article hidden={!blocks.trend} className="card weekly-sales">
        <div className="weekly-heading">
          <div><h3>Tendencia diaria de ventas</h3><span>Ventas netas de los últimos {chartDays} días</span></div>
          <div className="weekly-amount" aria-live="polite">
            <span>{formatDay(days[selected].key)}</span>
            <strong className={chartValues[selected]<0 ? 'loss' : undefined}>{money(chartValues[selected])}</strong>
          </div>
        </div>
        <div className="weekly-plot" style={{gridTemplateColumns:'repeat('+chartDays+',minmax(0,1fr))'}} role="group" aria-label="Consultar ventas por día">
          <div className="weekly-baseline" style={{bottom:Math.abs(floor)/range*100+'%'}}/>
          {days.map(({key, label}, index) => {
            const value = chartValues[index];
            const positive = value >= 0;
            return <button type="button" key={key} aria-pressed={index===selected} title={formatDay(key)+': '+money(value)}
              aria-label={formatDay(key)+': '+money(value)} onClick={()=>setSelectedDay(key)}>
              <span className={positive ? 'weekly-bar' : 'weekly-bar negative'} style={{
                bottom:(Math.min(value,0)-floor)/range*100+'%',height:Math.abs(value)/range*100+'%'
              }}/>
              <span className="weekly-day">{index===days.length-1?'Hoy':chartDays===14?key.slice(8):label}</span>
            </button>;
          })}
          {peak===floor&&<span className="weekly-empty">Sin ventas netas en los últimos {chartDays} días</span>}
        </div>
      </article>
      <article hidden={!blocks.stock} className="card stock-overview">
        <div className="card-title"><h3>Alertas operativas</h3><AlertTriangle size={18} aria-hidden="true"/></div>
        {alerts.map(({title,count,Icon,tone})=>
          <div key={title} className="alert stock-line" data-tone={count ? tone : 'neutral'}>
            <Icon size={16} aria-hidden="true"/><strong>{title}</strong><span>{count}</span>
          </div>
        )}
        <div className="stock-value"><span>Inventario al costo · {products.length} {products.length===1 ? 'producto' : 'productos'}</span><strong>{money(inventoryValue)}</strong></div>
        {unreconciled>0&&<small>Subtotal verificado. Se excluyen {unreconciled} producto(s) con lotes sin conciliar.</small>}
      </article>
    </section>

    <section hidden={!blocks.goals} className="dashboard-goals" aria-label="Metas y punto de equilibrio">
      <div className="grid metrics">
        <article className="card metric"><SummaryIndicatorIcon label="Meta mensual"/><span>Meta mensual</span><strong>{money(goal)}</strong><small>{goal>0 ? 'Faltan '+money(goalRemaining) : 'Sin meta configurada'}</small></article>
        <article className="card metric"><SummaryIndicatorIcon label="Meta diaria"/><span>Meta diaria</span><strong>{money(dailyGoal)}</strong><small>Meta distribuida en {workDays} días</small></article>
        <article className="card metric"><SummaryIndicatorIcon label="Punto de equilibrio"/><span>Punto de equilibrio</span><strong>{breakEvenSales===null?'No disponible':money(breakEvenSales)}</strong><small>{equilibriumLabel}{equilibrium.source==='estimated'&&equilibrium.actualMargin!==null&&equilibrium.actualMargin<=0?' · Margen real no positivo':''}</small></article>
        <article className="card metric"><SummaryIndicatorIcon label="Equilibrio diario"/><span>Equilibrio diario</span><strong>{breakEvenDaily===null?'No disponible':money(breakEvenDaily)}</strong><small>{equilibrium.source==='estimated'?'Estimado':'Según margen real'} · {workDays} días</small></article>
      </div>
    </section>

    <section hidden={!blocks.recent&&!blocks.finance} className={"dashboard-grid"+(blocks.recent&&blocks.finance?"":" personal-dashboard-single")}>
      <article hidden={!blocks.recent} className="card">
        <div className="card-title"><h3>Últimas ventas</h3><ShoppingCart size={18} aria-hidden="true"/></div>
        {recentSales.length === 0
          ? <div className="cart-empty">Aún no hay ventas registradas.</div>
          : <div className="recent-operations">
            <div><span>Fecha y tipo</span><span>Venta</span><span>Utilidad</span></div>
            {recentSales.map(sale => <div key={sale.id}>
              <span><time dateTime={sale.date}>{new Date(sale.date).toLocaleString('es-HN',{timeZone:'America/Tegucigalpa',day:'2-digit',month:'short',year:'numeric',hour:'2-digit',minute:'2-digit'})}</time> · {sale.type}</span>
              <strong>{money(sale.total)}</strong>
              <strong className={sale.profit<0 ? 'loss' : undefined}>{money(sale.profit)}</strong>
            </div>)}
          </div>}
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
