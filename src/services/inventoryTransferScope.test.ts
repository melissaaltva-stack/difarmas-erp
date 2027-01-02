import { describe, it, expect } from 'vitest';
import { inventoryTransferScope } from './inventoryTransferScope';
const branches=[{id:'a',name:'Tienda A',address:'',active:true},{id:'b',name:'Tienda B',address:'',active:true}];
const warehouses=[{id:'wa',branchId:'a',name:'Bodega',active:true},{id:'wb',branchId:'b',name:'Bodega',active:true}];
describe('global inventory transfer scope',()=>{
 it('blocks verified cross-branch routes including warehouses',()=>{
  expect(inventoryTransferScope('Tienda A / Bodega','Tienda B / Bodega',branches,warehouses)).toBe('cross-branch');
 });
 it('allows same branch physical tracking',()=>{
  expect(inventoryTransferScope('Tienda A','Tienda A / Bodega',branches,warehouses)).toBe('same-branch');
 });
 it('does not assume branch identity from ambiguous or unknown labels',()=>{
  expect(inventoryTransferScope('Tienda A','No registrada',branches,warehouses)).toBe('unknown');
  expect(inventoryTransferScope('Tienda A','Tienda B',[...branches,{...branches[0],id:'c'}],warehouses)).toBe('unknown');
 });
});
