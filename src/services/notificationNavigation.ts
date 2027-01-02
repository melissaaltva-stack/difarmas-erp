import type {Module} from '../domain/types';
import type {FarmiAlert} from './notificationService';
export type NotificationRoute={module:Module;section?:'expiry'|'product'|'planner'|'orders'|'account'|'margins'|'backups'|'fiscal'|'requests'|'customers'|'catalog'|'supplierReturns';recordId?:number;lotId?:string;filter?:string};
const numericId=(value:string)=>/^\d+$/.test(value)&&Number.isSafeInteger(Number(value))&&Number(value)>0?Number(value):undefined;
export function notificationRoute(a:FarmiAlert):NotificationRoute {
 const module=a.target,base={module};
 const id=(prefix:string)=>numericId(a.id.slice(prefix.length));
 if(module==='inventario'&&a.id.startsWith('expiry:')){
  const lotId=a.id.startsWith('expiry:lot:')?a.id.slice(11):undefined;
  return {...base,section:'expiry',recordId:a.recordId??(a.id.startsWith('expiry:p:')?id('expiry:p:'):undefined),lotId,filter:a.priority==='Crítica'?'expired':'6months'};
 }
 if((module==='inventario'||module==='compras')&&a.id.startsWith('stock:'))return {...base,section:module==='compras'?'planner':'product',recordId:id('stock:')};
 if(module==='inteligencia_360'&&a.id.startsWith('margin:'))return {...base,section:'margins',recordId:id('margin:')};
 if(module==='pedidos'&&a.id.startsWith('order:'))return {...base,section:'orders',recordId:id('order:')};
 if(module==='cuentas_cobrar'&&a.id.startsWith('receivable:'))return {...base,section:'account',recordId:id('receivable:')};
 if(module==='cuentas_pagar'&&a.id.startsWith('payable:'))return {...base,section:'account',recordId:id('payable:')};
 if(module==='configuracion'&&a.id==='backup')return {...base,section:'backups'};
 if(module==='configuracion'&&a.id.startsWith('fiscal:'))return {...base,section:'fiscal'};
 if(module==='tienda_online'){
  if(a.id==='store:customer_approvals')return {...base,section:'customers'};
  if(a.id==='store:promotions_expiring')return {...base,section:'catalog'};
  if(a.id==='store:new_requests')return {...base,section:'requests',filter:'Pendiente'};
  if(a.id==='store:review_requests')return {...base,section:'requests',filter:'En revisión'};
  if(a.id==='store:dispatch_pending'||a.id==='store:delivery_pending')return {...base,section:'requests',filter:'Atendida'};
 }
 return base;
}
