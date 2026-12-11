import {describe,it,expect} from 'vitest';
import {continuityMonths,validContinuityData} from './salesContinuity';
import type {HistoricalFinancialData} from './historicalFinancialReport';
const h={period:'2026-12',revenue:100,cost:60,tax:15,total:115,profit:40,invoices:1,paid:115,balance:0,zero_cost:0};
const history:HistoricalFinancialData={from:'2024-08-24',to:'2026-12-11',first_sale:'2024-08-24',last_sale:'2026-12-05',totals:h,rows:[h]};
describe('sales continuity read model',()=>{
 it('preserves independent sources even on overlapping days and respects the Honduras business date',()=>{
 const rows=continuityMonths(history,[{key:'sale-1',date:'2026-12-01T04:00:00Z',customer:'A',type:'minorista',payment:'Efectivo',amount:20,revenue:20,profit:7},{key:'sale-2',date:'2026-12-05T18:00:00Z',customer:'B',type:'minorista',payment:'Efectivo',amount:10,revenue:10,profit:3},{key:'adjustment-2',date:'2026-12-06',customer:'B',type:'Devolución',payment:'Efectivo',amount:-4,revenue:-4,profit:-2}]);
 expect(rows.map(r=>r.period)).toEqual(['2026-12','2026-11']);
 expect(rows[0].historical?.revenue).toBe(100);expect(rows[0].currentRevenue).toBe(6);expect(rows[0].currentProfit).toBe(1);expect(rows[1].historical).toBeNull();expect(rows[1].currentRevenue).toBe(20);
 });
 it('rejects duplicate periods and non-finite fields',()=>{expect(validContinuityData(history)).toBe(true);expect(validContinuityData({...history,rows:[h,h]})).toBe(false);expect(validContinuityData({...history,totals:{...h,profit:NaN}})).toBe(false);});
});
