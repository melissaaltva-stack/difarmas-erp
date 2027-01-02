import type {BranchConfig,WarehouseConfig} from '../domain/types';
export function inventoryTransferScope(origin:string,destination:string,branches:readonly BranchConfig[],warehouses:readonly WarehouseConfig[]):'same-branch'|'cross-branch'|'unknown'{
 const options=[...branches.filter(b=>b.active).map(b=>({label:b.name,branchId:b.id})),...warehouses.filter(w=>w.active).flatMap(w=>{
  const branch=branches.find(b=>b.id===w.branchId&&b.active);
  return branch?[{label:`${branch.name} / ${w.name}`,branchId:branch.id}]:[];
 })];
 const source=options.filter(x=>x.label===origin.trim()),target=options.filter(x=>x.label===destination.trim());
 return source.length!==1||target.length!==1?'unknown':source[0].branchId===target[0].branchId?'same-branch':'cross-branch';
}
