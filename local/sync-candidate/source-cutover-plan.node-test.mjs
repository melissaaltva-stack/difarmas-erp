import test from 'node:test';
import assert from 'node:assert/strict';
import {generateKeyPairSync,randomUUID,createHash} from 'node:crypto';
import {replaySchema} from './replay-schema.mjs';
import {seedIdentities,seedOperations,claims,ADMIN,q} from './restore-fixture.mjs';
import {tableClasses} from './bootstrap-coverage.mjs';
import {TESTING_PROJECT,buildApprovedFreezeSql,buildSourceCutoverInstall} from './source-cutover-plan.mjs';
const preflight={isLocal:false,candidateAlreadyInstalled:false,sourceTables:Object.values(tableClasses).flat(),configuredCai:0,badAssetHashes:0,unknownErpRoles:0,activeFiniteBans:0,productCount:1769,openShifts:1,missingWorkspaces:0};
test('source install artifact is project and schema bound; guarded maintenance start only after closed cash turns',async()=>{
 await assert.rejects(buildSourceCutoverInstall('not-testing',preflight),/wrong hosted/i);
 await assert.rejects(buildSourceCutoverInstall(TESTING_PROJECT,{...preflight,sourceTables:[...preflight.sourceTables,'public.unknown']}),/unexpected source/i);
 await assert.rejects(buildSourceCutoverInstall(TESTING_PROJECT,{...preflight,badAssetHashes:1}),/reconciliation/i);
 const plan=await buildSourceCutoverInstall(TESTING_PROJECT,preflight);
 assert.match(plan.fingerprint,/^[a-f0-9]{64}$/);assert.equal(plan.openShifts,1);
 const source=await replaySchema();
 try{
  await seedIdentities(source);await seedOperations(source);await claims(source,ADMIN);
  await assert.rejects(source.exec(plan.sql),/refuse local profile/i);await source.exec('ROLLBACK');
  // Disposable cloud fixture: remove ONLY the artificial local-profile fiscal
  // trigger. This is never done on any user's installation.
  await source.exec('DROP TRIGGER farmi_local_no_cai ON public.erp_state;DROP FUNCTION private.farmi_local_no_cai();');
  await source.exec(plan.sql);
  assert.equal(await q(source,'select fingerprint result from sync_cutover_candidate.source_install_receipt where singleton'),plan.fingerprint);
  assert.equal(await q(source,'select enabled result from sync_gate_candidate.control where singleton'),false);
  await source.exec('UPDATE private.farmi_shared_inventory SET state=state WHERE singleton');
  const spki=generateKeyPairSync('ed25519').publicKey.export({type:'spki',format:'der'}),fingerprint=createHash('sha256').update(spki).digest('hex'),device=randomUUID();
  await source.query("INSERT INTO sync_identity_candidate.devices(id,public_spki,fingerprint,registered_by) VALUES($1,$2,$3,$4)",[device,new Uint8Array(spki),fingerprint,ADMIN]);
  const ticket=randomUUID(),args={projectId:TESTING_PROJECT,installFingerprint:plan.fingerprint,ticket,admin:ADMIN,device,cloudFingerprint:'a'.repeat(64),cloudOrigin:'https://farmi-testing.example.invalid'};
  assert.throws(()=>buildApprovedFreezeSql({...args,ownerApproved:false}),/approval/i);
  const shift=randomUUID();await q(source,'SELECT public.farmi_open_cash_shift($1,100) result',[shift]);
  await assert.rejects(source.exec(buildApprovedFreezeSql({...args,ownerApproved:true})),/open cash shift/i);await source.exec('ROLLBACK');
  assert.equal(await q(source,'select enabled result from sync_gate_candidate.control where singleton'),false);
  await q(source,'SELECT public.farmi_close_cash_shift($1,100,$2) result',[shift,'Synthetic']);
  await source.exec(buildApprovedFreezeSql({...args,ownerApproved:true}));
  assert.equal(await q(source,'select phase result from sync_cutover_candidate.activation where singleton'),'frozen');
 }finally{await source.close()}
});
