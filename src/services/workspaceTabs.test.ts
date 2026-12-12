import {describe,it,expect} from 'vitest';
import {addWorkspaceTab,removeWorkspaceTab} from './workspaceTabs';
import type {Module} from '../domain/types';
describe('internal Farmi workspaces',()=>{
 const five:Module[]=['dashboard','ventas','inventario','compras','facturacion_estandar'];
 it('opens each module once and keeps its position',()=>{expect(addWorkspaceTab(['dashboard'],'inventario')).toEqual(['dashboard','inventario']);expect(addWorkspaceTab(five,'ventas')).toBe(five);});
 it('never evicts a draft when the five-tab limit is reached',()=>{expect(addWorkspaceTab(five,'clientes')).toBeNull();expect(five).toHaveLength(5);});
 it('closes an inactive tab without changing the active one',()=>{expect(removeWorkspaceTab(five,'ventas','compras')).toEqual({tabs:['dashboard','ventas','inventario','facturacion_estandar'],active:'ventas'});});
 it('selects a neighboring tab when the active one closes',()=>{expect(removeWorkspaceTab(five,'inventario','inventario').active).toBe('compras');expect(removeWorkspaceTab(five,'facturacion_estandar','facturacion_estandar').active).toBe('compras');});
 it('keeps at least one open workspace',()=>{expect(removeWorkspaceTab(['ventas'],'ventas','ventas')).toEqual({tabs:['ventas'],active:'ventas'});});
});
