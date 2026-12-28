import {FarmiSelect} from './FarmiFields';
import {FarmiButton} from './FarmiButton';
import {useState,useRef,useMemo} from 'react';
import {DocumentPaperPreview} from './DocumentPaperPreview';
import {Printer,X} from 'lucide-react';
import {layoutFor,printDocument,type LayoutData} from '../services/printLayout';
import type {ErpSettings} from '../domain/types';
export function OrderPrintDialog({settings,data,onClose,onPrinted}:{settings:ErpSettings;data:LayoutData;onClose:()=>void;onPrinted?:()=>void}){
 const [format,setFormat]=useState<'order'|'order-ticket'>('order');
 const [printing,setPrinting]=useState(false);
 const [error,setError]=useState('');
 const lock=useRef(false);
 const habitual=layoutFor(settings,'order');
 const layout=useMemo(()=>layoutFor(settings,format),[settings,format]);
 const paper=habitual.paper;
 const paperLabel=paper==='ticket'?'Ticket (80 mm)':paper==='carta'?'Tamaño carta':paper;
 const submit=async()=>{if(lock.current)return;lock.current=true;setPrinting(true);setError('');try{await printDocument(settings,format,data);onClose();onPrinted?.();}catch(cause){setError(cause instanceof Error?cause.message:'No se pudo imprimir el pedido.');}finally{lock.current=false;setPrinting(false);}};
 return <div className="modal-backdrop payment-modal-backdrop" role="presentation" style={{zIndex:1400}}><section className="modal payment-checkout-modal order-print-preview-modal" data-paper={layout.paper} role="dialog" aria-modal="true" aria-label="Imprimir pedido"><div className="modal-head"><h2>Imprimir pedido</h2><FarmiButton variant="secondary" size="icon" type="button" className="icon-btn" aria-label="Cerrar impresión" disabled={printing} onClick={onClose}><X size={18}/></FarmiButton></div><label className="checkout-label">Formato de impresión<FarmiSelect value={format} disabled={printing} onChange={e=>setFormat(e.target.value as 'order'|'order-ticket')}><option value="order">{paperLabel} · formato habitual</option><option value="order-ticket">Ticket de pedido (80 mm)</option></FarmiSelect></label><div className="order-print-preview-scroll" role="region" aria-label="Vista previa del pedido" tabIndex={0}><DocumentPaperPreview layout={layout} data={data}/></div>{error&&<p className="form-error" role="alert">{error}</p>}<div className="modal-actions"><FarmiButton variant="secondary" type="button" className="secondary" disabled={printing} onClick={onClose}>Cancelar</FarmiButton><FarmiButton actionTone="print" variant="primary" type="button" className="primary" disabled={printing} onClick={()=>void submit()}><Printer size={15}/>{printing?'Enviando…':'Imprimir'}</FarmiButton></div></section></div>;
}
