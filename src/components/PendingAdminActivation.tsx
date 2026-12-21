import {FarmiButton} from './FarmiButton';
import {FarmiInput} from './FarmiFields';
import { useEffect, useState } from 'react';
import { requireSupabase } from '../services/supabaseClient';
async function requestAdmin(action:string, bootstrapToken?:string) {
 const client=requireSupabase();
 const {data:{session}}=await client.auth.getSession();
 if(!session) throw new Error('Sesión no disponible.');
 const res=await fetch('/api/admin-users',{method:'POST',headers:{'Content-Type':'application/json',Authorization:'Bearer '+session.access_token},body:JSON.stringify({action,bootstrapToken})});
 const body=await res.json();
 if(!res.ok) throw new Error(body.error||'No se pudo verificar la autorización.');
 return body;
}
export function PendingAdminActivation(){
 const [allowed,setAllowed]=useState(false),[token,setToken]=useState(''),[message,setMessage]=useState(''),[busy,setBusy]=useState(false);
 useEffect(()=>{let alive=true;void requestAdmin('status').then(result=>{if(alive)setAllowed(result.canBootstrap===true);}).catch(()=>{});return()=>{alive=false;};},[]);
 if(!allowed)return null;
 return <form onSubmit={async e=>{e.preventDefault();setBusy(true);try{await requestAdmin('bootstrap',token);const {error}=await requireSupabase().auth.refreshSession();if(error)throw error;window.location.reload();}catch(error){setMessage(error instanceof Error?error.message:'No se pudo activar la cuenta.');}finally{setBusy(false);}}}><label>Código de activación<FarmiInput type="password" value={token} onChange={e=>setToken(e.target.value)} required autoComplete="off"/></label><FarmiButton variant="primary" className="primary" disabled={busy||!token}>Activar administración</FarmiButton>{message&&<p role="alert">{message}</p>}</form>;
}
