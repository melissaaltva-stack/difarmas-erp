import {describe,it,expect} from 'vitest';
import {historicalBreakEven,historicalScenario,fullHistoricalMonth,type HistoricalFinancialData,type HistoricalFinancialRow} from './historicalFinancialReport';
const row:HistoricalFinancialRow={period:'2026-11',revenue:100000,cost:70000,tax:1000,total:101000,profit:30000,invoices:100,paid:101000,balance:0,zero_cost:0};
const data:HistoricalFinancialData={from:'2024-08-24',to:'2026-12-07',first_sale:'2024-08-24',last_sale:'2026-12-05',totals:row,rows:[row]};
describe('historical financial simulation',()=>{
 it('uses pretax revenue and gross profit',()=>{expect(historicalBreakEven(row,39000)).toBeCloseTo(130000);expect(historicalScenario(row,data,100000,39000).estimatedResult).toBe(-9000);expect(historicalScenario(row,data,100000,39000).goalPct).toBe(100);});
 it('does not compare partial months against full monthly targets or expenses',()=>{expect(fullHistoricalMonth('2024-08',data)).toBe(false);expect(fullHistoricalMonth('2026-12',data)).toBe(false);expect(fullHistoricalMonth('2026-11',data)).toBe(true);expect(historicalScenario({...row,period:'2026-12'},data,100000,39000).goalPct).toBeNull();expect(historicalScenario(row,{...data,from:'2026-11-02'},100000,39000).estimatedResult).toBeNull();});
 it('handles zero or negative margin and invalid assumptions',()=>{expect(historicalBreakEven({...row,profit:0},39000)).toBeNull();expect(historicalBreakEven({...row,profit:-1},39000)).toBeNull();expect(historicalBreakEven(row,-1)).toBeNull();expect(historicalScenario(row,data,0,null).goalPct).toBeNull();});
});
