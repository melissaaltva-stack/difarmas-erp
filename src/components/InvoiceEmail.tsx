import {useRef,useState} from 'react';
import {Download,Mail,Send,X} from 'lucide-react';
import type {SaleRecord,Customer,ErpSettings} from '../domain/types';
import {billingRecipient,canSendInvoice,invoiceDraft,invoiceMail,validAddress} from '../services/invoiceMail';
import {requireSupabase} from '../services/supabaseClient';
import {FarmiInput} from './FarmiFields';
import {FarmiButton} from './FarmiButton';
import './invoice-email.css';

type Props={sale:SaleRecord;customers:Customer[];settings:ErpSettings;remote:boolean;userId:string;disabled:boolean};

export function InvoiceEmail({sale,customers,settings,remote,userId,disabled}:Props){
 const dialog=useRef<HTMLDialogElement>(null);
 const lock=useRef(false);
 const [busy,setBusy]=useState(false);
 const [recipient,setRecipient]=useState('');
 const [status,setStatus]=useState('');
 const [error,setError]=useState('');
 const [sent,setSent]=useState(false);
 const [available,setAvailable]=useState<boolean|null>(null);
 const registered=billingRecipient(sale,customers);
 const to=recipient.trim();
 const number=sale.invoiceNumber||'V-'+sale.id;
 const valid=validAddress(to);
 const direct=remote&&available&&registered===to&&valid;
 const open=async()=>{
  setRecipient(registered);setStatus('');setError('');setAvailable(null);
  dialog.current?.showModal();
  if(!remote){setAvailable(false);return;}
  try{
   const response=await fetch('/api/invoice-email',{cache:'no-store',signal:AbortSignal.timeout(6000)});
   setAvailable(response.ok&&(await response.json()).configured===true);
  }catch{setAvailable(false);}
 };
 const submit=async(mode:'send'|'draft'|'pdf')=>{
  if(lock.current|| (mode!=='pdf'&&!valid) || (mode==='send'&&(!direct||sent)))return;
  lock.current=true;setBusy(true);setError('');setStatus('');
  try{
   if(mode==='send'){
    const {data:{session}}=await requireSupabase().auth.getSession();
    if(!session||session.user.id!==userId||!canSendInvoice(session.user.app_metadata)){
     setError('Revisa la sesión y tus permisos de facturación.');return;
    }
    const result=await fetch('/api/invoice-email',{
     method:'POST',headers:{'Content-Type':'application/json',Authorization:'Bearer '+session.access_token},
     body:JSON.stringify({id:sale.id,date:sale.date,total:sale.total,number,recipient:to}),
     signal:AbortSignal.timeout(30000)
    });
    const data=await result.json();
    if(!result.ok||data.accepted!==true){setError(data.error||'No se pudo confirmar el envío.');return;}
    setSent(true);setStatus('El proveedor aceptó el correo para '+to+'. La entrega aún no está confirmada.');
   }else{
    const {invoicePdf}=await import('../services/invoicePdf');
    const pdf=await invoicePdf(sale,settings);
    const draft=mode==='draft';
    const file=draft?new Blob([invoiceDraft(sale,to,pdf)],{type:'message/rfc822'}):
     new Blob([Uint8Array.from(atob(pdf),c=>c.charCodeAt(0))],{type:'application/pdf'});
    const link=document.createElement('a');
    link.href=URL.createObjectURL(file);
    link.download=invoiceMail(sale).filename.replace(/\.pdf$/,draft?'.eml':'.pdf');
    link.click();window.setTimeout(()=>URL.revokeObjectURL(link.href),30000);
    setStatus(draft?'Abre el archivo .eml en un cliente compatible, revisa el destinatario y pulsa Enviar.':'PDF preparado. No se ha enviado ningún correo.');
   }
  }catch{setError(mode==='send'?'No se pudo confirmar el envío. Comprueba el estado antes de reintentar.':'No se pudo preparar el archivo.');}
  finally{setBusy(false);lock.current=false;}
 };
 return <>
  <FarmiButton type="button" disabled={disabled} onClick={open}><Mail/>Enviar por correo</FarmiButton>
  <dialog className="invoice-email" ref={dialog} aria-label="Enviar factura por correo" onCancel={e=>{if(lock.current)e.preventDefault();}}>
   <header><h3>Enviar factura por correo</h3>
    <FarmiButton type="button" size="icon" aria-label="Cerrar envío" disabled={busy} onClick={()=>dialog.current?.close()}><X/></FarmiButton>
   </header>
   <div className="invoice-email-summary">
    <strong>{number}</strong><strong>{sale.total.toLocaleString('es-HN',{style:'currency',currency:'HNL'})}</strong>
    <span>{sale.customer||'Consumidor final'}</span>
   </div>
   <label>Correo del destinatario
    <FarmiInput type="email" autoComplete="off" maxLength={254} placeholder="cliente@ejemplo.com" value={recipient}
     disabled={busy||sent} aria-invalid={Boolean(to&&!valid)} aria-describedby="invoice-email-help"
     onChange={e=>{setRecipient(e.target.value);setError('');setStatus('');}}/>
   </label>
   <p id="invoice-email-help">{to&&!valid?'Escribe un correo válido.':!remote?'Conecta y sincroniza Farmi para enviar directamente.':
     available===null?'Comprobando servicio de correo…':!available?'Envío directo sin configurar. Puedes descargar un borrador con el PDF adjunto.':
     !direct?'Para envío directo, registra este correo en la ficha del cliente. Puedes preparar un borrador manual.':
     'Confirma el destinatario. El PDF contiene los productos y los importes de la compra.'}</p>
   <p>Copia informativa en PDF. No sustituye la factura fiscal original.</p>
   {error&&<p role="alert" className="form-error">{error}</p>}
   {status&&<p role="status">{status}</p>}
   <footer>
    <FarmiButton type="button" disabled={busy} onClick={()=>submit('pdf')}><Download/>PDF</FarmiButton>
    <FarmiButton type="button" disabled={busy||!valid} variant={direct?'secondary':'primary'} onClick={()=>submit('draft')}>Descargar borrador</FarmiButton>
    {direct&&<FarmiButton type="button" variant="primary" disabled={sent||busy} onClick={()=>submit('send')}><Send/>{sent?'Aceptado':'Confirmar envío'}</FarmiButton>}
   </footer>
  </dialog>
 </>;
}
