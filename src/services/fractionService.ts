import type { Product } from '../domain/types';

export function knownPackageUnits(product:Product):number|undefined {
  if(Number.isSafeInteger(product.fractionPackageUnits)&&product.fractionPackageUnits!>0)return product.fractionPackageUnits;
  if(Number.isSafeInteger(product.fractionUnitsPerPresentation)&&product.fractionUnitsPerPresentation!>0)return product.fractionUnitsPerPresentation;
  const explicit=[...product.presentation.matchAll(/(?:^|\s)[x×]\s*(\d+)(?=\s|$)/gi)];
  const counts=explicit.length?explicit:[...product.presentation.matchAll(/(?:^|\s)(\d+)\s*(?:tabletas?|cápsulas?|capsulas?|unidades?|blísteres|blisteres)\b/gi)];
  if(counts.length!==1)return undefined;
  const count=Number(counts[0][1]);
  return Number.isSafeInteger(count)&&count>0?count:undefined;
}

export function fractionExpiryValid(expiry:string,now=new Date()):boolean {
  if(!/^\d{4}-\d{2}-\d{2}$/.test(expiry))return false;
  const parsed=new Date(expiry+'T00:00:00Z');
  if(!Number.isFinite(parsed.getTime())||parsed.toISOString().slice(0,10)!==expiry)return false;
  const parts=new Intl.DateTimeFormat('en-CA',{timeZone:'America/Tegucigalpa',year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(now);
  const today=['year','month','day'].map(k=>parts.find(p=>p.type===k)?.value).join('-');
  return expiry>=today;
}

export function fractionPlan(source:Product,packages:number,content:number,perPresentation:number,child:Product|undefined,trackedIds:ReadonlySet<number>,now=new Date()) {
  const known=knownPackageUnits(source);
  if(source.itemType==='Servicio'||source.unitInventoryEnabled||trackedIds.has(source.id)||!fractionExpiryValid(source.expiry,now)||!Number.isSafeInteger(source.stock)||!Number.isSafeInteger(packages)||packages<1||packages>source.stock||!Number.isSafeInteger(content)||content<2||content>1000000||(known!==undefined&&known!==content)||!Number.isSafeInteger(perPresentation)||perPresentation<1||perPresentation>=content)return null;
  const units=packages*content;
  if(!Number.isSafeInteger(units)||units%perPresentation!==0||!Number.isFinite(source.cost)||source.cost<0)return null;
  const output=units/perPresentation,inputCost=source.cost/content*perPresentation;
  if(child&&(trackedIds.has(child.id)||child.unitInventoryEnabled||!Number.isSafeInteger(child.stock)||child.stock<0||!Number.isFinite(child.cost)||child.cost<0||child.fractionParentId!==source.id||child.fractionUnitsPerPresentation!==perPresentation||child.expiry!==source.expiry||child.lot!==source.lot))return null;
  const stock=(child?.stock??0)+output;
  const cost=((child?.stock??0)*(child?.cost??0)+output*inputCost)/stock;
  const retail=cost/0.6,wholesale=cost/0.8;
  return Number.isSafeInteger(stock)&&[inputCost,cost,retail,wholesale].every(Number.isFinite)?{units,output,inputCost,stock,cost,retail,wholesale}:null;
}
