import {describe,it,expect} from 'vitest';
import type {Product,InventoryMovement} from '../domain/types';
import {countLine,findPhysicalBarcode,preparePhysicalCount,movementTokens} from './physicalInventory';
const p={id:1,name:'A',code:'001',stock:10,cost:5} as Product;
describe('physical inventory',()=>{
 it('preserves leading zeroes and counts exact codes',()=>{expect(findPhysicalBarcode([p],'001')[0].units).toBe(1);expect(findPhysicalBarcode([p],'1')).toEqual([]);});
 it('requires explicit zero and prepares only counted differences',()=>{const r=preparePhysicalCount([p],[],[],[],[],[countLine(p,'')],'Recuento');expect(r.ok).toBe(true);expect(r.changes[0].counted).toBe(0);});
 it('rejects concurrent stock changes and repeated product IDs',()=>{const line={...countLine(p,''),counted:8};expect(preparePhysicalCount([{...p,stock:9}],[],[],[],[],[line],'Recuento').ok).toBe(false);expect(preparePhysicalCount([p],[],[],[],[],[line,line],'Recuento').ok).toBe(false);});
 it('blocks reserved, FEFO and fractional products',()=>{const l=countLine(p,'');expect(preparePhysicalCount([p],[],[],[],[1],[l],'Recuento').ok).toBe(false);expect(preparePhysicalCount([p],[],[1],[],[],[l],'Recuento').ok).toBe(false);expect(preparePhysicalCount([{...p,unitInventoryEnabled:true}],[],[],[],[],[l],'Recuento').ok).toBe(false);});
 it('detects movement even if stock returns to original',()=>{const m={id:1,productId:1,stockBefore:10,stockAfter:10} as InventoryMovement;expect(movementTokens([m]).get(1)).toBeTruthy();expect(preparePhysicalCount([p],[],[],[m],[],[countLine(p,'')],'Recuento').ok).toBe(false);});
});
