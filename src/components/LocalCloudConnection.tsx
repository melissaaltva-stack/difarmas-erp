import {useEffect,useId,useRef,useState,type FormEvent} from 'react';
import {Cloud,RefreshCw,X} from 'lucide-react';
import {FarmiButton} from './FarmiButton';
import {FarmiInput} from './FarmiFields';
import {localCloudConnection,type ConnectionStatus,type ConnectionHealth} from '../services/localCloudConnection';

export function LocalCloudConnection({userEmail,admin}:{userEmail:string;admin:boolean}){
 const [open,setOpen]=useState(false);
 return <><FarmiButton variant="secondary" type="button" className="secondary" title="Sincronización Farmi Testing y Local" onClick={()=>setOpen(true)} aria-label="Sincronización"><Cloud size={18} aria-hidden="true"/><span>Sincronización</span></FarmiButton>{open&&<ConnectionDialog userEmail={userEmail} admin={admin} onClose={()=>setOpen(false)}/>}</>;
}
function ConnectionDialog({userEmail,admin,onClose}:{userEmail:string;admin:boolean;onClose:()=>void}){
 const ref=useRef<HTMLDialogElement>(null),titleId=useId(),[status,setStatus]=useState<ConnectionStatus|null>(null),[health,setHealth]=useState<ConnectionHealth|null>(null),[email,setEmail]=useState(userEmail.includes('@')?userEmail:''),[password,setPassword]=useState(''),[busy,setBusy]=useState(true),[error,setError]=useState(''),[confirmation,setConfirmation]=useState<'acquire'|'authorize'|'return'|null>(null),[notice,setNotice]=useState('');
 const close=()=>{if(busy)return;setPassword('');ref.current?.close();onClose()};
 async function refresh(){
  setBusy(true);setError('');
  try{setStatus(await localCloudConnection.status());try{setHealth(await localCloudConnection.health())}catch{setHealth(null)}}
  catch{setStatus(null);setError('No se confirmó el estado de sincronización.')}
  finally{setBusy(false)}
 }
 useEffect(()=>{const dialog=ref.current;dialog?.showModal();void refresh();return()=>dialog?.close()},[]);
 async function connect(event:FormEvent){
  event.preventDefault();if(busy||!email.trim()||!password)return;
  setBusy(true);setError('');const submitted=password;setPassword('');
  try{await localCloudConnection.authenticate(email.trim(),submitted);setStatus(await localCloudConnection.status());try{setHealth(await localCloudConnection.health())}catch{setHealth(null)}}
  catch(e){setError(e instanceof Error?e.message:'No se confirmó la conexión.')}
  finally{setBusy(false)}
 }
 async function disconnect(){
  if(busy)return;setBusy(true);setError('');
  try{await localCloudConnection.disconnect();setStatus(await localCloudConnection.status())}
  catch{setError('No se pudo desconectar la cuenta de este equipo.')}
  finally{setBusy(false)}
 }
 async function changeAuthority(){
  if(!confirmation||busy)return;
  setBusy(true);setError('');setNotice('');
  try{
   const result=await localCloudConnection.offline(confirmation,true);
   setNotice(result.authority==='cloud'?'Farmi Testing recuperó el control.':'Este usuario tiene permiso para registrar sin conexión.');
   setConfirmation(null);setStatus(await localCloudConnection.status());
  }catch(e){setError(e instanceof Error?e.message:'No se confirmó el cambio de autoridad.');try{setStatus(await localCloudConnection.status())}catch{}}
  finally{setBusy(false)}
 }
 return <dialog ref={ref} className="modal purchase-new-supplier-modal" aria-labelledby={titleId} onCancel={e=>{e.preventDefault();close()}}>
  <div className="customer-form-header">
   <div className="customer-form-title-icon"><Cloud size={22}/></div>
   <div><h2 id={titleId}>Sincronización</h2><p>Farmi Testing y Farmi Local</p></div>
   <FarmiButton variant="secondary" size="icon" type="button" className="icon-btn" onClick={close} disabled={busy} aria-label="Cerrar"><X size={18}/></FarmiButton>
  </div>
  <div role="status" className="card" aria-busy={busy}>
   {status?<><p><strong>Autoridad de registro:</strong> {status.authority==='cloud'?'Farmi Testing':status.authority==='local'?'Este equipo':'Devolución en curso'}</p><p><strong>Cuenta Testing:</strong> {status.connected?'Vinculada':status.configured?'Sin conectar':'Pendiente de configuración'}</p></>:<p>{busy?'Verificando…':'Estado no disponible'}</p>}
  </div>
  {health&&<div className="card" role="status"><p><strong>Operaciones por confirmar:</strong> {health.pendingWrites} · <strong>Recibos pendientes:</strong> {health.pendingAcks}</p><p>{health.handoffPending?'Transferencia en revisión':health.workerState==='blocked'?'Conciliación o permiso pendiente':health.workerState==='retrying'?'Reintentando conexión':health.workerState==='connected'?'Último ciclo completado':'Verificando sincronización'}{health.lastChecked?' · '+new Date(health.lastChecked).toLocaleTimeString('es-HN',{hour:'2-digit',minute:'2-digit'}):''}</p></div>}
  {status?.configured&&!status.connected&&<form onSubmit={connect}>
   <p>Inicia sesión con la misma cuenta en Farmi Testing. La contraseña de esta cuenta puede ser distinta a la local.</p>
   <fieldset className="purchase-new-supplier-form" disabled={busy}>
    <label>Correo de Farmi Testing<FarmiInput type="email" autoComplete="username" required value={email} onChange={e=>setEmail(e.target.value)}/></label>
    <label>Contraseña de Farmi Testing<FarmiInput type="password" autoComplete="current-password" required value={password} onChange={e=>setPassword(e.target.value)}/></label>
   </fieldset>
   <div className="modal-actions"><FarmiButton variant="primary" type="submit" disabled={busy||!email.trim()||!password}>Conectar cuenta</FarmiButton></div>
  </form>}
  {status?.configured&&<div className="card">
   <h3>Trabajo sin conexión</h3>
   <p>Antes de perder internet, un administrador debe transferir el control a este equipo. Cada usuario autorizado debe preparar su permiso mientras tenga conexión. Farmi Testing no podrá registrar operaciones comerciales durante ese período.</p>
   {!confirmation&&<div className="modal-actions">
    {admin&&status.authority==='cloud'&&status.connected&&<FarmiButton type="button" variant="secondary" disabled={busy} onClick={()=>setConfirmation('acquire')}>Preparar trabajo sin conexión</FarmiButton>}
    {status.authority==='local'&&status.connected&&<FarmiButton type="button" variant="secondary" disabled={busy} onClick={()=>setConfirmation('authorize')}>Autorizar este usuario</FarmiButton>}
    {admin&&status.authority!=='cloud'&&<FarmiButton type="button" variant="secondary" disabled={busy} onClick={()=>setConfirmation('return')}>Devolver control a Testing</FarmiButton>}
   </div>}
   {confirmation&&<><p role="status"><strong>{confirmation==='acquire'?'Farmi Testing quedará bloqueado para operaciones comerciales hasta que este equipo sincronice todos los cambios.':confirmation==='return'?'Se conciliará cada operación antes de devolver el control.':'Se preparará un permiso temporal para la cuenta actual.'}</strong></p><div className="modal-actions"><FarmiButton type="button" variant="secondary" disabled={busy} onClick={()=>setConfirmation(null)}>Cancelar</FarmiButton><FarmiButton type="button" variant="primary" disabled={busy} onClick={()=>void changeAuthority()}>{busy?'Verificando…':'Confirmar'}</FarmiButton></div></>}
  </div>}
  {notice&&<p role="status">{notice}</p>}
  {error&&<p role="alert" className="form-error">{error}</p>}
  <div className="modal-actions">
   <FarmiButton variant="secondary" type="button" disabled={busy} onClick={()=>void refresh()}><RefreshCw size={15}/>Actualizar estado</FarmiButton>
   {status?.connected&&<FarmiButton variant="secondary" type="button" onClick={()=>void disconnect()} disabled={busy}>Desconectar cuenta</FarmiButton>}
   <FarmiButton variant="primary" type="button" onClick={close} disabled={busy}>Cerrar</FarmiButton>
  </div>
 </dialog>;
}
