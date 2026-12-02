import type { CartItem, Product, ProductUnitPresentation, PurchaseItem } from '../domain/types';
import { isExpiryAtLeastSixMonths } from './expiryService';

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
type PurchasePrices = Pick<Product, 'retail' | 'wholesale'>;
export const purchasePriceMargins = { retail: 40, wholesale: 20 } as const;
export type PurchasePriceProposal = {
  product: Product;
  receivedUnits: number;
  newStock: number;
  averageCost: number;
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
    if (item.expiry && (!summary.earliestExpiry || item.expiry < summary.earliestExpiry)) {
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
  return { newStock, averageCost: Number(average.toFixed(2)) };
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
    const { newStock, averageCost } = averagePurchaseCost(product, summary);
    const prices = suggestedPurchasePrices(product, averageCost);
    return [{
      product,
      receivedUnits: summary.quantity,
      newStock,
      averageCost,
      incomingCost: summary.value / summary.quantity,
      prices,
      presentations: prices && product.unitInventoryEnabled ? withPurchasePrices(product, prices).unitPresentations : undefined,
    }];
  });
}

function withPurchasePrices(product: Product, prices: PurchasePrices): Product {
  if (!product.unitInventoryEnabled) return { ...product, ...prices };
  const unitPresentations = (product.unitPresentations ?? []).map(option => ({
    ...option,
    retailPrice: Number((prices.retail * option.unitsPerPresentation).toFixed(2)),
    wholesalePrice: Number((prices.wholesale * option.unitsPerPresentation).toFixed(2)),
  }));
  return { ...product, ...prices, unitPresentations };
}

export function applyPurchaseToInventory(
  products: Product[],
  items: PurchaseItem[],
  supplier: string,
  confirmedPriceUpdates?: ReadonlySet<number>,
): Product[] {
  if (!items.length) throw new Error('La compra debe contener al menos un producto.');
  if (items.some(item => !products.some(product => product.id === item.id))) throw new Error('No se encontró un producto de la compra en el inventario.');
  const received = receivedStockByProduct(items);
  const invalidExpiry = items.find(item => !isExpiryAtLeastSixMonths(item.expiry));
  if (invalidExpiry) throw new Error(`No se puede recibir “${invalidExpiry.name}”: el vencimiento debe ser de al menos seis meses desde hoy.`);
  purchaseTotal(items);
  if (products.some(product => !Number.isFinite(product.stock) || product.stock < 0 || !Number.isFinite(product.cost) || product.cost < 0)) throw new Error('El inventario contiene una existencia o costo inválido.');

  return products.map(product => {
    const summary = received.get(product.id);
    if (!summary) return product;
    const { newStock, averageCost } = averagePurchaseCost(product, summary);
    const receivedExpiry = summary.earliestExpiry;
    const expiry = product.expiry && product.stock > 0 && receivedExpiry
      ? (product.expiry < receivedExpiry ? product.expiry : receivedExpiry)
      : receivedExpiry || product.expiry;
    const updated = { ...product, stock: newStock, cost: averageCost, expiry, supplier: supplier.trim() || product.supplier };

    const reprice = confirmedPriceUpdates?.has(product.id) ??
      (product.autoUpdatePurchasePrices === true && averageCost !== product.cost);
    if (reprice) {
      const prices = suggestedPurchasePrices(product, averageCost);
      if (prices) return withPurchasePrices(updated, prices);
      return updated;
    }
    // Preserve the existing logistics receipt behavior for legacy unitized products.
    if (!confirmedPriceUpdates && product.autoUpdatePurchasePrices === undefined && product.unitInventoryEnabled) {
      const marginFor = (price: number, fallback: number) =>
        price > product.cost ? Math.min(0.999, (price - product.cost) / price) : fallback;
      return withPurchasePrices(updated, {
        retail: Number((averageCost / (1 - marginFor(product.retail, 0.4))).toFixed(2)),
        wholesale: Number((averageCost / (1 - marginFor(product.wholesale, 0.2))).toFixed(2)),
      });
    }
    return updated;
  });
}

export function purchaseTotal(items: PurchaseItem[]): number {
  const total = items.reduce((sum, item) => sum + item.unitCost * item.qty, 0);
  if (!Number.isFinite(total)) throw new Error('El total de la compra está fuera de rango. Verifica cantidades y costos.');
  return total;
}
