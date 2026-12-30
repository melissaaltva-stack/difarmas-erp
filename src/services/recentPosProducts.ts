import type {Product,SaleRecord,SaleAdjustmentRecord} from '../domain/types';

const positiveBaseUnits=(quantity:number,multiplier=1)=>
 Number.isFinite(quantity)&&quantity>0&&Number.isFinite(multiplier)&&multiplier>0?quantity*multiplier:0;

/** Recent confirmed, still-valid sale lines, in sale time order, one card per current product.
 *  Never fill unused slots with products that have not been sold. */
export function recentPosProducts(
 products:readonly Product[],sales:readonly SaleRecord[],adjustments:readonly SaleAdjustmentRecord[],limit=25
):Product[]{
 if(limit<=0)return [];
 const active=new Map(products.filter(p=>!p.archivedAt).map(p=>[p.id,p]));
 const bySale=new Map<number,SaleAdjustmentRecord[]>();
 for(const adjustment of adjustments){
  const records=bySale.get(adjustment.saleId)??[];
  records.push(adjustment);bySale.set(adjustment.saleId,records);
 }
 const ordered=sales.map(sale=>({sale,time:Date.parse(sale.date)}))
  .filter(entry=>Number.isFinite(entry.time))
  .sort((a,b)=>b.time-a.time||b.sale.id-a.sale.id);
 const seen=new Set<number>(),out:Product[]=[];
 for(const {sale} of ordered){
  const corrections=bySale.get(sale.id)??[];
  if(corrections.some(a=>a.type==='Anulación'||a.type==='Devolución total'))continue;
  const remaining=new Map<number,number>();
  for(const line of sale.items??[]){
   const id=line.productId;
   if(!active.has(id)||seen.has(id))continue;
   remaining.set(id,(remaining.get(id)??0)+positiveBaseUnits(line.qty,line.baseUnitsPerSale));
  }
  if(!remaining.size)continue;
  for(const correction of corrections)for(const line of correction.items??[]){
   if(remaining.has(line.productId))remaining.set(line.productId,remaining.get(line.productId)!-positiveBaseUnits(line.quantity,line.baseUnitsPerSale));
  }
  for(const [id,qty] of remaining){
   if(qty<=1e-8)continue;
   seen.add(id);out.push(active.get(id)!);
   if(out.length>=limit)return out;
  }
 }
 return out;
}
