// Candidate local-only adapter. Never put the local service role in browser
// code. The worker is a trusted OS process; the public UI uses user auth.
import {createClient} from '@supabase/supabase-js';
export function createLocalWorkerAdapter(rpc){
 if(typeof rpc!=='function')throw Error('Local worker RPC required');
 return {
  status:()=>rpc('farmi_sync_local_status_candidate',{}),
  pendingMirrorAcks:limit=>rpc('farmi_sync_local_pending_mirror_acks_candidate',{p_limit:limit}),
  receiveCloud:packet=>rpc('farmi_sync_local_receive_cloud_candidate',{p_packet:packet}),
  confirmMirrorAck:receipt=>rpc('farmi_sync_local_confirm_mirror_ack_candidate',{p_receipt:receipt}),
  pendingOffline:limit=>rpc('farmi_sync_local_pending_offline_candidate',{p_limit:limit}),
  confirmOffline:receipt=>rpc('farmi_sync_local_confirm_offline_receipt_candidate',{p_receipt:receipt}),
  getGrant:packet=>rpc('farmi_sync_local_grant_candidate',{p_actor:packet.actor,p_epoch:packet.epoch,p_kind:packet.kind}),
  saveGrant:(envelope,cloudFingerprint)=>rpc('farmi_sync_local_save_grant_candidate',{p_envelope:envelope,p_cloud_fingerprint:cloudFingerprint})
 };
}
export function openLocalWorkerAdapter(apiUrl,serviceKey){
 const u=new URL(apiUrl);
 if(u.origin!=='http://127.0.0.1:15421'||u.pathname!=='/'||u.username||u.password||u.search||u.hash||typeof serviceKey!=='string'||serviceKey.length<20)throw Error('Expected dedicated local sync API');
 const client=createClient(u.origin,serviceKey,{auth:{persistSession:false,autoRefreshToken:false,detectSessionInUrl:false}});
 return createLocalWorkerAdapter(async(name,args)=>{
  const r=await client.rpc(name,args);if(r.error)throw Error('Local synchronization transaction not confirmed');return r.data;
 });
}
