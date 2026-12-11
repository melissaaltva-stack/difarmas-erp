import type {HistoricalFinancialData,HistoricalFinancialRow} from './historicalFinancialReport';
import {businessDateKey,roundMoney,type SalesEvent} from './reportingService';
const fields=['revenue','cost','tax','total','profit','invoices','paid','balance','zero_cost'] as const;
const validRow=(r:unknown):r is HistoricalFinancialRow=>Boolean(r&&typeof r==='object'&&fields.every(k=>typeof (r as Record<string,unknown>)[k]==='number'&&Number.isFinite((r as Record<string,number>)[k])));
export function validContinuityData(value:unknown):value is HistoricalFinancialData{
 if(!value||typeof value!=='object')return false;
 const d=value as HistoricalFinancialData;
 return validRow(d.totals)&&Array.isArray(d.rows)&&d.rows.every(r=>validRow(r)&&/^\d{4}-(0[1-9]|1[0-2])$/.test(r.period))&&new Set(d.rows.map(r=>r.period)).size===d.rows.length;
}
export function continuityMonths(history:HistoricalFinancialData,events:readonly SalesEvent[]){
 const months=new Map<string,{period:string;historical:HistoricalFinancialRow|null;currentRevenue:number;currentProfit:number;currentAmount:number}>();
 const get=(period:string)=>months.get(period)??{period,historical:null,currentRevenue:0,currentProfit:0,currentAmount:0};
 for(const h of history.rows){months.set(h.period,{...get(h.period),historical:h});}
 for(const event of events){const date=businessDateKey(event.date);if(!date)continue;const period=date.slice(0,7);const m=get(period);months.set(period,{...m,currentRevenue:m.currentRevenue+event.revenue,currentProfit:m.currentProfit+event.profit,currentAmount:m.currentAmount+event.amount});}
 return [...months.values()].sort((a,b)=>b.period.localeCompare(a.period)).map(m=>({...m,currentRevenue:roundMoney(m.currentRevenue),currentProfit:roundMoney(m.currentProfit),currentAmount:roundMoney(m.currentAmount)}));
}
