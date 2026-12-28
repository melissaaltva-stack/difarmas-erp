import {describe,it,expect} from 'vitest';
import {addWorkspaceTab,removeWorkspaceTab,canonicalWorkspace,inventoryWorkspace,workspaceModule,workspaceInventorySection} from './workspaceTabs';
import type {Module} from '../domain/types';
describe('internal Farmi workspaces',()=>{
 it('normalizes legacy CRM navigation to the single customer directory',()=>{expect(canonicalWorkspace('crm_comercial')).toBe('clientes');expect(canonicalWorkspace('clientes')).toBe('clientes');expect(canonicalWorkspace('ventas')).toBe('ventas');expect(addWorkspaceTab(['clientes'],canonicalWorkspace('crm_comercial'))).toEqual(['clientes']);});
 const five:Module[]=['ventas','inventario','compras','facturacion_estandar','clientes'];
 it('opens each module once and keeps its position',()=>{expect(addWorkspaceTab([],'inventario')).toEqual(['inventario']);expect(addWorkspaceTab(five,'ventas')).toBe(five);});
 it('never creates a Dashboard tab, even at the limit',()=>{expect(addWorkspaceTab([],'dashboard')).toEqual([]);expect(addWorkspaceTab(five,'dashboard')).toBe(five);});
 it('never evicts a draft when the five-tab limit is reached',()=>{expect(addWorkspaceTab(five,'cotizaciones')).toBeNull();expect(five).toHaveLength(5);});
 it('closes an inactive tab without changing the active one',()=>{expect(removeWorkspaceTab(five,'ventas','compras')).toEqual({tabs:['ventas','inventario','facturacion_estandar','clientes'],active:'ventas'});});
 it('selects a neighboring tab when the active one closes',()=>{expect(removeWorkspaceTab(five,'inventario','inventario').active).toBe('compras');expect(removeWorkspaceTab(five,'clientes','clientes').active).toBe('facturacion_estandar');});
 it('returns home after closing the last tab when Dashboard is permitted',()=>{expect(removeWorkspaceTab(['ventas'],'ventas','ventas','dashboard')).toEqual({tabs:[],active:'dashboard'});});
 it('preserves the Dashboard when closing an inactive last tab',()=>{expect(removeWorkspaceTab(['ventas'],'dashboard','ventas','dashboard')).toEqual({tabs:[],active:'dashboard'});});
 it('keeps the final authorized module if Dashboard is not permitted',()=>{expect(removeWorkspaceTab(['rrhh'],'rrhh','rrhh')).toEqual({tabs:['rrhh'],active:'rrhh'});});
});

it('keeps inventory sections individually addressable and preserves the module permission key',()=>{
 const products=inventoryWorkspace('inventory'),expiry=inventoryWorkspace('expiry'),physical=inventoryWorkspace('physical');
 expect(products).toBe('inventario');
 expect(expiry).not.toBe(products);
 expect(workspaceModule(expiry)).toBe('inventario');
 expect(workspaceInventorySection(expiry)).toBe('expiry');
 expect(workspaceInventorySection('ventas')).toBeUndefined();
 const tabs=addWorkspaceTab([products,expiry],physical,3)!;
 expect(tabs).toEqual([products,expiry,physical]);
 expect(addWorkspaceTab(tabs,expiry,3)).toBe(tabs);
 expect(addWorkspaceTab(tabs,inventoryWorkspace('movements'),3)).toBeNull();
 expect(removeWorkspaceTab(tabs,expiry,expiry)).toEqual({tabs:[products,physical],active:physical});
});
