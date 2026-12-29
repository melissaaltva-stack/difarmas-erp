import {describe,expect,it} from 'vitest';
import {searchNavigation,normalizeNavigationText} from './navigationSearch';
const items=[{id:'pos',title:'POS Venta',group:'Operación',keywords:'caja cobrar ventas / pos'},{id:'invoice',title:'Facturación estándar',group:'Operación',keywords:'factura emitir'},{id:'finance',title:'Ventas registradas',group:'Finanzas'},{id:'inventory',title:'Inventario',group:'Operación',keywords:'stock lotes vencimientos'}];
describe('UX module search',()=>{
 it('ignores Spanish accents and case',()=>{expect(normalizeNavigationText(' FACTURACIÓN ')).toBe('facturacion');expect(searchNavigation(items,'facturacion estandar').map(x=>x.id)).toEqual(['invoice']);});
 it('finds operational synonyms and multiple words',()=>{expect(searchNavigation(items,'cobrar caja').map(x=>x.id)).toEqual(['pos']);expect(searchNavigation(items,'stock lotes').map(x=>x.id)).toEqual(['inventory']);});
 it('finds POS Venta under the new and former labels',()=>{expect(searchNavigation(items,'POS Venta')[0].id).toBe('pos');expect(searchNavigation(items,'Ventas / POS')[0].id).toBe('pos');});
 it('preserves default order and prioritizes exact titles',()=>{expect(searchNavigation(items,'').map(x=>x.id)).toEqual(items.map(x=>x.id));expect(searchNavigation(items,'ventas registradas')[0].id).toBe('finance');});
 it('matches plural queries against singular synonyms',()=>{const singular=[{id:'inventory',title:'Inventario',group:'Operación',keywords:'producto stock lote vencimiento'},{id:'invoice',title:'Facturación estándar',group:'Operación',keywords:'factura emitir'}];expect(searchNavigation(singular,'lotes vencimientos').map(x=>x.id)).toEqual(['inventory']);expect(searchNavigation(singular,'facturas').map(x=>x.id)).toEqual(['invoice']);});
 it('never invents inaccessible or unmatched items',()=>{expect(searchNavigation(items.slice(0,1),'inventario')).toEqual([]);expect(searchNavigation(items,'sin coincidencia')).toEqual([]);});
});

import {buildNavigationRecords} from './navigationSearch';
describe('Búsqueda global de registros de Farmi',()=>{
 const products=[{id:1,code:'AUDIT-001',name:'Ácido de prueba',category:'Medicamentos',laboratory:'Prueba',presentation:'Caja'},{id:2,code:'ARCHIVED',name:'Eliminado',archivedAt:'2026-12-01'},{id:3,code:'INACTIVO',name:'Inactivo',archivedAt:'2026-12-01',archiveReason:'inactive' as const}];
 const customers=[{id:5,code:'CLI-005',name:'María Núñez',active:true,rtn:'0801'}];
 it('distingue módulos de registros, prioriza código y respeta el acceso',()=>{
  const records=buildNavigationRecords(products,customers,{inventory:true,customers:false});
  expect(records.map(x=>x.id)).toEqual(['product:1','product:3']);
  expect(searchNavigation([...items,...records],'').map(x=>x.id)).toEqual(items.map(x=>x.id));
  expect(searchNavigation([...items,...records],'audit-001')[0].id).toBe('product:1');
  expect(searchNavigation(records,'acido caja')[0].id).toBe('product:1');
  expect(searchNavigation(records,'María')).toEqual([]);
  expect(buildNavigationRecords(products,customers,{inventory:false,customers:true}).map(x=>x.id)).toEqual(['customer:5']);
 });
 it('limita registros en búsquedas amplias sin ocultar módulos autorizados',()=>{
  const records=buildNavigationRecords(Array.from({length:30},(_,id)=>({id,code:'P'+id,name:'Medicamento '+id,category:'Medicamentos'})),[],{inventory:true,customers:false});
  const result=searchNavigation([...items,...records],'inventario');
  expect(result.some(x=>x.id==='inventory')).toBe(true);
  expect(result.filter(x=>x.id.startsWith('product:')).length).toBe(12);
 });
});
