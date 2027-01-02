import type {FarmiAlert} from './notificationService';
import {notificationRoute,type NotificationRoute} from './notificationNavigation';
export type ToastKind='success'|'warning'|'error'|'info';
export type AlertToast={id:string;kind:ToastKind;title:string;description:string;target?:FarmiAlert['target'];route?:NotificationRoute;sources?:string[]};
export const alertKey=(a:FarmiAlert)=>JSON.stringify([a.id,a.version]);
export const MAX_FLOATING_ALERTS=4;
export const FLOATING_FEEDBACK_EVENT='farmi:operation-feedback';
/** For actions outside the ERP snapshot persistence flow. Do not announce a remote save before confirmation. */
export function publishFloatingFeedback(kind:ToastKind,title:string,description:string){
 if(typeof window==='undefined')return;
 const toast:AlertToast={id:JSON.stringify([kind,title,description]),kind,title,description};
 window.dispatchEvent(new CustomEvent<AlertToast>(FLOATING_FEEDBACK_EVENT,{detail:toast}));
}
const rank:Record<ToastKind,number>={error:0,success:1,warning:2,info:3};
export function alertKind(a:FarmiAlert):ToastKind{
 if(a.priority==='Crítica')return 'error';
 if(a.id.startsWith('expiry:')&&a.priority==='Media')return 'info';
 return a.priority==='Alta'||a.id.startsWith('stock:')||a.id.startsWith('margin:')?'warning':'info';
}
export function batchFloatingAlerts(rows:FarmiAlert[],seen:Set<string>):AlertToast[]{
 const groups=new Map<string,FarmiAlert[]>();
 for(const a of rows){const key=alertKey(a);if(seen.has(key)||a.id==='sync')continue;seen.add(key);const route=notificationRoute(a);const group=JSON.stringify([alertKind(a),a.title,a.target,route.section,route.filter]);const list=groups.get(group)??[];list.push(a);groups.set(group,list);}
 return [...groups.values()].map(list=>{
  const first=list[0],kind=alertKind(first),sources=list.map(alertKey);
  const route=notificationRoute(first);if(list.length>1){delete route.recordId;delete route.lotId;}
  return {id:'alert:'+sources[0],kind,title:first.title,description:list.length===1?first.description:list.length+' avisos',target:first.target,route,sources};
 }).sort((a,b)=>rank[a.kind]-rank[b.kind]).slice(0,3);
}
export function enqueueFloatingAlerts(current:AlertToast[],incoming:AlertToast[]):AlertToast[]{
 const combined=new Map<string,AlertToast>();for(const t of [...incoming].reverse())if(!combined.has(t.id))combined.set(t.id,t);for(const t of current)if(!combined.has(t.id))combined.set(t.id,t);
 return [...combined.values()].sort((a,b)=>rank[a.kind]-rank[b.kind]).slice(0,MAX_FLOATING_ALERTS);
}
