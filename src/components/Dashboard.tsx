import {dashboardWorkDays} from '../services/systemPreferences';
import {calculateBreakEven} from '../services/breakEven';
import {SalesContinuityOverview} from './SalesContinuityOverview';
import {SummaryIndicatorIcon} from './SummaryIndicatorIcon';
import { businessDateKey, salesEvents, summarizeSales, inventoryValuation, taxAdjustmentWarnings } from '../services/reportingService';
import { AlertTriangle, CalendarDays, DollarSign, LayoutDashboard, Target, Package, ShoppingCart, TrendingUp, Wallet } from 'lucide-react';
import type { Product, SaleRecord, Expense, InventoryLot, SaleAdjustmentRecord } from '../domain/types';
import { dateKey, localDateKey } from '../utils/dates';

const money = (value: number) => new Intl.NumberFormat('es-HN', { style: 'currency', currency: 'HNL', maximumFractionDigits: 2 }).format(value);
const currentMonthKey = (d = new Date()) => localDateKey(d).slice(0, 7);
const isCurrentMonth = (date: string, month = currentMonthKey()) => dateKey(date).slice(0, 7) === month;

const calendarDays = (count: number, end = new Date()) => Array.from({ length: count }, (_, index) => {
  const day = new Date(end.getFullYear(), end.getMonth(), end.getDate() - (count - index - 1));
  return { key: localDateKey(day), label: day.toLocaleDateString('es-HN', { weekday: 'short' }).replace('.', '').slice(0, 2).toUpperCase() };
});

export function Dashboard({ historicalAccess=false, products, sales, saleAdjustments, expenses, monthlyGoal, fixedExpenses, estimatedMargin, configuredWorkDays, lots, fefoProductIds }: { historicalAccess?:boolean; products: Product[]; sales: SaleRecord[]; saleAdjustments: SaleAdjustmentRecord[]; expenses: Expense[]; monthlyGoal: number; fixedExpenses: number; estimatedMargin?:number; configuredWorkDays?:number; lots: InventoryLot[]; fefoProductIds: number[] }) {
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

  const days = calendarDays(7, new Date(todayKey+'T12:00:00'));
  const salesByDay = new Map<string, number>();
  for (const sale of events) {
    const key = businessDateKey(sale.date);
    if (days.some(day => day.key === key)) salesByDay.set(key, (salesByDay.get(key) ?? 0) + sale.revenue);
  }
  const chartValues = days.map(day => salesByDay.get(day.key) ?? 0);
  const maxChart = Math.max(...chartValues.map(Math.abs), 1);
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

  return <div className="content dashboard-content">
    <section className="hero dashboard-hero">
      <div className="dashboard-hero-intro">
        <div className="dashboard-hero-mark"><LayoutDashboard size={25} aria-hidden="true"/></div>
        <div className="dashboard-hero-copy">
          <span className="dashboard-hero-eyebrow">DIFARMÁS · PANEL DE CONTROL</span>
          <h2>Resumen de esta cuenta</h2>
          <p>Ventas, gastos y metas de esta cuenta.</p>
        </div>
      </div>
      <div className="hero-goal dashboard-hero-target">
        <div className="dashboard-target-top">
          <span className="dashboard-target-label"><Target size={16} aria-hidden="true"/> Meta mensual</span>
          <span className="dashboard-target-percent">{progress.toFixed(0)}%</span>
        </div>
        <strong>{money(goal)}</strong>
        <div className="dashboard-target-track" role="progressbar" aria-label="Avance de la meta mensual" aria-valuemin={0} aria-valuemax={100} aria-valuenow={progress}>
          <div style={{width:progress+'%'}}/>
        </div>
        <div className="dashboard-target-meta"><small>{money(dailyGoal)} por día</small><small>{progress.toFixed(0)}% alcanzado</small></div>
      </div>
    </section>

    {taxWarnings>0&&<p role="status" className="settings-notice">{taxWarnings} devolución(es) vinculadas a facturas con ISV requieren conciliación fiscal; el ajuste registrado no desglosa el impuesto.</p>}
    <section className="grid metrics dashboard-kpis" aria-label="Indicadores principales">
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
        <strong>{money(netResult)}</strong>
        <small>Utilidad bruta menos gastos del mes</small>
      </article>
    </section>

    <section className="dashboard-goals" aria-label="Metas y punto de equilibrio">
      <div className="grid metrics">
        <article className="card metric"><SummaryIndicatorIcon label="Meta mensual"/><span>Meta mensual</span><strong>{money(goal)}</strong><small>Restante: {money(goalRemaining)}</small></article>
        <article className="card metric"><SummaryIndicatorIcon label="Meta diaria"/><span>Meta diaria</span><strong>{money(dailyGoal)}</strong><small>Meta distribuida en {workDays} días</small></article>
        <article className="card metric"><SummaryIndicatorIcon label="Punto de equilibrio"/><span>Punto de equilibrio</span><strong>{breakEvenSales===null?'No disponible':money(breakEvenSales)}</strong><small>{equilibriumLabel}{equilibrium.source==='estimated'&&equilibrium.actualMargin!==null&&equilibrium.actualMargin<=0?' · Margen real no positivo':''}</small></article>
        <article className="card metric"><SummaryIndicatorIcon label="Equilibrio diario"/><span>Equilibrio diario</span><strong>{breakEvenDaily===null?'No disponible':money(breakEvenDaily)}</strong><small>{equilibrium.source==='estimated'?'Estimado':'Según margen real'} · {workDays} días</small></article>
      </div>
    </section>

    <section className="card goal-card dashboard-progress">
      <div className="goal-head">
        <div><h3>Avance de meta mensual</h3><p>Ventas del mes frente al objetivo establecido</p></div>
        <strong>{money(salesTotal)} / {money(goal)}</strong>
      </div>
      <div className="progress-track" role="progressbar" aria-label="Avance de meta mensual" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(progress)}>
        <div className="progress-fill" style={{ width: progress + '%' }} />
      </div>
      <small className="dashboard-progress-label">{progress.toFixed(1)}% de la meta</small>
    </section>

    <section className="dashboard-grid">
      <article className="card">
        <div className="card-title"><div><h3>Últimas ventas</h3><p>Las 7 operaciones más recientes</p></div><TrendingUp size={19} aria-hidden="true" /></div>
        {recentSales.length === 0
          ? <div className="cart-empty">Aún no hay ventas registradas.</div>
          : <div className="mini-sales">{recentSales.map(sale => <div className="mini-sale" key={sale.id}>
            <div><strong>{money(sale.total)}</strong><small>{new Date(sale.date).toLocaleString('es-HN')} · {sale.type}</small></div>
            <span>{money(sale.profit)}</span>
          </div>)}</div>}
      </article>
      <article className="card">
        <div className="card-title"><div><h3>Alertas operativas</h3><p>Inventario que requiere atención</p></div><AlertTriangle size={19} aria-hidden="true" /></div>
        <div className="alert"><div className="dot warning" /><div><strong>Stock bajo</strong><p>{lowStock.length ? `${lowStock.length} producto(s) en o por debajo del mínimo.` : 'No hay productos bajo el mínimo.'}</p></div></div>
        <div className="alert"><div className="dot danger" /><div><strong>Productos vencidos</strong><p>{expired.length ? `${expired.length} producto(s) tienen fecha de vencimiento anterior a hoy.` : 'No hay productos vencidos registrados.'}</p></div></div>
        <div className="alert"><div className="dot warning" /><div><strong>Próximos vencimientos</strong><p>{expiringSoon.length ? `${expiringSoon.length} producto(s) vencen dentro de los próximos 120 días.` : 'No hay vencimientos en los próximos 120 días.'}</p></div></div>
        <div className="alert"><div className="dot info" /><div><strong>Inventario valorizado</strong><p>{money(inventoryValue)} al costo {unreconciled?'(subtotal verificado)':''} · {products.length} productos registrados. {unreconciled?unreconciled+' producto(s) excluidos por lotes sin conciliar.':''}</p></div></div>
      </article>
    </section>

    {historicalAccess&&<SalesContinuityOverview sales={sales} adjustments={saleAdjustments}/>}
    <section className="dashboard-grid">
      <article className="card">
        <div className="card-title"><div><h3>Tendencia diaria de ventas</h3><p>Ventas netas de los últimos 7 días; barras negativas identifican días con devoluciones netas.</p></div><CalendarDays size={19} aria-hidden="true" /></div>
        <div className="bar-area live-bars" role="img" aria-label={days.map((day, index) => `${day.key}: ${money(chartValues[index])}`).join('; ')}>
          {chartValues.map((value, index) => <div key={days[index].key} className={index === chartValues.length - 1 ? 'bar current' : 'bar'} style={{ height: `${value !== 0 ? Math.max(4, Math.abs(value) / maxChart * 100) : 0}%`,background:value<0?'#b91c1c':undefined }} title={`${days[index].key}: ${money(value)}`} />)}
        </div>
        <div className="days">{days.map(day => <span key={day.key} title={day.key}>{day.label}</span>)}</div>
      </article>
      <article className="card">
        <div className="card-title"><div><h3>Resumen financiero del mes</h3><p>Movimientos registrados en el mes actual</p></div><DollarSign size={19} aria-hidden="true" /></div>
        <div className="finance-summary">
          <div><span>Gastos</span><strong>{money(expenseTotal)}</strong></div>
          <div><span>Utilidad bruta</span><strong>{money(grossProfit)}</strong></div>
          <div><span>Resultado neto</span><strong>{money(netResult)}</strong></div>
        </div>
      </article>
    </section>
  </div>;
}
