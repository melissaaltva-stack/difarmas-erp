import {describe,it,expect} from 'vitest';
import {renderToStaticMarkup} from 'react-dom/server';
import {IssuedDocumentSheet} from './IssuedDocumentSheet';
import {invoiceHistoryRow,buildDocumentHistory} from '../services/documentHistory';
import type {ErpSettings,SaleRecord,OrderRecord} from '../domain/types';
const settings:ErpSettings={businessName:'Empresa de prueba',businessSubtitle:'',rtn:'',phone:'',address:'',email:'',primaryColor:'#168568',currency:'HNL',templates:[],users:[]};
const sale:SaleRecord={id:1,date:'2026-12-26T12:00:00Z',type:'minorista',invoiceNumber:'POS-1',total:110.4,cost:40,profit:56,payment:'Mixto',taxTotal:14.4,discountTotal:4,payments:[{method:'Efectivo',kind:'cash',amount:50,received:60},{method:'Tarjeta',kind:'other',amount:60.4,received:60.4}],posReceipt:{format:'ticket',received:120.4,change:10},items:[]};
const render=(s:SaleRecord)=>renderToStaticMarkup(<IssuedDocumentSheet row={invoiceHistoryRow(s)} settings={settings}/>);
describe('issued receipt preview',()=>{
 it('preserves the stored original total, tax, discount and payment amounts',()=>{
  const html=render(sale);
  for(const [key,amount] of [['subtotal','100.00'],['discount','4.00'],['tax','14.40'],['total','110.40'],['received','120.40'],['change','10.00']])expect(html).toMatch(new RegExp('data-total="'+key+'"[^>]*>.*?<strong>[^<]*'+amount.replace('.','\\.')+'</strong>'));
  expect(html).toContain('Efectivo</span>');expect(html).toContain('Tarjeta</span>');expect(html).toContain('50.00');expect(html).toContain('60.40');
 });
 it('does not invent a tax, discount, subtotal or payment allocation for a legacy document',()=>{
  const html=render({...sale,payment:'Crédito',taxTotal:undefined,discountTotal:undefined,payments:undefined,posReceipt:undefined});
  expect(html).not.toContain('data-total="tax"');expect(html).not.toContain('data-total="subtotal"');expect(html).not.toContain('data-total="discount"');expect(html).not.toContain('data-total="received"');
  expect(html).toContain('Desglose de impuestos y descuentos no disponible');expect(html).toContain('Crédito');
 });
 it('uses the original order total and does not display a non-reconciling tax breakdown',()=>{
  const order:OrderRecord={id:9,number:'PED-9',date:sale.date,updatedAt:sale.date,status:'Pendiente',total:75,items:[]};
  const [row]=buildDocumentHistory([],[order],'order','','','');
  const html=renderToStaticMarkup(<IssuedDocumentSheet row={row} settings={settings}/>);
  expect(html).toContain('Total del pedido');expect(html).toContain('75.00');expect(html).not.toContain('data-total="tax"');
 });
});
