import type {Product,InventoryLot,InventoryMovement} from '../domain/types';
export type PhysicalCountLine={key:string;productId:number;lotId?:string;expected:number;counted:number;movementToken:string;name:string;code:string;unit:string;lotLabel?:string;cost:number};
export const eligiblePhysicalProduct=(p:Product)=>!p.archivedAt&&p.itemType!=='Servicio';
export function movementTokens(movements:InventoryMovement[]){
 const map=new Map<number,string>();
 for(const m of movements){const prior=map.get(m.productId)??'';map.set(m.productId,prior+'|'+m.id+':'+m.stockBefore+':'+m.stockAfter);}
 // A compact deterministic fingerprint includes all movement IDs and balances.
 return new Map([...map].map(([id,value])=>{let hash=2166136261;for(let i=0;i<value.length;i++)hash=Math.imul(hash^value.charCodeAt(i),16777619);return [id,value.length+':'+(hash>>>0)];}));
}
export function findPhysicalBarcode(products:Product[],value:string){
 const code=value.trim();
 if(!code)return [];
 return products.filter(eligiblePhysicalProduct).flatMap(p=>{
  const matches:{product:Product;units:number;label:string}[]=[];
  if(p.code.trim()===code)matches.push({product:p,units:1,label:p.baseUnitName||'Unidad base'});
  if(p.unitInventoryEnabled)for(const u of p.unitPresentations??[])if(u.barcode?.trim()===code&&Number.isSafeInteger(u.unitsPerPresentation)&&u.unitsPerPresentation>0)matches.push({product:p,units:u.unitsPerPresentation,label:u.name});
  return matches;
 });
}
export function countLine(p:Product,token:string,lot?:InventoryLot):PhysicalCountLine{return {key:lot?'lot:'+lot.id:'product:'+p.id,productId:p.id,lotId:lot?.id,expected:lot?.quantityRemaining??p.stock,counted:0,movementToken:token,name:p.name,code:p.code,unit:p.baseUnitName||'Unidad',lotLabel:lot?lot.lotCode+' · '+lot.expiry:undefined,cost:lot?.unitCost??p.cost};}
export function physicalLineIssue(line:PhysicalCountLine,products:Product[],lots:InventoryLot[],fefo:Set<number>,tokens:Map<number,string>,reserved:Set<number>){
 const p=products.find(x=>x.id===line.productId);
 if(!p||!eligiblePhysicalProduct(p))return 'Producto no disponible';
 if(!Number.isSafeInteger(line.counted)||line.counted<0||!Number.isFinite(line.expected)||line.expected<0)return 'Cantidad inválida';
 const lot=line.lotId?lots.find(l=>l.id===line.lotId&&l.productId===p.id):undefined;
 if(line.lotId&&!lot)return 'Lote no disponible';
 if((lot?.quantityRemaining??p.stock)!==line.expected||(tokens.get(p.id)??'')!==line.movementToken)return 'Existencia modificada: vuelve a contar';
 if(reserved.has(p.id))return 'Tiene pedidos pendientes';
 if(fefo.has(p.id)||line.lotId||lots.some(l=>l.productId===p.id))return 'Conciliar por lote FEFO';
 if(p.unitInventoryEnabled)return 'Conciliar unidades fraccionadas manualmente';
 return '';
}
export function preparePhysicalCount(products:Product[],lots:InventoryLot[],fefoIds:number[],movements:InventoryMovement[],reservedIds:number[],lines:PhysicalCountLine[],note:string){
 const tokens=movementTokens(movements),fefo=new Set(fefoIds),reserved=new Set(reservedIds),seen=new Set<number>();
 const changes:{productId:number;name:string;expected:number;counted:number;cost:number}[]=[];
 if(!note.trim()||note.trim().length>500||!lines.length||lines.length>250)return {ok:false,changes:[]};
 for(const line of lines){
  if(seen.has(line.productId)||physicalLineIssue(line,products,lots,fefo,tokens,reserved))return {ok:false,changes:[]};
  seen.add(line.productId);
  const p=products.find(x=>x.id===line.productId)!;
  if(line.counted!==line.expected)changes.push({productId:p.id,name:p.name,expected:p.stock,counted:line.counted,cost:p.cost});
 }
 return {ok:true,changes};
}
