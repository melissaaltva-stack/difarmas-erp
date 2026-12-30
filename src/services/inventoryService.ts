import type { CartItem, Product, ProductUnitPresentation, PurchaseItem } from '../domain/types';
import { isValidDateOnly } from '../utils/dates';

export function applySaleToInventory(products: Product[], sold: CartItem[]): Product[] {
  if (!sold.length) throw new Error('La venta debe contener al menos un producto.');
  if (new Set(sold.map(item => item.id)).size !== sold.length) throw new Error('La venta contiene productos duplicados.');
  if (sold.some(item => !products.some(product => product.id === item.id))) throw new Error('No se encontró un producto del carrito en el inventario.');
  const invalid = sold.find(item => !Number.isFinite(item.qty) || item.qty <= 0 || !Number.isFinite(item.price) || item.price < 0 || !Number.isFinite(item.cost) || item.cost < 0 || !Number.isFinite(item.price * item.qty) || !Number.isFinite(item.cost * item.qty));
  if (invalid) throw new Error('Cantidad, precio y costo de venta deben ser válidos.');
  const saleTotal = sold.reduce((sum, item) => sum + item.price * item.qty, 0);
  const saleCost = sold.reduce((sum, item) => sum + item.cost * item.qty, 0);
  if (!Number.isFinite(saleTotal) || !Number.isFinite(saleCost) || !Number.isFinite(saleTotal - saleCost)) throw new Error('El total o costo de la venta está fuera de rango. Verifica los importes.');
  if (products.some(product => !Number.isFinite(product.stock) || product.stock < 0 || !Number.isFinite(product.cost) || product.cost < 0)) throw new Error('El inventario contiene una existencia o costo inválido.');
  const requestedByProduct = new Map<number,number>();
  sold.forEach(item => requestedByProduct.set(item.id,(requestedByProduct.get(item.id)??0)+item.qty));
  for (const [productId,quantity] of requestedByProduct) {
    const product=products.find(p=>p.id===productId);
    if(!product) throw new Error('No se encontró un producto del carrito en el inventario.');
    if(quantity>product.stock) throw new Error('Stock insuficiente para el producto seleccionado.');
  }
  return products.map(product => { const quantity=requestedByProduct.get(product.id)??0; return quantity>0 ? { ...product, stock: product.stock - quantity } : product; });
}

export function purchaseItemsInBaseUnits(items: PurchaseItem[]): PurchaseItem[] {
  return items.map(item => {
    const units = item.baseUnitsPerPurchase ?? 1;
    if (!Number.isInteger(units) || units < 1 || units > 1000000) {
      throw new Error('La presentación de compra debe tener una cantidad válida de unidades.');
    }
    return {
      ...item,
      qty: item.qty * units,
      unitCost: item.unitCost / units,
      purchaseUnit: undefined,
      baseUnitsPerPurchase: 1,
    };
  });
}

type ReceivedStock = { quantity: number; value: number; earliestExpiry?: string };
export type PurchasePrices = Pick<Product, 'retail' | 'wholesale'>;
export type PurchasePriceOverride=PurchasePrices & {productId:number};
export const validPurchaseSalePrice=(value:number)=>Number.isFinite(value)&&value>0&&Number.isSafeInteger(Math.round(value*100))&&Math.abs(value*100-Math.round(value*100))<0.000001;
export const purchasePriceMargins = { retail: 40, wholesale: 20 } as const;
export type PurchasePriceProposal = {
  product: Product;
  receivedUnits: number;
  newStock: number;
  averageCost: number;
  costIncreased: boolean;
  incomingCost: number;
  prices?: PurchasePrices;
  presentations?: ProductUnitPresentation[];
};

function receivedStockByProduct(items: PurchaseItem[]): Map<number, ReceivedStock> {
  const received = new Map<number, ReceivedStock>();
  for (const item of items) {
    if (!Number.isFinite(item.qty) || item.qty <= 0 || !Number.isFinite(item.unitCost) ||
        item.unitCost < 0 || !Number.isFinite(item.qty * item.unitCost)) {
      throw new Error('Cantidad y costo de compra deben ser válidos.');
    }
    const summary = received.get(item.id) ?? { quantity: 0, value: 0 };
    summary.quantity += item.qty;
    summary.value += item.unitCost * item.qty;
    if (isValidDateOnly(item.expiry) && (!summary.earliestExpiry || item.expiry < summary.earliestExpiry)) {
      summary.earliestExpiry = item.expiry;
    }
    received.set(item.id, summary);
  }
  return received;
}

function averagePurchaseCost(product: Product, received: ReceivedStock) {
  const newStock = product.stock + received.quantity;
  const inventoryValue = product.stock * product.cost;
  const average = (inventoryValue + received.value) / newStock;
  if (!Number.isFinite(newStock) || newStock <= 0 || !Number.isFinite(inventoryValue) ||
      !Number.isFinite(received.value) || !Number.isFinite(average)) {
    throw new Error('La compra produciría una existencia o costo fuera de rango. Verifica los datos.');
  }
  const averageCost = Number(average.toFixed(2));
  const previousCost = Number(product.cost.toFixed(2));
  return { newStock, averageCost, costIncreased: previousCost > 0 && averageCost > previousCost };
}

function suggestedPurchasePrices(product: Product, cost: number): PurchasePrices | undefined {
  if (product.itemType === 'Servicio' || product.priceIncludesTax === true || cost <= 0) return;
  const roundUp = (raw: number) => Math.ceil(raw * 100 - 1e-9) / 100;
  const retail = roundUp(cost / (1 - purchasePriceMargins.retail / 100));
  const wholesale = roundUp(cost / (1 - purchasePriceMargins.wholesale / 100));
  if (Number.isFinite(retail) && Number.isFinite(wholesale)) return { retail, wholesale };
}

export function purchasePriceProposals(products: Product[], items: PurchaseItem[]): PurchasePriceProposal[] {
  const received = receivedStockByProduct(purchaseItemsInBaseUnits(items));
  return products.flatMap(product => {
    const summary = received.get(product.id);
    if (!summary || product.itemType === 'Servicio') return [];
    const { newStock, averageCost, costIncreased } = averagePurchaseCost(product, summary);
    const prices = suggestedPurchasePrices(product, averageCost);
    return [{
      product,
      receivedUnits: summary.quantity,
      newStock,
      averageCost,
      costIncreased,
      incomingCost: summary.value / summary.quantity,
      prices,
      presentations: prices && product.unitInventoryEnabled ? withPurchasePrices(product, prices).unitPresentations : undefined,
    }];
  });
}

export function purchasePricePresentations(product:Product,prices:PurchasePrices):ProductUnitPresentation[]|undefined{
  if(!product.unitInventoryEnabled)return undefined;
  return (product.unitPresentations??[]).map(option=>({...option,retailPrice:Number((prices.retail*option.unitsPerPresentation).toFixed(2)),wholesalePrice:Number((prices.wholesale*option.unitsPerPresentation).toFixed(2))}));
}

function withPurchasePrices(product: Product, prices: PurchasePrices): Product {
  if (!product.unitInventoryEnabled) return { ...product, ...prices };
  const unitPresentations=purchasePricePresentations(product,prices);
  return { ...product, ...prices, unitPresentations };
}

export function applyPurchaseToInventory(
  products: Product[],
  items: PurchaseItem[],
  supplier: string,
  confirmedPriceUpdates: ReadonlySet<number> = new Set(),
  priceOverrides: readonly PurchasePriceOverride[] = [],
): Product[] {
  if (!items.length) throw new Error('La compra debe contener al menos un producto.');
  if (items.some(item => !products.some(product => product.id === item.id))) throw new Error('No se encontró un producto de la compra en el inventario.');
  const received = receivedStockByProduct(items);
  purchaseTotal(items);
  if (products.some(product => !Number.isFinite(product.stock) || product.stock < 0 || !Number.isFinite(product.cost) || product.cost < 0)) throw new Error('El inventario contiene una existencia o costo inválido.');
  const overrides=new Map<number,PurchasePrices>();
  for(const {productId,retail,wholesale} of priceOverrides){
    const product=products.find(p=>p.id===productId),summary=received.get(productId);
    if(!product||!summary||!confirmedPriceUpdates.has(productId)||overrides.has(productId)||!validPurchaseSalePrice(retail)||!validPurchaseSalePrice(wholesale))throw new Error('El precio elegido debe corresponder a un producto aprobado y tener hasta dos decimales.');
    const {averageCost,costIncreased}=averagePurchaseCost(product,summary);
    if(!costIncreased||!suggestedPurchasePrices(product,averageCost))throw new Error('El producto no admite actualización de precio en esta recepción.');
    const prices={retail,wholesale};
    if(purchasePricePresentations(product,prices)?.some(p=>!validPurchaseSalePrice(p.retailPrice)||!validPurchaseSalePrice(p.wholesalePrice)))throw new Error('El precio de una presentación queda fuera de rango.');
    overrides.set(productId,prices);
  }

  return products.map(product => {
    const summary = received.get(product.id);
    if (!summary) return product;
    const { newStock, averageCost, costIncreased } = averagePurchaseCost(product, summary);
    const receivedExpiry = summary.earliestExpiry;
    const previousExpiry = product.stock > 0 && isValidDateOnly(product.expiry) ? product.expiry : '';
    const expiry = receivedExpiry && (!previousExpiry || receivedExpiry < previousExpiry) ? receivedExpiry : previousExpiry;
    const updated = { ...product, stock: newStock, cost: averageCost, expiry, supplier: supplier.trim() || product.supplier };

    if (costIncreased && confirmedPriceUpdates.has(product.id)) {
      const prices = overrides.get(product.id)??suggestedPurchasePrices(product, averageCost);
      if (prices) return withPurchasePrices(updated, prices);
    }
    return updated;
  });
}

export function purchaseTotal(items: PurchaseItem[]): number {
  const total = items.reduce((sum, item) => sum + item.unitCost * item.qty, 0);
  if (!Number.isFinite(total)) throw new Error('El total de la compra está fuera de rango. Verifica cantidades y costos.');
  return total;
}
