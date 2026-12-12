import {describe,it,expect} from 'vitest';
import {simulateHistoricalDemand,allocateHistoricalBudget,type HistoricalDemandResult} from './historicalDemandSimulation';
import type {Product} from '../domain/types';
const p={id:1,name:'PRODUCTO A',presentation:'Unidad',code:'A',stock:2,minStock:1,cost:10,expiry:'2028-01-01'} as Product;
const demand:HistoricalDemandResult={from:'2026-10-07',to:'2026-12-05',days:60,rows:[{id:'1',product_name:'PRODUCTO A',unit:'UNIDAD',source_code:'123',quantity:60,invoices:10,last_sale:'2026-12-05',revenue:1000}]};
const run=(products:Product[],data=demand)=>simulateHistoricalDemand(products,data,[],[],'2026-12-07',14,30);
describe('historical demand simulation',()=>{
 it('uses the entire observed period and current stock, without writing stock',()=>{const r=run([p])[0];expect(r.daily).toBe(1);expect(r.days).toBe(2);expect(r.needed).toBe(49);expect(r.estimated).toBe(490);expect(p.stock).toBe(2);});
 it('never recommends on zero demand',()=>{const r=run([p],{...demand,rows:[{...demand.rows[0],quantity:0}]})[0];expect(r.needed).toBe(0);expect(r.status).toBe('Sin ventas');});
 it('blocks mismatched presentations and changed base units',()=>{expect(run([{...p,presentation:'Caja'}])[0].needed).toBe(0);expect(run([{...p,unitInventoryEnabled:true,baseUnitName:'Tableta'}])[0].status).toBe('Revisar presentación');});
 it('blocks expiry and zero cost; excludes archived or unmatched products',()=>{expect(run([{...p,expiry:'2027-01-01'}])[0].needed).toBe(0);expect(run([{...p,cost:0}])[0].needed).toBe(0);expect(run([{...p,archivedAt:'2026-01-01'}])).toEqual([]);expect(run([{...p,id:2}])).toEqual([]);});
 it('blocks unreconciled FEFO stock',()=>{expect(simulateHistoricalDemand([p],demand,[],[1],'2026-12-07',14,30)[0].status).toBe('Conciliar lotes');});
});

describe('historical budget simulation',()=>{
 it('allocates only whole units, leaves unused cents, and does not change the original need',()=>{const rows=run([p]);const a=allocateHistoricalBudget(rows,25.99);expect(a.rows[0].planned).toBe(2);expect(a.total).toBe(20);expect(a.remaining).toBeCloseTo(5.99);expect(rows[0].needed).toBe(49);});
 it('prioritizes the existing coverage order and never exceeds budget',()=>{const p2={...p,id:2,name:'PRODUCTO B',stock:0};const d={...demand,rows:[...demand.rows,{...demand.rows[0],id:'2',product_name:'PRODUCTO B'}]};const a=allocateHistoricalBudget(run([p,p2],d),15);expect(a.rows[0].product.id).toBe(2);expect(a.rows[0].planned).toBe(1);expect(a.rows[1].planned).toBe(0);expect(a.total).toBe(10);});
 it('rejects invalid budgets and excludes blocked products even with no limit',()=>{expect(allocateHistoricalBudget(run([p]),-1).valid).toBe(false);expect(allocateHistoricalBudget(run([p]),NaN).total).toBe(0);expect(allocateHistoricalBudget(run([{...p,cost:0}]),null).total).toBe(0);expect(allocateHistoricalBudget(run([p]),null).total).toBe(490);});
});

it('reduces slow-demand coverage and deducts pending base units',()=>{
 const slow={...demand,rows:[{...demand.rows[0],quantity:6}]};
 const [r]=simulateHistoricalDemand([{...p,stock:0}],slow,[],[],'2026-12-07',14,30,new Map([[1,1]]));
 expect(r.rotationClass).toBe('Baja');expect(r.plannedCoverageDays).toBe(7);expect(r.needed).toBe(2);
});
it('uses a documented supplier delivery lead without combining sales sources',()=>{
 const [r]=simulateHistoricalDemand([p],demand,[],[],'2026-12-07',14,30,new Map([[1,3]]),new Map([[1,4]]));
 expect(r.historicalLead).toBe(true);expect(r.leadDays).toBe(4);expect(r.needed).toBe(36);
});
