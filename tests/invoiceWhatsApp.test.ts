import {describe,expect,it} from 'vitest';
import type {Customer,SaleRecord} from '../src/domain/types';
import {normalizeWhatsAppPhone,invoiceWhatsAppRecipient,invoiceWhatsAppUrl,invoiceWhatsAppMessage} from '../src/services/invoiceWhatsApp';
const sale:SaleRecord={id:7,total:20,cost:1,profit:19,payment:'Efectivo',type:'minorista',date:'2026-12-25',customer:'Cliente prueba',customerRtn:'08011999001111',invoiceNumber:'FACT-123'};
const customer:Customer={id:2,name:'Cliente prueba',rtn:'08011999001111',phone:'9876-5432',active:true,creditLimit:0,notes:''};
describe('invoice WhatsApp recipient',()=>{
 it('normalizes local Honduras phones, full 504 and explicit international numbers',()=>{
  expect(normalizeWhatsAppPhone(' 9876-5432 ')).toBe('50498765432');
  expect(normalizeWhatsAppPhone('+504 (9876) 5432')).toBe('50498765432');
  expect(normalizeWhatsAppPhone('50498765432')).toBe('50498765432');
  expect(normalizeWhatsAppPhone('+1 (202) 555-0100')).toBe('12025550100');
 });
 it('rejects ambiguous, invalid and injected numbers',()=>{
  for(const number of ['','00000000','123','+504123','+00012345678','442079460001','98765432?text=x','9876 abc 5432','98765432 / 87654321','+1234567890123456','000000000000000'])expect(normalizeWhatsAppPhone(number)).toBe('');
 });
 it('uses the saved invoice contact before a subsequently changed customer phone',()=>{
  expect(invoiceWhatsAppRecipient({...sale,customerPhone:'8765-4321'},[customer])).toEqual({phone:'50487654321',source:'factura'});
  expect(invoiceWhatsAppRecipient({...sale,posReceipt:{format:'ticket',customerPhone:'8765-4321'}},[customer])).toEqual({phone:'50487654321',source:'factura'});
 });
 it('resolves exactly one active customer with matching identity',()=>{
  expect(invoiceWhatsAppRecipient(sale,[customer])).toEqual({phone:'50498765432',source:'cliente'});
  expect(invoiceWhatsAppRecipient(sale,[customer,{...customer,id:3,phone:'87654321'}])).toEqual({phone:'',source:null});
  expect(invoiceWhatsAppRecipient(sale,[{...customer,active:false}])).toEqual({phone:'',source:null});
  expect(invoiceWhatsAppRecipient(sale,[{...customer,rtn:'08019999999999'}])).toEqual({phone:'',source:null});
  expect(invoiceWhatsAppRecipient({...sale,customer:'Consumidor final'},[customer])).toEqual({phone:'',source:null});
 });
 it('never silently replaces an invalid recorded phone',()=>{
  expect(invoiceWhatsAppRecipient({...sale,customerPhone:'999'},[customer])).toEqual({phone:'',source:null});
 });
 it('generates a chat-only URL with generic text and no invoice data',()=>{
  const url=new URL(invoiceWhatsAppUrl('9876-5432'));
  expect(url.origin).toBe('https://wa.me');expect(url.pathname).toBe('/50498765432');
  expect(url.searchParams.get('text')).toBe(invoiceWhatsAppMessage);
  expect(url.href).not.toContain(sale.invoiceNumber);
  expect(invoiceWhatsAppUrl('bad')).toBe('');
 });
});
