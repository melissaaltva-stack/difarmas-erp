import type {SaleRecord,SaleAdjustmentRecord} from '../domain/types';
import {businessDateKey,roundMoney} from './reportingService';

export type SellerCommission={seller:string;invoices:number;netSales:number;adjustments:number;base:number;commission:number;goalProgress:number|null};
export function buildSellerCommissions(sales:SaleRecord[],adjustments:SaleAdjustmentRecord[],month:string,rate:number,goal:number){
 if(!/^\d{4}-(0[1-9]|1[0-2])$/.test(month)||!Number.isFinite(rate)||rate<0||rate>100||!Number.isFinite(goal)||goal<0)throw new Error('Período, porcentaje o meta no válidos.');
 const byId=new Map(sales.map(s=>[s.id,s]));
 const rows=new Map<string,SellerCommission>();
 let unassigned=0,unassignedAdjustments=0,unmatched=0;
 const inMonth=(date:string)=>businessDateKey(date).slice(0,7)===month;
 const rowFor=(seller:string)=>{const key=seller.trim().toLocaleLowerCase('es-HN');let row=rows.get(key);if(!row){row={seller:seller.trim(),invoices:0,netSales:0,adjustments:0,base:0,commission:0,goalProgress:null};rows.set(key,row);}return row;};
 for(const s of byId.values()){
  if(!inMonth(s.date))continue;
  const amount=roundMoney(s.total-(s.taxTotal??0));
  if(!s.seller?.trim()){unassigned+=amount;continue;}
  const row=rowFor(s.seller);row.invoices++;row.netSales+=amount;
 }
 for(const a of new Map(adjustments.map(a=>[a.id,a])).values()){
  if(!inMonth(a.date))continue;
  const amount=roundMoney(a.netAmount??a.amount);
  const original=byId.get(a.saleId);
  if(!original){unmatched++;continue;}
  if(!original.seller?.trim()){unassignedAdjustments+=amount;continue;}
  rowFor(original.seller).adjustments+=amount;
 }
 const result=[...rows.values()].map(row=>{
  const netSales=roundMoney(row.netSales),adjustments=roundMoney(row.adjustments),base=roundMoney(netSales-adjustments);
  return {...row,netSales,adjustments,base,commission:roundMoney(base*rate/100),goalProgress:goal>0?base/goal:null};
 }).sort((a,b)=>b.base-a.base||a.seller.localeCompare(b.seller,'es-HN'));
 return {rows:result,unassigned:roundMoney(unassigned-unassignedAdjustments),unmatched,total:roundMoney(result.reduce((sum,row)=>sum+row.commission,0))};
}
