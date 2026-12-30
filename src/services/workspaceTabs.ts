import type {Module,InventorySection} from '../domain/types';
export const WORKSPACE_LIMIT=5;
// Products retains the historical module key; other inventory sections have
// distinct tab identities but share the underlying inventory permissions.
export type WorkspaceKey=Module|`inventario:${Exclude<InventorySection,'inventory'>}`;
export const inventoryWorkspace=(section:InventorySection):WorkspaceKey=>section==='inventory'?'inventario':`inventario:${section}`;
export function workspaceInventorySection(key:WorkspaceKey):InventorySection|undefined {
 if(key==='inventario')return 'inventory';
 return key.startsWith('inventario:')?key.slice('inventario:'.length) as InventorySection:undefined;
}
export function workspaceModule(key:WorkspaceKey):Module{
 return workspaceInventorySection(key)?'inventario':key as Module;
}
// Legacy CRM links resolve to the one customer directory; keep the old
// permission identifier separate from navigation.
export function canonicalWorkspace(module:Module):Exclude<Module,'crm_comercial'>{return module==='crm_comercial'?'clientes':module;}
export function canonicalWorkspaceKey(key:WorkspaceKey):WorkspaceKey{
 return workspaceInventorySection(key)?key:canonicalWorkspace(workspaceModule(key));
}
// Dashboard is the home screen, never a document workspace or a limit slot.
export function addWorkspaceTab(tabs:WorkspaceKey[],module:WorkspaceKey,limit=WORKSPACE_LIMIT):WorkspaceKey[]|null {
 if(module==='dashboard'||tabs.includes(module))return tabs;
 if(tabs.length>=limit)return null;
 return [...tabs,module];
}
export function removeWorkspaceTab(tabs:WorkspaceKey[],active:WorkspaceKey,module:WorkspaceKey,home?:WorkspaceKey):{tabs:WorkspaceKey[];active:WorkspaceKey}{
 const index=tabs.indexOf(module);
 if(index<0||(tabs.length<=1&&!home))return {tabs,active};
 const remaining=tabs.filter(tab=>tab!==module);
 return {tabs:remaining,active:active===module?(remaining[Math.min(index,remaining.length-1)]??home??active):active};
}

// Reorder only open identities. Never activate, close, or create a workspace.
export function moveWorkspaceTab(tabs:WorkspaceKey[],source:WorkspaceKey,target:WorkspaceKey,position:'before'|'after'):WorkspaceKey[]{
 if(source===target||!tabs.includes(source)||!tabs.includes(target))return tabs;
 const next=tabs.filter(tab=>tab!==source);
 const index=next.indexOf(target)+(position==='after'?1:0);
 next.splice(index,0,source);
 return next.every((tab,i)=>tab===tabs[i])?tabs:next;
}
