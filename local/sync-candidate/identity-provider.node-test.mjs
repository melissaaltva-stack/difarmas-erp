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

test('portal placeholder uses independent provider credential, retries without reset, never accepts ERP claims',async()=>{
 const {ensurePortalShadow}=await import('./identity-provider.mjs');let account=null;const writes=[];
 const admin={getUserById:async()=>account?{data:{user:account},error:null}:{error:{status:404}},createUser:async payload=>{writes.push(payload);account={id:payload.id,email:payload.email,app_metadata:payload.app_metadata};return {data:{user:account},error:null};}};
 const portalId=randomUUID(),email='synthetic-portal@example.invalid';
 assert.equal(await ensurePortalShadow(admin,portalId,email,'a'.repeat(37)),true);
 assert.deepEqual(writes[0].app_metadata,{farmi_sync_portal_shadow:portalId});
 assert.equal(await ensurePortalShadow(admin,portalId,email,'b'.repeat(37)),true);
 assert.equal(writes.length,1);
 account.app_metadata.farmi_role='Administrador';
 await assert.rejects(ensurePortalShadow(admin,portalId,email,'c'.repeat(37)),/mismatch/i);
});
