import {describe,it,expect} from 'vitest';
import type {ErpSettings,SaleRecord} from '../domain/types';
import {layoutFor,saveLayout,renderLayoutHtml,exampleData,standardData} from './printLayout';
const settings:ErpSettings={businessName:'Prueba',businessSubtitle:'',rtn:'',phone:'',email:'',address:'',primaryColor:'#168568',currency:'HNL',templates:[],users:[]};
describe('Editable print layout',()=>{
 it('generates a complete preview and escapes custom text',()=>{const l=layoutFor(settings,'standard');l.fields.find(f=>f.binding==='title')!.text='<script>test</script>';const html=renderLayoutHtml(l,exampleData(settings,'standard'),true);expect(html).toContain('EJEMPLO-001');expect(html).toContain('L 130.00');expect(html).toContain('&lt;script&gt;');expect(html).not.toContain('<script>');});
 it('preserves required fields and independent formats',()=>{const l=layoutFor(settings,'standard');l.fields=l.fields.filter(f=>f.binding!=='total');l.paper='carta';const next=saveLayout(settings,'standard',l);expect(layoutFor(next,'standard').fields.some(f=>f.binding==='total'&&f.visible)).toBe(true);expect(next.standardPrintFormat?.paperSize).toBe('carta');expect(layoutFor(next,'pos-ticket').paper).toBe('ticket');expect(settings.documentLayouts).toBeUndefined();});
 it('prints real values rather than preview data',()=>{const l=layoutFor(settings,'standard');const sale={id:1,date:'2026-12-02',invoiceNumber:'REAL-001',customer:'Cliente real',total:99,discountTotal:1,taxTotal:10,payment:'Efectivo',items:[]} as unknown as SaleRecord;const html=renderLayoutHtml(l,standardData(sale,settings));expect(html).toContain('REAL-001');expect(html).toContain('Cliente real');expect(html).not.toContain('EJEMPLO-001');expect(html).toContain('No constituye una factura fiscal');});
});
