import {describe,expect,it} from 'vitest';
import {planProductLots} from './productLotEntry';
import type {InventoryLot,Product} from '../domain/types';
const p={id:1,name:'Producto',stock:5,itemType:'Producto'} as Product;
const row={lotCode:'A',expiry:'2030-01-01',quantity:2};
const row2={lotCode:'B',expiry:'2029-01-01',quantity:3};
const lot={id:'existing',productId:1,lotCode:'A',expiry:'2030-01-01',quantityRemaining:5} as InventoryLot;
describe('product lot entry',()=>{
 it('combines lots and takes earliest expiry independently of insertion order',()=>{const plan=planProductLots(p,undefined,[],false,{rows:[row,row2],reason:''});expect(plan.stock).toBe(5);expect(plan.earliest?.lotCode).toBe('B');});
 it('reconciles legacy stock without increasing it',()=>{expect(planProductLots(p,p,[],false,{rows:[row,row2],reason:''}).stock).toBe(5);expect(()=>planProductLots(p,p,[],false,{rows:[row],reason:''})).toThrow(/coincidir/);});
 it('requires reason and adds only new quantities for active lots',()=>{expect(()=>planProductLots(p,p,[lot],true,{rows:[row2],reason:''})).toThrow(/motivo/);expect(planProductLots(p,p,[lot],true,{rows:[row2],reason:'Conteo'}).stock).toBe(8);});
 it('rejects duplicate identities, invalid dates, fractional and zero quantities',()=>{for(const rows of [[row,{...row,lotCode:' a '}],[{...row,expiry:'2030-02-30'}],[{...row,quantity:1.5}],[{...row,quantity:0}]])expect(()=>planProductLots(p,undefined,[],false,{rows,reason:''})).toThrow();});
 it('protects existing lot identities',()=>{expect(()=>planProductLots(p,p,[lot],true,{rows:[row],reason:'Conteo'})).toThrow(/ya están/);});
});
