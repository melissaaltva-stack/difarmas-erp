import type {Product,InventoryLot,OrderRecord,Receivable,Payable,Module,SaleRecord,SaleAdjustmentRecord,PurchaseLogisticsRecord} from '../domain/types';
import {buildPurchaseRecommendations} from './purchaseRecommendationService';
import {estimatedSupplierLeadTimes,pendingPurchaseQuantities} from './purchasePlanner';
import {businessDateKey,receivableBalance,roundMoney} from './reportingService';
import {isExpiryDate,supplierExpiryNoticeDate} from './supplierExpiryWindow';
export type AlertPriority='Crítica'|'Alta'|'Media';
export type AlertCategory='Inventario'|'Pedidos'|'Finanzas'|'Rentabilidad'|'Sistema'|'Respaldos'|'Tienda en línea';
export type FarmiAlert={id:string;version:string;title:string;description:string;priority:AlertPriority;category:AlertCategory;target:Module;recordId?:number};
export type BackupHealth={status:'failed'|'late';version:string;description:string}|null;
export type AlertInput={products:Product[];lots:InventoryLot[];fefoIds:number[];orders:OrderRecord[];receivables:Receivable[];payables:Payable[];checkMargins:boolean;syncError:boolean;today:string;backupHealth?:BackupHealth;storeAlerts?:FarmiAlert[];fiscalAlerts?:FarmiAlert[];rotationAlerts?:FarmiAlert[]};
const moneyFormatter=new Intl.NumberFormat('es-HN',{style:'currency',currency:'HNL'});
const money=(n:number)=>moneyFormatter.format(n);
const valid=(s:string)=>/^\d{4}-\d{2}-\d{2}$/.test(s)&&Number.isFinite(Date.parse(s+'T00:00:00Z'))&&new Date(s+'T00:00:00Z').toISOString().slice(0,10)===s;
const days=(a:string,b:string)=>(Date.parse(b+'T00:00:00Z')-Date.parse(a+'T00:00:00Z'))/86400000;
/** Reuse intelligent purchases, with its normal 60-day demand, 14-day fallback
 * lead time and 7-day safety buffer. Incoming orders are informational: an
 * unreceived order cannot remove an actual or forecast stock shortage. */
export function buildRotationStockAlerts(input:{products:Product[];sales:SaleRecord[];adjustments?:SaleAdjustmentRecord[];lots?:InventoryLot[];purchaseOrders?:PurchaseLogisticsRecord[];asOf?:Date;target:'inventario'|'compras'}):FarmiAlert[]{
 const {products,sales,adjustments,lots,purchaseOrders,target}=input;
 const asOf=input.asOf??new Date();
 const leadTimes=estimatedSupplierLeadTimes(products,purchaseOrders??[],asOf);
 const incoming=pendingPurchaseQuantities(purchaseOrders??[]);
 const recommendations=buildPurchaseRecommendations(products,sales,{asOf,historyDays:60,leadTimeDays:14,targetCoverageDays:30,safetyDays:7,adaptiveCoverage:true,includeExpiryRiskForAlerts:true,leadTimeByProduct:leadTimes,adjustments,lots});
 const fmt=(n:number)=>n.toLocaleString('es-HN',{maximumFractionDigits:2});
 const result:FarmiAlert[]=[];
 for(const r of recommendations){
  const p=r.product;
  if(r.rotationClass!=='Alta'||r.limitedData||p.itemType==='Insumo'||!Number.isFinite(p.stock)||r.daysOfStock===null||!Number.isFinite(r.daysOfStock))continue;
  const stock=Math.max(0,p.stock),coverage=Math.max(0,r.daysOfStock),pending=incoming.get(p.id)??0;
  const stage=stock===0?'out':coverage<=r.leadDays?'risk':coverage<=r.leadDays+7?'early':'minimum';
  const title=stage==='out'?'Producto de alta rotación agotado':stage==='risk'?'Alta rotación: riesgo de agotamiento':stage==='early'?'Alta rotación: reposición anticipada':'Alta rotación: existencia baja';
  const detail=[p.name,'Existencia: '+fmt(stock)+' unidades','Venta promedio: '+fmt(r.averageDailyDemand)+'/día','Cobertura estimada: '+fmt(coverage)+' días','Entrega: '+r.leadDays+' días ('+(r.historicalLead?'historial':'estimado')+')'];
  if(pending>0)detail.push('Pendientes de recibir: '+fmt(pending)+' unidades');
  detail.push(pending>0?'Revisar entrega pendiente':stage==='out'?'Reponer con urgencia':'Planificar reposición');
  result.push({id:'stock:'+p.id,version:'rotation:'+stage+':'+(pending>0?'incoming':'none'),title,description:detail.join(' · '),priority:stock===0?'Crítica':'Alta',category:'Inventario',target});
 }
 return result;
}
export function buildNotifications(input:AlertInput):FarmiAlert[]{
 const {products,lots,fefoIds,orders,receivables,payables,checkMargins,syncError,today,backupHealth}=input;
 const rotationAlerts=input.rotationAlerts??[];
 const rotationIds=new Set(rotationAlerts.map(r=>r.id));
 const rows:FarmiAlert[]=[...(input.storeAlerts??[]),...(input.fiscalAlerts??[]),...rotationAlerts];
 const add=(id:string,version:string,title:string,description:string,priority:AlertPriority,category:AlertCategory,target:Module,recordId?:number)=>rows.push({id,version,title,description,priority,category,target,...(recordId===undefined?{}:{recordId})});
 const catalog=products.filter(p=>!p.archivedAt&&p.itemType!=='Servicio'),byId=new Map(catalog.map(p=>[p.id,p])),fefo=new Set(fefoIds);
 function expiry(id:string,name:string,date:string,qty:number,lot:string,supplier:string,productId:number){
  const notice=supplierExpiryNoticeDate(date);
  if(!Number.isFinite(qty)||qty<=0||!notice||!isExpiryDate(today)||today<notice)return;
  const left=days(today,date),expired=left<0;
  const detail=name+(lot?' · Lote '+lot:'')+' · Vence '+date+' · '+qty+' unidades · Proveedor: '+(supplier?.trim()||'sin registrar')+' · '+(expired?'No vender; gestionar devolución según corresponda':'Solicitar cambio o devolución al proveedor');
  add('expiry:'+id,date+':'+(expired?'expired':left<=30?'soon':'near'),expired?'Producto vencido':'Vencimiento próximo',detail,expired?'Crítica':left<=30?'Alta':'Media','Inventario','inventario',productId);
 }
 for(const p of catalog){
  if(!rotationIds.has('stock:'+p.id)){
   if(Number.isFinite(p.stock)&&p.stock<=0&&p.minStock>0)add('stock:'+p.id,'out','Producto agotado',p.name+' · Existencia '+p.stock,'Alta','Inventario','inventario');
   else if(p.minStock>0&&p.stock<=p.minStock)add('stock:'+p.id,'low','Existencia baja',p.name+' · '+p.stock+' de mínimo '+p.minStock,'Media','Inventario','inventario');
  }
  if(!fefo.has(p.id))expiry('p:'+p.id,p.name,p.expiry,p.stock,p.lot,p.supplier,p.id);
  if(checkMargins&&p.cost>0){
   const retail=p.retail>0?(p.retail-p.cost)/p.retail:null,wholesale=p.wholesale>0?(p.wholesale-p.cost)/p.wholesale:null;
   if((retail!==null&&retail<.4)||(wholesale!==null&&wholesale<.2))add('margin:'+p.id,[p.cost,p.retail,p.wholesale].join(':'),'Margen bajo objetivo',p.name+' · Minorista '+(retail===null?'—':(retail*100).toFixed(1)+'%')+' · Mayorista '+(wholesale===null?'—':(wholesale*100).toFixed(1)+'%'),(retail!==null&&retail<0)||(wholesale!==null&&wholesale<0)?'Alta':'Media','Rentabilidad','inteligencia_360');
  }
 }
 for(const l of lots){const p=byId.get(l.productId);if(p&&fefo.has(p.id))expiry('lot:'+l.id,p.name,l.expiry,l.quantityRemaining,l.lotCode,l.supplier,p.id);}
 for(const o of orders)if(o.status==='Pendiente')add('order:'+o.id,o.updatedAt||o.date,'Pedido pendiente',o.number+' · '+(o.customer||'Cliente general')+' · '+money(o.total),'Media','Pedidos','pedidos');
 function debt(id:string,name:string,due:string,balance:number,target:Module){
  const date=businessDateKey(due);if(!valid(date)||!Number.isFinite(balance)||balance<=0)return;const left=days(today,date);if(left>7)return;
  add(id,date+':'+roundMoney(balance)+':'+(left<0?'overdue':'due'),target==='cuentas_cobrar'?(left<0?'Cuenta por cobrar vencida':'Cobro próximo'):(left<0?'Cuenta por pagar vencida':'Pago próximo'),name+' · '+money(balance)+' · Vence '+date,left<0?'Alta':'Media','Finanzas',target);
 }
 for(const r of receivables)debt('receivable:'+r.id,r.customer,r.dueDate,receivableBalance(r),'cuentas_cobrar');
 for(const p of payables)debt('payable:'+p.id,p.supplier,p.dueDate,roundMoney(p.total-p.paid),'cuentas_pagar');
 if(syncError)add('sync','error','Error de sincronización','Revisa la conexión antes de continuar registrando operaciones.','Crítica','Sistema','dashboard');
 if(backupHealth)add('backup',backupHealth.version,backupHealth.status==='failed'?'Respaldo automático fallido':'Respaldo automático atrasado',backupHealth.description,'Alta','Respaldos','configuracion');
 const rank={'Crítica':0,Alta:1,Media:2};
 return rows.sort((a,b)=>rank[a.priority]-rank[b.priority]||Number(b.version.startsWith('rotation:'))-Number(a.version.startsWith('rotation:'))||a.category.localeCompare(b.category)||a.id.localeCompare(b.id));
}
const storeAlertDefinitions:Record<string,{title:string;description:string;priority:AlertPriority}>={
 new_requests:{title:'Nuevas solicitudes web',description:'solicitud(es) pendiente(s) de atención',priority:'Alta'},
 review_requests:{title:'Solicitudes web en revisión',description:'solicitud(es) en revisión',priority:'Media'},
 customer_approvals:{title:'Clientes pendientes de aprobación',description:'perfil(es) pendiente(s) de aprobación',priority:'Media'},
 dispatch_pending:{title:'Pedidos pendientes de preparación o despacho',description:'solicitud(es) atendida(s) por preparar o despachar',priority:'Alta'},
 delivery_pending:{title:'Entregas pendientes',description:'pedido(s) en camino o listo(s) para retiro',priority:'Alta'},
 promotions_expiring:{title:'Promociones próximas a vencer',description:'promoción(es) publicada(s) que vencen en siete días o menos',priority:'Media'}
};
export function parseStoreAlerts(data:unknown):FarmiAlert[]{
 if(!Array.isArray(data)||data.length!==Object.keys(storeAlertDefinitions).length)throw Error('Resumen comercial inválido');
 const seen=new Set<string>(),rows:FarmiAlert[]=[];
 for(const item of data){
  if(!item||typeof item.code!=='string'||!Object.prototype.hasOwnProperty.call(storeAlertDefinitions,item.code)||seen.has(item.code)||!Number.isSafeInteger(item.count)||item.count<0||typeof item.version!=='string'||!/^[a-f0-9]{32}$/.test(item.version))throw Error('Resumen comercial inválido');
  seen.add(item.code);if(item.count===0)continue;
  const def=storeAlertDefinitions[item.code];rows.push({id:'store:'+item.code,version:item.version,title:def.title,description:item.count+' '+def.description,priority:def.priority,category:'Tienda en línea',target:'tienda_online'});
 }
 return rows;
}

export const isRead=(row:FarmiAlert,read:Record<string,string>)=>read[row.id]===row.version;
export function pruneRead(rows:FarmiAlert[],read:Record<string,string>){return Object.fromEntries(rows.filter(r=>isRead(r,read)).map(r=>[r.id,r.version]));}

/** A resolved or changed stock condition can become unread again. Retain all
 * other alert read markers (including asynchronously loaded store alerts). */
export function pruneResolvedStockReads(rows:FarmiAlert[],read:Record<string,string>){
 const active=new Map(rows.filter(r=>r.id.startsWith('stock:')).map(r=>[r.id,r.version]));
 const next=Object.fromEntries(Object.entries(read).filter(([id,version])=>!id.startsWith('stock:')||active.get(id)===version));
 return Object.keys(next).length===Object.keys(read).length?read:next;
}
