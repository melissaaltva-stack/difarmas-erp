import {describe,it,expect} from 'vitest';
import {decodePDFRawStream,PDFArray,PDFDocument,PDFRawStream} from 'pdf-lib';
import {invoicePdf} from './invoicePdf';
import type {SaleRecord} from '../domain/types';

describe('Customer invoice PDF',()=>{
 it('prints the recorded laboratory in the product description without exposing cost or duplicating the lab',async()=>{
  const sale={id:1,date:'2026-12-28T12:00:00Z',type:'minorista',total:20,cost:10,profit:10,payment:'Efectivo',items:[{productId:1,productName:'Producto de prueba',laboratory:'Finlay',qty:1,unitPrice:20,revenue:20},{productId:2,productName:'Producto — MK',laboratory:'MK',qty:1,unitPrice:0,revenue:0}]} as SaleRecord;
  const bytes=await invoicePdf(sale,{businessName:'Prueba',rtn:'',address:'',phone:''});
  const doc=await PDFDocument.load(bytes);
  const readable=doc.getPages().flatMap(page=>{
   const streams=page.node.Contents();
   const entries=streams instanceof PDFArray?streams.asArray().map(entry=>doc.context.lookup(entry)):[streams];
   return entries.flatMap(stream=>{
    if(!(stream instanceof PDFRawStream))return [];
    const decoded=new TextDecoder().decode(decodePDFRawStream(stream).decode());
    return [...decoded.matchAll(/<([0-9A-Fa-f]+)> Tj/g)].map(m=>String.fromCharCode(...(m[1].match(/../g)??[]).map(x=>parseInt(x,16))));
   });
  });
  expect(readable).toContain('Producto de prueba');
  expect(readable).toContain('Laboratorio: Finlay');
  expect(readable.filter(text=>text.includes('Laboratorio:'))).toHaveLength(1);
  expect(readable.join(' ')).not.toContain('Costo');
  for(const label of ['Exento','Gravado 15%','ISV 15%','Gravado 18%','ISV 18%','Importe exonerado'])expect(readable).toContain(label);
  expect(readable).toContain('Desglose no disponible en el registro original.');
 });
});
