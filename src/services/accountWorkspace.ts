import {requireSupabase} from './supabaseClient';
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
 const client=requireSupabase(),revision=crypto.randomUUID();
 const result=expectedRevision
  ? await client.from('farmi_account_workspaces').update({payload,revision}).eq('user_id',userId).eq('scope',scope).eq('revision',expectedRevision).select('revision').maybeSingle()
  : await client.from('farmi_account_workspaces').insert({user_id:userId,scope,payload,revision}).select('revision').single();
 if(result.error?.code==='23505'||(!result.error&&!result.data))throw new Error('Otra sesión modificó el espacio de trabajo. No se sobrescribió la información.');
 if(result.error)throw new Error('No se pudo guardar el espacio de trabajo: '+result.error.message);
 if(result.data?.revision!==revision)throw new Error('No se pudo confirmar la revisión guardada.');
 return revision;
}
