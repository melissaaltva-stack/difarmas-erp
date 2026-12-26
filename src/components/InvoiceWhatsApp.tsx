import {useRef,useState} from 'react';
import {Download,MessageCircle,Share2,X} from 'lucide-react';
import type {SaleRecord,Customer,ErpSettings} from '../domain/types';
import {invoiceMail} from '../services/invoiceMail';
import {invoiceWhatsAppRecipient,invoiceWhatsAppUrl,invoiceWhatsAppMessage,normalizeWhatsAppPhone} from '../services/invoiceWhatsApp';
import {FarmiInput} from './FarmiFields';
import {FarmiButton} from './FarmiButton';
import './invoice-email.css';

type Props={sale:SaleRecord;customers:Customer[];settings:ErpSettings;disabled:boolean};

export function InvoiceWhatsApp({sale,customers,settings,disabled}:Props){
 const dialog=useRef<HTMLDialogElement>(null),generation=useRef(0),lock=useRef(false);
 const [recipient,setRecipient]=useState(''),[source,setSource]=useState<'factura'|'cliente'|null>(null);
 const [file,setFile]=useState<File|null>(null),[preparing,setPreparing]=useState(false),[sharing,setSharing]=useState(false);
 const [downloaded,setDownloaded]=useState(false),[nativeShare,setNativeShare]=useState(false);
 const [status,setStatus]=useState(''),[error,setError]=useState('');
 const phone=normalizeWhatsAppPhone(recipient);
 const prepare=async()=>{
  const token=++generation.current;setPreparing(true);setFile(null);setDownloaded(false);setNativeShare(false);setError('');setStatus('');
  try{
   const {invoicePdf}=await import('../services/invoicePdf');
   const pdf=await invoicePdf(sale,settings);
   if(token!==generation.current)return;
   const copy=new File([Uint8Array.from(atob(pdf),c=>c.charCodeAt(0))],invoiceMail(sale).filename,{type:'application/pdf'});
   setFile(copy);
   try{setNativeShare(typeof navigator.share==='function'&&navigator.canShare?.({files:[copy]})===true);}catch{setNativeShare(false);}
  }catch{if(token===generation.current)setError('No se pudo preparar el PDF. Intenta nuevamente.');}
  finally{if(token===generation.current)setPreparing(false);}
 };
 const open=()=>{
  const registered=invoiceWhatsAppRecipient(sale,customers);
  setRecipient(registered.phone?'+'+registered.phone:'');setSource(registered.source);
  dialog.current?.showModal();void prepare();
 };
 const close=()=>{if(lock.current)return;generation.current++;setFile(null);setPreparing(false);setDownloaded(false);dialog.current?.close();};
 const download=()=>{
  if(!file||lock.current)return;
  const href=URL.createObjectURL(file),link=document.createElement('a');link.href=href;link.download=file.name;link.click();
  window.setTimeout(()=>URL.revokeObjectURL(href),30000);
  setDownloaded(true);setError('');setStatus('PDF preparado para descargar. Abre WhatsApp y adjunta el archivo antes de enviar.');
 };
 const chat=()=>{
  const url=invoiceWhatsAppUrl(recipient);if(!file||!downloaded||!url||lock.current)return;
  window.open(url,'_blank','noopener,noreferrer');
  setError('');setStatus('Revisa el chat de +'+phone+', adjunta manualmente el PDF descargado y envía desde WhatsApp.');
 };
 const share=async()=>{
  if(!file||!phone||!nativeShare||lock.current)return;
  lock.current=true;setSharing(true);setError('');setStatus('');
  try{
   // Called immediately on the user's click, with the already prepared file.
   await navigator.share({files:[file],text:invoiceWhatsAppMessage});
   setStatus('Archivo compartido con la aplicación seleccionada. No se confirmó la entrega.');
  }catch(cause){
   if(cause instanceof DOMException&&cause.name==='AbortError')setStatus('Compartir cancelado. No se confirmó ningún envío.');
   else setError('No se pudo compartir. Puedes descargar el PDF y abrir WhatsApp.');
  }finally{lock.current=false;setSharing(false);}
 };
 return <>
  <FarmiButton type="button" disabled={disabled} onClick={open}><MessageCircle/>Enviar por WhatsApp</FarmiButton>
  <dialog className="invoice-email invoice-whatsapp" ref={dialog} aria-label="Enviar factura por WhatsApp" onCancel={e=>{e.preventDefault();close();}}>
   <header><h3>Enviar factura por WhatsApp</h3>
    <FarmiButton type="button" size="icon" aria-label="Cerrar WhatsApp" disabled={sharing} onClick={close}><X/></FarmiButton>
   </header>
   <div className="invoice-email-summary">
    <strong>{sale.invoiceNumber||'V-'+sale.id}</strong><strong>{sale.total.toLocaleString('es-HN',{style:'currency',currency:'HNL'})}</strong>
    <span>{sale.customer||'Consumidor final'}</span>
   </div>
   <label>Número de WhatsApp
    <FarmiInput type="tel" autoComplete="off" maxLength={28} placeholder="+504 9999-9999" value={recipient} disabled={sharing}
     aria-invalid={Boolean(recipient.trim()&&!phone)} aria-describedby="invoice-whatsapp-help"
     onChange={e=>{setRecipient(e.target.value);setSource(null);setStatus('');setError('');}}/>
   </label>
   <p id="invoice-whatsapp-help">{recipient.trim()&&!phone?'Escribe un número válido con código de país.':phone?
    'Confirma el destinatario: +'+phone+(source==='factura'?' (guardado en la factura).':source==='cliente'?' (ficha del cliente).':'.'):
    'Ingresa el teléfono del cliente. En Honduras puedes escribir los 8 dígitos locales.'}</p>
   <p>{nativeShare?'Puedes compartir el PDF desde el dispositivo: elige WhatsApp y verifica el contacto antes de enviar.':'Descarga el PDF, abre el chat y adjunta el archivo manualmente.'}</p>
   <p>Copia informativa en PDF. No sustituye la factura fiscal original. Farmi no envía automáticamente ni confirma la entrega.</p>
   {preparing&&<p role="status">Preparando PDF…</p>}
   {error&&<p role="alert" className="form-error">{error}</p>}
   {status&&<p role="status">{status}</p>}
   <footer>
    {!preparing&&!file&&<FarmiButton type="button" onClick={()=>void prepare()}>Preparar PDF</FarmiButton>}
    <FarmiButton type="button" disabled={!file||sharing} onClick={download}><Download/>Descargar PDF</FarmiButton>
    <FarmiButton type="button" variant={nativeShare?'secondary':'primary'} disabled={!file||!downloaded||!phone||sharing} onClick={chat}><MessageCircle/>Abrir WhatsApp</FarmiButton>
    {nativeShare&&<FarmiButton type="button" variant="primary" disabled={!file||!phone||sharing} onClick={()=>void share()}><Share2/>Compartir PDF</FarmiButton>}
   </footer>
  </dialog>
 </>;
}
