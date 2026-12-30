import { describe, expect, it } from 'vitest';
import type { CartItem, Product, PurchaseItem } from '../domain/types';
import { applyPurchaseToInventory, applySaleToInventory, purchaseItemsInBaseUnits, purchasePriceProposals } from './inventoryService';

const product: Product = {
  id: 1, code: 'P-1', name: 'Producto prueba', category: 'Medicamentos',
  laboratory: 'Genérico', presentation: 'Caja', cost: 10, retail: 15,
  wholesale: 13, stock: 5, minStock: 1, lot: 'L1', expiry: '2027-12-31',
  supplier: 'Proveedor A',
};
const cartItem = (qty: number): CartItem => ({ ...product, qty, price: 15 });
const purchaseItem = (qty: number, unitCost: number): PurchaseItem => ({ ...product, qty, unitCost });

describe('inventoryService', () => {
  it('reduces stock for a valid sale', () => {
    expect(applySaleToInventory([product], [cartItem(2)])[0].stock).toBe(3);
  });

  it('rejects a sale when individual lines are finite but the aggregate total overflows', () => {
    const first = { ...cartItem(1), price: Number.MAX_VALUE * 0.75 };
    const second = { ...cartItem(1), id: 2, price: Number.MAX_VALUE * 0.75 };
    expect(() => applySaleToInventory([product, { ...product, id: 2 }], [first, second])).toThrow(/total o costo de la venta está fuera de rango/);
  });

  it('rejects sales that exceed stock', () => {
    expect(() => applySaleToInventory([product], [cartItem(6)])).toThrow(/Stock insuficiente/);
  });

  it('rejects a sale item that is not in inventory', () => {
    expect(() => applySaleToInventory([product], [{ ...cartItem(1), id: 99 }])).toThrow(/No se encontró/);
  });

  it('rejects duplicate product lines in a sale', () => {
    expect(() => applySaleToInventory([product], [cartItem(2), cartItem(2)])).toThrow(/duplicados/);
  });

  it('rejects invalid sale prices and costs', () => {
    expect(() => applySaleToInventory([product], [{ ...cartItem(1), price: Number.NaN }])).toThrow(/precio y costo/);
    expect(() => applySaleToInventory([{ ...product, cost: -1 }], [cartItem(1)])).toThrow(/costo inválido/);
  });

  it('updates stock and weighted-average cost after a purchase', () => {
    const result = applyPurchaseToInventory([product], [purchaseItem(5, 20)], 'Proveedor B')[0];
    expect(result.stock).toBe(10);
    expect(result.cost).toBe(15);
    expect(result.supplier).toBe('Proveedor B');
  });

  it.each(['', '2027-02-31'])('receives stock without a usable expiry (%j)', expiry => {
    const item = { ...purchaseItem(2, 10), expiry };
    expect(applyPurchaseToInventory([product], [item], 'Proveedor B')[0])
      .toMatchObject({ stock: 7, expiry: product.expiry });
    expect(applyPurchaseToInventory([{ ...product, stock: 0 }], [item], 'Proveedor B')[0])
      .toMatchObject({ stock: 2, expiry: '' });
  });

  it('keeps unit and package sale prices until an increase is approved', () => {
    const fractionable: Product = { ...product, unitInventoryEnabled: true, baseUnitName: 'Tableta', unitPresentations: [{ id: 'box', name: 'Caja', unitsPerPresentation: 100, retailPrice: 1500, wholesalePrice: 1300 }] };
    const batch = [purchaseItem(5, 20)];
    const [unchangedPrices] = applyPurchaseToInventory([fractionable], batch, 'Proveedor B');
    expect(unchangedPrices).toMatchObject({ cost: 15, retail: 15, wholesale: 13, unitPresentations: fractionable.unitPresentations });
    const [approved] = applyPurchaseToInventory([fractionable], batch, 'Proveedor B', new Set([1]));
    expect(approved).toMatchObject({ cost: 15, retail: 25, wholesale: 18.75,
      unitPresentations: [{ retailPrice: 2500, wholesalePrice: 1875 }] });
  });

  it('aggregates multiple lots of the same product into stock and weighted average cost', () => {
    const first={...purchaseItem(2,20),lot:'LOTE-A',expiry:'2027-12-31'};
    const second={...purchaseItem(3,30),lot:'LOTE-B',expiry:'2028-06-30'};
    const result=applyPurchaseToInventory([product],[first,second],'Proveedor B')[0];
    expect(result.stock).toBe(10);
    // Existing inventory: 5 × 10; new lots: 2 × 20 and 3 × 30.
    // Weighted cost = (50 + 40 + 90) / 10 = 18.
    expect(result.cost).toBe(18);
    expect(result.expiry).toBe('2027-12-31');
  });

  it('rejects purchase items that are not in inventory', () => {
    expect(() => applyPurchaseToInventory([product], [{ ...purchaseItem(1, 10), id: 99 }], 'Proveedor')).toThrow(/No se encontró/);
  });

  it('shows and applies the weighted prices only when approved', () => {
    const existing = { ...product, stock: 20, cost: 50, retail: 84, wholesale: 63 };
    const batch = [purchaseItem(10, 57), purchaseItem(20, 61.5)];
    const [proposal] = purchasePriceProposals([existing], batch);
    expect(proposal).toMatchObject({
      receivedUnits: 30, newStock: 50, averageCost: 56, costIncreased: true, incomingCost: 60,
      prices: { retail: 93.34, wholesale: 70 },
    });
    expect(applyPurchaseToInventory([existing], batch, 'Proveedor B', new Set())[0])
      .toMatchObject({ stock: 50, cost: 56, retail: 84, wholesale: 63 });
    expect(applyPurchaseToInventory([existing], batch, 'Proveedor B', new Set([1]))[0])
      .toMatchObject({ stock: 50, cost: 56, retail: 93.34, wholesale: 70 });
  });

  it('applies freely chosen approved prices atomically with weighted cost and preserves unselected prices',()=>{
    const first={...product,stock:20,cost:50,retail:84,wholesale:63,unitInventoryEnabled:true,unitPresentations:[{id:'box',name:'Caja',unitsPerPresentation:10,retailPrice:840,wholesalePrice:630}]};
    const second={...product,id:2,stock:20,cost:50,retail:90,wholesale:70};
    const batch=[purchaseItem(10,60),{...purchaseItem(10,60),id:2}];
    const result=applyPurchaseToInventory([first,second],batch,'Proveedor',new Set([1]),[{productId:1,retail:105.25,wholesale:77.8}]);
    expect(result[0]).toMatchObject({stock:30,cost:53.33,retail:105.25,wholesale:77.8,unitPresentations:[{retailPrice:1052.5,wholesalePrice:778}]});
    expect(result[1]).toMatchObject({stock:30,cost:53.33,retail:90,wholesale:70});
    expect(()=>applyPurchaseToInventory([first],batch.slice(0,1),'Proveedor',new Set(),[{productId:1,retail:105,wholesale:70}])).toThrow();
    for(const bad of [0,-1,Infinity,10.001,NaN])expect(()=>applyPurchaseToInventory([first],batch.slice(0,1),'Proveedor',new Set([1]),[{productId:1,retail:bad,wholesale:70}])).toThrow();
    expect(()=>applyPurchaseToInventory([first],batch.slice(0,1),'Proveedor',new Set([1]),[{productId:1,retail:105,wholesale:70},{productId:1,retail:110,wholesale:75}])).toThrow();
    expect(()=>applyPurchaseToInventory([{...first,priceIncludesTax:true}],batch.slice(0,1),'Proveedor',new Set([1]),[{productId:1,retail:105,wholesale:70}])).toThrow();
  });

  it('normalizes boxes to base units and updates every presentation after approval', () => {
    const existing: Product = {
      ...product, stock: 20, cost: 50, unitInventoryEnabled: true,
      unitPresentations: [{ id: 'box', name: 'Caja', unitsPerPresentation: 10, retailPrice: 780, wholesalePrice: 570 }],
    };
    const boxes = [{ ...purchaseItem(3, 600), baseUnitsPerPurchase: 10 }];
    const [proposal] = purchasePriceProposals([existing], boxes);
    expect(proposal).toMatchObject({ receivedUnits: 30, averageCost: 56, incomingCost: 60 });
    const inBaseUnits = purchaseItemsInBaseUnits(boxes);
    const result = applyPurchaseToInventory([existing], inBaseUnits, 'Proveedor B', new Set([1]))[0];
    expect(result).toMatchObject({ ...proposal.prices, unitPresentations: [
      { unitsPerPresentation: 10, retailPrice: 933.4, wholesalePrice: 700 },
    ] });
    expect(proposal.presentations).toEqual(result.unitPresentations);
    expect(applyPurchaseToInventory([existing], inBaseUnits, 'Proveedor B', new Set())[0].unitPresentations)
      .toEqual(existing.unitPresentations);
  });

  it('ignores legacy automatic pricing and skips repricing tax-inclusive products', () => {
    const legacy = { ...product, stock: 0, autoUpdatePurchasePrices: true };
    const batch = [purchaseItem(3, 60)];
    expect(applyPurchaseToInventory([legacy], batch, 'Proveedor B')[0])
      .toMatchObject({ stock: 3, cost: 60, retail: 15, wholesale: 13 });
    const taxInclusive = { ...legacy, priceIncludesTax: true };
    expect(purchasePriceProposals([taxInclusive], batch)[0].prices).toBeUndefined();
    expect(applyPurchaseToInventory([taxInclusive], batch, 'Proveedor B', new Set([1]))[0].retail).toBe(15);
  });

  it('does not offer an increase for a first cost, an unchanged cost, or a decrease', () => {
    for (const existing of [{...product,cost:0}, {...product,cost:10}, {...product,cost:15}]) {
      const batch=[purchaseItem(5,10)];
      expect(purchasePriceProposals([existing],batch)[0].costIncreased).toBe(false);
      expect(applyPurchaseToInventory([existing],batch,'Proveedor B',new Set([1]))[0])
        .toMatchObject({stock:10,retail:15,wholesale:13});
    }
  });

  it('rejects purchases when existing inventory cost is invalid', () => {
    expect(() => applyPurchaseToInventory([{ ...product, cost: Number.NaN }], [purchaseItem(1, 10)], 'Proveedor')).toThrow(/costo inválido/);
  });

  it('rejects purchase totals that overflow to infinity', () => {
    expect(() => applyPurchaseToInventory([product], [purchaseItem(Number.MAX_VALUE, Number.MAX_VALUE)], 'Proveedor')).toThrow(/Cantidad y costo/);
  });

  it('rejects an aggregate purchase total overflow across different products', () => {
    const first = purchaseItem(1, Number.MAX_VALUE * 0.75);
    const second = { ...purchaseItem(1, Number.MAX_VALUE * 0.75), id: 2 };
    expect(() => applyPurchaseToInventory([product, { ...product, id: 2 }], [first, second], 'Proveedor')).toThrow(/total de la compra está fuera de rango/);
  });

  it('rejects a purchase that would overflow the resulting stock', () => {
    const highStock = { ...product, stock: Number.MAX_VALUE, cost: 0 };
    expect(() => applyPurchaseToInventory([highStock], [purchaseItem(Number.MAX_VALUE, 0)], 'Proveedor')).toThrow(/fuera de rango/);
  });

  it('rejects a purchase whose inventory valuation overflows', () => {
    const highStock = { ...product, stock: Number.MAX_VALUE, cost: 10 };
    expect(() => applyPurchaseToInventory([highStock], [purchaseItem(1, 10)], 'Proveedor')).toThrow(/fuera de rango/);
  });
});
