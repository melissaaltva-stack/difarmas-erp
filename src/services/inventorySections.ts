import type {Module} from '../domain/types';

// UI-only destinations. Access and ERP state always use the existing inventory permission.
export const inventorySections=[
 ['inventario','Productos','products'],
 ['inventario_lots','Lotes','lots'],
 ['inventario_kardex','Kardex FEFO','kardex'],
 ['inventario_expiry','Control de vencimientos','expiry'],
 ['inventario_movements','Historial de movimientos','movements'],
 ['inventario_transfers','Traslados','transfers'],
 ['inventario_catalogs','Configuración de catálogos','catalogs'],
 ['inventario_priority','Impulso de ventas','priority'],
 ['inventario_physical','Inventario físico','physical'],
 ['inventario_losses','Pérdidas y bajas','losses'],
 ['inventario_locations','Ubicaciones','locations'],
] as const;
export type InventorySection=typeof inventorySections[number][2];
export type WorkspaceId=Module|typeof inventorySections[number][0];
export const enabledInventorySections=inventorySections.filter(([, ,section])=>section!=='losses'||import.meta.env.VITE_FARMI_INVENTORY_LOSSES==='true');
export const inventoryDestination=(id:WorkspaceId)=>inventorySections.find(([key])=>key===id);
export function workspaceModule(id:WorkspaceId):Module{
 return id.startsWith('inventario_')?'inventario':id as Module;
}
