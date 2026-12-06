import {describe,it,expect} from 'vitest';
import type {Product} from '../domain/types';
import {mobileOrderItems,mobileOptions} from './mobileOrder';
const p={id:1,name:'A',stock:10,retail:20,wholesale:15,unitInventoryEnabled:true,baseUnitName:'Unidad',unitPresentations:[{id:'box',name:'Caja',unitsPerPresentation:5,retailPrice:100,wholesalePrice:70}]} as Product;
describe('mobile orders',()=>{
 it('uses the selected wholesale presentation price',()=>{expect(mobileOptions(p,'Precio de venta mayoreo').find(x=>x.id==='box')?.price).toBe(70);});
 it('checks total base units across presentations',()=>{expect(mobileOrderItems([p],[{productId:1,unitId:'box',qty:2},{productId:1,unitId:'base',qty:1}],'Precio de venta mayoreo').errors).toHaveLength(1);});
 it('uses current product data and correct multiplier',()=>{const r=mobileOrderItems([p],[{productId:1,unitId:'box',qty:1}],'Precio de venta mayoreo');expect(r.errors).toEqual([]);expect(r.items[0].baseUnitsPerSale).toBe(5);expect(r.items[0].price).toBe(70);});
 it('rejects archived products and zero prices',()=>{expect(mobileOrderItems([{...p,archivedAt:'2026-01-01'}],[{productId:1,unitId:'base',qty:1}],'Precio de venta 1').errors).toHaveLength(1);expect(mobileOrderItems([{...p,retail:0}],[{productId:1,unitId:'base',qty:1}],'Precio de venta 1').errors).toHaveLength(1);});
});
