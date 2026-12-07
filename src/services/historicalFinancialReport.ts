export type HistoricalFinancialTotals={revenue:number;cost:number;tax:number;total:number;profit:number;invoices:number;paid:number;balance:number;zero_cost:number};
export type HistoricalFinancialRow=HistoricalFinancialTotals&{period:string};
export type HistoricalFinancialData={from:string;to:string;first_sale:string;last_sale:string;totals:HistoricalFinancialTotals;rows:HistoricalFinancialRow[]};
export function historicalMargin(row:HistoricalFinancialTotals){return row.revenue>0?row.profit/row.revenue:null;}
export function historicalBreakEven(row:HistoricalFinancialTotals,expenses:number|null){const m=historicalMargin(row);return expenses!==null&&Number.isFinite(expenses)&&expenses>=0&&m!==null&&m>0?expenses/m:null;}
export function fullHistoricalMonth(period:string,data:Pick<HistoricalFinancialData,'from'|'to'|'first_sale'|'last_sale'>){
 if(!/^\d{4}-(0[1-9]|1[0-2])$/.test(period))return false;
 const start=period+'-01',d=new Date(start+'T00:00:00Z');d.setUTCMonth(d.getUTCMonth()+1,0);const end=d.toISOString().slice(0,10);
 return start>=data.from&&start>=data.first_sale&&end<=data.to&&end<=data.last_sale;
}
export function historicalScenario(row:HistoricalFinancialRow,data:HistoricalFinancialData,goal:number|null,expenses:number|null){
 const full=fullHistoricalMonth(row.period,data);
 return {full,goalPct:full&&goal!==null&&Number.isFinite(goal)&&goal>0?row.revenue/goal*100:null,estimatedResult:full&&expenses!==null&&Number.isFinite(expenses)&&expenses>=0?row.profit-expenses:null,breakEven:historicalBreakEven(row,expenses)};
}
