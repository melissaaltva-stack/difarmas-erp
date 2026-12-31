// Candidate trusted server adapter. Only callers with server-side service
// credentials and an independently validated destination may instantiate it.
import {ensureProviderStage} from './identity-provider.mjs';
import {createClient} from '@supabase/supabase-js';
import {createSyncGateway,SyncGatewayError} from './gateway-core.mjs';
export function createSupabaseSyncGateway({apiUrl,serviceKey,cloudPrivateKey,issuer='farmi-testing-sync',invitationOrigin}){
 const url=new URL(apiUrl);
 if(url.username||url.password||url.search||url.hash||url.pathname!=='/'||!(url.protocol==='https:'||url.protocol==='http:'&&url.hostname==='127.0.0.1'&&url.port==='15421')||typeof serviceKey!=='string'||serviceKey.length<20)throw Error('Invalid trusted gateway configuration');
 let redirect;
 if(invitationOrigin!==undefined){
  const dest=new URL(invitationOrigin);if(dest.protocol!=='https:'||dest.origin!==invitationOrigin||dest.username||dest.password||dest.pathname!=='/'||dest.search||dest.hash)throw Error('Invalid fixed invitation destination');redirect=dest.origin;
 }
 const adminClient=createClient(url.origin,serviceKey,{auth:{persistSession:false,autoRefreshToken:false,detectSessionInUrl:false}});
 return createSyncGateway({
  issuer,cloudPrivateKey,
  sendIdentityInvitation:redirect?async email=>{const r=await adminClient.auth.resetPasswordForEmail(email,{redirectTo:redirect});return !r.error;}:undefined,
  createIdentityStage:(id,plan,password)=>ensureProviderStage(adminClient.auth.admin,id,plan,password),
  verifyUser:async token=>{const r=await adminClient.auth.getUser(token);return r.error||!r.data.user?null:{id:r.data.user.id}},
  rpc:async(name,args)=>{
   const r=await adminClient.rpc(name,args);
   if(r.error){
    const code=r.error.code??'';
    if(code==='42501')throw new SyncGatewayError(403);
    if(['40001','55000','P0001','23505','22023'].includes(code))throw new SyncGatewayError(409);
    throw new SyncGatewayError(503);
   }
   return r.data;
  }
 });
}
