import {describe,it,expect} from 'vitest';
import {simulateHistoricalDemand,type HistoricalDemandResult} from './historicalDemandSimulation';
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
