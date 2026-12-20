import type { InventoryLot, Product } from '../domain/types';

export type ProductLotDraft = { lotCode:string; expiry:string; quantity:number };
export type ProductLotEntry = { rows:ProductLotDraft[]; reason:string };
const validDate=(value:string)=>/^\d{4}-\d{2}-\d{2}$/.test(value)&&Number.isFinite(Date.parse(value+'T00:00:00Z'))&&new Date(value+'T00:00:00Z').toISOString().slice(0,10)===value;
export function planProductLots(product:Product,previous:Product|undefined,lots:InventoryLot[],active:boolean,entry:ProductLotEntry){
  const existing=lots.filter(l=>l.productId===previous?.id);
  const rows=entry.rows.map(r=>({...r,lotCode:r.lotCode.trim()}));
  if(product.itemType==='Servicio')throw new Error('Los servicios no admiten lotes.');
  if(rows.some(r=>!r.lotCode||!validDate(r.expiry)||!Number.isSafeInteger(r.quantity)||r.quantity<=0))throw new Error('Completa el lote, vencimiento válido y cantidad entera positiva de cada fila.');
  const identities=new Set(existing.map(r=>r.lotCode.trim().toUpperCase()+'|'+r.expiry));
  for(const row of rows){const key=row.lotCode.toUpperCase()+'|'+row.expiry;if(identities.has(key))throw new Error('El lote y vencimiento ya están registrados. Ajusta su cantidad en Lotes.');identities.add(key);}
  const added=rows.reduce((sum,r)=>sum+r.quantity,0);
  const existingStock=existing.reduce((sum,r)=>sum+r.quantityRemaining,0);
  const stock=existingStock+added;
  if(!Number.isSafeInteger(stock)||stock<0)throw new Error('La existencia total no es válida.');
  if(active&&(!previous||existingStock!==previous.stock))throw new Error('El inventario por lotes no está conciliado.');
  if(!active&&previous&&stock!==previous.stock)throw new Error('La suma de lotes debe coincidir con la existencia actual. Registra movimientos de inventario por separado.');
  if(!existing.length&&!rows.length)throw new Error('Registra al menos un lote o cancela la carga.');
  if(active&&rows.length&&!entry.reason.trim())throw new Error('Escribe el motivo de entrada de los nuevos lotes.');
  const earliest=[...existing.filter(l=>l.quantityRemaining>0),...rows].sort((a,b)=>a.expiry.localeCompare(b.expiry))[0];
  return {rows,stock,added,earliest,reason:entry.reason.trim()};
}
