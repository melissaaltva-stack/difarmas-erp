import type {Module} from '../domain/types';
export const WORKSPACE_LIMIT=5;
export function addWorkspaceTab(tabs:Module[],module:Module):Module[]|null {
 if(tabs.includes(module))return tabs;
 if(tabs.length>=WORKSPACE_LIMIT)return null;
 return [...tabs,module];
}
export function removeWorkspaceTab(tabs:Module[],active:Module,module:Module):{tabs:Module[];active:Module}{
 const index=tabs.indexOf(module);
 if(index<0||tabs.length<=1)return {tabs,active};
 const remaining=tabs.filter(tab=>tab!==module);
 return {tabs:remaining,active:active===module?remaining[Math.min(index,remaining.length-1)]:active};
}
