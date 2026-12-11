import type {MissingProductRequest} from '../domain/types';

export type DemandGroup={key:string;name:string;presentation:string;requests:number;quantity:number;last:string;pending:number;notes:string;status:MissingProductRequest['status']|'Mixto';items:MissingProductRequest[]};
export const demandStatusLabel=(status:DemandGroup['status'])=>status==='Pendiente'?'Pendiente de compra':status==='Mixto'?'Estados mixtos':status;
const normalized=(value:string)=>value.trim().replace(/\s+/g,' ').toLocaleLowerCase('es-HN');
export function groupDemandRequests(requests:readonly MissingProductRequest[]):DemandGroup[]{
 const groups=new Map<string,MissingProductRequest[]>();
 for(const request of requests){
  const key=JSON.stringify([normalized(request.name),normalized(request.presentation??'')]);
  const items=groups.get(key);if(items)items.push(request);else groups.set(key,[request]);
 }
 return [...groups].map(([key,items]):DemandGroup=>{
  items.sort((a,b)=>b.requestedAt.localeCompare(a.requestedAt)||b.id-a.id);
  const latest=items[0],states=new Set(items.map(item=>item.status));
  return {key,name:latest.name,presentation:latest.presentation,requests:items.length,quantity:items.reduce((sum,item)=>sum+item.quantity,0),last:latest.requestedAt,pending:items.filter(item=>item.status==='Pendiente').length,notes:[...new Set(items.map(item=>item.notes?.trim()).filter(Boolean))].join(' · ')||'—',status:states.size===1?latest.status:'Mixto',items};
 }).sort((a,b)=>b.requests-a.requests||b.quantity-a.quantity||b.last.localeCompare(a.last)||a.name.localeCompare(b.name,'es'));
}
