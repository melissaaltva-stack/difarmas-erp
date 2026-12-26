import {describe,it,expect} from 'vitest';
import type {ErpSettings,SaleRecord} from '../domain/types';
import {designStyle,designMargins,printStyleCss} from './documentDesign';
import {readDocumentDesign,writeDocumentDesign} from '../components/DocumentDesigner';
import {buildInvoicePrintHtml} from '../components/StandardInvoice';
const settings:ErpSettings={businessName:'Empresa de prueba',businessSubtitle:'',phone:'',email:'',address:'',rtn:'',primaryColor:'#168568',currency:'HNL',templates:[],users:[]};
const sale={id:1,invoiceNumber:'PRUEBA-001',date:'2026-12-02',customer:'Cliente de prueba',total:100,discountTotal:5,taxTotal:10,payment:'Efectivo',items:[]} as unknown as SaleRecord;
describe('Document designer',()=>{
 it('keeps existing settings unchanged and saves each format independently',()=>{const d=readDocumentDesign(settings,'standard');const next=writeDocumentDesign(settings,'standard',{...d,title:'Factura personalizada',paperSize:'carta'});expect(next.standardPrintFormat?.paperSize).toBe('carta');expect(settings.standardPrintFormat).toBeUndefined();const pos=writeDocumentDesign(next,'pos-ticket',{...readDocumentDesign(next,'pos-ticket'),footer:'Ticket personalizado'});expect(pos.standardPrintFormat?.title).toBe('Factura personalizada');expect(pos.invoicePrintFormats?.ticket.footer).toBe('Ticket personalizado');expect(pos.invoicePrintFormats?.carta.title).toBe('FACTURA');});
 it('uses independently saved designs for two accounts in the designer and actual print HTML',()=>{
  const accountA=writeDocumentDesign(structuredClone(settings),'standard',{...readDocumentDesign(settings,'standard'),title:'Formato de cuenta A'});
  const accountB=writeDocumentDesign(structuredClone(settings),'standard',{...readDocumentDesign(settings,'standard'),title:'Formato de cuenta B'});
  const reloaded=JSON.parse(JSON.stringify(accountA)) as ErpSettings;
  expect(readDocumentDesign(reloaded,'standard').title).toBe('Formato de cuenta A');
  expect(buildInvoicePrintHtml(sale,reloaded)).toContain('Formato de cuenta A');
  expect(buildInvoicePrintHtml(sale,reloaded)).not.toContain('Formato de cuenta B');
  expect(buildInvoicePrintHtml(sale,accountB)).toContain('Formato de cuenta B');
  expect(settings.standardPrintFormat).toBeUndefined();
 });
 it('preserves the quote customer visibility setting',()=>{const first=readDocumentDesign(settings,'quote');const saved=writeDocumentDesign(settings,'quote',{...first,showCustomer:false});expect(saved.quotePrintFormat?.showClientData).toBe(false);expect(readDocumentDesign(saved,'quote').showCustomer).toBe(false);});
 it('uses a bounded safe typography and margins',()=>{const raw={...settings,printDesignStyles:{standard:{font:'bad;',fontSizePt:1000,headerAlign:'bad;'}}} as unknown as ErpSettings;const style=designStyle(raw,'standard');expect(style).toEqual({font:'Arial',fontSizePt:14,headerAlign:'center'});expect(designMargins(100,12)).toBe(12);expect(printStyleCss(style,'.receipt','header','.logo')).not.toContain('bad;');});
 it('prints legacy standard invoices without changing thermal paper',()=>{const html=buildInvoicePrintHtml(sale,settings);expect(html).toContain('@page{size:80mm 200mm;margin:0}');expect(html).toContain('PRUEBA-001');expect(html).toContain('No constituye una factura fiscal');});
 it('applies carta, title, footer, signatures, margins and safe escaped text to actual standard print HTML',()=>{const d=readDocumentDesign(settings,'standard');const next=writeDocumentDesign(settings,'standard',{...d,paperSize:'carta',title:'Factura <prueba>',footer:'Texto personalizado',showSignatures:true,marginsMm:12});const html=buildInvoicePrintHtml(sale,next);expect(html).toContain('size:letter portrait;margin:12mm');expect(html).toContain('Factura &lt;prueba&gt;');expect(html).toContain('Texto personalizado');expect(html).toContain('Firma autorizada');expect(html).toContain('No constituye una factura fiscal');expect(html).toContain('PRUEBA-001');});
 it('applies lateral thermal margins without adding vertical whitespace',()=>{const d=readDocumentDesign(settings,'standard');const next=writeDocumentDesign(settings,'standard',{...d,marginsMm:5});const html=buildInvoicePrintHtml(sale,next);expect(html).toContain('@page{size:80mm 200mm;margin:0}');expect(html).toContain('.receipt{width:70mm;max-width:100%;margin:0 auto;padding:0}');expect(html).not.toContain('padding:5mm 0');});
});
