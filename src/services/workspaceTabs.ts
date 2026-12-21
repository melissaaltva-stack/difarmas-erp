import type {Module} from '../domain/types';
export const WORKSPACE_LIMIT=5;
// Legacy CRM links resolve to the one customer directory; keep the old
// permission identifier separate from navigation.
export function canonicalWorkspace(module:Module):Exclude<Module,'crm_comercial'>{return module==='crm_comercial'?'clientes':module;}
// Dashboard is the home screen, never a document workspace or a limit slot.
export function addWorkspaceTab(tabs:Module[],module:Module,limit=WORKSPACE_LIMIT):Module[]|null {
 if(module==='dashboard'||tabs.includes(module))return tabs;
 if(tabs.length>=limit)return null;
 return [...tabs,module];
}
export function removeWorkspaceTab(tabs:Module[],active:Module,module:Module,home?:Module):{tabs:Module[];active:Module}{
 const index=tabs.indexOf(module);
 if(index<0||(tabs.length<=1&&!home))return {tabs,active};
 const remaining=tabs.filter(tab=>tab!==module);
 return {tabs:remaining,active:active===module?(remaining[Math.min(index,remaining.length-1)]??home??active):active};
}
