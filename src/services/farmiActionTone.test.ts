import {describe,expect,it} from 'vitest';
import {resolveFarmiActionTone,EXECUTIVE_ACTION_PALETTE} from './farmiActionTone';
import {createElement} from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import {FarmiButton} from '../components/FarmiButton';

describe('Farmi executive action tones',()=>{
 const cases=[
  ['Nuevo producto','confirm'],['Nueva compra','confirm'],['Guardando…','confirm'],['Guardar e imprimir','confirm'],['Confirmar cobro','confirm'],['Cobrar','confirm'],['Recibir mercancía','confirm'],['Registrar salida','confirm'],['Facturar pedidos seleccionados','confirm'],['Reactivar producto','confirm'],
  ['Editar cliente','edit'],['Actualizar proveedor','edit'],['Asignar ubicación (2)','edit'],['Abrir para editar','edit'],
  ['Descargar PDF','export'],['Más formatos de descarga','export'],['Guardar PDF','export'],['Exportar CSV','export'],['Compartir PDF','export'],['Enviar por correo','export'],
  ['Imprimir etiquetas (1)','print'],['Estado de cuenta','print'],['Recibo','print'],['Reimprimir factura','print'],['Ver / imprimir última factura','print'],
  ['Abrir devoluciones','warning'],['Registrar devolución','warning'],['Revisar baja','warning'],['Desactivar producto','warning'],['Fraccionar producto','warning'],
  ['Cancelar','neutral'],['Cerrar devolución','neutral'],['Ver productos eliminados (1)','neutral'],['Eliminados (1)','neutral'],['Consultar saldo','neutral'],
  ['Eliminar producto','danger'],['Anular factura','danger'],['Borrar pedido','danger'],['Confirmar baja','danger'],['Rechazar','danger'],['Rechazado','danger'],
  ['Pago combinado',undefined],['Minorista',undefined],['Hoy',undefined],['Siguiente',undefined],
 ] as const;
 for(const [label,tone] of cases)it(label,()=>expect(resolveFarmiActionTone({label})).toBe(tone));
 it('does not color navigation, menu items, toggles or page controls',()=>{
  expect(resolveFarmiActionTone({label:'Nuevo',role:'tab',variant:'primary'})).toBeUndefined();
  expect(resolveFarmiActionTone({label:'Descargar PDF',role:'menuitem'})).toBeUndefined();
  expect(resolveFarmiActionTone({label:'Aplicar',pressed:true})).toBeUndefined();
  expect(resolveFarmiActionTone({label:'Ir a página 1',className:'secondary pager-segment'})).toBeUndefined();
  expect(resolveFarmiActionTone({label:'Desactivar Producto',pressed:true})).toBe('warning');
  expect(resolveFarmiActionTone({label:'Guardar',actionTone:'none'})).toBeUndefined();
 });
 it('explicit operation tones override temporary labels; danger and primary fallback preserve meaning',()=>{
  expect(resolveFarmiActionTone({label:'Preparando…',actionTone:'export',variant:'primary'})).toBe('export');
  expect(resolveFarmiActionTone({label:'Quitar',variant:'danger'})).toBe('danger');
  expect(resolveFarmiActionTone({label:'Operación',variant:'primary'})).toBe('confirm');
  expect(resolveFarmiActionTone({label:'Abrir PED-1',className:'icon-button action-edit'})).toBe('edit');
 });
 it('works for text, icon-only accessible labels and nested labels without losing native semantics',()=>{
  const nested=renderToStaticMarkup(createElement(FarmiButton,{type:'submit',variant:'primary'},createElement('span',null,'Guardar cambios')));
  expect(nested).toContain('data-farmi-action="confirm"');expect(nested).toContain('type="submit"');
  const icon=renderToStaticMarkup(createElement(FarmiButton,{size:'icon','aria-label':'Editar producto',disabled:true},createElement('svg')));
  expect(icon).toContain('data-farmi-action="edit"');expect(icon).toContain('disabled=""');
  expect(renderToStaticMarkup(createElement(FarmiButton,{role:'menuitem'},'Imprimir'))).not.toContain('data-farmi-action');
 });
 it('D2 colors preserve legibility with white foreground and no purple',()=>{
  expect(EXECUTIVE_ACTION_PALETTE).toEqual({confirm:'#0c5144',edit:'#244575',export:'#126576',print:'#345062',warning:'#784711',neutral:'#4b5563',danger:'#982730'});
  const luminance=(hex:string)=>hex.slice(1).match(/.{2}/g)!.map(v=>parseInt(v,16)/255).map(v=>v<=.04045?v/12.92:((v+.055)/1.055)**2.4).reduce((sum,v,i)=>sum+v*[.2126,.7152,.0722][i],0);
  for(const color of Object.values(EXECUTIVE_ACTION_PALETTE))expect(1.05/(luminance(color)+.05)).toBeGreaterThanOrEqual(4.5);
 });
});
