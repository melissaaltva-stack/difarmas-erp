import {describe,expect,it} from 'vitest';
import type {CartItem,Product} from '../domain/types';
import {orderAvailability} from './orderAvailability';
const product={id:1,stock:0,name:'Producto reservado'} as Product;
const item=(qty:number,stock=5,baseUnitsPerSale=1)=>({...product,qty,stock,baseUnitsPerSale,price:20} as CartItem);
describe('order availability uses current inventory rather than draft stock',()=>{
 it('shows zero available for a stale draft, not its historical stock',()=>{
  expect(orderAvailability([product],[item(5)]).get(1)).toMatchObject({available:0,requested:5,issue:'Solicitas 5; disponibles 0.'});
 });
 it('allows only the existing order to reuse its own reservation',()=>{
  expect(orderAvailability([product],[item(5)],[item(5)]).get(1)).toMatchObject({available:5,requested:5,issue:undefined});
  expect(orderAvailability([product],[item(6)],[item(5)]).get(1)?.issue).toBe('Solicitas 6; disponibles 5.');
 });
 it('combines duplicates and different package sizes in base units',()=>{
  expect(orderAvailability([{...product,stock:6}],[item(1,5,3),item(2,5,2)]).get(1)).toMatchObject({available:6,requested:7,issue:'Solicitas 7; disponibles 6.'});
 });
 it('does not permit a missing or archived product to gain new reserved units',()=>{
  expect(orderAvailability([], [item(1)]).get(1)?.issue).toContain('no encontrado');
  expect(orderAvailability([{...product,stock:10,archivedAt:'2026-12-01'}],[item(3)],[item(2)]).get(1)).toMatchObject({available:2,requested:3,issue:'Solicitas 3; disponibles 2.'});
 });
});
