import {describe,it,expect} from 'vitest';
import {moduleTone} from './moduleTones';
describe('Farmi monochromatic module families',()=>{
 it('assigns distinct tonal identities to the daily operations',()=>{
  const modules=['dashboard','notificaciones','ventas','facturacion','inventario','clientes','compras'];
  expect(new Set(modules.map(moduleTone)).size).toBe(modules.length);
 });
 it('uses the same tonal identity for submenu and workspace routes',()=>{
  for(const module of ['facturacion_estandar','pedidos','cotizaciones','redes_sociales'])expect(moduleTone(module)).toBe(moduleTone('facturacion'));
  for(const module of ['proveedores','purchase-new','purchase-list'])expect(moduleTone(module)).toBe(moduleTone('compras'));
  expect(moduleTone('finance-cierre')).toBe(moduleTone('finanzas'));
  expect(moduleTone('product:1')).toBe(moduleTone('inventario'));
  expect(moduleTone('customer:2')).toBe(moduleTone('clientes'));
  expect(moduleTone('farmi_doctor')).toBe(moduleTone('asistente_ia'));
 });
});
