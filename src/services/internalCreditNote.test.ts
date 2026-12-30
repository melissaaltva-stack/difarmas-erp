import {describe,it,expect} from 'vitest';
import {creditRemaining,pendingInternalCreditAttempt,internalCreditAttemptKey,creditCanRestock,prepareInternalCredit,internalCreditRecord,confirmedInternalCredit,internalCreditHtml} from './internalCreditNote';
import type {SaleRecord,Receivable} from '../domain/types';
const sale:SaleRecord={id:1,invoiceNumber:'F-1',date:'2026-12-29T12:00:00Z',type:'factura_estandar',customer:'Cliente ficticio',payment:'Crédito',total:230,taxTotal:30,cost:80,profit:120,items:[{productId:5,productName:'Producto <prueba>',qty:2,unitPrice:100,unitCost:40,revenue:200,cost:80,profit:120,category:'',laboratory:'',taxPercent:15,taxAmount:30,lineTotal:230}]};
const receivable={id:10,saleId:1,total:230,paid:50,customer:'Cliente ficticio'} as Receivable;
const selection={5:{quantity:1,returnToStock:true}};
describe('nota de crédito interna por devolución vinculada',()=>{
 it('uses the original 15% ISV, reduces only unpaid debt, and creates one existing adjustment',()=>{
  const a=internalCreditRecord(sale,[],selection,'devolución',101,'2026-12-29T13:00:00Z',receivable);
  expect(a).toMatchObject({saleId:1,invoiceNumber:'F-1',type:'Devolución parcial',netAmount:100,taxAmount:15,amount:115,debtReduction:115,cashRefund:0,refundPending:0});
  expect(a.items[0]).toMatchObject({quantity:1,returnToStock:true,netAmount:100,taxAmount:15});expect(creditRemaining(sale,[a],5)).toBe(1);
  expect(confirmedInternalCredit(sale,a,[a])).toBe(true);
  expect(internalCreditHtml(sale,a,[a],'Farmacia')).toContain('Documento interno, no fiscal');
  expect(internalCreditHtml(sale,a,[a],'Farmacia')).toContain('Producto &lt;prueba&gt;');
  expect(()=>internalCreditHtml(sale,a,[],'Farmacia')).toThrow();
 });
 it('separates a paid excess from debt; cash requires an actual cash reimbursement in the UI',()=>{
  const a=prepareInternalCredit(sale,[],{5:{quantity:2,returnToStock:false}},{...receivable,paid:200});
  expect(a).toMatchObject({type:'Devolución total',amount:230,debtReduction:30,cashRefund:0,refundPending:200});
  expect(prepareInternalCredit({...sale,payment:'Efectivo'},[],selection)).toMatchObject({cashRefund:115,refundPending:0});
  expect(prepareInternalCredit({...sale,payment:'Transferencia'},[],selection)).toMatchObject({cashRefund:0,refundPending:115});
 });
 it('keeps only an unresolved attempt blocked until the same ID is confirmed',()=>{
  const a=internalCreditRecord(sale,[],selection,'prueba',101,'2026-12-29T13:00:00Z',receivable);
  const store={getItem:(key:string)=>key===internalCreditAttemptKey('u',1)?'101':null};
  expect(pendingInternalCreditAttempt(store,'u',1,[])).toBe(101);
  expect(pendingInternalCreditAttempt(store,'u',1,[a])).toBeNull();
  expect(pendingInternalCreditAttempt(store,'u',2,[])).toBeNull();
 });
 it('never offers restock for expired, archived, or untraceable lots',()=>{
  const product={id:5,expiry:'2026-12-30'} as import('../domain/types').Product;
  const lot={id:'L-1',productId:5,expiry:'2026-12-30'} as import('../domain/types').InventoryLot;
  const allocated={...sale,lotAllocations:[{lotId:'L-1',lotCode:'L-1',expiry:lot.expiry,quantity:2,unitCost:40}]};
  expect(creditCanRestock(allocated,5,[product],[lot],[5],'2026-12-29')).toBe(true);
  expect(creditCanRestock(allocated,5,[product],[{...lot,expiry:'2026-12-28'}],[5],'2026-12-29')).toBe(false);
  expect(creditCanRestock(allocated,5,[product],[],[5],'2026-12-29')).toBe(false);
  expect(creditCanRestock(sale,5,[{...product,expiry:'2026-12-28'}],[],[],'2026-12-29')).toBe(false);
 });
 it('blocks missing tax detail, prior unmatched account notes, excess and already cancelled invoices',()=>{
  expect(()=>prepareInternalCredit({...sale,taxTotal:undefined},[],selection,receivable)).toThrow(/ISV/);
  expect(()=>prepareInternalCredit(sale,[],selection,{...receivable,creditNotes:1})).toThrow(/conciliación/);
  expect(()=>prepareInternalCredit(sale,[],{5:{quantity:3,returnToStock:true}},receivable)).toThrow(/cantidad/);
  const a=internalCreditRecord(sale,[],selection,'prueba',101,'2026-12-29T13:00:00Z',receivable);
  expect(()=>prepareInternalCredit(sale,[a],{5:{quantity:2,returnToStock:true}},receivable)).toThrow(/cantidad/);
  expect(()=>prepareInternalCredit(sale,[{...a,type:'Anulación'}],selection,receivable)).toThrow(/anulada/);
  expect(confirmedInternalCredit(sale,{...a,taxAmount:0},[a])).toBe(false);
  expect(()=>internalCreditRecord(sale,[a],selection,'prueba',101,'2026-12-29T13:00:00Z',receivable)).toThrow();
 });
});
