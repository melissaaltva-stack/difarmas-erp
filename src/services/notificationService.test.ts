import {describe,it,expect} from 'vitest';
import {buildNotifications,buildRotationStockAlerts,pruneResolvedStockReads,isRead,pruneRead,parseStoreAlerts} from './notificationService';
import type {Product,Receivable,InventoryLot,SaleRecord,SaleAdjustmentRecord,PurchaseLogisticsRecord,PurchaseItem} from '../domain/types';
const p={id:1,name:'A',stock:3,minStock:5,cost:10,retail:15,wholesale:11,expiry:'2026-12-01',lot:'A'} as Product;
const base={products:[p],lots:[],fefoIds:[],orders:[],receivables:[],payables:[],checkMargins:true,syncError:false,today:'2026-12-06'};
describe('notification center',()=>{
 it('excludes archived products and service items',()=>{expect(buildNotifications({...base,products:[{...p,archivedAt:'2026-01-01'},{...p,itemType:'Servicio'}]})).toEqual([]);});
 it('detects expiry, stock and margin alerts in priority order',()=>{const r=buildNotifications(base);expect(r[0].priority).toBe('Crítica');expect(r.map(x=>x.id)).toContain('stock:1');expect(r.map(x=>x.id)).toContain('margin:1');});
 it('uses FEFO lots instead of duplicated catalog alerts',()=>{const l={id:'L',productId:1,expiry:'2026-12-01',quantityRemaining:3,lotCode:'L'} as InventoryLot;const r=buildNotifications({...base,lots:[l],fefoIds:[1]});expect(r.filter(x=>x.id.startsWith('expiry:')).map(x=>x.id)).toEqual(['expiry:lot:L']);});
 it('respects credit notes and paid balances',()=>{const r={id:1,customer:'C',dueDate:'2026-12-01',total:100,paid:50,creditNotes:50} as Receivable;expect(buildNotifications({...base,receivables:[r]}).some(x=>x.category==='Finanzas')).toBe(false);});
 it('makes a changed condition unread and removes obsolete read markers',()=>{const r=buildNotifications(base).find(x=>x.id==='stock:1')!;const read={[r.id]:r.version,obsolete:'1'};expect(isRead(r,read)).toBe(true);expect(pruneRead([r],read)).toEqual({[r.id]:r.version});expect(isRead({...r,version:'out'},read)).toBe(false);});
});

const codes=['new_requests','review_requests','customer_approvals','dispatch_pending','delivery_pending','promotions_expiring'];
const summary=codes.map((code,i)=>({code,count:i===0?2:0,version:'a'.repeat(32)}));
describe('commercial notifications',()=>{
 it('groups positive counts with a direct store target',()=>{const rows=parseStoreAlerts(summary);expect(rows).toHaveLength(1);expect(rows[0]).toMatchObject({id:'store:new_requests',target:'tienda_online',category:'Tienda en línea',priority:'Alta'});expect(rows[0].description).toContain('2');});
 it('requires all six unique valid groups',()=>{expect(()=>parseStoreAlerts(summary.slice(0,5))).toThrow();expect(()=>parseStoreAlerts([...summary.slice(0,5),summary[0]])).toThrow();expect(()=>parseStoreAlerts(summary.map((x,i)=>i===0?{...x,count:-1}:x))).toThrow();});
 it('only uses allowed fields and hides zero counts',()=>{expect(parseStoreAlerts(summary.map(x=>({...x,count:0,phone:'private'})))).toEqual([]);});
 it('merges with current alerts and changes read state with changed group version',()=>{const row=parseStoreAlerts(summary)[0];const all=buildNotifications({...base,storeAlerts:[row]});expect(all).toContainEqual(row);expect(isRead({...row,version:'b'.repeat(32)},{[row.id]:row.version})).toBe(false);});
});

describe('high rotation stock alerts',()=>{
 const asOf=new Date('2026-12-06T12:00:00Z');
 const fast={...p,stock:0,minStock:0,expiry:'2028-01-01',supplier:'Proveedor'};
 const sale=(qty=120,date='2026-11-20T12:00:00Z',id=1)=>({id:1,type:'minorista',date,items:[{productId:id,qty,baseUnitsPerSale:1}]} as SaleRecord);
 const alerts=(product:Product=fast,sales:SaleRecord[]=[sale()],extra:Partial<Parameters<typeof buildRotationStockAlerts>[0]>={})=>buildRotationStockAlerts({products:[product],sales,asOf,target:'compras',...extra});
 it('detects an exhausted high rotation product even without a configured minimum',()=>{expect(alerts()).toMatchObject([{id:'stock:1',priority:'Crítica',title:'Producto de alta rotación agotado',target:'compras'}]);expect(alerts()[0].description).toContain('Venta promedio: 2/día');});
 it('warns before stock reaches its configured minimum',()=>{const r=alerts({...fast,stock:10,minStock:1})[0];expect(r.title).toBe('Alta rotación: riesgo de agotamiento');expect(r.description).toContain('Cobertura estimada: 5 días');expect(r.priority).toBe('Alta');});
 it('alerts within supplier lead plus safety buffer, not outside it',()=>{expect(alerts({...fast,stock:40})[0].title).toBe('Alta rotación: reposición anticipada');expect(alerts({...fast,stock:43})).toEqual([]);});
 it('does not classify slow products, services, archived items or an old sale as high rotation',()=>{expect(alerts(fast,[sale(6)])).toEqual([]);expect(alerts({...fast,itemType:'Servicio'})).toEqual([]);expect(alerts({...fast,archivedAt:'2026-11-01'})).toEqual([]);expect(alerts(fast,[sale(120,'2026-06-01T12:00:00Z')])).toEqual([]);});
 it('uses net sales after returns and counts units per presentation',()=>{const s=sale(30);s.items![0].baseUnitsPerSale=4;expect(alerts(fast,[s])).toHaveLength(1);const adjust={saleId:1,date:'2026-11-21T12:00:00Z',items:[{productId:1,quantity:30,baseUnitsPerSale:4}]} as SaleAdjustmentRecord;expect(alerts(fast,[s],{adjustments:[adjust]})).toEqual([]);});
 it('uses real supplier lead time when three completed receipts exist',()=>{const purchaseOrders=['a','b','c'].map(id=>({id,supplier:'Proveedor',status:'Recibida',createdAt:'2026-11-01T12:00:00Z',receivedAt:'2026-11-03T12:00:00Z'} as PurchaseLogisticsRecord));expect(alerts({...fast,stock:20},[sale()],{purchaseOrders})).toEqual([]);expect(alerts({...fast,stock:4},[sale()],{purchaseOrders})[0].description).toContain('Entrega: 2 días (historial)');});
 it('does not hide stockouts when an order is pending or partially received',()=>{const line={...fast,qty:10,unitCost:10,baseUnitsPerPurchase:2} as PurchaseItem;const order={id:'a',status:'Recepción parcial',supplier:'Proveedor',items:[line],receivedItems:[{...line,qty:3}]} as PurchaseLogisticsRecord;const r=alerts(fast,[sale()],{purchaseOrders:[order]})[0];expect(r.priority).toBe('Crítica');expect(r.description).toContain('Pendientes de recibir: 14 unidades');expect(r.description).toContain('Revisar entrega pendiente');});
 it('does not hide shortages just because the product is near expiry',()=>{expect(alerts({...fast,stock:10,expiry:'2026-12-20'})).toHaveLength(1);});
 it('merges with the existing minimum warning without duplicates and keeps generic warnings otherwise',()=>{const product={...fast,minStock:5};const rows=buildNotifications({...base,products:[product],rotationAlerts:alerts(product),checkMargins:false});expect(rows.filter(x=>x.id==='stock:1')).toHaveLength(1);expect(rows.find(x=>x.id==='stock:1')?.priority).toBe('Crítica');expect(buildNotifications({...base,products:[product],rotationAlerts:[],checkMargins:false}).find(x=>x.id==='stock:1')?.title).toBe('Producto agotado');});
 it('does not re-notify on each sale within one risk stage but renews an escalated or resolved warning',()=>{const low=alerts({...fast,stock:10})[0],same=alerts({...fast,stock:8})[0],out=alerts()[0];const read={[low.id]:low.version,'store:new_requests':'saved'};expect(isRead(same,read)).toBe(true);expect(isRead(out,read)).toBe(false);expect(pruneResolvedStockReads([out],read)).toEqual({'store:new_requests':'saved'});expect(pruneResolvedStockReads([],read)).toEqual({'store:new_requests':'saved'});});
});

describe('supplier expiry notice six calendar months ahead',()=>{
 const forDate=(today:string,expiry:string,extra:Partial<Product>={})=>buildNotifications({...base,today,products:[{...p,expiry,supplier:'Distribuidor A',...extra}]}).filter(x=>x.id.startsWith('expiry:'));
 it('alerts exactly six calendar months ahead, not a day before',()=>{
  expect(forDate('2027-01-01','2027-07-02')).toEqual([]);
  const row=forDate('2027-01-02','2027-07-02')[0];
  expect(row).toMatchObject({id:'expiry:p:1',priority:'Media'});
  expect(row.description).toContain('Proveedor: Distribuidor A');
  expect(row.description).toContain('Solicitar cambio o devolución');
 });
 it('clamps calendar months at the end of February, including leap years',()=>{
  expect(forDate('2027-02-27','2027-08-31')).toEqual([]);
  expect(forDate('2027-02-28','2027-08-31')).toHaveLength(1);
  expect(forDate('2028-02-28','2028-08-31')).toEqual([]);
  expect(forDate('2028-02-29','2028-08-31')).toHaveLength(1);
 });
 it('uses the actual lot supplier and quantity, never a guessed supplier for a lot',()=>{
  const lots=[{id:'L1',productId:1,expiry:'2027-07-02',quantityRemaining:2,lotCode:'LOT-A',supplier:'Proveedor lote'},{id:'L2',productId:1,expiry:'2027-06-02',quantityRemaining:0,lotCode:'LOT-B',supplier:'Otro'},{id:'L3',productId:1,expiry:'2027-07-01',quantityRemaining:1,lotCode:'LOT-C',supplier:''},{id:'L4',productId:1,expiry:'2027-07-03',quantityRemaining:1,lotCode:'LOT-D',supplier:'Otro'}] as InventoryLot[];
  const rows=buildNotifications({...base,today:'2027-01-02',products:[{...p,supplier:'Catálogo'}],lots,fefoIds:[1]}).filter(x=>x.id.startsWith('expiry:'));
  expect(rows.map(x=>x.id)).toEqual(['expiry:lot:L1','expiry:lot:L3']);
  expect(rows[0].description).toContain('Lote LOT-A');
  expect(rows[0].description).toContain('2 unidades');
  expect(rows[0].description).toContain('Proveedor: Proveedor lote');
  expect(rows[1].description).toContain('Proveedor: sin registrar');
  expect(rows[1].description).not.toContain('Catálogo');
 });
 it('does not alert for sold-out or invalid dates and escalates at 30 days and expiry',()=>{
  expect(forDate('2027-01-02','2027-07-02',{stock:0})).toEqual([]);
  expect(forDate('2027-01-02','2027-02-30')).toEqual([]);
  expect(forDate('2027-06-02','2027-07-02')[0].priority).toBe('Alta');
  expect(forDate('2027-07-03','2027-07-02')[0].priority).toBe('Crítica');
 });
});
