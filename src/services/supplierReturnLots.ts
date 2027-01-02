import type { Product, InventoryLot, LotKardexMovement, PurchaseRecord, PurchaseCostHistoryEntry, SupplierReturnRecord, SupplierReturnReplacementInput, SupplierReturnReplacement } from '../domain/types';
import {businessDateKey} from './reportingService';
import { isValidDateOnly } from '../utils/dates';
const norm=(s:string|undefined)=>(s??'').trim().toLocaleLowerCase();
const sameDate=(a:string,b:string)=>Number.isFinite(Date.parse(a))&&Date.parse(a)===Date.parse(b);
const positiveInt=(n:number)=>Number.isSafeInteger(n)&&n>0;
const validCost=(n:number)=>Number.isFinite(n)&&n>=0;
export type SupplierReturnLotChoice={lot:InventoryLot;line:PurchaseCostHistoryEntry};
function matchesReceipt(lot:InventoryLot,line:PurchaseCostHistoryEntry,purchase:PurchaseRecord){
 return lot.opening===false&&!!norm(purchase.invoiceNumber)&&norm(purchase.invoiceNumber)===norm(lot.sourceReference)
 &&norm(purchase.supplier)===norm(line.supplier)&&norm(purchase.supplier)===norm(lot.supplier)
 &&line.purchaseId===purchase.id&&line.productId===lot.productId
 &&!!line.lotCode&&line.lotCode===lot.lotCode&&isValidDateOnly(line.expiry??'')&&line.expiry===lot.expiry
 &&sameDate(line.date,lot.receivedAt)&&validCost(line.unitCost)&&line.unitCost===lot.unitCost
 &&positiveInt(line.quantity)&&line.quantity===lot.quantityReceived
 &&Number.isSafeInteger(lot.quantityRemaining)&&lot.quantityRemaining>=0&&lot.quantityRemaining<=lot.quantityReceived;
}
// Only a unique, immutable receipt match is eligible. Missing/multiple source records are not inferred.
export function eligibleSupplierReturnLots(purchase:PurchaseRecord,history:readonly PurchaseCostHistoryEntry[],lots:readonly InventoryLot[]):SupplierReturnLotChoice[]{
 const lines=history.filter(line=>line.purchaseId===purchase.id);
 return lines.flatMap(line=>{
  const matches=lots.filter(lot=>matchesReceipt(lot,line,purchase));
  if(matches.length!==1||matches[0].quantityRemaining<=0||lines.filter(other=>matchesReceipt(matches[0],other,purchase)).length!==1)return [];
  return [{lot:matches[0],line}];
 });
}
type Context={products:Product[];lots:InventoryLot[];fefoProductIds:number[];purchases:PurchaseRecord[];costHistory:PurchaseCostHistoryEntry[];records:SupplierReturnRecord[];now:Date;nextId:()=>string};
type Plan={ok:true;lots:InventoryLot[];movements:LotKardexMovement[]}|{ok:false;error:string};
export function prepareSupplierLotDispatch(record:SupplierReturnRecord,ctx:Context,creating=false):Plan{
 const fail=(error:string):Plan=>({ok:false,error});
 if(record.status!=='Pendiente'||!record.items.length||(!creating&&!ctx.records.some(r=>r.id===record.id&&r.status==='Pendiente'))||
 ctx.records.some(r=>r.id===record.id&&r.status!=='Pendiente'))return fail('La devolución no está pendiente.');
 const matches=ctx.purchases.filter(p=>norm(p.supplier)===norm(record.supplier)&&String(p.id)===record.purchaseReference);
 if(matches.length!==1)return fail('Factura de origen no identificada.');
 const purchase=matches[0];
 if(!purchase.invoiceNumber||ctx.purchases.filter(p=>norm(p.supplier)===norm(purchase.supplier)&&norm(p.invoiceNumber)===norm(purchase.invoiceNumber)).length!==1)return fail('Factura de origen ambigua.');
 const choices=eligibleSupplierReturnLots(purchase,ctx.costHistory,ctx.lots);
 const seen=new Set<string>();
 const selected=record.items.filter(item=>ctx.fefoProductIds.includes(item.productId));
 let working=ctx.lots;const movements:LotKardexMovement[]=[];
 let requestedTotal=0;
 for(const item of selected){
  const p=ctx.products.find(p=>p.id===item.productId&&!p.archivedAt&&p.itemType!=='Servicio');
  const choice=choices.find(c=>c.lot.id===item.lotId&&c.line.id===item.purchaseCostHistoryId&&c.line.productId===item.productId);
  if(!choice||!p||!positiveInt(item.quantity)||item.unitCost!==choice.line.unitCost||seen.has(choice.lot.id))return fail('Selecciona un lote exacto con factura, costo y recepción conciliados.');
  if(ctx.lots.filter(l=>l.productId===p.id).reduce((sum,l)=>sum+l.quantityRemaining,0)!==p.stock)return fail('Concilia las existencias por lote primero.');
  seen.add(choice.lot.id);
  // Legacy/unlinked returns against this product/invoice cannot safely be attributed to a particular lot.
  const prior=ctx.records.filter(r=>r.id!==record.id&&norm(r.supplier)===norm(record.supplier)&&(r.purchaseReference===record.purchaseReference||norm(r.purchaseReference)===norm(purchase.invoiceNumber))).flatMap(r=>r.items).filter(i=>i.productId===item.productId);
  if(prior.some(i=>!i.purchaseCostHistoryId||!i.lotId))return fail('Hay devoluciones históricas sin vínculo de lote; concilia antes de continuar.');
  const used=prior.filter(i=>i.lotId===choice.lot.id&&i.purchaseCostHistoryId===choice.line.id).reduce((sum,i)=>sum+i.quantity,0);
  if(!Number.isSafeInteger(used)||used<0||item.quantity>choice.lot.quantityRemaining||used+item.quantity>choice.line.quantity)return fail('La cantidad supera el lote disponible o lo adquirido en la factura.');
  const lot=choice.lot;
  working=working.map(l=>l.id===lot.id?{...l,quantityRemaining:l.quantityRemaining-item.quantity}:l);
  movements.push({id:ctx.nextId(),lotId:lot.id,productId:p.id,productName:p.name,lotCode:lot.lotCode,expiry:lot.expiry,type:'Devolución a proveedor',quantity:item.quantity,stockBefore:lot.quantityRemaining,stockAfter:lot.quantityRemaining-item.quantity,unitCost:lot.unitCost,reference:'DEV-PROV-'+record.id,date:ctx.now.toISOString()});
  requestedTotal+=item.quantity*item.unitCost;
 }
 if(!selected.length)return fail('No hay lotes FEFO seleccionados.');
 if(selected.length===record.items.length&&Math.abs(requestedTotal-record.totalCost)>0.00001)return fail('El importe de devolución no concilia.');
 return {ok:true,lots:working,movements};
}

type ReplacementContext=Context&{kardex:LotKardexMovement[]};
type ReplacementPlan={ok:false;error:string}|{ok:true;lot:InventoryLot;movement:LotKardexMovement;replacement:SupplierReturnReplacement;product:Product};
export function prepareSupplierLotReplacement(record:SupplierReturnRecord,input:SupplierReturnReplacementInput,ctx:ReplacementContext):ReplacementPlan{
 const fail=(error:string):ReplacementPlan=>({ok:false,error});
 const current=ctx.records.find(r=>r.id===record.id);
 const item=current?.items[0];
 if(!current||current.status!=='Enviado al proveedor'||record.status!=='Enviado al proveedor'||current.replacement||current.items.length!==1||!item||!ctx.fefoProductIds.includes(item.productId)||!item.lotId||!item.purchaseCostHistoryId)return fail('Se requiere una devolución enviada de un lote inequívoco y aún sin resolver.');
 const original=ctx.lots.find(l=>l.id===item.lotId&&l.productId===item.productId&&norm(l.supplier)===norm(current.supplier)&&l.unitCost===item.unitCost);
 const movements=ctx.kardex.filter(m=>m.reference==='DEV-PROV-'+current.id&&m.type==='Devolución a proveedor');
 if(!original||movements.length!==1||movements[0].lotId!==original.id||movements[0].quantity!==item.quantity||movements[0].unitCost!==item.unitCost||!positiveInt(item.quantity))return fail('No se encuentra la salida exacta del lote original.');
 const p=ctx.products.find(p=>p.id===item.productId&&!p.archivedAt&&p.itemType!=='Servicio');
 if(!p||!Number.isSafeInteger(p.stock)||p.stock<0||!validCost(p.cost)||ctx.lots.filter(l=>l.productId===p.id).reduce((sum,l)=>sum+l.quantityRemaining,0)!==p.stock)return fail('Concilia el saldo de inventario y lotes.');
 const lotCode=input.lotCode.trim(),document=input.document.trim(),expiry=input.expiry;
 if(!lotCode||lotCode.length>80||/[\x00-\x1f\x7f]/.test(lotCode)||!document||document.length>160||/[\x00-\x1f\x7f]/.test(document)||!isValidDateOnly(expiry)||expiry<businessDateKey(ctx.now))return fail('Registra lote, documento del proveedor y vencimiento vigente.');
 const lotId=ctx.nextId(),movementId=ctx.nextId(),receivedAt=ctx.now.toISOString();
 if(!lotId||!movementId||ctx.lots.some(l=>l.id===lotId)||ctx.kardex.some(m=>m.id===movementId))return fail('Identificador de recepción duplicado.');
 const stock=p.stock+item.quantity,cost=(p.stock*p.cost+item.quantity*item.unitCost)/stock;
 if(!Number.isSafeInteger(stock)||!validCost(cost))return fail('Existencia o costo fuera de rango.');
 const reference='DEV-PROV-'+current.id;
 const lot:InventoryLot={id:lotId,productId:p.id,lotCode,expiry,receivedAt,supplier:current.supplier,unitCost:item.unitCost,quantityReceived:item.quantity,quantityRemaining:item.quantity,sourceReference:reference,opening:false};
 const movement:LotKardexMovement={id:movementId,lotId,productId:p.id,productName:p.name,lotCode,expiry,type:'Compra',quantity:item.quantity,stockBefore:0,stockAfter:item.quantity,unitCost:item.unitCost,reference,date:receivedAt,note:'Reposición de devolución · '+document};
 return {ok:true,lot,movement,replacement:{lotId,lotCode,expiry,document,receivedAt},product:{...p,stock,cost}};
}
