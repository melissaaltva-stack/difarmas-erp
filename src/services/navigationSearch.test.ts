import {describe,expect,it} from 'vitest';
import {searchNavigation,normalizeNavigationText} from './navigationSearch';
const items=[{id:'pos',title:'Ventas / POS',group:'Operación',keywords:'caja cobrar'},{id:'invoice',title:'Facturación estándar',group:'Operación',keywords:'factura emitir'},{id:'finance',title:'Ventas registradas',group:'Finanzas'},{id:'inventory',title:'Inventario',group:'Operación',keywords:'stock lotes vencimientos'}];
describe('UX module search',()=>{
 it('ignores Spanish accents and case',()=>{expect(normalizeNavigationText(' FACTURACIÓN ')).toBe('facturacion');expect(searchNavigation(items,'facturacion estandar').map(x=>x.id)).toEqual(['invoice']);});
 it('finds operational synonyms and multiple words',()=>{expect(searchNavigation(items,'cobrar caja').map(x=>x.id)).toEqual(['pos']);expect(searchNavigation(items,'stock lotes').map(x=>x.id)).toEqual(['inventory']);});
 it('preserves default order and prioritizes exact titles',()=>{expect(searchNavigation(items,'').map(x=>x.id)).toEqual(items.map(x=>x.id));expect(searchNavigation(items,'ventas registradas')[0].id).toBe('finance');});
 it('matches plural queries against singular synonyms',()=>{const singular=[{id:'inventory',title:'Inventario',group:'Operación',keywords:'producto stock lote vencimiento'},{id:'invoice',title:'Facturación estándar',group:'Operación',keywords:'factura emitir'}];expect(searchNavigation(singular,'lotes vencimientos').map(x=>x.id)).toEqual(['inventory']);expect(searchNavigation(singular,'facturas').map(x=>x.id)).toEqual(['invoice']);});
 it('never invents inaccessible or unmatched items',()=>{expect(searchNavigation(items.slice(0,1),'inventario')).toEqual([]);expect(searchNavigation(items,'sin coincidencia')).toEqual([]);});
});
