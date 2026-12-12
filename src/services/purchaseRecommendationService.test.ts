import { describe, expect, it } from 'vitest';
import type { Product, SaleRecord, InventoryLot, SaleAdjustmentRecord } from '../domain/types';
import { buildPurchaseRecommendations } from './purchaseRecommendationService';

const product = (overrides: Partial<Product> = {}): Product => ({
  id: 1, code: 'A1', name: 'Producto A', category: 'Medicamentos', laboratory: 'Lab',
  presentation: 'Caja', cost: 10, retail: 20, wholesale: 18, stock: 2, minStock: 5,
  lot: '', expiry: '2027-12-31', supplier: 'Proveedor', ...overrides,
});

const sale = (date: string, productId: number, qty: number): SaleRecord => ({
  id: Date.parse(date), total: qty * 20, cost: qty * 10, profit: qty * 10,
  payment: 'Efectivo', type: 'minorista', date,
  items: [{ productId, productName: 'Producto A', category: 'Medicamentos', laboratory: 'Lab', qty, unitCost: 10, unitPrice: 20, revenue: qty * 20, cost: qty * 10, profit: qty * 10 }],
});

describe('buildPurchaseRecommendations', () => {
  const asOf = new Date('2026-10-19T12:00:00');

  it('suggests replenishment from configured minimum when there is no sales history', () => {
    const result = buildPurchaseRecommendations([product()], [], { asOf });
    expect(result).toHaveLength(1);
    expect(result[0].suggestedQuantity).toBeGreaterThan(0);
    expect(result[0].limitedData).toBe(true);
    expect(result[0].estimatedCost).toBe(result[0].suggestedQuantity * 10);
  });

  it('uses recent product-level sales and marks urgent low coverage', () => {
    const result = buildPurchaseRecommendations(
      [product({ stock: 3, minStock: 2 })],
      [sale('2026-10-01T12:00:00.000Z', 1, 30)],
      { asOf, historyDays: 60, leadTimeDays: 14 },
    );
    expect(result).toHaveLength(1);
    expect(result[0].limitedData).toBe(false);
    expect(result[0].soldUnits).toBe(30);
    expect(result[0].priority).toBe('Alta');
    expect(result[0].suggestedQuantity).toBeGreaterThan(0);
  });

  it('does not suggest products with healthy stock and no recent sales', () => {
    const result = buildPurchaseRecommendations([product({ stock: 30, minStock: 5 })], [], { asOf });
    expect(result).toHaveLength(0);
  });

  it('ignores sales outside the selected history window', () => {
    const result = buildPurchaseRecommendations(
      [product({ stock: 30, minStock: 5 })],
      [sale('2026-01-01T12:00:00.000Z', 1, 100)],
      { asOf, historyDays: 60 },
    );
    expect(result).toHaveLength(0);
  });
});

describe('receipt-based purchase demand and lot rotation',()=>{
 const asOf=new Date('2026-11-30T12:00:00Z');
 const lot=(overrides:Partial<InventoryLot>={}):InventoryLot=>({id:'lot1',productId:1,lotCode:'L1',expiry:'2028-01-01',receivedAt:'2026-11-20T12:00:00Z',supplier:'Proveedor',unitCost:10,quantityReceived:20,quantityRemaining:10,sourceReference:'COMPRA-1',opening:false,...overrides});
 it('uses a documented initial receipt rather than the date of the first sale',()=>{
   const s=sale('2026-11-25T12:00:00Z',1,10);
   s.lotAllocations=[{lotId:'lot1',lotCode:'L1',expiry:'2028-01-01',quantity:10,unitCost:10}];
   const [r]=buildPurchaseRecommendations([product({stock:0,minStock:0,expiry:'2028-01-01'})],[s],{asOf,lots:[lot()],leadTimeDays:0,safetyDays:0,targetCoverageDays:30});
   expect(r.observedDays).toBe(10);expect(r.soldLast30Days).toBe(10);expect(r.averageMonthlyDemand).toBe(30);expect(r.averageDaysToSale).toBe(5);expect(r.tracedSoldUnits).toBe(10);expect(r.suggestedQuantity).toBe(30);
 });
 it('keeps a full observation window when only sale dates or opening lots exist',()=>{
   const [r]=buildPurchaseRecommendations([product({stock:0})],[sale('2026-11-29T12:00:00Z',1,12)],{asOf,lots:[lot({opening:true})]});
   expect(r.observedDays).toBe(60);expect(r.averageMonthlyDemand).toBe(6);expect(r.averageDaysToSale).toBeNull();
 });
 it('reports the latest 30 days separately from the demand window and preserves base units',()=>{
   const older=sale('2026-10-15T12:00:00Z',1,6),recent=sale('2026-11-15T12:00:00Z',1,3);
   recent.items![0].baseUnitsPerSale=4;
   const [r]=buildPurchaseRecommendations([product({stock:0})],[older,recent],{asOf});
   expect(r.soldUnits).toBe(18);expect(r.soldLast30Days).toBe(12);expect(r.averageMonthlyDemand).toBe(9);
 });
 it('does not subtract a return of an old sale from current monthly sales',()=>{
   const older=sale('2026-09-01T12:00:00Z',1,20),recent=sale('2026-11-15T12:00:00Z',1,10);
   const adjust={id:1,saleId:older.id,date:'2026-11-20T12:00:00Z',items:[{productId:1,quantity:8}]} as SaleAdjustmentRecord;
   const [r]=buildPurchaseRecommendations([product({stock:0})],[older,recent],{asOf,adjustments:[adjust]});
   expect(r.soldUnits).toBe(10);expect(r.soldLast30Days).toBe(10);
 });
 it('weights actual lot days by sold units and omits adjusted sales from rotation',()=>{
   const s=sale('2026-11-25T12:00:00Z',1,8);
   s.lotAllocations=[{lotId:'lot1',lotCode:'L1',expiry:'2028-01-01',quantity:2,unitCost:10},{lotId:'lot2',lotCode:'L2',expiry:'2028-01-01',quantity:6,unitCost:10}];
   const lots=[lot(),lot({id:'lot2',lotCode:'L2',receivedAt:'2026-11-23T12:00:00Z'})];
   const [r]=buildPurchaseRecommendations([product({stock:0})],[s],{asOf,lots});
   expect(r.averageDaysToSale).toBe(2.75);expect(r.tracedSoldUnits).toBe(8);
   const adjust={id:1,saleId:s.id,date:'2026-11-26T12:00:00Z',items:[{productId:1,quantity:3}]} as SaleAdjustmentRecord;
   const [net]=buildPurchaseRecommendations([product({stock:0})],[s],{asOf,lots,adjustments:[adjust]});
   expect(net.soldLast30Days).toBe(5);expect(net.averageDaysToSale).toBeNull();
 });
});

describe('adaptive purchasing',()=>{
 const asOf=new Date('2026-11-30T12:00:00Z');
 const opts={asOf,historyDays:60,leadTimeDays:0,safetyDays:0,targetCoverageDays:30,adaptiveCoverage:true};
 it('adapts coverage to demand in base units rather than using the same horizon for every product',()=>{
  const products=[product({id:1,stock:0,minStock:0}),product({id:2,stock:0,minStock:0}),product({id:3,stock:0,minStock:0})];
  const rows=buildPurchaseRecommendations(products,[sale('2026-11-10T12:00:00Z',1,120),sale('2026-11-11T12:00:00Z',2,30),sale('2026-11-12T12:00:00Z',3,6)],opts);
  const a=rows.find(r=>r.product.id===1)!,b=rows.find(r=>r.product.id===2)!,c=rows.find(r=>r.product.id===3)!;
  expect([a.rotationClass,b.rotationClass,c.rotationClass]).toEqual(['Alta','Media','Baja']);
  expect([a.plannedCoverageDays,b.plannedCoverageDays,c.plannedCoverageDays]).toEqual([30,21,7]);
  expect([a.suggestedQuantity,b.suggestedQuantity,c.suggestedQuantity]).toEqual([60,11,1]);
 });
 it('does not inflate a minimum-only replenishment and uses a documented lead when available',()=>{
  const [noSales]=buildPurchaseRecommendations([product({stock:2,minStock:5})],[],opts);
  expect(noSales.suggestedQuantity).toBe(3);expect(noSales.rotationClass).toBe('Sin movimiento');
  const [row]=buildPurchaseRecommendations([product({stock:0,minStock:0})],[sale('2026-11-10T12:00:00Z',1,60)],{...opts,leadTimeByProduct:new Map([[1,4]])});
  expect(row.historicalLead).toBe(true);expect(row.leadDays).toBe(4);expect(row.suggestedQuantity).toBe(34);
 });
 it('reports the three independent net demand windows',()=>{
  const s=[sale('2026-11-20T12:00:00Z',1,10),sale('2026-10-15T12:00:00Z',1,20),sale('2026-09-15T12:00:00Z',1,30)];
  const adjustment={id:1,saleId:s[0].id,date:'2026-11-25T12:00:00Z',items:[{productId:1,quantity:2}]} as SaleAdjustmentRecord;
  const [row]=buildPurchaseRecommendations([product({stock:0,minStock:0})],s,{...opts,adjustments:[adjustment]});
  expect([row.soldLast30Days,row.soldLast60Days,row.soldLast90Days]).toEqual([8,28,58]);
 });
 it('reduces excessive coverage when traced units consistently take a long time to sell',()=>{
  const s=sale('2026-11-25T12:00:00Z',1,60);
  s.lotAllocations=[{lotId:'slow',lotCode:'L',expiry:'2028-01-01',quantity:60,unitCost:10}];
  const lots=[{id:'slow',productId:1,lotCode:'L',expiry:'2028-01-01',receivedAt:'2026-09-01T12:00:00Z',supplier:'Proveedor',unitCost:10,quantityReceived:60,quantityRemaining:0,sourceReference:'C-1',opening:false}] as InventoryLot[];
  const [row]=buildPurchaseRecommendations([product({stock:0,minStock:0})],[s],{...opts,lots});
  expect(row.rotationBasis).toBe('Lotes trazables');expect(row.rotationClass).toBe('Baja');expect(row.plannedCoverageDays).toBe(7);expect(row.suggestedQuantity).toBe(7);
 });
});
