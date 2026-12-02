import type {Product,InventoryLot,SaleRecord,SaleAdjustmentRecord,InventoryMovement} from '../domain/types';
import {businessDateKey,salesEvents,summarizeSales,productProfitability} from './reportingService';
import {isValidDateOnly} from '../utils/dates';
export type AdminTopic='summary'|'sales'|'expiry'|'stock'|'ar'|'ap'|'movement'|'purchase'|'unknown';
export function adminTopic(raw:string):AdminTopic{
 const q=raw.normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase();
 if(/\b(cobrar|cobros?|cartera|deudores?)\b/.test(q))return 'ar';
 if(/\b(pagar|pagos?|proveedores?)\b/.test(q))return 'ap';
 if(/\b(resumen|panorama)\b/.test(q))return 'summary';
 if(/venc|caduc/.test(q))return 'expiry';
 if(/\b(movimientos?|ajustes?)\b/.test(q))return 'movement';
 if(/stock|invent|repon|comprar/.test(q))return 'stock';
 if(/venta|rentab|ganancia|utilidad|devolucion/.test(q))return 'sales';
 if(/compra|gasto/.test(q))return 'purchase';
 return 'unknown';
}
export const adminScopes=['inventario','ventas','facturacion_estandar','compras','finanzas','cuentas_cobrar','cuentas_pagar'] as const;
export const hasAdminAssistantScope=(canSee:(key:string)=>boolean)=>adminScopes.every(canSee);
export function shiftBusinessDay(day:string,n:number){const d=new Date(day+'T00:00:00Z');d.setUTCDate(d.getUTCDate()+n);return d.toISOString().slice(0,10);}
export const daysFrom=(date:string,today:string)=>isValidDateOnly(date)?(Date.parse(date+'T00:00:00Z')-Date.parse(today+'T00:00:00Z'))/86400000:Infinity;
const dateIn=(date:string,start:string,end:string)=>{const day=businessDateKey(date);return isValidDateOnly(day)&&day>=start&&day<=end;};
export function adminSales(sales:SaleRecord[],adjustments:SaleAdjustmentRecord[],today:string){
 const events=salesEvents(sales,adjustments);
 const totals=(start:string,end:string)=>summarizeSales(events.filter(e=>dateIn(e.date,start,end)));
 const start30=shiftBusinessDay(today,-29),start60=shiftBusinessDay(today,-59),priorEnd=shiftBusinessDay(today,-30);
 const selectedSales=sales.filter(s=>dateIn(s.date,start60,today));
 const ids=new Set(selectedSales.map(s=>s.id));
 const selectedAdjustments=adjustments.filter(a=>dateIn(a.date,start60,today));
 const adjustedIds=new Set(selectedAdjustments.map(a=>a.saleId));
 const references=sales.filter(s=>!ids.has(s.id)&&adjustedIds.has(s.id));
 const allRows=productProfitability([...selectedSales,...references],selectedAdjustments);
 const oldRows=new Map(productProfitability(references,[]).map(r=>[r.productId,r]));
 const products=allRows.map(r=>{const old=oldRows.get(r.productId);return {...r,units:r.units-(old?.units??0),revenue:r.revenue-(old?.revenue??0),cost:r.cost-(old?.cost??0),profit:r.profit-(old?.profit??0)};});
 return {month:totals(today.slice(0,7)+'-01',today),current:totals(start30,today),previous:totals(start60,priorEnd),products,missingAdjustmentReferences:adjustments.filter(a=>dateIn(a.date,start60,today)&&!sales.some(s=>s.id===a.saleId)).length};
}
export function adminExpiry(products:Product[],lots:InventoryLot[],fefoIds:number[],today:string){
 const managed=new Set(fefoIds),groups=new Map<number,InventoryLot[]>(),rows:{product:Product;expiry:string;lot:string;quantity:number;days:number;blocked:boolean}[]=[];let unverified=0;
 for(const l of lots){const group=groups.get(l.productId)??[];group.push(l);groups.set(l.productId,group);}
 for(const p of products){
  if(p.itemType==='Servicio'||p.itemType==='Insumo'||!Number.isFinite(p.stock)||p.stock<=0)continue;
  const group=groups.get(p.id)??[];
  if(managed.has(p.id)||group.length){
   if(!managed.has(p.id)||!group.length||new Set(group.map(l=>l.id)).size!==group.length||group.some(l=>!Number.isFinite(l.quantityRemaining)||l.quantityRemaining<0||(l.quantityRemaining>0&&!isValidDateOnly(l.expiry)))||Math.abs(group.reduce((n,l)=>n+l.quantityRemaining,0)-p.stock)>1e-8){unverified++;continue;}
   for(const l of group){const days=daysFrom(l.expiry,today);if(l.quantityRemaining>0&&days<=90)rows.push({product:p,expiry:l.expiry,lot:l.lotCode,quantity:l.quantityRemaining,days,blocked:(l as InventoryLot&{status?:string}).status==='Bloqueado'});}
  }else if(isValidDateOnly(p.expiry)){const days=daysFrom(p.expiry,today);if(days<=90)rows.push({product:p,expiry:p.expiry,lot:p.lot,quantity:p.stock,days,blocked:false});}
  else unverified++;
 }
 return {rows:rows.sort((a,b)=>a.days-b.days||a.product.id-b.product.id),unverified,count:new Set(rows.map(r=>r.product.id)).size};
}
export function observedSince(sales:SaleRecord[],movements:InventoryMovement[],today:string){
 const first=new Map<number,string>();const record=(id:number,date:string)=>{const day=businessDateKey(date);if(isValidDateOnly(day)&&day<=today&&(!first.has(id)||day<first.get(id)!))first.set(id,day);};
 for(const s of sales)for(const line of s.items??[])record(line.productId,s.date);
 for(const m of movements)if(m.type==='Compra')record(m.productId,m.date);
 return first;
}
