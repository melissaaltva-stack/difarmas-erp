import {describe,it,expect} from 'vitest';
import type {Product,InventoryLot,SaleRecord,SaleAdjustmentRecord} from '../domain/types';
import {buildSalesPriorities} from './salesPriorityService';
const product=(patch:Partial<Product>={}):Product=>({id:1,name:'Prueba',code:'X',category:'Medicamentos',laboratory:'',presentation:'Unidad',cost:1,retail:2,wholesale:1.5,stock:12,minStock:3,lot:'A',expiry:'2027-04-01',supplier:'',...patch});
const lot=(patch:Partial<InventoryLot>={}):InventoryLot=>({id:'a',productId:1,lotCode:'A',expiry:'2026-12-20',receivedAt:'2026-10-01',supplier:'',unitCost:1,quantityReceived:12,quantityRemaining:12,sourceReference:'',opening:true,...patch});
const now=new Date('2026-12-02T12:00:00');
const run=(p:Product,extra:Partial<Parameters<typeof buildSalesPriorities>[0]>={})=>buildSalesPriorities({products:[p],lots:[],fefoProductIds:[],sales:[],adjustments:[],movements:[],now,...extra});
describe('commercial priority safety',()=>{
 it('excludes expired, today, invalid and empty stock despite manual priority',()=>{for(const p of [product({expiry:'2026-12-01'}),product({expiry:'2026-12-02'}),product({expiry:'2026-02-30'}),product({stock:0}),product({itemType:'Servicio'})])expect(run({...p,salesPriority:{active:true,startsAt:'2026-12-01',endsAt:'2026-12-31',targetUnits:10}})).toEqual([]);});
 it('uses reconciled FEFO lots and excludes expired quantities',()=>{const r=run(product({expiry:'2020-01-01'}),{fefoProductIds:[1],lots:[lot({quantityRemaining:7}),lot({id:'b',expiry:'2026-11-01',quantityRemaining:5})]});expect(r[0].available).toBe(7);expect(r[0].expiringUnits).toBe(7);expect(r[0].rank).toBe(1);});
 it('fails closed for unreconciled or unmanaged lots',()=>{expect(run(product(),{fefoProductIds:[1],lots:[lot({quantityRemaining:2})]})).toEqual([]);expect(run(product(),{lots:[lot()]})).toEqual([]);});
 it('does not infer no sales for products without history',()=>{expect(run(product({minStock:0}))).toEqual([]);});
 it('reports stock relative to minimum and active campaign',()=>{const r=run(product({salesPriority:{active:true,startsAt:'2026-12-01',endsAt:'2026-12-31',targetUnits:10}}));expect(r[0].reasons.map(r=>r.kind)).toContain('manual');expect(r[0].campaignUnits).toBe(0);});
 it('counts net base units in this account and campaign',()=>{const sale={id:1,date:'2026-12-01',total:10,cost:5,profit:5,payment:'Efectivo',type:'minorista',items:[{productId:1,qty:2,baseUnitsPerSale:3}]} as SaleRecord;const r=run(product({salesPriority:{active:true,startsAt:'2026-12-01',endsAt:'2026-12-31',targetUnits:10}}),{sales:[sale],adjustments:[{saleId:1,date:'2026-12-02',items:[{productId:1,quantity:1,baseUnitsPerSale:3}]} as SaleAdjustmentRecord]});expect(r[0].campaignUnits).toBe(3);});
});
