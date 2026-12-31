import {localTestingEnvironment} from './localEnvironment';
import type {InventoryLot,InventoryMovement,InventoryLossReason,LotKardexMovement,Product} from '../domain/types';
import {isValidDateOnly} from '../utils/dates';
import {businessDateKey} from './reportingService';
import {inventorySearchText,rankInventorySearch} from './inventorySearchText';
// Real writes are enabled only for the identified Testing project; production stays disabled.
export const inventoryLossSimulationOnly=()=>!(localTestingEnvironment()||['https://farmi-e2e.invalid','https://euqvcpoicbyzdhemzlwu.supabase.co'].includes((import.meta.env.VITE_SUPABASE_URL??'').replace(/\/$/,'')))||import.meta.env.VITE_FARMI_LOSSES_SIMULATION==='true';
export const inventoryLossReasons:readonly InventoryLossReason[]=['Vencimiento','Próximo a vencer','Deterioro','Rotura','Robo','Faltante','Contaminación','Otros'];
// Same 120-day window as Inventario → Próximos a vencer. Calendar days
// in Honduras, not elapsed hours or the device's local timezone.
export const inventoryLossUpcomingDays=120;
export function inventoryLossExpiryDays(expiry:string,now=new Date()):number|null{
 const today=businessDateKey(now);
 if(!isValidDateOnly(expiry)||!isValidDateOnly(today))return null;
 return (Date.parse(expiry+'T00:00:00Z')-Date.parse(today+'T00:00:00Z'))/86400000;
}
export function inventoryLossExpiryIssue(reason:InventoryLossReason|'',expiry:string,now=new Date()):string{
 if(reason!=='Vencimiento'&&reason!=='Próximo a vencer')return '';
 const days=inventoryLossExpiryDays(expiry,now);
 if(days===null)return 'Selecciona una fecha de vencimiento válida.';
 if(reason==='Vencimiento'&&days>=0)return 'El producto o lote no está vencido. Selecciona «Próximo a vencer» si corresponde.';
 if(reason==='Próximo a vencer'&&days<0)return 'El producto o lote ya venció. Selecciona «Vencimiento».';
 if(reason==='Próximo a vencer'&&days>inventoryLossUpcomingDays)return 'Este motivo corresponde a productos que vencen hoy o dentro de los próximos '+inventoryLossUpcomingDays+' días.';
 return '';
}
export function findLossProducts(products:readonly Product[],query:string,lots:readonly InventoryLot[]=[]):Product[]{
 const ordered=[...products].sort((a,b)=>a.name.localeCompare(b.name,'es-HN')||a.id-b.id);
 if(!query.trim())return ordered;
 const lotFields=new Map<number,string[]>();
 for(const lot of lots){
  const fields=lotFields.get(lot.productId)??[];
  fields.push(lot.lotCode,lot.expiry,lot.supplier);lotFields.set(lot.productId,fields);
 }
 const index=new Map(ordered.map(p=>[p.id,
  [p.name,p.code,p.laboratory,p.presentation,p.category,p.lot,p.supplier,...(p.activeIngredients??[]),...(p.activeIngredientDetails??[]).flatMap(a=>[a.name,a.strength,a.unit]),...(p.unitPresentations??[]).flatMap(u=>[u.name,u.barcode]),...(lotFields.get(p.id)??[])].map(inventorySearchText)
 ]));
 return rankInventorySearch(ordered,index,query);
}
export function lossProductIssue(p:Product):string{
 if(p.archivedAt)return 'Producto inactivo o archivado';
 if(p.itemType==='Servicio')return 'Servicio sin inventario';
 if(!Number.isSafeInteger(p.stock)||p.stock<0)return 'Existencia inválida: requiere conciliación';
 if(p.stock===0)return 'Sin existencias: no se puede descontar una baja';
 return '';
}
export type InventoryLossInput={id:string;productId:number;lotId?:string;quantity:number;reason:InventoryLossReason;note:string;expectedStock:number;expectedLotStock?:number;expectedCost:number;expectedExpiry:string;observedExpiry?:string};
type Context={products:Product[];lots:InventoryLot[];fefoIds:number[];movements:InventoryMovement[];reservedIds:number[];transferIds:number[];actorId:string;now:Date;nextMovementId:()=>number};
const finiteCost=(n:number)=>Number.isFinite(n)&&n>=0;
// The server calculates with PostgreSQL numeric. Round the decimal price times
// integer units exactly, including half cents, so a valid loss is not rejected.
const currencyProduct=(units:number,price:number)=>{
 if(!Number.isSafeInteger(units)||units<0||!finiteCost(price))return Infinity;
 const [mantissa,exponent='0']=price.toString().toLowerCase().split('e');
 const [whole,fraction='']=mantissa.split('.');
 const digits=BigInt(whole+fraction)*BigInt(units);
 const scale=Number(exponent)-fraction.length+2;
 const cents=scale>=0?digits*BigInt(10)**BigInt(scale):(()=>{
  const divisor=BigInt(10)**BigInt(-scale);
  return (digits+divisor/BigInt(2))/divisor;
 })();
 return cents>BigInt(Number.MAX_SAFE_INTEGER)?Infinity:Number(cents)/100;
};
export function prepareInventoryLoss(input:InventoryLossInput,ctx:Context):
 {ok:false;error:string}|{ok:true;products:Product[];lots:InventoryLot[];movement:InventoryMovement;lotMovement?:LotKardexMovement}{
 const fail=(error:string)=>({ok:false as const,error});
 if(!/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i.test(input.id)||!ctx.actorId||ctx.movements.some(m=>m.loss?.id===input.id))return fail('Identificador de baja inválido o registrado.');
 if(!inventoryLossReasons.includes(input.reason))return fail('Indica el motivo de la baja.');
 if(typeof input.note!=='string'||input.note.trim().length>500)return fail('Las observaciones no pueden superar 500 caracteres.');
 if(!Number.isSafeInteger(input.quantity)||input.quantity<=0)return fail('Cantidad de unidades inválida.');
 const matches=ctx.products.filter(p=>p.id===input.productId),p=matches[0];
 if(matches.length!==1||!p||p.archivedAt||p.itemType==='Servicio')return fail('Producto no disponible.');
 if(ctx.reservedIds.includes(p.id)||ctx.transferIds.includes(p.id))return fail('Resuelve primero los pedidos pendientes o traslados en tránsito de este producto.');
 if(!Number.isSafeInteger(p.stock)||p.stock<0||p.stock!==input.expectedStock||input.quantity>p.stock)return fail('Existencia modificada o insuficiente; actualiza el formulario.');
 const related=ctx.lots.filter(l=>l.productId===p.id),managed=ctx.fefoIds.includes(p.id);
 let lot:InventoryLot|undefined;
 if(managed){
  if(!related.length||new Set(related.map(l=>l.id)).size!==related.length||related.some(l=>!Number.isSafeInteger(l.quantityRemaining)||l.quantityRemaining<0)||related.reduce((sum,l)=>sum+l.quantityRemaining,0)!==p.stock)return fail('Concilia primero las existencias por lote.');
  lot=related.find(l=>l.id===input.lotId);
  if(!lot||lot.quantityRemaining!==input.expectedLotStock||input.quantity>lot.quantityRemaining)return fail('Selecciona el lote exacto y verifica sus existencias.');
 }else if(related.length||input.lotId)return fail('Activa y concilia FEFO antes de registrar una baja por lote.');
 const registeredExpiry=lot?.expiry??p.expiry??'',unitCost=lot?.unitCost??p.cost;
 if(!finiteCost(unitCost)||unitCost!==input.expectedCost||registeredExpiry!==input.expectedExpiry)return fail('Cambió el costo o vencimiento; revisa los datos.');
 const observed=input.observedExpiry;
 if(observed!==undefined&&(managed||isValidDateOnly(registeredExpiry)||!isValidDateOnly(observed)))return fail('La fecha observada solo se permite cuando el producto no tiene un vencimiento válido registrado y no usa lotes.');
 const expiry=observed??registeredExpiry;
 const expiryIssue=inventoryLossExpiryIssue(input.reason,expiry,ctx.now);
 if(expiryIssue)return fail(expiryIssue);
 const totalCost=currencyProduct(input.quantity,unitCost);
 if(!Number.isSafeInteger(Math.round(totalCost*100)))return fail('Importe fuera de rango.');
 const potential=currencyProduct(input.quantity,p.retail);
 const lotCode=lot?.lotCode??p.lot??'',date=ctx.now.toISOString(),note=input.note.trim(),reference='BAJA-'+input.id;
 const movement:InventoryMovement={id:ctx.nextMovementId(),productId:p.id,productName:p.name,type:'Ajuste',quantity:input.quantity,stockBefore:p.stock,stockAfter:p.stock-input.quantity,unitCost,date,note:'Baja de inventario · '+input.reason+' · '+reference+(note?' · '+note:''),loss:{id:input.id,reason:input.reason,lotId:lot?.id,lotCode,expiry,...(observed!==undefined?{expirySource:'observed' as const}:{}),totalCost,actorId:ctx.actorId,note,...(finiteCost(p.retail)&&Number.isSafeInteger(Math.round(potential*100))?{potentialSalesValue:potential}:{})}};
 const lotMovement:LotKardexMovement|undefined=lot?{id:input.id,lotId:lot.id,productId:p.id,productName:p.name,lotCode,expiry,type:'Ajuste',quantity:input.quantity,stockBefore:lot.quantityRemaining,stockAfter:lot.quantityRemaining-input.quantity,unitCost,reference,date,note:'Baja · '+input.reason+(note?' · '+note:'')}:undefined;
 return {ok:true,products:ctx.products.map(x=>x.id===p.id?{...x,stock:x.stock-input.quantity}:x),lots:lot?ctx.lots.map(x=>x.id===lot!.id?{...x,quantityRemaining:x.quantityRemaining-input.quantity}:x):ctx.lots,movement,lotMovement};
}
export function inventoryLossRows(movements:InventoryMovement[]){
 return movements.filter((m):m is InventoryMovement&{loss:NonNullable<InventoryMovement['loss']>}=>Boolean(m.loss&&inventoryLossReasons.includes(m.loss.reason)&&m.stockBefore-m.stockAfter===m.quantity&&m.quantity>0&&finiteCost(m.loss.totalCost))).sort((a,b)=>b.date.localeCompare(a.date)||b.id-a.id);
}
