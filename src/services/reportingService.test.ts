import {describe,it,expect} from 'vitest';
import {businessDateKey,salesEvents,salesEventsForPeriod,summarizeSales,receivableBalance,csvCell,productProfitability,inventoryValuation,taxAdjustmentWarnings} from './reportingService';
import type {SaleRecord,SaleAdjustmentRecord,Product,InventoryLot} from '../domain/types';
const sale:SaleRecord={id:1,date:'2026-11-30T23:00:00Z',total:115,taxTotal:15,cost:60,profit:40,payment:'Efectivo',type:'factura_estandar',customer:'Cliente'};
const adjustment:SaleAdjustmentRecord={id:2,saleId:1,invoiceNumber:'F1',date:'2026-12-01T08:00:00Z',type:'Devolución parcial',reason:'Prueba',items:[{productId:1,productName:'Producto',quantity:1,unitPrice:25,unitCost:15,returnToStock:true}],amount:25,paymentMethod:'Efectivo',notes:''};
describe('reporting integrity',()=>{
 it('separates sales tax from revenue and margin',()=>expect(summarizeSales(salesEvents([sale]))).toEqual({amount:115,revenue:100,profit:40,margin:.4}));
 it('recognizes returns on their own date and restores actual returned cost',()=>{const e=salesEvents([sale],[adjustment]);expect(businessDateKey(e[1].date)).toBe('2026-12-01');expect(summarizeSales(e)).toEqual({amount:90,revenue:75,profit:30,margin:.4});expect(summarizeSales([e[1]]).margin).toBeNull()});
 it('does not recover cost for discarded items',()=>expect(summarizeSales(salesEvents([sale],[{...adjustment,items:[{...adjustment.items[0],returnToStock:false}]}])).profit).toBe(15));
 it('keeps source invoices unchanged',()=>{salesEvents([sale],[adjustment]);expect(sale.total).toBe(115);expect(sale.profit).toBe(40)});
 it('uses the Honduras day across UTC midnight',()=>{expect(businessDateKey('2026-12-02T03:00:00Z')).toBe('2026-12-01');expect(businessDateKey('2026-12-02T06:00:00Z')).toBe('2026-12-02');expect(businessDateKey('2026-12-02')).toBe('2026-12-02')});
 it('includes debit and credit notes in receivables',()=>expect(receivableBalance({total:100,paid:20,creditNotes:15,debitNotes:5})).toBe(70));
 it('neutralizes spreadsheet formulas without converting negative numbers',()=>{expect(csvCell('=1+1')).toBe('"\'=1+1"');expect(csvCell('  @SUM(A1)')).toBe('"\'  @SUM(A1)"');expect(csvCell('-25.50')).toBe('"-25.50"')});
});

describe('product and inventory reporting',()=>{
 const detail={productId:1,productName:'Igual',category:'A',laboratory:'B',qty:2,baseUnitsPerSale:10,unitCost:15,unitPrice:25,revenue:50,cost:30,profit:20};
 const withDetail={...sale,items:[detail]};
 const p={id:1,stock:5,cost:10} as Product;
 const lot=(id:string,quantityRemaining:number,unitCost:number)=>({id,productId:1,quantityRemaining,unitCost} as InventoryLot);
 it('groups by ID not display name',()=>expect(productProfitability([{...sale,items:[detail,{...detail,productId:2}]}],[])).toHaveLength(2));
 it('reports base units and subtracts actual returns',()=>expect(productProfitability([withDetail],[{...adjustment,items:[{...adjustment.items[0],baseUnitsPerSale:10}]}])[0]).toMatchObject({units:10,revenue:25,cost:15,profit:10}));
 it('does not reverse discarded cost',()=>expect(productProfitability([withDetail],[{...adjustment,items:[{...adjustment.items[0],returnToStock:false}]}])[0]).toMatchObject({cost:30,profit:-5}));
 it('uses historical lot costs rather than catalog cost',()=>expect(inventoryValuation([p],[lot('a',2,4),lot('b',3,8)],[1])[0]).toMatchObject({value:32,reconciled:true}));
 it('does not fabricate a value for unreconciled stock',()=>expect(inventoryValuation([p],[lot('a',2,4)],[1])[0]).toMatchObject({value:null,reconciled:false}));
 it('uses catalog cost for non FEFO products',()=>expect(inventoryValuation([p],[],[])[0].value).toBe(50));
 it('excludes services from inventory value',()=>expect(inventoryValuation([{...p,itemType:'Servicio'}],[],[])[0].value).toBe(0));
 it('flags taxable refunds rather than inventing a tax reversal',()=>{expect(taxAdjustmentWarnings([sale],[adjustment])).toHaveLength(1);expect(taxAdjustmentWarnings([{...sale,taxTotal:0}],[adjustment])).toHaveLength(0)});
});

it('does not subtract refunded tax from net revenue or profit',()=>{const a={...adjustment,amount:28.75,netAmount:25,taxAmount:3.75,items:[{...adjustment.items[0],netAmount:25,taxAmount:3.75}]};expect(summarizeSales(salesEvents([sale],[a]))).toEqual({amount:86.25,revenue:75,profit:30,margin:.4});expect(taxAdjustmentWarnings([sale],[a])).toHaveLength(0)});

describe('period report equivalence',()=>{
 it('includes returns of earlier invoices without counting original revenue',()=>{
  const result=salesEventsForPeriod([sale],[adjustment],'2026-12-01','2026-12-01');
  expect(result.events).toEqual([salesEvents([sale],[adjustment])[1]]);
  expect(result.warnings).toEqual([adjustment]);
  expect(summarizeSales(result.events).revenue).toBe(-25);
 });
 it('matches full-history filtering and preserves ordering across timezone boundaries',()=>{
  const invoices=[sale,{...sale,id:3,date:'2026-12-02T03:00:00Z'},{...sale,id:4,date:'2026-12-02T06:00:00Z'},{...sale,id:5,date:'invalid'}];
  const refunds=[adjustment,{...adjustment,id:6,saleId:3,date:'2026-12-02T06:00:00Z'},{...adjustment,id:7,saleId:999}];
  for(const [from,to] of [['',''],['2026-12-01','2026-12-01'],['2026-12-02',''],['','2026-11-30'],['2026-12-03','2026-12-01']]){
   const inRange=(date:string)=>{const d=businessDateKey(date);return !!d&&(!from||d>=from)&&(!to||d<=to);};
   const actual=salesEventsForPeriod(invoices,refunds,from,to);
   expect(actual.events).toEqual(salesEvents(invoices,refunds).filter(e=>inRange(e.date)));
   expect(actual.warnings).toEqual(taxAdjustmentWarnings(invoices,refunds.filter(a=>inRange(a.date))));
  }
 });
});
