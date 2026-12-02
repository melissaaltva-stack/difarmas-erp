import {describe,it,expect} from 'vitest';
import {adminTopic,adminSales,adminExpiry,hasAdminAssistantScope,observedSince,shiftBusinessDay} from './adminAssistantService';
import type {SaleRecord,SaleAdjustmentRecord,Product,InventoryLot} from '../domain/types';
const today='2026-12-02';
const sale={id:1,date:'2026-12-01T04:00:00Z',total:115,taxTotal:15,profit:60,type:'minorista',payment:'Efectivo',cost:40,items:[{productId:1,productName:'Producto',qty:2,baseUnitsPerSale:10,revenue:100,cost:40,profit:60,category:'A',laboratory:'B'}]} as SaleRecord;
const adj={id:1,saleId:1,date:'2026-12-02',type:'Devolución parcial',amount:57.5,netAmount:50,taxAmount:7.5,items:[{productId:1,productName:'Producto',quantity:1,baseUnitsPerSale:10,unitCost:20,unitPrice:50,returnToStock:true,netAmount:50}],paymentMethod:'Efectivo'} as SaleAdjustmentRecord;
const product=(id:number,expiry:string,stock=5)=>({id,name:'P'+id,stock,expiry,lot:'F',itemType:'Producto'} as Product);
const lot=(id:string,expiry:string,quantityRemaining:number)=>({id,productId:1,expiry,quantityRemaining,lotCode:id} as InventoryLot);
describe('administrative assistant',()=>{
 it('routes overdue receivables and payables before medicine expiries',()=>{expect(adminTopic('Cuentas por cobrar vencidas')).toBe('ar');expect(adminTopic('Cuentas por pagar vencidas')).toBe('ap');expect(adminTopic('Próximos vencimientos')).toBe('expiry');});
 it('does not pretend to understand unsupported queries',()=>{expect(adminTopic('Hola')).toBe('unknown');expect(adminTopic('Resumen del negocio')).toBe('summary');expect(adminTopic('Ventas y rentabilidad')).toBe('sales');});
 it('uses business dates and credits on their actual date',()=>{const r=adminSales([sale],[adj],today);expect(r.month.amount).toBe(-57.5);expect(r.month.profit).toBe(-30);expect(r.current).toMatchObject({amount:57.5,revenue:50,profit:30,margin:.6});expect(r.products[0].units).toBe(10);});
 it('includes returns against sales from before the window without adding original sales',()=>{const r=adminSales([{...sale,date:'2026-08-01'}],[adj],today);expect(r.current.revenue).toBe(-50);expect(r.products[0].units).toBe(-10);expect(r.products[0].revenue).toBe(-50);});
 it('excludes future records and includes exactly thirty calendar days',()=>{const r=adminSales([{...sale,date:'2026-11-03'},{...sale,id:2,date:'2026-11-02'},{...sale,id:3,date:'2026-12-03'}],[],today);expect(r.current.amount).toBe(115);expect(r.previous.amount).toBe(115);expect(shiftBusinessDay(today,-29)).toBe('2026-11-03');});
 it('uses reconciled lot expiry, including expired units, not catalog dates',()=>{const r=adminExpiry([product(1,'2028-01-01')],[lot('old','2026-12-01',2),lot('new','2026-12-20',3)],[1],today);expect(r.count).toBe(1);expect(r.rows.map(l=>[l.days,l.quantity])).toEqual([[-1,2],[18,3]]);});
 it('excludes services and zero stock, distinguishes unknown or unreconciled expiry',()=>{const r=adminExpiry([product(1,'2026-12-05'),product(2,'invalid'),product(3,'2026-12-05',0),{...product(4,'2026-12-05'),itemType:'Servicio'}],[lot('a','2026-12-05',2)],[1],today);expect(r.count).toBe(0);expect(r.unverified).toBe(2);});
 it('requires all source area permissions and excludes future observations',()=>{expect(hasAdminAssistantScope(()=>true)).toBe(true);expect(hasAdminAssistantScope(key=>key!=='cuentas_cobrar')).toBe(false);expect(observedSince([{...sale,date:'2026-12-03'}],[],today).size).toBe(0);});
});
