import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {replaySchema} from './replay-schema.mjs';
import {seedIdentities,seedOperations,q} from './restore-fixture.mjs';
import {restoreToSyntheticTarget} from './bootstrap-restore-fixture.mjs';
const [bootstrap,protocol,gate,transport]=await Promise.all(['bootstrap-export.sql','protocol.sql','write-gate.sql','transport.sql'].map(x=>readFile(new URL('./'+x,import.meta.url),'utf8')));
const device='00000000-0000-4000-8000-000000000001',pid=99501004;
const op=i=>'00000000-0000-4000-8000-'+String(i).padStart(12,'0');
const read=db=>q(db,'select public.farmi_shared_inventory_read() result');
const commit=(db,s,patch)=>q(db,'select public.farmi_shared_inventory_commit($1,$2,$3::jsonb) result',[s.inventory_revision,s.personal_revision,JSON.stringify(patch)]);
const queue=(db,id,p)=>q(db,'select sync_transport_candidate.enqueue($1,1,$2,$3,$4::jsonb) result',[device,op(id),'purchase.receive',JSON.stringify(p)]);
test('FEFO purchase, separate lot and credit payable replay once through real incremental RPC',async()=>{
 const cloud=await replaySchema(),local=await replaySchema();
 try{
  await seedIdentities(cloud);await seedOperations(cloud);
  const product={id:pid,code:'SYNC-FEFO',name:'Synthetic FEFO purchase product',stock:1,cost:10,retail:20,wholesale:15};
  let r=await read(cloud);await commit(cloud,r,{products:[...r.state.products,product]});
  const stamp=new Date().toISOString(),expiry='2099-12-31',supplier='Synthetic supplier',invoice='SYNC-PURCHASE-1';
  const opening={id:'sync-opening',productId:pid,lotCode:'OPEN',expiry,receivedAt:stamp,supplier,unitCost:10,quantityReceived:1,quantityRemaining:1,sourceReference:'APERTURA',opening:true};
  const openingLedger={id:'sync-opening-ledger',lotId:opening.id,productId:pid,lotCode:opening.lotCode,expiry,type:'Apertura',quantity:1,stockBefore:0,stockAfter:1,unitCost:10,reference:'APERTURA',date:stamp};
  r=await read(cloud);await commit(cloud,r,{inventoryLots:[...(r.state.inventoryLots??[]),opening],lotKardex:[...(r.state.lotKardex??[]),openingLedger],fefoProductIds:[...(r.state.fefoProductIds??[]),pid]});
  await cloud.exec(bootstrap);const exported=await q(cloud,'select sync_bootstrap_candidate.export_snapshot() result');await seedIdentities(local);await local.exec(bootstrap);await restoreToSyntheticTarget(local,exported,exported.checksum);
  for(const db of [cloud,local]){await db.exec(protocol);await db.exec(gate);await db.exec(transport);await q(db,'select sync_candidate.grant_offline($1,0) result',[device]);}
  await cloud.exec('update sync_gate_candidate.control set enabled=true where singleton');
  await local.exec("update sync_gate_candidate.control set enabled=true,node_kind='local' where singleton");
  const before=await read(local);
  const lot={id:'sync-received',productId:pid,lotCode:'RECEIPT',expiry:'2099-06-30',receivedAt:stamp,supplier,unitCost:10,quantityReceived:2,quantityRemaining:2,sourceReference:invoice,opening:false};
  const purchaseId=99501301;
  const ledger={id:'sync-received-ledger',lotId:lot.id,productId:pid,lotCode:lot.lotCode,expiry:lot.expiry,type:'Compra',quantity:2,stockBefore:0,stockAfter:2,unitCost:10,reference:invoice,date:stamp};
  const payload={changedProducts:[{...product,stock:3}],patch:{inventoryLots:[...before.state.inventoryLots,lot],payables:[...(before.state.payables??[]),{id:purchaseId,purchaseId,supplier,total:20,paid:0,dueDate:lot.expiry,invoiceNumber:invoice}]},additions:{purchases:[{id:purchaseId,supplier,total:20,paymentMethod:'Crédito',invoiceNumber:invoice,date:stamp,dueDate:lot.expiry}],purchaseCostHistory:[{id:purchaseId,purchaseId,productId:pid,supplier,unitCost:10,quantity:2,date:stamp}],inventoryMovements:[{id:purchaseId,productId:pid,type:'Compra',quantity:2,stockBefore:1,stockAfter:3,unitCost:10,referenceId:purchaseId,date:stamp}],lotKardex:[ledger]}};
  const invalid=structuredClone(payload);delete invalid.additions.lotKardex;
  await assert.rejects(queue(local,1,invalid),/lot balances/i);
  assert.deepEqual((await read(local)).state,before.state);
  const packet=await queue(local,2,payload);assert.equal(packet.sequence,1);
  const receipt=await q(cloud,'select sync_transport_candidate.receive($1::jsonb) result',[JSON.stringify(packet)]);
  assert.deepEqual(await q(cloud,'select sync_transport_candidate.receive($1::jsonb) result',[JSON.stringify(packet)]),receipt);
  await q(local,'select sync_transport_candidate.acknowledge($1::jsonb) result',[JSON.stringify(receipt)]);
  const a=await read(local),b=await read(cloud);assert.deepEqual(a.state,b.state);
  assert.equal(b.state.products.find(x=>x.id===pid).stock,3);
  assert.equal(b.state.inventoryLots.filter(x=>x.productId===pid).length,2);
  assert.equal(b.state.inventoryLots.find(x=>x.id===lot.id).quantityRemaining,2);
  assert.equal(b.state.payables.find(x=>x.id===purchaseId).total,20);
  assert.equal(b.state.purchases.filter(x=>x.id===purchaseId).length,1);
 }finally{await cloud.close();await local.close()}
});
