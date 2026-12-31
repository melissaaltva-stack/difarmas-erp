import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {replaySchema} from './replay-schema.mjs';
import {seedIdentities,q,ADMIN} from './restore-fixture.mjs';
import {restoreToSyntheticTarget} from './bootstrap-restore-fixture.mjs';
const [bootstrap,protocol,gate,transport]=await Promise.all(['bootstrap-export.sql','protocol.sql','write-gate.sql','transport.sql'].map(x=>readFile(new URL('./'+x,import.meta.url),'utf8')));
const device='00000000-0000-4000-8000-000000000001',shift='c3333333-3333-4333-8333-333333333333';
const op=i=>'00000000-0000-4000-8000-'+String(i).padStart(12,'0');
const read=db=>q(db,'select public.farmi_shared_inventory_read() result');
const queue=(db,id,kind,payload)=>q(db,'select sync_transport_candidate.enqueue($1,1,$2,$3,$4::jsonb) result',[device,op(id),kind,JSON.stringify(payload)]);
const receive=(db,p)=>q(db,'select sync_transport_candidate.receive($1::jsonb) result',[JSON.stringify(p)]);
test('offline opening, sale and counted closure retain source times when replayed hours later',async()=>{
 const cloud=await replaySchema(),local=await replaySchema();
 try{
  await seedIdentities(cloud);
  await cloud.query("insert into public.erp_state(user_id,state) values($1,'{\"sales\":[],\"settings\":{\"documentNumbering\":{\"factura\":{\"prefix\":\"FAC-\",\"nextNumber\":1}}}}'::jsonb)",[ADMIN]);
  const r=await read(cloud),product={id:99730239,code:'CASH-SYNC',name:'Synthetic cash sync product',stock:4,cost:10,retail:20,wholesale:15,taxEnabled:true,taxRate:15,priceIncludesTax:false};
  await q(cloud,'select public.farmi_shared_inventory_commit($1,$2,$3::jsonb) result',[r.inventory_revision,r.personal_revision,JSON.stringify({products:[product]})]);
  await cloud.exec(bootstrap);const exported=await q(cloud,'select sync_bootstrap_candidate.export_snapshot() result');
  await seedIdentities(local);await local.exec(bootstrap);await restoreToSyntheticTarget(local,exported,exported.checksum);
  for(const db of [cloud,local]){await db.exec(protocol);await db.exec(gate);await db.exec(transport);await q(db,'select sync_candidate.grant_offline($1,0) result',[device]);}
  await cloud.exec('update sync_gate_candidate.control set enabled=true where singleton');await local.exec("update sync_gate_candidate.control set enabled=true,node_kind='local' where singleton");
  const opened=new Date(Date.now()-3*3600000).toISOString(),sold=new Date(Date.now()-2*3600000).toISOString(),closed=new Date(Date.now()-3600000).toISOString();
  const opening={id:shift,opening:100,occurredAt:opened};
  await assert.rejects(queue(local,1,'cash.open',{...opening,occurredAt:new Date(Date.now()+3600000).toISOString()}),/invalid shift time/i);
  const a=await queue(local,2,'cash.open',opening);assert.equal(a.sequence,1);
  const sale={id:997302551,type:'minorista',posPricingVersion:1,invoiceNumber:'FAC-00000001',date:sold,payment:'Efectivo',total:20.7,cost:10,profit:8,taxTotal:2.7,discountTotal:2,cashShiftId:shift,items:[{productId:product.id,qty:1,baseUnitsPerSale:1,baseUnitPrice:20,unitPrice:18,unitCost:10,revenue:18,cost:10,profit:8,discountPercent:10,discountAmount:2,taxPercent:15,taxAmount:2.7,lineTotal:20.7}]};
  const movement={id:997302552,productId:product.id,productName:product.name,type:'Venta',quantity:1,stockBefore:4,stockAfter:3,unitCost:10,referenceId:sale.id,date:sold};
  const b=await queue(local,3,'pos.sale',{sale,movements:[movement]});assert.equal(b.sequence,2);
  const cashMovement={id:997302553,date:new Date(Date.parse(sold)+1000).toISOString(),description:'Synthetic cash deposit',category:'Aporte',amount:5,type:'Entrada'};
  await assert.rejects(queue(local,7,'cash.movement',{movement:{...cashMovement,amount:-5}}),/invalid cash amount/i);
  const m=await queue(local,8,'cash.movement',{movement:cashMovement});assert.equal(m.sequence,3);
  const adjustment={id:997302554,saleId:sale.id,invoiceNumber:sale.invoiceNumber,type:'Devolución total',reason:'Synthetic return',date:new Date(Date.parse(sold)+2000).toISOString(),amount:20.7,netAmount:18,taxAmount:2.7,debtReduction:0,cashRefund:20.7,refundPending:0,paymentMethod:'Efectivo',notes:'',items:[{productId:product.id,productName:product.name,quantity:1,unitPrice:18,unitCost:10,baseUnitsPerSale:1,returnToStock:true,netAmount:18,taxAmount:2.7}]};
  const refund={adjustment,movementIds:[997302555]};
  await assert.rejects(queue(local,9,'sale.return',{...refund,adjustment:{...adjustment,amount:21}}),/return|refund/i);
  const ret=await queue(local,10,'sale.return',refund);assert.equal(ret.sequence,4);
  assert.equal((await read(local)).state.products[0].stock,4);
  await assert.rejects(queue(local,11,'sale.return',{...refund,adjustment:{...adjustment,id:997302556},movementIds:[997302557]}),/return|refund/i);
  const beforeEdit=(await read(local)).state;
  const reversal={...cashMovement,id:997302559,type:'Salida',cashCorrectionOf:cashMovement.id,cashCorrectionKind:'reversal',description:'Reversión de movimiento #'+cashMovement.id+' · '+cashMovement.description};
  const replacement={...cashMovement,id:997302560,amount:7,cashCorrectionOf:cashMovement.id,cashCorrectionKind:'replacement'};
  const edited={cashMovements:[reversal,replacement,...beforeEdit.cashMovements]};
  const correction=await queue(local,12,'finance.patch',{patch:edited});assert.equal(correction.sequence,5);
  assert.equal((await q(local,'select public.farmi_cash_shift_status(false) result')).current.expected,107);
  const closure={id:shift,counted:107,note:'Synthetic',denominations:{bills:{100:1,5:1},coins:2},occurredAt:closed};
  await assert.rejects(queue(local,4,'cash.close',{...closure,occurredAt:opened}),/invalid shift time/i);
  await assert.rejects(queue(local,5,'cash.close',{...closure,counted:121}),/denomination count mismatch/i);
  const c=await queue(local,6,'cash.close',closure);assert.equal(c.sequence,6);
  await assert.rejects(queue(local,13,'finance.patch',{patch:{cashMovements:[{...replacement,id:997302561,type:'Salida',cashCorrectionOf:replacement.id,cashCorrectionKind:'reversal'},{...replacement,id:997302562,amount:8,cashCorrectionOf:replacement.id},...edited.cashMovements]}}),/closed|shift|cash/i);
  for(const packet of [a,b,m,ret,correction,c]){
   const receipt=await receive(cloud,packet);assert.deepEqual(await receive(cloud,packet),receipt);
   await q(local,'select sync_transport_candidate.acknowledge($1::jsonb) result',[JSON.stringify(receipt)]);
  }
  const cs=await q(cloud,'select public.farmi_cash_shift_status(false) result'),ls=await q(local,'select public.farmi_cash_shift_status(false) result');
  assert.deepEqual(cs,ls);assert.equal(cs.current,null);assert.equal(cs.history.length,1);
  assert.equal(new Date(cs.history[0].openedAt).toISOString(),opened);assert.equal(new Date(cs.history[0].closedAt).toISOString(),closed);
  assert.equal(cs.history[0].expected,107);assert.equal(cs.history[0].difference,0);assert.equal(cs.history[0].entries,5);assert.equal(cs.history[0].countDetails.bills['100'],1);
  assert.equal((await read(cloud)).state.products[0].stock,4);
  assert.equal(await q(cloud,'select count(*)::int result from private.farmi_invoice_registry'),1);
  assert.equal((await read(cloud)).state.saleAdjustments.length,1);
  assert.equal((await read(cloud)).state.cashMovements.filter(x=>x.category==='Devoluciones de ventas').length,1);
 }finally{await cloud.close();await local.close()}
});
