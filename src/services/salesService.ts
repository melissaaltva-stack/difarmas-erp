import type { CartItem, SaleLine, SaleRecord } from '../domain/types';
import {summarizePosPricing} from './posPricing';

export function buildSaleRecord(
  sold: CartItem[],
  payment: string,
  saleType: string,
  customer = '',
  dueDate = '',
  now = new Date(),
  id = Date.now(),
): SaleRecord {
  const posPricing=(['minorista','mayorista'].includes(saleType)&&sold.length>0&&sold.every(item=>item.originalUnitPrice!==undefined))?summarizePosPricing(sold):undefined;
  const total = posPricing?.total??sold.reduce((sum, item) => sum + item.price * item.qty, 0);
  const cost = sold.reduce((sum, item) => sum + item.cost * item.qty, 0);
  const items: SaleLine[] = sold.map((item,index) => ({
    productId: item.id,
    productName: item.name,
    category: item.category,
    laboratory: item.laboratory,
    qty: item.qty,
    unit: item.saleUnit??item.baseUnitName??'Unidad',
    baseUnitsPerSale: item.baseUnitsPerSale??1,
    unitCost: item.cost,
    unitPrice: posPricing?.lines[index].unitPrice??item.price,
    revenue: posPricing?.lines[index].netTotal??item.price * item.qty,
    cost: item.cost * item.qty,
    profit: posPricing?posPricing.lines[index].netTotal-item.cost*item.qty:(item.price - item.cost) * item.qty,
    ...(posPricing?{baseUnitPrice:item.originalUnitPrice!,discountPercent:item.effectiveDiscountPercent??0,discountAmount:posPricing.lines[index].discountAmount,taxPercent:posPricing.lines[index].taxPercent,taxAmount:posPricing.lines[index].taxAmount,lineTotal:posPricing.lines[index].lineTotal}:item.originalUnitPrice!==undefined?{baseUnitPrice:item.originalUnitPrice,discountPercent:item.effectiveDiscountPercent??0,discountAmount:(item.originalUnitPrice-item.price)*item.qty,taxPercent:0,taxAmount:0,lineTotal:item.price*item.qty}:{}),
  }));

  return {
    id,
    total,
    cost,
    profit: posPricing?items.reduce((sum,line)=>sum+line.profit,0):total - cost,
    payment,
    type: saleType,
    date: now.toISOString(),
    customer: payment === 'Crédito' ? customer : undefined,
    dueDate: payment === 'Crédito' ? dueDate : undefined,
    items,
    ...(posPricing?{posPricingVersion:1 as const,discountTotal:posPricing.discountTotal,taxTotal:posPricing.taxTotal}:sold.every(item=>item.originalUnitPrice!==undefined)?{discountTotal:items.reduce((sum,line)=>sum+(line.discountAmount??0),0),taxTotal:0}:{}),
  };
}

export function createReceivableFromSale(
  sale: SaleRecord,
  customer: string,
  dueDate: string,
): { id:number; saleId:number; customer:string; total:number; paid:number; dueDate:string; date:string; lastPaymentDate?:string } {
  return {
    id: sale.id,
    saleId: sale.id,
    customer,
    total: sale.total,
    paid: 0,
    dueDate,
    date: sale.date,
    lastPaymentDate: undefined,
  };
}
