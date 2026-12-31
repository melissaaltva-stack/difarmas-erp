import {FarmiSelect,FarmiInput} from './FarmiFields';
import {FarmiButton} from './FarmiButton';
import {SyncTransferExport} from './SyncTransferExport';
import {readVerifiedBackup,verifiedBackupExportEnabled,readCurrentBackup,currentBackupExportEnabled,type CurrentBackupExport} from '../services/verifiedBackupExport';
import {encryptCurrentBackup,decryptCurrentBackup,maxEncryptedBackupFileBytes} from '../services/encryptedBackup';
import {readBackupCapacity,localBackupWarning,type BackupCapacity} from '../services/backupCapacity';
import {fiscalRegistryEnabled} from '../services/fiscalRegistryClient';
import {publishFloatingFeedback} from '../services/floatingAlerts';
import { useEffect, useRef, useState } from 'react';
import { DatabaseBackup, Download, RefreshCw, ShieldCheck } from 'lucide-react';
import { requireSupabase } from '../services/supabaseClient';
import { ListPagination, useListPagination } from './ListPagination';

type BackupRow={id:string;created_at:string;kind:'automatic'|'manual';expires_at:string;bytes:number;checksum:string};
type BackupHistory={backups:BackupRow[];scheduled:boolean;lastAutomaticStatus:string|null;storedBytes:number;limitBytes:number};
const formatDate=(value:string)=>new Date(value).toLocaleString('es-HN',{timeZone:'America/Tegucigalpa',dateStyle:'short',timeStyle:'short'});
const formatSize=(value:number)=>(value/1048576).toFixed(2)+' MiB';
const errorText=(error:unknown)=>{
 const details=error as {code?:string;message?:string}|null;
 if(details?.code==='PGRST202'||details?.code==='42883')return 'Los respaldos todavía no están habilitados en esta base de datos.';
 if(details?.code==='42501')return 'No tienes autorización para gestionar respaldos.';
 return details?.message||'No se pudo completar la operación de respaldo.';
};
export function BackupSettings({userId=''}:{userId?:string}){
 const [history,setHistory]=useState<BackupHistory|null>(null);
 const [capacity,setCapacity]=useState<BackupCapacity|null>(null);
 const [capacityError,setCapacityError]=useState('');
 const [capacityBusy,setCapacityBusy]=useState(false);
 const enabled=fiscalRegistryEnabled()&&Boolean(userId);
 const verifiedEnabled=verifiedBackupExportEnabled()&&Boolean(userId);
 const currentEnabled=currentBackupExportEnabled()&&Boolean(userId);
 const [currentExport,setCurrentExport]=useState<Pick<CurrentBackupExport,'checksum'|'createdAt'|'invoiceCount'>|null>(null);
 useEffect(()=>{
  setCapacity(null);setCapacityError('');setCapacityBusy(false);
  if(!enabled||!history)return;
  let cancelled=false;const controller=new AbortController();
  const timeout=window.setTimeout(()=>controller.abort(),10000);
  setCapacityBusy(true);
  void readBackupCapacity(userId,controller.signal).then(result=>{if(!cancelled)setCapacity(result);}).catch(()=>{if(!cancelled)setCapacityError('No se pudo consultar la capacidad avanzada. Revisa la versión de Testing.');}).finally(()=>{window.clearTimeout(timeout);if(!cancelled)setCapacityBusy(false);});
  return()=>{cancelled=true;controller.abort();window.clearTimeout(timeout);};
 },[userId,enabled,history]);
 const [busy,setBusy]=useState('');
 const [error,setError]=useState('');
 const [localMode,setLocalMode]=useState<'export'|'verify'|null>(null);
 const [pass,setPass]=useState(''),[confirmation,setConfirmation]=useState(''),[localFile,setLocalFile]=useState<File|null>(null);
 const [kind,setKind]=useState('all');
 const [from,setFrom]=useState('');
 const [to,setTo]=useState('');
 const running=useRef(false);
 const mounted=useRef(true);
 const load=async()=>{
  const {data,error}=await requireSupabase().rpc('farmi_backup_history');
  if(error)throw error;
  if(!data||!Array.isArray(data.backups))throw new Error('Respuesta de respaldos inválida.');
  if(mounted.current)setHistory(data as BackupHistory);
 };
 const run=async(action:string,operation:()=>Promise<void>)=>{
  if(running.current)return;
  running.current=true;setBusy(action);setError('');
  try{await operation();}catch(cause){if(mounted.current)setError(errorText(cause));}
  finally{running.current=false;if(mounted.current)setBusy('');}
 };
 useEffect(()=>{mounted.current=true;void run('history',load);return()=>{mounted.current=false;};},[]);
 const create=()=>run('create',async()=>{
  const {error}=await requireSupabase().rpc('farmi_create_backup');
  if(error)throw error;
  if(mounted.current)publishFloatingFeedback('success','Respaldo creado','Respaldo manual creado correctamente.');
  await load();
 });
 const download=(row:BackupRow)=>{
  if(!window.confirm('Este archivo contiene datos comerciales y personales. Guárdalo en un lugar seguro y no lo compartas sin autorización. ¿Descargar respaldo?'))return;
  void run(row.id,async()=>{
   let exportValue:unknown;
   if(verifiedEnabled)exportValue=await readVerifiedBackup(row,userId);
   else{
    const {data,error}=await requireSupabase().rpc('farmi_download_backup',{p_id:row.id});
    if(error)throw error;
    if(!data||data.id!==row.id||data.checksum!==row.checksum||!data.payload)throw new Error('No se confirmó la integridad del respaldo.');
    exportValue=data;
   }
   if(!mounted.current)return;
   const blob=new Blob([JSON.stringify(exportValue)],{type:'application/json'});
   const url=URL.createObjectURL(blob);
   const anchor=document.createElement('a');anchor.href=url;anchor.download=(verifiedEnabled?'Farmi-respaldo-verificado-':'Farmi-respaldo-')+row.created_at.slice(0,10)+'-'+row.id+'.json';
   document.body.appendChild(anchor);anchor.click();anchor.remove();window.setTimeout(()=>URL.revokeObjectURL(url),60000);
   if(mounted.current)publishFloatingFeedback('info','Respaldo preparado','El respaldo está preparado para descargar.');
  });
 };
 const exportCurrent=()=>{
  if(!window.confirm('Se preparará una copia de los datos actuales sin almacenarla en la base. El archivo no está cifrado. Guárdalo de forma segura fuera del proyecto. ¿Continuar?'))return;
  void run('current-export',async()=>{
   setCurrentExport(null);
   const result=await readCurrentBackup(userId);
   if(!mounted.current)return;
   const blob=new Blob([JSON.stringify(result)],{type:'application/json'});
   const url=URL.createObjectURL(blob);
   const anchor=document.createElement('a');anchor.href=url;anchor.download='Farmi-respaldo-actual-'+result.createdAt.slice(0,10)+'-'+result.id+'.json';
   document.body.appendChild(anchor);anchor.click();anchor.remove();window.setTimeout(()=>URL.revokeObjectURL(url),60000);
   setCurrentExport({checksum:result.checksum,createdAt:result.createdAt,invoiceCount:result.invoiceCount});
   publishFloatingFeedback('info','Copia actual preparada','Guarda y verifica el archivo fuera de la base de datos.');
  });
 };
 const clearLocal=()=>{setLocalMode(null);setPass('');setConfirmation('');setLocalFile(null);};
 const prepareLocal=(mode:'export'|'verify')=>{clearLocal();setError('');setCurrentExport(null);setLocalMode(mode);};
 const submitLocal=()=>{
  if(!localMode||running.current)return;
  if(Array.from(pass).length<12){setError('Escribe una frase de al menos 12 caracteres.');return;}
  if(localMode==='export'&&pass!==confirmation){setError('Las frases no coinciden.');return;}
  if(localMode==='verify'&&(!localFile||localFile.size>maxEncryptedBackupFileBytes)){setError('Selecciona una copia cifrada válida.');return;}
  const mode=localMode,secret=pass,file=localFile;clearLocal();setCurrentExport(null);
  void run('local-'+mode,async()=>{
   if(mode==='verify'){
    const result=await decryptCurrentBackup(JSON.parse(await file!.text()),secret);
    if(mounted.current){setCurrentExport({checksum:result.checksum,createdAt:result.createdAt,invoiceCount:result.invoiceCount});publishFloatingFeedback('success','Copia cifrada verificada','Descifrado e integridad SHA-256 comprobados. No acredita restauración.');}
    return;
   }
   const result=await readCurrentBackup(userId);
   const sealed=await encryptCurrentBackup(result,secret);
   const session=await requireSupabase().auth.getSession();
   if(session.error||session.data.session?.user.id!==userId)throw Error('La sesión cambió. No se descargó la copia.');
   if(!mounted.current)return;
   const blob=new Blob([JSON.stringify(sealed)],{type:'application/json'}),url=URL.createObjectURL(blob);
   const anchor=document.createElement('a');anchor.href=url;anchor.download='Farmi-Testing-respaldo-cifrado-'+result.createdAt.slice(0,10)+'-'+result.id+'.farmi.json';
   document.body.appendChild(anchor);anchor.click();anchor.remove();window.setTimeout(()=>URL.revokeObjectURL(url),60000);
   setCurrentExport({checksum:result.checksum,createdAt:result.createdAt,invoiceCount:result.invoiceCount});
   publishFloatingFeedback('info','Copia cifrada preparada','Guárdala en tu computadora. Conserva la frase aparte; verifica el archivo guardado.');
  });
 };
 const rows=(history?.backups??[]).filter(row=>{
  const date=new Intl.DateTimeFormat('sv-SE',{timeZone:'America/Tegucigalpa',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date(row.created_at));
  return (kind==='all'||row.kind===kind)&&(!from||date>=from)&&(!to||date<=to);
 });
 const pagination=useListPagination(rows,JSON.stringify([kind,from,to]));
 const latest=history?.backups[0];
 const clearFilters=()=>{setKind('all');setFrom('');setTo('');};
 return <section className="card settings-editor farmi-backup-settings">
  <div className="settings-section-head"><div><h3><DatabaseBackup size={18}/> Copias de seguridad</h3></div><div className="backup-actions"><FarmiButton variant="secondary" type="button" className="secondary" disabled={!!busy} onClick={()=>void run('history',load)} title="Actualizar historial"><RefreshCw size={15}/> Actualizar</FarmiButton><FarmiButton variant="primary" type="button" className="primary" disabled={!!busy||!history} onClick={()=>void create()}><DatabaseBackup size={15}/>{busy==='create'?'Creando respaldo…':'Crear respaldo'}</FarmiButton></div></div>
  {error&&<p className="form-error" role="alert">{error}</p>}
  {busy==='history'&&!history&&<p role="status" className="muted">Consultando respaldos…</p>}
  {history&&<><div className="backup-summary">
   <div><small>Respaldo automático</small><strong>{history.scheduled?'Cada 6 horas':'Desactivado'}</strong></div>
   <div><small>Último respaldo</small><strong>{history.backups[0]?formatDate(history.backups[0].created_at):'Sin respaldos'}</strong></div>
   <div><small>Almacenamiento</small><strong>{formatSize(history.storedBytes)} / {formatSize(history.limitBytes)}</strong></div>
   <div><small>Última ejecución automática</small><strong>{history.lastAutomaticStatus==='succeeded'?'Completada':history.lastAutomaticStatus==='failed'?'Fallida':history.lastAutomaticStatus??'Sin ejecución programada'}</strong></div>
  </div>
  {latest&&<div className="backup-latest"><div><strong>Último respaldo disponible</strong><small>{formatDate(latest.created_at)} · {formatSize(latest.bytes)}</small></div><FarmiButton variant="secondary" type="button" className="secondary" disabled={!!busy} onClick={()=>download(latest)}><Download size={16}/>{busy===latest.id?'Preparando…':'Descargar último respaldo'}</FarmiButton>{verifiedEnabled&&<details className="backup-checksum"><summary>Checksum SHA-256 del respaldo</summary><code>{latest.checksum}</code></details>}</div>}
  {currentEnabled&&<div className="backup-latest"><div><strong>Respaldo local cifrado</strong><small>Guarda los datos actuales en tu computadora, sin crear otra copia en la base. Usa una frase exclusiva y consérvala por separado.</small></div><div className="backup-actions"><FarmiButton variant="primary" type="button" disabled={!!busy} onClick={()=>prepareLocal('export')}><Download size={16}/>{busy==='local-export'?'Cifrando copia…':'Descargar copia cifrada'}</FarmiButton><FarmiButton variant="secondary" type="button" disabled={!!busy} onClick={()=>prepareLocal('verify')}><ShieldCheck size={16}/> Verificar copia cifrada</FarmiButton></div>
   {localMode&&<form className="settings-editor" style={{width:'100%'}} onSubmit={event=>{event.preventDefault();submitLocal();}}><h4>{localMode==='export'?'Proteger respaldo local':'Comprobar archivo local'}</h4>{localMode==='verify'&&<label>Archivo cifrado<FarmiInput type="file" accept=".json" required onChange={event=>setLocalFile(event.target.files?.[0]??null)}/></label>}<label>Frase de cifrado<FarmiInput type="password" autoComplete="new-password" minLength={12} maxLength={1024} required value={pass} onChange={event=>setPass(event.target.value)}/></label>{localMode==='export'&&<label>Repetir frase<FarmiInput type="password" autoComplete="new-password" minLength={12} maxLength={1024} required value={confirmation} onChange={event=>setConfirmation(event.target.value)}/></label>}<p className="settings-hint">La frase no se envía ni se guarda en Farmi. Si la pierdes no podremos recuperar esta copia. No uses tu contraseña de acceso.</p><div className="backup-actions"><FarmiButton variant="secondary" type="button" onClick={clearLocal}>Cancelar</FarmiButton><FarmiButton variant="primary" type="submit">{localMode==='export'?'Cifrar y descargar':'Comprobar archivo'}</FarmiButton></div></form>}
   <small>El cifrado y la comprobación se hacen en el navegador; no se sube el archivo. La descarga no confirma restauración ni programa copias automáticas.</small>
  </div>}
  <SyncTransferExport key={userId} userId={userId} parentBusy={!!busy}/>
  {currentEnabled&&<div className="backup-latest"><div><strong>Exportar datos actuales</strong><small>Sin ocupar espacio en el historial de respaldos. Incluye los correlativos actuales.</small></div><FarmiButton variant="secondary" type="button" className="secondary" disabled={!!busy} onClick={exportCurrent}><Download size={16}/>{busy==='current-export'?'Preparando…':'Descargar copia actual'}</FarmiButton>{currentExport&&<details className="backup-checksum" open><summary>Copia preparada · {currentExport.invoiceCount} correlativos</summary><small>{formatDate(currentExport.createdAt)} · Custodia y restauración no verificadas</small><code>{currentExport.checksum}</code></details>}</div>}
  {localBackupWarning(history.storedBytes,history.limitBytes,history.lastAutomaticStatus)&&<p className="settings-hint" role="alert">{localBackupWarning(history.storedBytes,history.limitBytes,history.lastAutomaticStatus)}</p>}
  {enabled&&<div className="settings-editor"><div className="settings-section-head"><div><h3>Capacidad preventiva</h3></div></div>
   {capacityBusy&&<p role="status">Consultando capacidad…</p>}{capacityError&&<p role="alert">{capacityError}</p>}
   {capacity&&<><p>Consulta del {formatDate(capacity.asOf)} · estimación basada en el tamaño del último respaldo.</p><div className="backup-summary">
   <div><small>Copias vencidas (aún almacenadas)</small><strong>{formatSize(capacity.expiredBytes)}</strong></div>
   <div><small>Próxima copia estimada</small><strong>{capacity.estimatedNextBytes===null?'Sin estimación':formatSize(capacity.estimatedNextBytes)}</strong></div>
   <div><small>Margen tras retención y nueva copia</small><strong>{capacity.backupHeadroomAfterExpiryBytes===null?'Sin estimación':formatSize(capacity.backupHeadroomAfterExpiryBytes)}</strong></div>
   <div><small>Margen del límite de base de datos</small><strong>{capacity.databaseHeadroomBytes===null?'Sin estimación':formatSize(capacity.databaseHeadroomBytes)}</strong></div></div>
   <p role="status">{capacity.status==='blocked'?'Capacidad estimada insuficiente.':capacity.status==='low'?'Capacidad estimada baja.':capacity.status==='unknown'?'Capacidad de próxima copia no confirmada.':'La próxima copia parece caber; no se garantiza éxito.'}{capacity.stale?' No hay respaldo reciente confirmado.':''}</p>
   <p className="settings-hint">La consulta no elimina copias ni cambia la retención. La copia independiente sigue sin verificar.</p></>}
  </div>}
  <div className="backup-filters"><label>Tipo<FarmiSelect value={kind} onChange={e=>setKind(e.target.value)}><option value="all">Todos</option><option value="automatic">Automático</option><option value="manual">Manual</option></FarmiSelect></label><label>Desde<FarmiInput type="date" value={from} onChange={e=>setFrom(e.target.value)}/></label><label>Hasta<FarmiInput type="date" value={to} onChange={e=>setTo(e.target.value)}/></label><FarmiButton variant="secondary" type="button" className="secondary" onClick={clearFilters}>Limpiar</FarmiButton></div>
  <div className="table-wrap backup-desktop-table"><table><thead><tr><th>Fecha y hora</th><th>Tipo</th><th>Tamaño</th><th>Disponible hasta</th><th>Acciones</th></tr></thead><tbody>{pagination.rows.map(row=><tr key={row.id}><td>{formatDate(row.created_at)}</td><td>{row.kind==='automatic'?'Automático':'Manual'}</td><td>{formatSize(row.bytes)}</td><td>{formatDate(row.expires_at)}</td><td><FarmiButton variant="secondary" size="icon" type="button" className="icon-btn" title="Descargar respaldo" aria-label="Descargar respaldo" disabled={!!busy} onClick={()=>download(row)}><Download size={16}/></FarmiButton>{busy===row.id&&<small>Preparando…</small>}</td></tr>)}{!rows.length&&<tr><td colSpan={5}>No hay respaldos para los filtros seleccionados.</td></tr>}</tbody></table></div><div className="backup-mobile-list">{pagination.rows.map(row=><article key={row.id} className="backup-mobile-row"><div><strong>{formatDate(row.created_at)}</strong><small>{row.kind==='automatic'?'Automático':'Manual'} · {formatSize(row.bytes)}</small><small>Disponible hasta {formatDate(row.expires_at)}</small></div><FarmiButton variant="secondary" type="button" className="secondary" disabled={!!busy} onClick={()=>download(row)} aria-label={'Descargar respaldo del '+formatDate(row.created_at)}><Download size={16}/>{busy===row.id?'Preparando…':'Descargar'}</FarmiButton></article>)}{!rows.length&&<p>No hay respaldos para los filtros seleccionados.</p>}</div>{!rows.length&&(kind!=='all'||from||to)&&<FarmiButton variant="secondary" type="button" className="secondary" onClick={clearFilters}>Mostrar todos los respaldos</FarmiButton>}<ListPagination {...pagination}/></>}
  {verifiedEnabled&&<p className="settings-hint">La descarga verificable conserva el texto exacto del respaldo y comprueba su SHA-256 antes de guardar. El archivo no está cifrado: custódialo de forma segura fuera del proyecto. La descarga no confirma restauración.</p>}
  <p className="settings-hint"><ShieldCheck size={16}/> Copia lógica en la misma base de datos. Retención automática: 7 días; manual: 30 días. Descarga una copia y almacénala de forma independiente y cifrada. La restauración no está habilitada desde esta pantalla.</p>
 </section>;
}
