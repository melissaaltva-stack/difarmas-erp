import {useEffect,useRef,useState} from 'react';
import {Download,FileText,FileSpreadsheet,Globe,Printer,X} from 'lucide-react';
import type {Product} from '../domain/types';
import type {CatalogOptions} from '../services/productCatalog';
import {downloadCatalog,type CatalogDownloadFormat} from '../services/catalogExport';
const formats=[{value:'pdf',label:'PDF',extension:'.pdf',description:'Catálogo visual con fotografías y páginas. Guardar desde el diálogo de impresión.',Icon:Printer},{value:'xlsx',label:'Excel',extension:'.xlsx',description:'Tabla editable, con una hoja por laboratorio cuando corresponda.',Icon:FileSpreadsheet},{value:'html',label:'Catálogo web',extension:'.html',description:'Documento visual con fotografías para abrir en el navegador.',Icon:Globe},{value:'csv',label:'CSV',extension:'.csv',description:'Datos en formato tabular, sin imágenes, para otros sistemas.',Icon:FileText}] as const;
export function CatalogDownload({products,options,businessName,onClose}:{products:Product[];options:CatalogOptions;businessName:string;onClose:()=>void}){
 const ref=useRef<HTMLDialogElement>(null),[format,setFormat]=useState<CatalogDownloadFormat>('pdf'),[busy,setBusy]=useState(false),[error,setError]=useState('');
 useEffect(()=>{const dialog=ref.current;if(dialog&&!dialog.open)dialog.showModal();return()=>{if(dialog?.open)dialog.close();};},[]);
 const close=()=>{ref.current?.close();onClose();};
 const submit=async()=>{
  if(busy||!products.length)return;
  if(format==='pdf'){close();window.setTimeout(()=>window.print(),0);return;}
  setBusy(true);setError('');
  try{await downloadCatalog(format,products,options,businessName);close();}
  catch{setError('No se pudo generar el archivo. Intenta nuevamente.');}
  finally{setBusy(false);}
 };
 return <dialog ref={ref} className="modal catalog-download-dialog no-print" aria-labelledby="catalog-download-title" onCancel={e=>{e.preventDefault();if(!busy)close();}}>
 <header className="catalog-config-header"><span className="catalog-config-mark"><Download size={22}/></span><div className="catalog-config-title"><h2 id="catalog-download-title">Descargar catálogo</h2><p>{products.length} productos · {options.sort==='laboratory'?'Por laboratorios':'Orden seleccionado'}</p></div><button type="button" className="icon-btn" aria-label="Cerrar" onClick={close} disabled={busy}><X size={18}/></button></header>
 <div className="catalog-download-options" role="radiogroup" aria-label="Formato de archivo">{formats.map(({value,label,extension,description,Icon})=><label key={value} className={'catalog-download-option'+(format===value?' selected':'')}><input name="catalog-file-format" type="radio" checked={format===value} onChange={()=>setFormat(value)} disabled={busy}/><span className="catalog-section-icon"><Icon size={18}/></span><span className="catalog-download-copy"><strong>{label} <small>{extension}</small></strong><span>{description}</span></span></label>)}</div>
 {error&&<p role="alert" className="form-error">{error}</p>}
 <footer className="catalog-config-footer"><button type="button" className="secondary" onClick={close} disabled={busy}>Cancelar</button><button type="button" className="primary" onClick={()=>void submit()} disabled={busy||!products.length}><Download size={16}/>{busy?'Generando…':format==='pdf'?'Guardar PDF':'Descargar archivo'}</button></footer>
 </dialog>;
}
