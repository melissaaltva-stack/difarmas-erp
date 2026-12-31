import './SyncPendingRecovery.css';
import {useEffect,useState} from 'react';
import {AlertCircle} from 'lucide-react';
import {FarmiButton} from './FarmiButton';
import {hasSyncCandidatePending,reconcileSyncCandidatePending,discardSyncCandidatePending} from '../services/syncCandidateRpc';

// Only appears if this account actually has an unconfirmed operation. Never
// silently discard work or clear another user's record.
export function SyncPendingRecovery({userId}:{userId:string}){
 const [pending,setPending]=useState(()=>hasSyncCandidatePending(userId)),[busy,setBusy]=useState(false),[message,setMessage]=useState('');
 useEffect(()=>{const check=()=>setPending(hasSyncCandidatePending(userId));check();const timer=window.setInterval(check,1500);window.addEventListener('storage',check);return()=>{window.clearInterval(timer);window.removeEventListener('storage',check)}},[userId]);
 async function recover(){
  if(busy)return;setBusy(true);setMessage('');
  try{
   let result=await reconcileSyncCandidatePending();
   if(result==='unknown'&&window.confirm('No se confirmó la operación. ¿Deseas cancelar únicamente el envío pendiente? Si ya se registró, se verificará su recibo y no se eliminará ningún dato.'))result=await discardSyncCandidatePending();
   setPending(hasSyncCandidatePending(userId));
   setMessage(result==='cancelled'?'Envío cancelado. Los datos guardados permanecen intactos. Actualiza la información antes de volver a intentarlo.':result==='committed'?'La operación ya fue registrada. Actualiza la información y verifica el resultado antes de repetirla.':result==='unknown'?'Aún no se pudo confirmar. Conserva el borrador y vuelve a consultar cuando esté disponible.':'No hay operaciones pendientes.');
  }catch{setMessage('No se confirmó el estado de la operación. Conserva el borrador.');}
  finally{setBusy(false);}
 }
 if(!pending&&!message)return null;
 return <div className="farmi-sync-recovery"><FarmiButton type="button" variant="secondary" size="icon" disabled={busy||!pending} title="Revisar operación pendiente" aria-label="Revisar operación pendiente" onClick={()=>void recover()}><AlertCircle size={17}/></FarmiButton>{message&&<div role="status" className="farmi-sync-recovery-message">{message}<FarmiButton type="button" variant="secondary" size="icon" aria-label="Cerrar mensaje" onClick={()=>setMessage('')}>×</FarmiButton></div>}</div>
}
