import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {randomUUID} from 'node:crypto';
import {replaySchema} from './replay-schema.mjs';
import {seedIdentities,seedOperations,q,ADMIN} from './restore-fixture.mjs';
import {restoreToSyntheticTarget} from './bootstrap-restore-fixture.mjs';
const device='00000000-0000-4000-8000-000000000001',read=n=>readFile(new URL(n,import.meta.url),'utf8');
const state=db=>q(db,'select public.farmi_shared_inventory_read() result');
test('actual ERP validates supplier, quotation, product maintenance and order reservation during replay',async()=>{
 const cloud=await replaySchema(),local=await replaySchema();
 try{
  await seedIdentities(cloud);await seedOperations(cloud);await cloud.exec(await read('./bootstrap-export.sql'));
  const envelope=await q(cloud,'select sync_bootstrap_candidate.export_snapshot() result');
  await seedIdentities(local);await local.exec(await read('./bootstrap-export.sql'));await restoreToSyntheticTarget(local,envelope,envelope.checksum);
  for(const db of [cloud,local]){for(const f of ['protocol.sql','write-gate.sql','transport.sql'])await db.exec(await read('./'+f));await q(db,'select sync_candidate.grant_offline($1,0) result',[device]);}
  await cloud.exec("update sync_gate_candidate.control set enabled=true where singleton");await local.exec("update sync_gate_candidate.control set enabled=true,node_kind='local' where singleton");
  const journal=(kind,payload)=>q(local,'select sync_transport_candidate.enqueue($1,1,$2,$3,$4::jsonb) result',[device,randomUUID(),kind,JSON.stringify(payload)]);
  const sync=async(kind,payload)=>{const packet=await journal(kind,payload);const receipt=await q(cloud,'select sync_transport_candidate.receive($1::jsonb) result',[JSON.stringify(packet)]);await q(local,'select sync_transport_candidate.acknowledge($1::jsonb) result',[JSON.stringify(receipt)]);return packet};
  const p=(await state(local)).state.products[0],now=new Date().toISOString();
  const supplier={id:880012,name:'Synthetic supplier',contact:'',phone:'',email:'',rtn:'',address:'',paymentTerms:'Contado',notes:'',active:true};
  const quote={id:880013,number:'COT-000001',client:'Consumidor final',date:now,valid:'7 días',discount:0,notes:'',lines:[{id:1,name:p.name,code:p.code,qty:1,price:20,discountPercent:0}]};
  await sync('workspace.records',{patch:{suppliers:[supplier],quotes:[quote]}});
  assert.equal((await state(cloud)).state.suppliers[0].name,supplier.name);
  await assert.rejects(journal('workspace.records',{patch:{sales:[]}}),/unsupported workspace/i);
  await sync('catalog.save',{product:{...p,name:'Synthetic corrected product'},isNew:false,movement:null});
  assert.equal((await state(cloud)).state.products[0].name,'Synthetic corrected product');
  const edited=(await state(local)).state.products[0];
  const order={id:880014,number:'PED-000001',date:now,updatedAt:now,status:'Pendiente',total:23,items:[{...edited,qty:1,price:20,baseUnitsPerSale:1}]};
  const movement={id:880015,productId:edited.id,productName:edited.name,type:'Ajuste',quantity:1,stockBefore:3,stockAfter:2,unitCost:10,referenceId:order.id,date:now,note:'Reserva de pedido'};
  const movements=(await state(local)).state.inventoryMovements;
  await sync('document.commit',{patch:{orders:[order],inventoryMovements:[...movements,movement]},changedProducts:[{...edited,stock:2}]});
  const c=await state(cloud),l=await state(local);assert.equal(c.state.orders[0].number,order.number);assert.equal(c.state.products[0].stock,2);assert.deepEqual(c.state,l.state);
  await assert.rejects(journal('document.commit',{patch:{orders:[order]},changedProducts:[{...edited,stock:2,name:'Not authorized'}]}),/catalog metadata/i);
  const number=await q(local,"select public.farmi_next_invoice_number('standard') result");
  const date=new Date(now.slice(0,10)+'T12:00:00Z').toISOString();
  const invoice={id:880016,type:'factura_estandar',invoiceNumber:number.number,date,invoiceDate:now.slice(0,10),customer:'Consumidor final',priceList:'Precio de venta 1',payment:'Efectivo',total:23,cost:10,profit:10,taxTotal:3,discountTotal:0,lotAllocations:[],items:[{productId:edited.id,qty:1,unit:'Unidad',baseUnitsPerSale:1,baseUnitPrice:20,unitPrice:20,unitCost:10,revenue:20,cost:10,profit:10,discountPercent:0,discountAmount:0,taxPercent:15,taxAmount:3,lineTotal:23}]};
  const settings={...l.state.settings,documentNumbering:{...l.state.settings.documentNumbering,factura:{...l.state.settings.documentNumbering.factura,nextNumber:number.sequence+1}}};
  await sync('document.commit',{patch:{sales:[...l.state.sales,invoice],orders:[{...order,status:'Facturado',invoiceId:invoice.id,updatedAt:now}],settings},changedProducts:[]});
  const billed=await state(cloud);assert.equal(billed.state.orders[0].status,'Facturado');assert.equal(billed.state.sales.length,2);assert.equal(billed.state.products[0].stock,2);assert.deepEqual(billed.state,(await state(local)).state);
  const baseProduct=billed.state.products[0],transfer={id:'synthetic-transfer',number:'TR-000001',origin:'A',destination:'B',productId:baseProduct.id,productName:baseProduct.name,quantity:1,lotAllocations:[],note:'',status:'En tránsito',createdAt:now};
  const dispatch={id:880017,productId:baseProduct.id,productName:baseProduct.name,type:'Ajuste',quantity:1,stockBefore:2,stockAfter:1,unitCost:10,date:now,note:'Traslado TR-000001 salida'};
  await sync('inventory.transfer',{patch:{inventoryTransfers:[transfer],inventoryMovements:[...billed.state.inventoryMovements,dispatch]},changedProducts:[{...baseProduct,stock:1}]});
  const transit=await state(local);assert.equal(transit.state.products[0].stock,1);
  const arrival={...dispatch,id:880018,stockBefore:1,stockAfter:2,note:'Traslado TR-000001 recibido'};
  await sync('inventory.transfer',{patch:{inventoryTransfers:[{...transfer,status:'Recibido',receivedAt:now}],inventoryMovements:[...transit.state.inventoryMovements,arrival]},changedProducts:[{...transit.state.products[0],stock:2}]});
  const final=await state(cloud);assert.equal(final.state.inventoryTransfers[0].status,'Recibido');assert.equal(final.state.products[0].stock,2);assert.deepEqual(final.state,(await state(local)).state);
  await sync('pos.product.edit',{productId:baseProduct.id,changes:{laboratory:'Synthetic laboratory',retail:21}});
  const posEdited=await state(cloud);assert.equal(posEdited.state.products[0].laboratory,'Synthetic laboratory');assert.equal(posEdited.state.products[0].retail,21);assert.equal(posEdited.state.products[0].stock,2);
  await assert.rejects(journal('pos.product.edit',{productId:baseProduct.id,changes:{stock:100}}),/campos de producto/i);
  assert.deepEqual(posEdited.state,(await state(local)).state);
  const location={container:'Estante A',level:'2',compartment:'B'};
  await sync('inventory.maintenance',{mode:'location',patch:{},changedProducts:[{...posEdited.state.products[0],physicalLocations:[location]}]});
  const located=(await state(local)).state;
  assert.deepEqual(located.products[0].physicalLocations,[location]);
  await assert.rejects(journal('inventory.maintenance',{mode:'location',patch:{},changedProducts:[{...located.products[0],stock:99}]}),/location/i);
  const countMovement={id:880020,productId:located.products[0].id,productName:located.products[0].name,type:'Ajuste',quantity:1,stockBefore:2,stockAfter:3,unitCost:located.products[0].cost,date:now,note:'Conteo físico '+randomUUID()+' · revisión de inventario'};
  await assert.rejects(journal('inventory.maintenance',{mode:'count',patch:{inventoryMovements:located.inventoryMovements},changedProducts:[{...located.products[0],stock:3}]}),/count/i);
  await sync('inventory.maintenance',{mode:'count',patch:{inventoryMovements:[...located.inventoryMovements,countMovement]},changedProducts:[{...located.products[0],stock:3}]});
  assert.equal((await state(cloud)).state.products[0].stock,3);assert.deepEqual((await state(cloud)).state,(await state(local)).state);
  // Initial lot entry, FEFO activation and manual lot reconciliation use
  // separate bounded journal entries, not an arbitrary catalog overwrite.
  const afterCount=(await state(local)).state,lotProduct=afterCount.products[0],lotId='fixture-inventory-opening',expiry='2099-12-31';
  const openingLot={id:lotId,productId:lotProduct.id,lotCode:'SYN-OPEN',expiry,receivedAt:now,supplier:'Synthetic',unitCost:lotProduct.cost,quantityReceived:3,quantityRemaining:3,sourceReference:'APERTURA',opening:true};
  const openLedger={id:'fixture-inventory-open-ledger',lotId,productId:lotProduct.id,productName:lotProduct.name,lotCode:openingLot.lotCode,expiry,type:'Apertura',quantity:3,stockBefore:0,stockAfter:3,unitCost:lotProduct.cost,reference:'APERTURA',date:now,note:'Carga inicial conciliada manualmente'};
  const openingPatch={patch:{inventoryLots:[...(afterCount.inventoryLots??[]),openingLot],lotKardex:[...(afterCount.lotKardex??[]),openLedger]},changedProducts:[]};
  const invalidOpening=structuredClone(openingPatch);invalidOpening.patch.inventoryLots.at(-1).quantityReceived=4;invalidOpening.patch.inventoryLots.at(-1).quantityRemaining=4;invalidOpening.patch.lotKardex.at(-1).quantity=4;invalidOpening.patch.lotKardex.at(-1).stockAfter=4;
  await assert.rejects(journal('inventory.lots',invalidOpening),/lot|stock|opening/i);
  await sync('inventory.lots',openingPatch);
  const afterOpening=(await state(local)).state;
  await sync('inventory.lots',{patch:{fefoProductIds:[...(afterOpening.fefoProductIds??[]),lotProduct.id]},changedProducts:[]});
  const active=(await state(local)).state;
  const lotMovement={...openLedger,id:'fixture-inventory-adjust-ledger',type:'Ajuste',quantity:1,stockBefore:3,stockAfter:4,reference:'AJUSTE MANUAL',note:'Conciliación física'};
  const general={id:880021,productId:lotProduct.id,productName:lotProduct.name,type:'Ajuste',quantity:1,stockBefore:3,stockAfter:4,unitCost:lotProduct.cost,date:now,note:'Conciliación física · Lote SYN-OPEN'};
  const reconcile={patch:{inventoryLots:active.inventoryLots.map(x=>x.id===lotId?{...x,quantityReceived:4,quantityRemaining:4}:x),lotKardex:[...active.lotKardex,lotMovement],inventoryMovements:[...active.inventoryMovements,general]},changedProducts:[{...active.products[0],stock:4}]};
  await assert.rejects(journal('inventory.lots',{...reconcile,changedProducts:[]}),/lot|stock/i);
  await sync('inventory.lots',reconcile);
  const reconciled=(await state(cloud)).state;
  assert.equal(reconciled.products[0].stock,4);assert.equal(reconciled.inventoryLots.find(x=>x.id===lotId).quantityRemaining,4);
  assert.deepEqual(reconciled,(await state(local)).state);
  const packaged={id:880040,code:'SYN-PACKAGE',name:'Synthetic package',presentation:'Caja x 12',category:'Medicamentos',laboratory:'Synthetic',supplier:'Synthetic supplier',lot:'PACKAGE',expiry,cost:12,retail:20,wholesale:15,stock:2,minStock:0};
  await assert.rejects(journal('catalog.batch',{mode:'import',patch:{},changedProducts:[],addedProducts:[{...packaged,id:lotProduct.id}]}),/catalog|product|duplicate/i);
  await sync('catalog.batch',{mode:'import',patch:{},changedProducts:[],addedProducts:[packaged]});
  const imported=(await state(local)).state;
  const child={...packaged,id:880041,code:'FR-880040-3-880041',name:'Synthetic package — Blister x 3 Unidad',presentation:'Blister x 3 Unidad',stock:4,cost:3,retail:5,wholesale:3.75,additionalPrices:[],costHistory:[],baseUnitName:'Unidad',unitInventoryEnabled:false,unitPresentations:[],fractionPackageUnits:3,fractionParentId:packaged.id,fractionUnitsPerPresentation:3,fractionPresentationName:'Blister',fractionBaseUnitName:'Unidad'};
  const fraction={sourceId:packaged.id,childId:child.id,packages:1,unitsPerPackage:12,unitsPerPresentation:3};
  const fracDate=new Date().toISOString(),fractionMoves=[{id:880042,productId:packaged.id,productName:packaged.name,type:'Ajuste',quantity:1,stockBefore:2,stockAfter:1,unitCost:12,date:fracDate,referenceId:880042,fraction:{...fraction,role:'source'},note:'Fraccionamiento: 12 Unidad convertidos en 4 Blister'},{id:880043,productId:child.id,productName:child.name,type:'Ajuste',quantity:4,stockBefore:0,stockAfter:4,unitCost:3,date:fracDate,referenceId:880042,fraction:{...fraction,role:'child'},note:'Ingreso por fraccionamiento desde producto original #'+packaged.id}];
  const convert={mode:'fraction',patch:{inventoryMovements:[...imported.inventoryMovements,...fractionMoves]},changedProducts:[{...packaged,stock:1,fractionPackageUnits:12}],addedProducts:[child]};
  await assert.rejects(journal('catalog.batch',{...convert,addedProducts:[{...child,cost:100}]}),/fraction|value/i);
  await sync('catalog.batch',convert);
  const converted=(await state(local)).state;assert.equal(converted.products.find(x=>x.id===child.id).stock,4);
  const newProduct={...packaged,id:880044,code:'SYN-PRODUCT-LOTS',name:'Synthetic product with opening lots',presentation:'Unidad',lot:'',stock:2};
  const newOpening={...openingLot,id:'fixture-new-product-lot',productId:newProduct.id,lotCode:'NEW-LOT',quantityReceived:2,quantityRemaining:2,unitCost:12};
  const newLedger={...openLedger,id:'fixture-new-product-ledger',lotId:newOpening.id,productId:newProduct.id,productName:newProduct.name,lotCode:newOpening.lotCode,quantity:2,stockAfter:2,unitCost:12};
  const productLots={mode:'product-lots',patch:{inventoryLots:[...converted.inventoryLots,newOpening],lotKardex:[...converted.lotKardex,newLedger],fefoProductIds:[...converted.fefoProductIds,newProduct.id]},changedProducts:[],addedProducts:[newProduct]};
  await sync('catalog.batch',productLots);
  const finalCatalog=(await state(cloud)).state;assert.equal(finalCatalog.products.find(x=>x.id===newProduct.id).stock,2);
  assert.equal(finalCatalog.inventoryLots.find(x=>x.id===newOpening.id).quantityRemaining,2);
  assert.deepEqual(finalCatalog,(await state(local)).state);




 }finally{await cloud.close();await local.close()}
});
