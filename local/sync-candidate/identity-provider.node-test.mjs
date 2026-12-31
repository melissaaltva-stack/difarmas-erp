import test from 'node:test';import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {ensureProviderStage} from './identity-provider.mjs';
const id=randomUUID(),plan={email:'synthetic@users.farmi.invalid',username:'synthetic',name:'Synthetic',role:'Ventas',permissions:['ventas']};
test('provider staging never writes ERP privileges, retries exact ID without resetting password, and rejects a different account',async()=>{
 let account=null;const writes=[];
 const admin={getUserById:async()=>account?{data:{user:account},error:null}:{error:{status:404}},createUser:async payload=>{
  writes.push(payload);account={id:payload.id,email:payload.email,user_metadata:payload.user_metadata,app_metadata:payload.app_metadata};return {data:{user:account},error:null};
 }};
 assert.equal(await ensureProviderStage(admin,id,plan,'CLOUD-password-12'),true);
 assert.equal(writes.length,1);assert.deepEqual(writes[0].app_metadata,{farmi_sync_provision_id:id});assert.equal(writes[0].id,id);
 assert.equal(await ensureProviderStage(admin,id,plan,'SECOND-password-12'),true);assert.equal(writes.length,1);
 account={...account,email:'other@example.invalid'};
 await assert.rejects(ensureProviderStage(admin,id,plan,'THIRD-password-12'),/mismatch/i);
 assert.equal(writes.length,1);
});
