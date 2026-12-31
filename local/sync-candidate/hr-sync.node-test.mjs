import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {randomUUID,generateKeyPairSync} from 'node:crypto';
import {replaySchema} from './replay-schema.mjs';
import {seedIdentities,seedOperations,claims,q,ADMIN,SELLER} from './restore-fixture.mjs';
import {restoreToSyntheticTarget} from './bootstrap-restore-fixture.mjs';
const HR='44444444-4444-4444-8444-444444444444',device='00000000-0000-4000-8000-000000000001';
const read=n=>readFile(new URL(n,import.meta.url),'utf8');
test('HR-only live account journals employees, attendance and leave with exact row revisions; cannot use other ERP commands',async()=>{
 const cloud=await replaySchema(),local=await replaySchema();
 try{
  await seedIdentities(cloud);await seedOperations(cloud);await cloud.exec(await read('./bootstrap-export.sql'));
  const snapshot=await q(cloud,'SELECT sync_bootstrap_candidate.export_snapshot() result');
  await seedIdentities(local);await local.exec(await read('./bootstrap-export.sql'));await restoreToSyntheticTarget(local,snapshot,snapshot.checksum);
  const spki=generateKeyPairSync('ed25519').publicKey.export({format:'der',type:'spki'}).toString('hex');
  for(const db of [cloud,local]){
   await db.query("INSERT INTO auth.users(id,email,raw_app_meta_data) VALUES($1,'synthetic-hr@example.invalid','{\"farmi_role\":\"RRHH\",\"farmi_active\":true,\"farmi_permissions\":[\"rrhh\"]}'::jsonb)",[HR]);
   for(const f of ['protocol.sql','write-gate.sql','transport.sql','mirror.sql','device-registry.sql','gateway-service.sql','gateway-mirror.sql','worker-local.sql','gateway-handoff.sql','worker-grants.sql','gateway-revisions.sql'])await db.exec(await read('./'+f));
   await claims(db,ADMIN);await q(db,'SELECT sync_candidate.grant_offline($1,0) result',[device]);
   await db.query("INSERT INTO sync_identity_candidate.devices(id,public_spki,fingerprint,registered_by) VALUES($1,decode($2,'hex'),encode(sha256(decode($2,'hex')),'hex'),$3)",[device,spki,ADMIN]);
   await db.query("UPDATE sync_gate_candidate.control SET enabled=true,online_journal=true,node_kind=$1,mirror_device=$2 WHERE singleton",[db===local?'local':'cloud',device]);
   await claims(db,HR);await assert.rejects(q(db,'SELECT private.farmi_current_erp_access() result'),/Active ERP account required/);
  }
  const revision=await q(local,'SELECT public.farmi_sync_browser_revision_candidate() result');assert.equal(revision.personal_revision,null);
  const grantId=randomUUID(),grant=await q(cloud,'SELECT sync_identity_candidate.register_actor_grant($1,$2,1,ARRAY[\'hr.record\']) result',[grantId,device]);assert.equal(grant.actor,HR);
  await assert.rejects(q(cloud,'SELECT sync_identity_candidate.register_actor_grant($1,$2,1,ARRAY[\'customer.create\']) result',[randomUUID(),device]));
  const stamp=new Date().toISOString(),later=new Date(Date.parse(stamp)+1000).toISOString(),today=stamp.slice(0,10),emp={id:'emp-synthetic',employee_code:'EMP-01',full_name:'Synthetic employee',position:'Support',department:'',phone:'',email:'',hire_date:today,contract_type:'Permanente',status:'Activo',emergency_contact:'',notes:'',created_at:stamp,updated_at:stamp};
  const journal=(payload,kind='hr.record')=>q(local,'SELECT sync_transport_candidate.enqueue($1,1,$2,$3,$4::jsonb) result',[device,randomUUID(),kind,JSON.stringify(payload)]);
  const sync=async payload=>{const packet=await journal(payload),receipt=await q(cloud,'SELECT sync_transport_candidate.receive($1::jsonb) result',[JSON.stringify(packet)]);await q(local,'SELECT sync_transport_candidate.acknowledge($1::jsonb) result',[JSON.stringify(receipt)]);return packet};
  await assert.rejects(journal({customer:{id:1,code:'X',name:'No permission',phone:'',active:true}},'customer.create'),/Active ERP|permission/i);
  await claims(local,SELLER);await assert.rejects(journal({mode:'employee',row:emp,expectedUpdatedAt:null}),/permission|RRHH/i);await claims(local,HR);
  await sync({mode:'employee',row:emp,expectedUpdatedAt:null});
  assert.equal(await q(cloud,'SELECT count(*)::int result FROM public.hr_employees'),1);
  await assert.rejects(journal({mode:'employee',row:{...emp,full_name:'Stale'},expectedUpdatedAt:null}),/revision/i);
  await sync({mode:'employee',row:{...emp,status:'Inactivo',updated_at:later},expectedUpdatedAt:stamp});
  await sync({mode:'attendance',row:{id:'att-synthetic',employee_id:emp.id,attendance_date:today,status:'Presente',check_in:'08:00',check_out:'17:00',notes:'',created_at:stamp,updated_at:stamp},expectedUpdatedAt:null});
  const leave={id:'leave-synthetic',employee_id:emp.id,request_type:'Vacaciones',start_date:today,end_date:today,days:1,reason:'Synthetic request',status:'Pendiente',requested_at:stamp,reviewed_at:null};
  await sync({mode:'leave.create',row:leave,expectedUpdatedAt:null});
  await assert.rejects(journal({mode:'leave.create',row:{...leave,id:'overlap'},expectedUpdatedAt:null}),/overlap/i);
  await sync({mode:'leave.review',row:{id:leave.id,status:'Aprobado',reviewed_at:later},expectedUpdatedAt:null});
  await assert.rejects(journal({mode:'leave.review',row:{id:leave.id,status:'Rechazado',reviewed_at:later},expectedUpdatedAt:null}),/pending|revision/i);
  const digest=db=>q(db,'SELECT sync_transport_candidate.state_digest($1) result',[HR]);
  assert.equal(await digest(cloud),await digest(local));
  assert.deepEqual(await q(cloud,"SELECT jsonb_build_object('employees',(SELECT jsonb_agg(to_jsonb(e)) FROM public.hr_employees e),'attendance',(SELECT jsonb_agg(to_jsonb(a)) FROM public.hr_attendance a),'leave',(SELECT jsonb_agg(to_jsonb(l)) FROM public.hr_leave_requests l)) result"),await q(local,"SELECT jsonb_build_object('employees',(SELECT jsonb_agg(to_jsonb(e)) FROM public.hr_employees e),'attendance',(SELECT jsonb_agg(to_jsonb(a)) FROM public.hr_attendance a),'leave',(SELECT jsonb_agg(to_jsonb(l)) FROM public.hr_leave_requests l)) result"));
  await assert.rejects(local.exec("UPDATE public.hr_employees SET notes='Direct write'"),/fence|authority|synchron/i);
  // Return the isolated test authority, and exercise the real revision-aware
  // local online ingress for an HR account with NO ERP snapshot record.
  await claims(local,ADMIN);const sealed=await q(local,'SELECT sync_transport_candidate.seal_local($1,1) result',[device]);
  await claims(cloud,ADMIN);const released=await q(cloud,'SELECT sync_transport_candidate.release_cloud($1::jsonb) result',[JSON.stringify(sealed)]);
  await q(local,'SELECT sync_transport_candidate.complete_return($1::jsonb) result',[JSON.stringify(released)]);
  await claims(local,HR);const localRev=await q(local,'SELECT public.farmi_sync_browser_revision_candidate() result');
  const writeId=randomUUID(),updated={mode:'employee',row:{...emp,status:'Activo',updated_at:new Date(Date.parse(later)+1000).toISOString()},expectedUpdatedAt:later};
  const intent=await q(local,'SELECT public.farmi_sync_local_prepare_online_candidate($1,$2,$3,$4::jsonb,$5,$6) result',[HR,writeId,'hr.record',JSON.stringify(updated),localRev.inventory_revision,localRev.personal_revision]);
  const fingerprint=await q(cloud,'SELECT fingerprint result FROM sync_identity_candidate.devices WHERE id=$1',[device]);
  const authoritative=await q(cloud,'SELECT public.farmi_sync_service_enqueue_online_candidate($1,$2::jsonb,$3) result',[HR,JSON.stringify(intent),fingerprint]);
  assert.equal(authoritative.personal_revision,null);
  const acknowledged=await q(local,'SELECT public.farmi_sync_local_receive_cloud_candidate($1::jsonb) result',[JSON.stringify(authoritative.operation)]);
  await assert.rejects(q(local,'SELECT public.farmi_sync_local_finish_online_candidate($1,$2) result',[HR,writeId]));
  await q(cloud,'SELECT public.farmi_sync_service_mirror_ack_candidate($1::jsonb,$2) result',[JSON.stringify(acknowledged),fingerprint]);
  await q(local,'SELECT public.farmi_sync_local_confirm_mirror_ack_candidate($1::jsonb) result',[JSON.stringify(acknowledged)]);
  const result=await q(local,'SELECT public.farmi_sync_local_finish_online_candidate($1,$2) result',[HR,writeId]);assert.equal(result.personal_revision,null);assert.equal(result.operation.operationId,writeId);
  assert.equal(await digest(cloud),await digest(local));
  assert.deepEqual(await q(local,'SELECT public.farmi_sync_local_allowed_kinds_candidate($1) result',[HR]),['hr.record']);
  await claims(local,HR);await assert.rejects(q(local,'SELECT private.farmi_current_erp_access() result'),/Active ERP account required/);
 }finally{await cloud.close();await local.close()}
});
