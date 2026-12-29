import type {PurchaseItem} from '../domain/types';

export function purchaseTaxRate(item:Pick<PurchaseItem,'purchaseTaxRate'|'taxEnabled'|'taxRate'>):number {
  const rate=item.purchaseTaxRate??(item.taxEnabled?Number(item.taxRate??15):0);
  return Number.isFinite(rate)&&rate>0?rate:0;
}

/** The purchase draft holds the entered price; inventory and procurement receive the net cost. */
export function purchaseNetItem(item:PurchaseItem,included:boolean):PurchaseItem {
  const rate=purchaseTaxRate(item);
  if(!included||rate===0)return item;
  return {...item,unitCost:Number((item.unitCost/(1+rate/100)).toFixed(10))};
}

export function purchaseLineAmounts(item:PurchaseItem,included:boolean):{subtotal:number;tax:number;total:number} {
  const subtotal=purchaseNetItem(item,included).unitCost*item.qty;
  if(included){
    const total=item.unitCost*item.qty;
    return {subtotal,tax:total-subtotal,total};
  }
  const tax=subtotal*purchaseTaxRate(item)/100;
  return {subtotal,tax,total:subtotal+tax};
}

/** Existing catalog cost is net; seed new gross inputs at the displayed money precision. */
export function purchaseInputAmountFromNet(net:number,rate:number,included:boolean):number {
  if(!included||!Number.isFinite(rate)||rate<=0)return net;
  return Number((net*(1+rate/100)).toFixed(2));
}
