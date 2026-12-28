import {describe,expect,it,vi} from 'vitest';
import type {Product,InventoryLot} from '../domain/types';
import {inventoryLossSimulationOnly,prepareInventoryLoss,inventoryLossRows,findLossProducts,lossProductIssue,type InventoryLossInput} from './inventoryLoss';
const p:Product={id:1,code:'CI-1',name:'Medicamento ficticio',category:'Medicamentos',laboratory:'CI',presentation:'Unidad',cost:10,retail:20,wholesale:15,stock:5,minStock:1,lot:'L1',expiry:'2025-01-01',supplier:'CI'};
const l:InventoryLot={id:'lot1',productId:1,lotCode:'L1',expiry:'2025-01-01',receivedAt:'2024-01-01',supplier:'CI',unitCost:7.25,quantityReceived:5,quantityRemaining:5,sourceReference:'CI',opening:true};
const ctx={products:[p],lots:[l],fefoIds:[1],movements:[],reservedIds:[],transferIds:[],actorId:'ci-admin',now:new Date(2026,11,15,12),nextMovementId:()=>42};
const input:InventoryLossInput={id:'11111111-1111-4111-8111-111111111111',productId:1,lotId:'lot1',quantity:2,reason:'Vencimiento',note:'Baja ficticia',expectedStock:5,expectedLotStock:5,expectedCost:7.25,expectedExpiry:l.expiry};
describe('inventory loss',()=>{
 it('registers a loss without observations while keeping reason and audit reference',()=>{
  const result=prepareInventoryLoss({...input,note:'  '},ctx);
  expect(result.ok).toBe(true);
  if(!result.ok)throw Error(result.error);
  expect(result.movement.loss?.note).toBe('');
  expect(result.movement.note).toBe('Baja de inventario · Vencimiento · BAJA-'+input.id);
  expect(result.lotMovement?.note).toBe('Baja · Vencimiento');
  expect(prepareInventoryLoss({...input,note:'',reason:'' as InventoryLossInput['reason']},ctx).ok).toBe(false);
 });
 it('uses the exact lot cost and updates stock and Kardex once without mutating input',()=>{
  const result=prepareInventoryLoss(input,ctx);expect(result.ok).toBe(true);
  if(!result.ok)throw Error(result.error);
  expect(result.products[0].stock).toBe(3);expect(result.lots[0].quantityRemaining).toBe(3);expect(result.lots[0].quantityReceived).toBe(5);
  expect(result.movement.loss).toMatchObject({totalCost:14.5,potentialSalesValue:40,reason:'Vencimiento',lotId:'lot1'});
  expect(result.lotMovement).toMatchObject({stockBefore:5,stockAfter:3,unitCost:7.25,quantity:2});
  expect(p.stock).toBe(5);expect(l.quantityRemaining).toBe(5);
  expect(inventoryLossRows([result.movement])).toHaveLength(1);
  expect(prepareInventoryLoss(input,{...ctx,movements:[result.movement]}).ok).toBe(false);
 });
 it('rounds half-cent costs like PostgreSQL numeric instead of binary floating point',()=>{
  const product={...p,cost:1.005,retail:2.675};
  const r=prepareInventoryLoss({...input,quantity:1,lotId:undefined,expectedLotStock:undefined,expectedCost:product.cost},{...ctx,products:[product],lots:[],fefoIds:[]});
  expect(r.ok&&r.movement.loss?.totalCost).toBe(1.01);
  expect(r.ok&&r.movement.loss?.potentialSalesValue).toBe(2.68);
 });
 it('records a physically observed expiry only when an untracked product had no valid registered date',()=>{
  const noDate={...p,expiry:''};
  const context={...ctx,products:[noDate],lots:[],fefoIds:[]};
  const request={...input,lotId:undefined,expectedLotStock:undefined,expectedCost:10,expectedExpiry:'',observedExpiry:'2025-01-01'};
  const r=prepareInventoryLoss(request,context);
  expect(r.ok).toBe(true);
  if(!r.ok)throw Error(r.error);
  expect(r.movement.loss).toMatchObject({expiry:'2025-01-01',expirySource:'observed'});
  expect(r.products[0].expiry).toBe('');
  expect(prepareInventoryLoss({...request,observedExpiry:'2099-01-01'},context).ok).toBe(false);
  expect(prepareInventoryLoss({...request,observedExpiry:'2025-02-30'},context).ok).toBe(false);
  expect(prepareInventoryLoss({...input,observedExpiry:'2024-01-01'},ctx).ok).toBe(false);
  expect(prepareInventoryLoss({...request,expectedExpiry:p.expiry},{...context,products:[p]}).ok).toBe(false);
 });
 it('allows a legacy product with no lots and uses its stock cost',()=>{
  const r=prepareInventoryLoss({...input,lotId:undefined,expectedLotStock:undefined,expectedCost:10},{...ctx,lots:[],fefoIds:[]});
  expect(r.ok&&r.movement.loss?.totalCost).toBe(20);
 });
 it('rejects excessive, zero, fractional and stale quantities',()=>{
  for(const quantity of [6,0,-1,1.5,NaN])expect(prepareInventoryLoss({...input,quantity},ctx).ok).toBe(false);
  expect(prepareInventoryLoss({...input,expectedStock:4},ctx).ok).toBe(false);
  expect(prepareInventoryLoss({...input,expectedLotStock:4},ctx).ok).toBe(false);
  expect(prepareInventoryLoss({...input,expectedCost:1},ctx).ok).toBe(false);
 });
 it('rejects unexpired and missing dates for expiry, and accepts a valid other reason',()=>{
  const future={...l,expiry:'2099-01-01'};
  expect(prepareInventoryLoss({...input,expectedExpiry:future.expiry},{...ctx,lots:[future]}).ok).toBe(false);
  expect(prepareInventoryLoss({...input,expectedExpiry:''},{...ctx,lots:[{...l,expiry:''}]}).ok).toBe(false);
  expect(prepareInventoryLoss({...input,expectedExpiry:future.expiry,reason:'Rotura'},{...ctx,lots:[future]}).ok).toBe(true);
 });
 it('allows a manual early expiry withdrawal in the inventory 120-day window (including today), preserving the real lot date',()=>{
  const fixed={...ctx,now:new Date('2026-12-15T12:00:00Z')};
  for(const expiry of ['2026-12-15','2026-12-16','2027-04-14']){
   const lot={...l,expiry};
   const r=prepareInventoryLoss({...input,reason:'Próximo a vencer' as InventoryLossInput['reason'],expectedExpiry:expiry,note:''},{...fixed,lots:[lot]});
   expect(r.ok).toBe(true);
   if(!r.ok)throw Error(r.error);
   expect(r.products[0].stock).toBe(3);
   expect(r.lots[0]).toMatchObject({expiry,quantityRemaining:3});
   expect(r.movement.loss).toMatchObject({expiry,reason:'Próximo a vencer',totalCost:14.5});
   expect(r.lotMovement?.expiry).toBe(expiry);
   expect(inventoryLossRows([r.movement])).toHaveLength(1);
  }
  for(const expiry of ['2026-12-14','2027-04-15','2027-02-30','']){
   expect(prepareInventoryLoss({...input,reason:'Próximo a vencer' as InventoryLossInput['reason'],expectedExpiry:expiry},{...fixed,lots:[{...l,expiry}]}).ok).toBe(false);
  }
  const observed=prepareInventoryLoss({...input,lotId:undefined,expectedLotStock:undefined,expectedCost:10,expectedExpiry:'',observedExpiry:'2026-12-30',reason:'Próximo a vencer' as InventoryLossInput['reason']},{...fixed,products:[{...p,expiry:''}],lots:[],fefoIds:[]});
  expect(observed.ok&&observed.movement.loss).toMatchObject({expiry:'2026-12-30',expirySource:'observed',reason:'Próximo a vencer'});
  expect(observed.ok&&observed.products[0].expiry).toBe('');
 });
 it('rejects incomplete or unconciled lots, missing note, services, reservations and transfers',()=>{
  expect(prepareInventoryLoss(input,{...ctx,lots:[{...l,quantityRemaining:4}]}).ok).toBe(false);
  expect(prepareInventoryLoss(input,{...ctx,fefoIds:[]}).ok).toBe(false);
  expect(prepareInventoryLoss({...input,lotId:undefined},ctx).ok).toBe(false);
  expect(prepareInventoryLoss({...input,note:'x'.repeat(501)},ctx).ok).toBe(false);
  expect(prepareInventoryLoss(input,{...ctx,products:[{...p,itemType:'Servicio'}]}).ok).toBe(false);
  expect(prepareInventoryLoss(input,{...ctx,reservedIds:[1]}).ok).toBe(false);
  expect(prepareInventoryLoss(input,{...ctx,transferIds:[1]}).ok).toBe(false);
 });
});

describe('inventory loss product search',()=>{
 it('finds a product by actual tracked lot when its legacy lot field differs',()=>{
  expect(findLossProducts([{...p,lot:'OLD'}],'lote-real-2026',[{...l,lotCode:'LOTE-REAL-2026'}]).map(x=>x.id)).toEqual([p.id]);
 });
 it('searches all catalog rows, accents, terms in any order and product presentations',()=>{
  const others=Array.from({length:150},(_,i)=>({...p,id:i+100,code:'OTHER-'+i,name:'Otro producto '+i}));
  const target={...p,id:999,code:'001-ABC',name:'Ácido fólico',presentation:'Caja de 30 tabletas',laboratory:'Laboratorio CI'};
  const catalog=[...others,target];
  expect(findLossProducts(catalog,'')).toHaveLength(151);
  expect(findLossProducts(catalog,'folico acido').map(x=>x.id)).toEqual([999]);
  expect(findLossProducts(catalog,'001-abc').map(x=>x.id)).toEqual([999]);
  expect(findLossProducts(catalog,'folico tabletas').map(x=>x.id)).toEqual([999]);
 });
 it('keeps unavailable products discoverable but gives explicit blocking reasons',()=>{
  const zero={...p,stock:0},archived={...p,id:2,archivedAt:'2026-01-01'},service={...p,id:3,itemType:'Servicio' as const};
  expect(findLossProducts([zero,archived,service],'Medicamento')).toHaveLength(3);
  expect(lossProductIssue(zero)).toContain('Sin existencias');
  expect(lossProductIssue(archived)).toContain('archivado');
  expect(lossProductIssue(service)).toContain('Servicio');
  expect(lossProductIssue(p)).toBe('');
 });
});

it('permits actual losses only in the exact Testing project or isolated fixture, unless simulation is explicit',()=>{
 try{
  for(const [url,simulation,expected] of [['https://euqvcpoicbyzdhemzlwu.supabase.co','false',false],['https://farmi-e2e.invalid','false',false],['https://nreumomoqiwgqbtnhbdy.supabase.co','false',true],['https://euqvcpoicbyzdhemzlwu.supabase.co.example.invalid','false',true],['https://euqvcpoicbyzdhemzlwu.supabase.co','true',true]] as const){
   vi.stubEnv('VITE_SUPABASE_URL',url);vi.stubEnv('VITE_FARMI_LOSSES_SIMULATION',simulation);expect(inventoryLossSimulationOnly()).toBe(expected);
  }
 }finally{vi.unstubAllEnvs();}
});
