import {describe,it,expect} from 'vitest';
import {buildDocumentHistory} from './documentHistory';
import type {SaleRecord,OrderRecord,CartItem} from '../domain/types';
const pos:SaleRecord={id:1,date:'2026-12-10T12:00:00Z',type:'minorista',invoiceNumber:'POS-001',customer:'Clínica Norte',payment:'Efectivo',total:100,cost:50,profit:50,items:[]};
const standard:SaleRecord={...pos,id:2,date:'2026-12-11T12:00:00Z',type:'factura_estandar',invoiceNumber:'EST-002'};
const order:OrderRecord={id:1,date:'2026-12-12T12:00:00Z',updatedAt:'2026-12-12T12:00:00Z',number:'PED-001',status:'Facturado',invoiceId:2,customer:'Cliente Sur',total:100,items:[{id:7,name:'Ácido fólico',qty:1,price:100} as CartItem]};
describe('unified document history',()=>{
 it('keeps orders and invoices distinct even with identical IDs and sorts chronologically',()=>{const rows=buildDocumentHistory([pos,standard],[order],'all','','','');expect(rows.map(r=>r.key)).toEqual(['order:1','invoice:2','invoice:1']);expect(rows[0].status).toBe('Facturado');expect(rows[1].source).toBe('Factura estándar');});
 it('filters both kinds and respects dates and normalized product names',()=>{expect(buildDocumentHistory([pos,standard],[order],'invoice','','','')).toHaveLength(2);expect(buildDocumentHistory([pos,standard],[order],'pos','','','').map(r=>r.number)).toEqual(['POS-001']);expect(buildDocumentHistory([pos,standard],[order],'standard','','','').map(r=>r.number)).toEqual(['EST-002']);expect(buildDocumentHistory([pos,standard],[order],'all','','','acido folico').map(r=>r.number)).toEqual(['PED-001']);expect(buildDocumentHistory([pos,standard],[order],'all','2026-12-11','2026-12-11','').map(r=>r.number)).toEqual(['EST-002']);});
 it('does not include other transaction types or infer an order channel',()=>{const rows=buildDocumentHistory([{...pos,type:'otro',invoiceNumber:'OTHER'}],[order],'all','','','');expect(rows.map(r=>r.source)).toEqual(['Pedido']);});
});
