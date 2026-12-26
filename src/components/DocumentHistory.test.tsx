import {describe,it,expect} from 'vitest';
import {renderToStaticMarkup} from 'react-dom/server';
import {DocumentHistory} from './DocumentHistory';
import {createPosHistoryReader} from '../services/posHistoryPage';
import type {ErpSettings,SaleRecord,OrderRecord} from '../domain/types';
const settings:ErpSettings={businessName:'Farmi prueba',businessSubtitle:'',rtn:'',phone:'',address:'',email:'',primaryColor:'#168568',currency:'HNL',templates:[],users:[]};
const base:SaleRecord={id:1,date:new Date().toISOString(),type:'minorista',invoiceNumber:'POS-TEST-01',customer:'Cliente',payment:'Efectivo',total:23,cost:10,profit:10,items:[]};
const order:OrderRecord={id:1,number:'PED-TEST-01',date:base.date,updatedAt:base.date,status:'Pendiente',total:15,items:[]};
describe('sales history presentation',()=>{
 it('groups document source and number in one movement column without dropping payment, status or actions',()=>{
  const html=renderToStaticMarkup(<DocumentHistory reader={createPosHistoryReader()} userId="fixture" remote={false} settings={settings} products={[]} customers={[]} sales={[base,{...base,id:2,type:'factura_estandar',invoiceNumber:'EST-TEST-02'}]} orders={[order]} onClose={()=>{}}/>);
  expect(html).toContain('>Movimiento</th>');
  expect(html.match(/class="sales-history-movement"/g)).toHaveLength(3);
  expect(html).toContain('POS-TEST-01');expect(html).toContain('EST-TEST-02');expect(html).toContain('PED-TEST-01');
  expect(html).toContain('>Efectivo</td>');expect(html).toContain('>Pendiente</span>');expect(html).toContain('aria-label="Reimprimir"');expect(html).toContain('aria-label="Ver detalle"');
 });
});
