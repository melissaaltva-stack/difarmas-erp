import {describe,it,expect} from 'vitest';
import type {SaleRecord,SaleAdjustmentRecord} from '../domain/types';
import {buildSellerCommissions} from './sellerCommissions';
const sale=(id:number,seller:string,date='2026-12-01',total=115):SaleRecord=>({id,seller,date,total,taxTotal:15,cost:60,profit:40,payment:'Crédito',type:'Factura'});
const adj=(id:number,saleId:number,date='2026-12-02',netAmount=20):SaleAdjustmentRecord=>({id,saleId,date,invoiceNumber:'F-1',type:'Devolución parcial',reason:'Prueba',items:[],amount:netAmount*1.15,netAmount,paymentMethod:'Efectivo',notes:''});
describe('seller commission estimates',()=>{
 it('excludes tax and attributes returns to original seller',()=>{const r=buildSellerCommissions([sale(1,'Ana'),sale(2,' ana ')],[adj(1,1)],'2026-12',5,200);expect(r.rows).toEqual([{seller:'Ana',invoices:2,netSales:200,adjustments:20,base:180,commission:9,goalProgress:.9}]);expect(r.total).toBe(9);});
 it('charges adjustments in their actual month, including negative carry',()=>{const r=buildSellerCommissions([sale(1,'Ana','2026-11-30')],[adj(1,1)],'2026-12',5,0);expect(r.rows[0]).toMatchObject({invoices:0,base:-20,commission:-1,goalProgress:null});});
 it('reports unattributed sales and unmatched adjustments separately',()=>{const r=buildSellerCommissions([sale(1,'')],[adj(1,1),adj(2,999)],'2026-12',10,0);expect(r.rows).toHaveLength(0);expect(r.unassigned).toBe(80);expect(r.unmatched).toBe(1);});
 it('deduplicates repeated record identifiers',()=>{const s=sale(1,'Ana'),a=adj(1,1);expect(buildSellerCommissions([s,s],[a,a],'2026-12',10,0).total).toBe(8);});
 it('rejects invalid rate, month or goal',()=>{expect(()=>buildSellerCommissions([],[],'2026-13',1,0)).toThrow();expect(()=>buildSellerCommissions([],[],'2026-12',101,0)).toThrow();expect(()=>buildSellerCommissions([],[],'2026-12',1,-1)).toThrow();});
});
