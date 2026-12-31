import {requireSupabase} from './supabaseClient';
import {syncCandidateRequested,syncCandidateRpc} from './syncCandidateRpc';
export type WorkspaceScope='order_drafts'|'social_sales';
export type WorkspaceRow<T>={payload:T;revision:string};
export async function readWorkspace<T>(userId:string,scope:WorkspaceScope):Promise<WorkspaceRow<T>|null>{
 const {data,error}=await requireSupabase().from('farmi_account_workspaces').select('user_id,scope,payload,revision').eq('user_id',userId).eq('scope',scope).maybeSingle();
 if(error)throw new Error('No se pudo leer el espacio de trabajo: '+error.message);
 if(!data)return null;
 if(data.user_id!==userId||data.scope!==scope||typeof data.revision!=='string'||!data.payload||typeof data.payload!=='object'||Array.isArray(data.payload))throw new Error('Espacio de trabajo inválido.');
 return {payload:data.payload as T,revision:data.revision};
}
export async function writeWorkspace<T>(userId:string,scope:WorkspaceScope,payload:T,expectedRevision:string|null):Promise<string>{
 if(syncCandidateRequested()){
  const session=await requireSupabase().auth.getSession();if(session.error||session.data.session?.user.id!==userId)throw new Error('La cuenta no coincide con el espacio de trabajo.');
  const result=await syncCandidateRpc('farmi_sync_workspace_write_candidate',{p_scope:scope,p_payload:payload,p_expected_revision:expectedRevision});
  if(result.error||typeof result.data?.workspace_revision!=='string')throw new Error(result.error?.message??'No se confirmó el espacio de trabajo.');
  return result.data.workspace_revision;
 }
 const client=requireSupabase(),revision=crypto.randomUUID();
 const result=expectedRevision
  ? await client.from('farmi_account_workspaces').update({payload,revision}).eq('user_id',userId).eq('scope',scope).eq('revision',expectedRevision).select('revision').maybeSingle()
  : await client.from('farmi_account_workspaces').insert({user_id:userId,scope,payload,revision}).select('revision').single();
 if(result.error?.code==='23505'||(!result.error&&!result.data))throw new Error('Otra sesión modificó el espacio de trabajo. No se sobrescribió la información.');
 if(result.error)throw new Error('No se pudo guardar el espacio de trabajo: '+result.error.message);
 if(result.data?.revision!==revision)throw new Error('No se pudo confirmar la revisión guardada.');
 return revision;
}

/** Compare JSON payloads independent of PostgreSQL jsonb key order. */
function canonical(value:unknown):string {
 if(value===null||typeof value!=='object')return JSON.stringify(value)??'null';
 if(Array.isArray(value))return '['+value.map(canonical).join(',')+']';
 const object=value as Record<string,unknown>;
 return '{'+Object.keys(object).filter(k=>object[k]!==undefined).sort().map(k=>JSON.stringify(k)+':'+canonical(object[k])).join(',')+'}';
}
export function workspaceRecoveryDecision<T>(remote:WorkspaceRow<T>|null,confirmed:T|null,desired:T):'confirmed'|'retry'|'conflict' {
 if(remote&&canonical(remote.payload)===canonical(desired))return 'confirmed';
 if(!remote)return confirmed===null?'retry':'conflict';
 return confirmed!==null&&canonical(remote.payload)===canonical(confirmed)?'retry':'conflict';
}
export async function recoverWorkspaceWrite<T>(userId:string,scope:WorkspaceScope,confirmed:T|null,desired:T,valid:(value:T)=>boolean):Promise<string>{
 const remote=await readWorkspace<T>(userId,scope);
 if(remote&&!valid(remote.payload))throw new Error('El espacio remoto no tiene un formato válido. No se sobrescribió.');
 if(!valid(desired))throw new Error('Los cambios pendientes no tienen un formato válido.');
 const decision=workspaceRecoveryDecision(remote,confirmed,desired);
 if(decision==='conflict')throw new Error('Otra sesión modificó el espacio de trabajo. Tus cambios siguen en esta pestaña; no se sobrescribió la información remota.');
 if(decision==='confirmed'&&remote)return remote.revision;
 return writeWorkspace(userId,scope,desired,remote?.revision??null);
}
