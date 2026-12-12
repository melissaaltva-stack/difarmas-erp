import type { Product, SaleRecord, SaleAdjustmentRecord, InventoryLot } from '../domain/types';

export type PurchaseRecommendation = {
  product: Product;
  soldUnits: number;
  averageDailyDemand: number;
  soldLast30Days: number;
  averageMonthlyDemand: number;
  averageDaysToSale: number | null;
  tracedSoldUnits: number;
  observedDays: number;
  daysOfStock: number | null;
  suggestedQuantity: number;
  estimatedCost: number;
  priority: 'Alta' | 'Media' | 'Baja';
  reason: string;
  limitedData: boolean;
  soldLast60Days: number;
  soldLast90Days: number;
  rotationClass: 'Alta' | 'Media' | 'Baja' | 'Sin movimiento';
  plannedCoverageDays: number;
  rotationBasis: 'Lotes trazables' | 'Demanda observada' | 'Sin ventas';
  leadDays: number;
  historicalLead: boolean;
};

/** Transparent initial thresholds, in base units; coverage is a maximum, not a mandatory quantity. */
export function rotationPlanningPolicy(daily:number,coverage:number,daysToSale:number|null=null,tracedUnits=0,soldUnits=0,observedDays=60){
  const validDaily=Number.isFinite(daily)&&daily>0?daily:0;
  const cap=Number.isFinite(coverage)?Math.max(1,Math.floor(coverage)):30;
  const reliable=daysToSale!==null&&Number.isFinite(daysToSale)&&daysToSale>=0&&tracedUnits>=5&&soldUnits>0&&tracedUnits/soldUnits>=0.5;
  let rank=validDaily>=1?3:validDaily>=1/7?2:validDaily>0?1:0;
  if(rank>0&&reliable&&daysToSale!==null){if(daysToSale>=45)rank=Math.min(rank,1);else if(daysToSale>14)rank=Math.min(rank,2);}
  if(observedDays<14)rank=Math.min(rank,2);
  const rotationClass=rank===3?'Alta':rank===2?'Media':rank===1?'Baja':'Sin movimiento';
  const plannedCoverageDays=rank===3?cap:rank===2?Math.min(cap,21):rank===1?Math.min(cap,7):0;
  const rotationBasis=rank===0?'Sin ventas':reliable?'Lotes trazables':'Demanda observada';
  return {rotationClass,plannedCoverageDays,rotationBasis} as const;
}

const DAY_MS = 24 * 60 * 60 * 1000;

function dateValue(value: string): number | null {
  const parsed = new Date(value).getTime();
  return Number.isFinite(parsed) ? parsed : null;
}

/**
 * Explainable, local purchase-planning rules. It never places orders or changes inventory.
 * Recent sales estimate demand; low-stock thresholds remain the fallback when history is absent.
 */
export function buildPurchaseRecommendations(
  products: Product[],
  sales: SaleRecord[],
  options: { asOf?: Date; historyDays?: number; leadTimeDays?: number; targetCoverageDays?: number; safetyDays?: number; adaptiveCoverage?:boolean; includeExpiryRiskForAlerts?:boolean; leadTimeByProduct?:ReadonlyMap<number,number>; adjustments?:SaleAdjustmentRecord[]; lots?:InventoryLot[] } = {},
): PurchaseRecommendation[] {
  const asOf = options.asOf ?? new Date();
  const historyDays = Math.max(1, options.historyDays ?? 60);
  const leadTimeDays = Math.max(0, options.leadTimeDays ?? 14);
  const targetCoverageDays = Math.max(1, options.targetCoverageDays ?? 30);
  const safetyDays = Math.max(0, options.safetyDays ?? 7);
  const now=asOf.getTime(), cutoff=now-historyDays*DAY_MS, monthlyCutoff=now-30*DAY_MS;
  const soldByProduct = new Map<number, number>();
  const monthlySales = new Map<number, number>();
  const sales60=new Map<number,number>(),sales90=new Map<number,number>();
  const cutoff60=now-60*DAY_MS,cutoff90=now-90*DAY_MS;
  const firstSaleByProduct = new Map<number, number>();
  const firstReceipt = new Map<number,number>();
  const openingProducts = new Set<number>();
  const lotsById = new Map<string,InventoryLot>();
  const rotation = new Map<number,{units:number;daysWeighted:number}>();
  for(const lot of options.lots??[]){
    lotsById.set(lot.id,lot);
    if(lot.opening){openingProducts.add(lot.productId);continue;}
    const received=dateValue(lot.receivedAt);
    if(received!==null&&received<=now&&Number.isFinite(lot.quantityReceived)&&lot.quantityReceived>0)
      firstReceipt.set(lot.productId,Math.min(firstReceipt.get(lot.productId)??received,received));
  }
  // Returns and cancellations are attributed to the original sale cohort, never to unrelated recent sales.
  const salesById=new Map(sales.map(s=>[s.id,s]));
  const returned=new Map<number,Map<number,number>>();
  for(const a of options.adjustments??[]){
    const timestamp=dateValue(a.date),original=salesById.get(a.saleId);
    if(timestamp===null||timestamp>now||!original)continue;
    const priorTime=dateValue(original.date);
    if(priorTime===null||timestamp<priorTime)continue;
    const byProduct=returned.get(a.saleId)??new Map<number,number>();
    for(const line of a.items){
      const prior=original.items?.find(i=>i.productId===line.productId);
      if(!prior)continue;
      const qty=line.quantity*(line.baseUnitsPerSale??prior.baseUnitsPerSale??1);
      if(Number.isFinite(qty)&&qty>0)byProduct.set(line.productId,(byProduct.get(line.productId)??0)+qty);
    }
    returned.set(a.saleId,byProduct);
  }
  for(const sale of sales){
    const timestamp=dateValue(sale.date);
    if(timestamp===null||timestamp>now)continue;
    const units=new Map<number,number>();
    for(const line of sale.items??[]){
      const multiplier=line.baseUnitsPerSale??1,qty=line.qty*multiplier;
      if(!Number.isFinite(line.productId)||!Number.isFinite(qty)||line.qty<=0||multiplier<=0)continue;
      firstSaleByProduct.set(line.productId,Math.min(firstSaleByProduct.get(line.productId)??timestamp,timestamp));
      units.set(line.productId,(units.get(line.productId)??0)+qty);
    }
    if(timestamp<Math.min(cutoff,monthlyCutoff,cutoff90))continue;
    const changes=returned.get(sale.id);
    for(const [id,gross] of units){
      const net=Math.max(0,gross-(changes?.get(id)??0));
      if(timestamp>=cutoff)soldByProduct.set(id,(soldByProduct.get(id)??0)+net);
      if(timestamp>=monthlyCutoff)monthlySales.set(id,(monthlySales.get(id)??0)+net);
      if(timestamp>=cutoff60)sales60.set(id,(sales60.get(id)??0)+net);
      if(timestamp>=cutoff90)sales90.set(id,(sales90.get(id)??0)+net);
    }
    if(timestamp<cutoff)continue;
    // Rotation uses only actual lot allocations and real receipts. Adjusted sale/product
    // pairs are omitted rather than guessing which lot was returned.
    const traced=new Map<number,number>();
    for(const allocation of sale.lotAllocations??[]){
      const lot=lotsById.get(allocation.lotId);
      if(!lot||lot.opening||(changes?.get(lot.productId)??0)>0)continue;
      const received=dateValue(lot.receivedAt);
      if(received===null||received>timestamp||!Number.isFinite(allocation.quantity)||allocation.quantity<=0)continue;
      const already=traced.get(lot.productId)??0;
      const qty=Math.min(allocation.quantity,Math.max(0,(units.get(lot.productId)??0)-already));
      if(qty<=0)continue;
      traced.set(lot.productId,already+qty);
      const old=rotation.get(lot.productId)??{units:0,daysWeighted:0};
      rotation.set(lot.productId,{units:old.units+qty,daysWeighted:old.daysWeighted+qty*(timestamp-received)/DAY_MS});
    }
  }
  const recommendations: PurchaseRecommendation[] = [];
  for (const product of products) {
    if(product.archivedAt||product.itemType==='Servicio')continue;
    const soldUnits = soldByProduct.get(product.id) ?? 0;
    const firstSale=firstSaleByProduct.get(product.id), receipt=firstReceipt.get(product.id);
    // Only a documented recent receipt can shorten the observation window. A first
    // recorded sale alone does not establish when the product became available.
    const recentReceipt=receipt!==undefined&&!openingProducts.has(product.id)&&(firstSale===undefined||firstSale>=receipt)&&receipt>cutoff;
    const observedDays=recentReceipt?Math.max(1,Math.min(historyDays,Math.ceil((now-receipt)/DAY_MS))):historyDays;
    const averageDailyDemand=soldUnits/observedDays;
    const soldLast30Days=monthlySales.get(product.id)??0;
    const averageMonthlyDemand=averageDailyDemand*30;
    const traced=rotation.get(product.id);
    const averageDaysToSale=traced&&traced.units>0?traced.daysWeighted/traced.units:null;
    const tracedSoldUnits=traced?.units??0;
    const limitedData=soldUnits===0||observedDays<Math.min(historyDays,14);
    const policy=rotationPlanningPolicy(averageDailyDemand,targetCoverageDays,averageDaysToSale,tracedSoldUnits,soldUnits,observedDays);
    const coverage=options.adaptiveCoverage?policy.plannedCoverageDays:targetCoverageDays;
    const documentedLead=options.leadTimeByProduct?.get(product.id);
    const historicalLead=documentedLead!==undefined&&Number.isFinite(documentedLead)&&documentedLead>=0;
    const leadDays=historicalLead?documentedLead!:leadTimeDays;
    const daysOfStock = averageDailyDemand > 0 ? product.stock / averageDailyDemand : null;
    const stockLow = product.minStock>0&&product.stock <= product.minStock;
    const expiryDate = product.expiry ? dateValue(product.expiry + 'T12:00:00') : null;
    const daysUntilExpiry = expiryDate === null ? Infinity : Math.ceil((expiryDate - new Date(asOf.getFullYear(), asOf.getMonth(), asOf.getDate()).getTime()) / DAY_MS);
    const expiryRisk = daysUntilExpiry >= 0 && daysUntilExpiry <= 120;
    const reorderPoint = averageDailyDemand > 0 ? averageDailyDemand * (leadDays + safetyDays) : product.minStock;
    const needsReorder = stockLow || (averageDailyDemand > 0 && product.stock <= reorderPoint);
    if (!needsReorder) continue;
    // Purchase suggestions avoid excessive near-expiry stock; operational risk alerts
    // must still report a potential shortage rather than silently hide the product.
    if (expiryRisk && !stockLow && !options.includeExpiryRiskForAlerts) continue;

    const targetStock = averageDailyDemand > 0
      ? Math.max(options.adaptiveCoverage?product.minStock:product.minStock * 2, Math.ceil(averageDailyDemand * (leadDays + coverage + safetyDays)))
      : options.adaptiveCoverage?product.minStock:Math.max(product.minStock * 2, product.minStock + 1);
    const suggestedQuantity = Math.max(0, Math.ceil(targetStock - product.stock));
    if (suggestedQuantity <= 0) continue;
    const projectedDays = daysOfStock === null ? null : Math.floor(daysOfStock);
    const priority: PurchaseRecommendation['priority'] =
      stockLow || (projectedDays !== null && projectedDays <= leadDays) ? 'Alta' :
      (projectedDays !== null && projectedDays <= leadDays + safetyDays + 7) ? 'Media' : 'Baja';
    const reason = soldUnits===0
      ? `Existencia ${product.stock}, mínimo ${product.minStock}. No hay ventas recientes registradas; cantidad sugerida basada solo en el mínimo configurado.`
      : `Vendidas ${soldUnits} unidades en ${observedDays} días de observación (${soldLast30Days} en los últimos 30 días); promedio ${averageDailyDemand.toFixed(2)} al día y cobertura aproximada de ${projectedDays ?? 0} días.${expiryRisk ? ' Revisar vencimiento próximo antes de comprar.' : ''}`;
    recommendations.push({
      product, soldUnits, soldLast30Days, averageMonthlyDemand, averageDaysToSale, tracedSoldUnits, observedDays, averageDailyDemand, daysOfStock, suggestedQuantity,
      estimatedCost: Number((suggestedQuantity * Math.max(0, product.cost)).toFixed(2)),
      priority, reason, limitedData, soldLast60Days:sales60.get(product.id)??0,soldLast90Days:sales90.get(product.id)??0,...policy,plannedCoverageDays:coverage,leadDays,historicalLead,
    });
  }

  const priorityOrder = { Alta: 0, Media: 1, Baja: 2 };
  return recommendations.sort((a, b) => priorityOrder[a.priority] - priorityOrder[b.priority] || (a.daysOfStock ?? Infinity) - (b.daysOfStock ?? Infinity) || b.averageDailyDemand-a.averageDailyDemand);
}
