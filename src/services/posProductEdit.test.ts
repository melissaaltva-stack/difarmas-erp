import {describe,it,expect} from 'vitest';
import {canPosEditProduct,eligibleForPosProductEdit,normalizePosProductEdit,mergePosProductEdit,posProductEditFromForm} from './posProductEdit';
import type {Product} from '../domain/types';
const product:Product={id:1,name:'Original',code:'A',category:'Medicamentos',laboratory:'Lab',presentation:'Caja',cost:5,retail:10,wholesale:8,stock:6,minStock:2,expiry:'2099-01-01',lot:'L1',supplier:'Proveedor'};
const active={farmi_active:true,farmi_role:'Ventas',farmi_permissions:['ventas']};
describe('permisos específicos de edición en POS',()=>{
 it('es opt-in para ventas y por defecto habilitado para administrador, revocable incluso para este',()=>{
  expect(canPosEditProduct(active)).toBe(false);
  expect(canPosEditProduct({...active,farmi_pos_edit_product:true})).toBe(true);
  expect(canPosEditProduct({...active,farmi_pos_edit_product:'true'})).toBe(false);
  expect(canPosEditProduct({...active,farmi_role:'Administrador'})).toBe(true);
  expect(canPosEditProduct({...active,farmi_role:'Administrador',farmi_pos_edit_product:false})).toBe(false);
 });
 it('deniega inactivos, lectura, roles ajenos y vendedores sin módulo POS',()=>{
  for(const metadata of [{...active,farmi_active:false},{...active,farmi_role:'Solo lectura'},{...active,farmi_role:'Compras'},{...active,farmi_permissions:['clientes']}])expect(canPosEditProduct({...metadata,farmi_pos_edit_product:true})).toBe(false);
  expect(eligibleForPosProductEdit('Supervisor',['ventas'])).toBe(true);
 });
});
describe('edición de catálogo desde POS',()=>{
 it('extracts only allowed changes from the original full inventory editor, never stock, lot, cost or tax',()=>{
   const form={...product,name:'Nuevo',retail:12,stock:0,cost:99,expiry:'2030-01-01',taxRate:18,archivedAt:'2026-01-01'};
   expect(posProductEditFromForm(product,form)).toEqual({name:'Nuevo',retail:12});
   expect(posProductEditFromForm(product,{...product,activeIngredientDetails:[]})).toEqual({});
   expect(()=>posProductEditFromForm(product,{...product,retail:-1})).toThrow();
 });

 it('solo admite descripción, código, laboratorio, categoría, presentación y precios normales',()=>{
  const patch=normalizePosProductEdit(product,{name:' Nuevo ',code:' B ',retail:12});
  expect(patch).toEqual({name:'Nuevo',code:'B',retail:12});
  expect(mergePosProductEdit(product,patch)).toEqual({...product,name:'Nuevo',code:'B',retail:12});
  for(const patch of [{stock:0},{cost:0},{expiry:'2030-01-01'},{taxRate:18},{id:2},{promotion:undefined}])expect(()=>normalizePosProductEdit(product,patch)).toThrow();
 });
 it('rechaza datos inválidos, duplicados de código y precios protegidos por promoción',()=>{
  for(const patch of [{name:' '},{retail:0},{wholesale:1.234},{retail:NaN},{code:'x'.repeat(121)}])expect(()=>normalizePosProductEdit(product,patch)).toThrow();
  expect(()=>normalizePosProductEdit(product,{code:' b '},[{...product,id:2,code:'B'}])).toThrow();
  expect(()=>normalizePosProductEdit({...product,promotion:{name:'Promo',active:true,type:'price',price:8,startsAt:'2026-01-01',endsAt:'2099-01-01'}},{retail:7})).toThrow();
 });
});
