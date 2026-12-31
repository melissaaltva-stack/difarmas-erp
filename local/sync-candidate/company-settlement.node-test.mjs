import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {generateKeyPairSync,randomUUID} from 'node:crypto';
import {publicFingerprint,signFrame,verifyFrame} from './signed-frame.mjs';
import {signRegisteredActorGrant} from './actor-grant.mjs';
import {createSyncGateway} from './gateway-core.mjs';
import {createLocalMutationGateway} from './local-worker-adapter.mjs';
import {replaySchema} from './replay-schema.mjs';
import {seedIdentities,claims,q,ADMIN,SELLER} from './restore-fixture.mjs';
const device='00000000-0000-4000-8000-000000000001',shift='99999991-4444-4444-8444-444444444444';
const op=i=>'99999992-0000-4000-8000-'+String(i).padStart(12,'0');
const read=n=>readFile(new URL('./'+n,import.meta.url),'utf8');
const state=(db,id)=>q(db,'select state result from public.erp_state where user_id=$1',[id]);
const revision=(db,id)=>q(db,'select to_jsonb(updated_at) result from public.erp_state where user_id=$1',[id]);
const receipt=(db,id)=>q(db,'select result from private.farmi_company_collection_receipts where request_id=$1',[id]);
async function service(db,query,args=[]){
 await db.exec("SET ROLE service_role; SELECT set_config('request.jwt.claims','{\"role\":\"service_role\"}',false); SELECT set_config('request.jwt.claim.sub','',false);");
 try{return await q(db,query,args)}finally{await db.exec('RESET ROLE')}
}
test('cross-workspace collections, supplier payment and refund use stable receipts and preserve receiving cash shift',async()=>{
 const cloud=await replaySchema(),local=await replaySchema();
 try{
  const stamp=new Date(Date.now()-86400000).toISOString(),day=new Intl.DateTimeFormat('en-CA',{timeZone:'America/Tegucigalpa',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());
  const creditSale={id:7711,invoiceNumber:'SYN-CREDIT-7711',type:'factura_estandar',payment:'Crédito',total:100,profit:40,date:stamp,customer:'Synthetic customer'};
  const refundSale={id:7712,invoiceNumber:'SYN-REFUND-7712',type:'factura_estandar',payment:'Transferencia',total:100,profit:40,date:stamp,customer:'Synthetic customer',items:[{productId:1,qty:1,unitPrice:100,unitCost:60,baseUnitsPerSale:1,revenue:100,cost:60,lineTotal:100,taxAmount:0,taxPercent:0}]};
  const adj={id:7713,saleId:7712,invoiceNumber:refundSale.invoiceNumber,paymentMethod:'Transferencia',type:'Devolución total',reason:'Synthetic',date:stamp,amount:100,netAmount:100,taxAmount:0,debtReduction:0,cashRefund:0,refundPending:100,items:[{productId:1,quantity:1,unitPrice:100,unitCost:60,baseUnitsPerSale:1,returnToStock:false,netAmount:100,taxAmount:0}]};
  const purchase={id:7714,invoiceNumber:'SYN-PURCHASE-7714',paymentMethod:'Crédito',total:100,date:stamp,supplier:'Synthetic supplier'};
  const ownerState={sales:[creditSale,refundSale],receivables:[{id:7711,saleId:7711,total:100,paid:0,customer:'Synthetic customer',date:stamp,dueDate:'2099-12-31'}],purchases:[purchase],payables:[{id:7714,purchaseId:7714,total:100,paid:0,supplier:'Synthetic supplier',date:stamp,dueDate:'2099-12-31'}],paymentTransactions:[]};
  for(const [i,db] of [cloud,local].entries()){
   await seedIdentities(db);
   // This fixture intentionally creates the two personal revisions independently,
   // but authoritative directory identity must match as it would after the
   // real initial restore. Do not omit it from the state digest.
   if(i){const principal=await q(cloud,'SELECT to_jsonb(b) result FROM private.farmi_branch_directory b WHERE principal');await db.query('UPDATE private.farmi_branch_directory SET id=$1,created_at=$2,updated_at=$3 WHERE principal',[principal.id,principal.created_at,principal.updated_at]);}
   await db.query('insert into public.erp_state(user_id,state,updated_at) values($1,$2::jsonb,$3)',[ADMIN,JSON.stringify({sales:[],cashOpenings:[{date:day,amount:100,updatedAt:stamp}],cashMovements:[]}),new Date(Date.parse(stamp)+i*1000).toISOString()]);
   await db.query('insert into public.erp_state(user_id,state,updated_at) values($1,$2::jsonb,$3)',[SELLER,JSON.stringify(ownerState),new Date(Date.parse(stamp)+i*1000).toISOString()]);
   await db.query("update public.erp_state set state=state||jsonb_build_object('saleAdjustments',$2::jsonb) where user_id=$1",[SELLER,JSON.stringify([adj])]);
   for(const f of ['protocol.sql','write-gate.sql','transport.sql'])await db.exec(await read(f));
   await q(db,'select sync_candidate.grant_offline($1,0) result',[device]);
   await db.exec("update sync_gate_candidate.control set enabled=true,node_kind='"+(i?'local':'cloud')+"' where singleton");
  }
  const journal=(id,kind,payload)=>q(local,'select sync_transport_candidate.enqueue($1,1,$2,$3,$4::jsonb) result',[device,id,kind,JSON.stringify(payload)]);
  const replay=async p=>{const r=await q(cloud,'select sync_transport_candidate.receive($1::jsonb) result',[JSON.stringify(p)]);assert.deepEqual(await q(cloud,'select sync_transport_candidate.receive($1::jsonb) result',[JSON.stringify(p)]),r);await q(local,'select sync_transport_candidate.acknowledge($1::jsonb) result',[JSON.stringify(r)]);};
  const make=async(id,mode,accountId,invoice,amount,reference,supplier=null)=>({mode,requestId:id,ownerId:SELLER,accountId,invoice,ownerRevision:await revision(local,SELLER),cashRevision:mode==='cash_collection'?await revision(local,ADMIN):null,supplier,amount,reference,occurredAt:new Date().toISOString()});
  const first=await make(op(1),'collection',7711,creditSale.invoiceNumber,20,'SYN-TRANSFER-1');
  assert.notEqual(first.ownerRevision,await revision(cloud,SELLER),'test requires distinct node revision tokens');
  await assert.rejects(journal(op(1),'company.settlement',{...first,ownerRevision:stamp}),/revision/i);
  const p=await journal(op(1),'company.settlement',first);assert.deepEqual(await journal(op(1),'company.settlement',first),p);
  await replay(p);assert.deepEqual(await receipt(local,op(1)),await receipt(cloud,op(1)));
  assert.equal((await state(cloud,SELLER)).receivables[0].paid,20);
  const supplier=await make(op(2),'supplier_payment',7714,purchase.invoiceNumber,40,'SYN-SUPPLIER-1','Synthetic supplier');
  await replay(await journal(op(2),'company.settlement',supplier));assert.equal((await state(cloud,SELLER)).payables[0].paid,40);
  const refund=await make(op(3),'refund',7713,refundSale.invoiceNumber,25,'SYN-REFUND-1');
  await replay(await journal(op(3),'company.settlement',refund));assert.equal((await receipt(cloud,op(3))).balance,75);
  const cash=await make(op(4),'cash_collection',7711,creditSale.invoiceNumber,30,'SYN-CASH-1');
  await assert.rejects(journal(op(4),'company.settlement',cash),/shift|opening|cash/i);
  await replay(await journal(op(5),'cash.open',{id:shift,opening:100,occurredAt:new Date().toISOString()}));
  const freshCash=await make(op(4),'cash_collection',7711,creditSale.invoiceNumber,30,'SYN-CASH-1');
  await replay(await journal(op(4),'company.settlement',freshCash));
  assert.equal((await state(cloud,SELLER)).receivables[0].paid,50);
  const status=await q(cloud,'select public.farmi_cash_shift_status(false) result');assert.equal(status.current.expected,130);
  const duplicate=await make(op(6),'collection',7711,creditSale.invoiceNumber,5,'SYN-TRANSFER-1');
  await assert.rejects(journal(op(6),'company.settlement',duplicate),/reference/i);
  const tooMuch=await make(op(7),'collection',7711,creditSale.invoiceNumber,51,'SYN-TRANSFER-OVER');
  await assert.rejects(journal(op(7),'company.settlement',tooMuch),/exceeds|balance/i);
  for(const id of [ADMIN,SELLER])assert.deepEqual(await state(cloud,id),await state(local,id));
  for(const id of [op(1),op(2),op(3),op(4)])assert.deepEqual(await receipt(cloud,id),await receipt(local,id));
  assert.equal(await q(cloud,'select count(*)::int result from private.farmi_company_collection_receipts'),4);
  // Verify the new command at the actual signed gateway boundary as well:
  // local user auth -> persisted grant -> revision-aware journal -> signed
  // cloud replay -> exact receipt, without accepting a foreign owner result.
  for(const db of [cloud,local]){
   for(const f of ['mirror.sql','device-registry.sql','gateway-service.sql','gateway-mirror.sql','worker-local.sql','gateway-handoff.sql','worker-grants.sql','gateway-revisions.sql'])await db.exec(await read(f));
   await db.query('update sync_gate_candidate.control set online_journal=true,mirror_device=$1 where singleton',[device]);
  }
  const cloudKeys=generateKeyPairSync('ed25519'),machine=generateKeyPairSync('ed25519'),cloudFp=publicFingerprint(cloudKeys.publicKey),machineFp=publicFingerprint(machine.publicKey),spki=machine.publicKey.export({format:'der',type:'spki'}),issuer='farmi-testing-sync';
  await cloud.query('insert into sync_identity_candidate.devices(id,public_spki,fingerprint,registered_by) values($1,$2,$3,$4)',[device,spki,machineFp,ADMIN]);
  await service(local,'select public.farmi_sync_local_bind_device_candidate($1,$2,$3,$4,$5) result',[ADMIN,device,spki.toString('hex'),cloudFp,'https://farmi-testing.example.invalid']);
  const g=await service(cloud,'select public.farmi_sync_service_grant_candidate($1,$2,$3,1,$4) result',[ADMIN,randomUUID(),device,['company.settlement']]);
  const grant=signRegisteredActorGrant(g,cloudKeys.privateKey);
  await service(local,'select public.farmi_sync_local_save_grant_candidate($1::jsonb,$2) result',[JSON.stringify(grant),cloudFp]);
  const localRpc=async(name,args)=>{
   const routes={farmi_sync_local_operation_status_candidate:['$1,$2',[args.p_actor,args.p_operation]],farmi_sync_local_status_candidate:['',[]],farmi_sync_local_grant_candidate:['$1,$2,$3',[args.p_actor,args.p_epoch,args.p_kind]],farmi_sync_local_enqueue_revision_candidate:['$1,$2,$3,$4::jsonb,$5,$6,$7::jsonb',[args.p_actor,args.p_operation,args.p_kind,JSON.stringify(args.p_payload),args.p_inventory,args.p_personal,JSON.stringify(args.p_grant)]]};
   assert.ok(routes[name]);return service(local,'select public.'+name+'('+routes[name][0]+') result',routes[name][1]);
  };
  const mutation=createLocalMutationGateway({device,cloudPublicKey:cloudKeys.publicKey,cloudFingerprint:cloudFp,verifyUser:async token=>token==='synthetic-local-token'?{id:ADMIN}:null,rpc:localRpc});
  await claims(local,ADMIN);const snap=await q(local,'select public.farmi_shared_inventory_read() result');
  const last=await make(op(8),'collection',7711,creditSale.invoiceNumber,10,'SYN-LAST-TRANSFER');
  const body={action:'operation.enqueue',operationId:last.requestId,kind:'company.settlement',payload:last,revision:{inventory_revision:snap.inventory_revision,personal_revision:snap.personal_revision}};
  const firstResult=await mutation({method:'POST',authorization:'Bearer synthetic-local-token',body});assert.equal(firstResult.status,200);assert.equal(firstResult.body.result.balance,40);
  assert.deepEqual((await mutation({method:'POST',authorization:'Bearer synthetic-local-token',body})).body,firstResult.body);
  const committed=await mutation({method:'POST',authorization:'Bearer synthetic-local-token',body:{action:'operation.status',operationId:last.requestId}});
  assert.deepEqual(committed.body,{status:'committed',operationId:last.requestId,inventory_revision:firstResult.body.inventory_revision,personal_revision:firstResult.body.personal_revision});
  assert.deepEqual(await service(local,'select public.farmi_sync_local_operation_status_candidate($1,$2) result',[SELLER,last.requestId]),{status:'unknown',operationId:last.requestId});
  const lastPacket=await q(local,'select packet result from sync_transport_candidate.outbox where operation_id=$1',[last.requestId]);
  const cloudGateway=createSyncGateway({issuer,cloudPrivateKey:cloudKeys.privateKey,verifyUser:async()=>null,rpc:async(name,args)=>{
   const routes={farmi_sync_service_device_candidate:['$1',[args.p_device]],farmi_sync_service_receive_candidate:['$1::jsonb,$2::jsonb,$3',[JSON.stringify(args.p_packet),JSON.stringify(args.p_grant),args.p_fingerprint]]};
   assert.ok(routes[name]);return service(cloud,'select public.'+name+'('+routes[name][0]+') result',routes[name][1]);
  }});
  const signed=signFrame(lastPacket,{issuer:device,audience:issuer,kind:'operation',direction:'local-to-cloud'},machine.privateKey);
  const accepted=await cloudGateway({method:'POST',body:{action:'operation.receive',frame:signed,grant}});assert.equal(accepted.status,200);
  const resultReceipt=verifyFrame(accepted.body.receipt,{issuer,audience:device,kind:'receipt',direction:'local-to-cloud',publicKey:cloudKeys.publicKey,fingerprint:cloudFp});
  await service(local,'select public.farmi_sync_local_confirm_offline_receipt_candidate($1::jsonb) result',[JSON.stringify(resultReceipt)]);
  assert.deepEqual(await receipt(cloud,op(8)),firstResult.body.result);
  assert.deepEqual(await state(cloud,SELLER),await state(local,SELLER));
 }finally{await cloud.close();await local.close()}
});
