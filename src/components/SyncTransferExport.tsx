import {useEffect,useRef,useState} from 'react';
import {Download,ShieldCheck} from 'lucide-react';
import {FarmiButton} from './FarmiButton';
import {FarmiInput} from './FarmiFields';
import {requireSupabase} from '../services/supabaseClient';
import {readAndEncryptBootstrap,type SyncTransferReceipt} from '../../local/sync-candidate/bootstrap-browser.mjs';

// Candidate is off by default and explicitly restricted to Farmi Testing.
// This is a one-time encrypted transfer, NOT a synchronization switch.
export function syncTransferExportEnabled(){
 return import.meta.env.VITE_FARMI_SYNC_BOOTSTRAP_CANDIDATE==='true'&&import.meta.env.VITE_SUPABASE_URL?.trim()==='https://euqvcpoicbyzdhemzlwu.supabase.co'&&import.meta.env.VITE_FARMI_LOCAL!=='true';
}
type Prepared={fileUrl:string;receiptUrl:string;receipt:SyncTransferReceipt};
function download(url:string,name:string){
 const anchor=document.createElement('a');anchor.href=url;anchor.download=name;
 document.body.appendChild(anchor);anchor.click();anchor.remove();
}
export function SyncTransferExport({userId,parentBusy=false}:{userId:string;parentBusy?:boolean}){
 const [open,setOpen]=useState(false),[phrase,setPhrase]=useState(''),[confirmation,setConfirmation]=useState('');
 const [busy,setBusy]=useState(false),[error,setError]=useState(''),[prepared,setPrepared]=useState<Prepared|null>(null);
 const urls=useRef<Prepared|null>(null),active=useRef(true),running=useRef(false);
 function discard(){if(urls.current){URL.revokeObjectURL(urls.current.fileUrl);URL.revokeObjectURL(urls.current.receiptUrl);urls.current=null;}setPrepared(null);}
 function clearInputs(){setPhrase('');setConfirmation('');setOpen(false);}
 useEffect(()=>{active.current=true;return()=>{active.current=false;if(urls.current){URL.revokeObjectURL(urls.current.fileUrl);URL.revokeObjectURL(urls.current.receiptUrl);urls.current=null;}};},[]);
 if(!syncTransferExportEnabled()||!userId)return null;
 async function prepare(){
  if(running.current||parentBusy)return;
  setError('');
  if(Array.from(phrase).length<12||phrase.length>1024){setError('Usa una frase de al menos 12 caracteres.');return;}
  if(phrase!==confirmation){setError('Las frases no coinciden.');return;}
  const secret=phrase;clearInputs();discard();running.current=true;setBusy(true);
  try{
   const transfer=await readAndEncryptBootstrap(requireSupabase(),userId,secret);
   if(!active.current)return;
   const fileUrl=URL.createObjectURL(new Blob([JSON.stringify(transfer)],{type:'application/json'}));
   let receiptUrl='';
   try{receiptUrl=URL.createObjectURL(new Blob([JSON.stringify(transfer.receipt,null,2)],{type:'application/json'}));}
   catch(cause){URL.revokeObjectURL(fileUrl);throw cause;}
   const next={fileUrl,receiptUrl,receipt:transfer.receipt};urls.current=next;setPrepared(next);
  }catch{if(active.current)setError('No se pudo preparar una copia completa y verificada. Comprueba la sesión e inténtalo de nuevo más tarde.');}
  finally{running.current=false;if(active.current)setBusy(false);}
 }
 return <div className="backup-latest">
  <div><strong>Transferencia inicial a Farmi Local</strong><small>Prepara una copia cifrada para restaurarla en una instalación independiente. Todavía no activa la sincronización.</small></div>
  <div className="backup-actions"><FarmiButton variant="primary" type="button" disabled={busy||parentBusy||open} onClick={()=>{setError('');setOpen(true);}}><Download size={16}/>{busy?'Preparando transferencia…':'Preparar copia de transferencia'}</FarmiButton></div>
  {error&&<p role="alert" className="form-error">{error}</p>}
  {busy&&<p role="status" className="muted">Comprobando datos y cifrando en este navegador. Mantén esta ventana abierta.</p>}
  {open&&<form className="settings-editor" style={{width:'100%'}} onSubmit={e=>{e.preventDefault();void prepare();}}>
   <label>Frase de cifrado<FarmiInput type="password" autoComplete="new-password" minLength={12} maxLength={1024} required value={phrase} onChange={e=>setPhrase(e.target.value)}/></label>
   <label>Repetir frase<FarmiInput type="password" autoComplete="new-password" minLength={12} maxLength={1024} required value={confirmation} onChange={e=>setConfirmation(e.target.value)}/></label>
   <small>Conserva la frase por separado. No uses tu contraseña de acceso y no compartas el archivo.</small>
   <div className="backup-actions"><FarmiButton type="button" variant="secondary" onClick={clearInputs}>Cancelar</FarmiButton><FarmiButton type="submit" variant="primary" disabled={parentBusy}>Cifrar y comprobar</FarmiButton></div>
  </form>}
  {prepared&&<div className="settings-editor" style={{width:'100%'}}>
   <p role="status"><ShieldCheck size={16}/> Copia cifrada preparada y comprobada. Guarda los dos archivos por separado.</p>
   <div className="backup-actions">
    <FarmiButton type="button" variant="primary" onClick={()=>download(prepared.fileUrl,'Farmi-Transferencia-'+prepared.receipt.exportId+'.farmi.json')}><Download size={16}/> Descargar copia cifrada</FarmiButton>
    <FarmiButton type="button" variant="secondary" onClick={()=>download(prepared.receiptUrl,'Farmi-Comprobante-'+prepared.receipt.exportId+'.json')}>Guardar comprobante</FarmiButton>
   </div>
   <details><summary>Comprobante de integridad</summary><small>{(prepared.receipt.bytes/1048576).toFixed(2)} MiB de datos</small><code style={{overflowWrap:'anywhere'}}>{prepared.receipt.checksum}</code></details>
   <FarmiButton type="button" variant="secondary" onClick={discard}>Cerrar transferencia</FarmiButton>
  </div>}
 </div>;
}
