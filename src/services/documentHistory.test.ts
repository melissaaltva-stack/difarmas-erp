import {describe,it,expect} from 'vitest';
import {buildDocumentHistory,buildQuoteHistory,buildAuthorizedHistory,historyFilterOptions} from './documentHistory';
import type {SaleRecord,OrderRecord,CartItem} from '../domain/types';
const pos:SaleRecord={id:1,date:'2026-12-10T12:00:00Z',type:'minorista',invoiceNumber:'POS-001',customer:'Clínica Norte',payment:'Efectivo',total:100,cost:50,profit:50,items:[]};
const standard:SaleRecord={...pos,id:2,date:'2026-12-11T12:00:00Z',type:'factura_estandar',invoiceNumber:'EST-002'};
const order:OrderRecord={id:1,date:'2026-12-12T12:00:00Z',updatedAt:'2026-12-12T12:00:00Z',number:'PED-001',status:'Facturado',invoiceId:2,customer:'Cliente Sur',total:100,items:[{id:7,name:'Ácido fólico',qty:1,price:100} as CartItem]};
describe('unified document history',()=>{
 it('keeps orders and invoices distinct even with identical IDs and sorts chronologically',()=>{const rows=buildDocumentHistory([pos,standard],[order],'all','','','');expect(rows.map(r=>r.key)).toEqual(['order:1','invoice:2','invoice:1']);expect(rows[0].status).toBe('Facturado');expect(rows[1].source).toBe('Factura estándar');});
 it('filters both kinds and respects dates and normalized product names',()=>{expect(buildDocumentHistory([pos,standard],[order],'invoice','','','')).toHaveLength(2);expect(buildDocumentHistory([pos,standard],[order],'pos','','','').map(r=>r.number)).toEqual(['POS-001']);expect(buildDocumentHistory([pos,standard],[order],'standard','','','').map(r=>r.number)).toEqual(['EST-002']);expect(buildDocumentHistory([pos,standard],[order],'all','','','acido folico').map(r=>r.number)).toEqual(['PED-001']);expect(buildDocumentHistory([pos,standard],[order],'all','2026-12-11','2026-12-11','').map(r=>r.number)).toEqual(['EST-002']);});
 it('does not include other transaction types or infer an order channel',()=>{const rows=buildDocumentHistory([{...pos,type:'otro',invoiceNumber:'OTHER'}],[order],'all','','','');expect(rows.map(r=>r.source)).toEqual(['Pedido']);});
});

it('filters quotations by their saved dates, number, customer and accent-insensitive products without mixing invoices',()=>{
 const quote={id:1,number:'COT-001',client:'Cliente Norte',date:'2026-12-10',valid:'2026-12-11',discount:0,lines:[{id:1,name:'Ácido fólico',code:'AF-1',qty:2,price:10}],notes:''};
 const other={...quote,id:2,number:'COT-002',date:'2026-12-12',valid:'2026-12-30',lines:[]};
 const rows=buildQuoteHistory([quote,other],q=>q.lines.reduce((n,l)=>n+l.price*l.qty,0),'','','','2026-12-26');
 expect(rows.map(r=>[r.key,r.status,r.total])).toEqual([['quote:2','Vigente',0],['quote:1','Vencida',20]]);
 expect(buildQuoteHistory([quote,other],()=>20,'2026-12-10','2026-12-10','acido folico','2026-12-26').map(r=>r.number)).toEqual(['COT-001']);
});

it('combines all authorized types and rejects a forged unauthorized filter',()=>{
 const quote={id:1,number:'COT-001',client:'Cliente Norte',date:'2026-12-13',valid:'2099-12-31',discount:0,lines:[],notes:''};
 const all={pos:true,standard:true,order:true,quote:true};
 expect(buildAuthorizedHistory([pos,standard],[order],[quote],all,'all','','','',()=>20).map(r=>r.key)).toEqual(['quote:1','order:1','invoice:2','invoice:1']);
 expect(buildAuthorizedHistory([pos,standard],[order],[quote],all,'quote','','','',()=>20).map(r=>r.key)).toEqual(['quote:1']);
 const restricted={pos:false,standard:true,order:false,quote:false};
 expect(historyFilterOptions(restricted).map(r=>r.value)).toEqual(['all','invoice','standard']);
 expect(buildAuthorizedHistory([pos,standard],[order],[quote],restricted,'all','','','',()=>20).map(r=>r.key)).toEqual(['invoice:2']);
 expect(buildAuthorizedHistory([pos,standard],[order],[quote],restricted,'pos','','','',()=>20)).toEqual([]);
 expect(buildAuthorizedHistory([pos,standard],[order],[quote],restricted,'quote','','','',()=>20)).toEqual([]);
});
