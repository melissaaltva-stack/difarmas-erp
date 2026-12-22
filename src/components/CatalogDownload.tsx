import {DownloadSplit} from './DownloadSplit';
import {FarmiInput} from './FarmiFields';
import {FarmiButton} from './FarmiButton';
import {isCatalogImageReference} from '../services/catalogImageReference';
import {resolveCatalogExportImages} from '../services/catalogImageRead';
import {buildCatalogHtml} from '../services/productCatalog';
import {printSheetHtml} from '../services/documentDesign';
import {useEffect,useRef,useState} from 'react';
import {Download,FileText,FileSpreadsheet,Globe,Printer,X,Settings2} from 'lucide-react';
import type {Product} from '../domain/types';
import type {CatalogOptions} from '../services/productCatalog';
import {downloadCatalog,type CatalogDownloadFormat} from '../services/catalogExport';
import {downloadReport,type ReportDownloadData} from '../services/reportDownload';
const formats=[{value:'pdf',label:'PDF',extension:'.pdf',description:'Catálogo visual con fotografías y páginas. Guardar desde el diálogo de impresión.',Icon:Printer},{value:'xlsx',label:'Excel',extension:'.xlsx',description:'Tabla editable, con una hoja por laboratorio cuando corresponda.',Icon:FileSpreadsheet},{value:'html',label:'Catálogo web',extension:'.html',description:'Documento visual con fotografías para abrir en el navegador.',Icon:Globe},{value:'csv',label:'CSV',extension:'.csv',description:'Datos en formato tabular, sin imágenes, para otros sistemas.',Icon:FileText}] as const;
type DownloadSource=({products:Product[];options:CatalogOptions;businessName:string;report?:never}|{report:ReportDownloadData;products?:never;options?:never;businessName?:never})&{onPrint?:()=>boolean};
type DownloadProps=DownloadSource&{onClose:()=>void};
async function runDownload(props:DownloadSource,format:CatalogDownloadFormat){
 if(format!=='pdf'){
  if(props.report)await downloadReport(format,props.report);
  else await downloadCatalog(format,props.products,props.options,props.businessName);
  return;
 }
 if(!props.report&&props.options.photos&&props.products.some(p=>isCatalogImageReference(p.imageUrl))){
  const products=await resolveCatalogExportImages(props.products);
  await printSheetHtml(buildCatalogHtml(products,props.options,props.businessName),'Catálogo de productos');
 }else if(props.onPrint){
  if(!props.onPrint())throw new Error('Permite las ventanas emergentes para generar el PDF.');
 }else window.setTimeout(()=>window.print(),0);
}

export function ReportSplit({source,disabled,options}:{
 source:DownloadSource|null;disabled?:boolean;options:()=>void
}){
 const [busy,setBusy]=useState(false),[error,setError]=useState('');
 const run=async(format:CatalogDownloadFormat)=>{
  if(!source||busy||disabled)return;
  setBusy(true);setError('');
  try{await runDownload(source,format);}
  catch(cause){setError(cause instanceof Error?cause.message:'No se pudo generar el archivo.');}
  finally{setBusy(false);}
 };
 return <>
  <DownloadSplit label="Descargar PDF" context={source?.report?.title??'catálogo'} primary={()=>run('pdf')}
   disabled={disabled||!source} busy={busy} choices={[
    ...formats.map(item=>({label:item.value==='html'?'HTML':item.label,icon:item.Icon,run:()=>run(item.value)})),
    {label:'Opciones de descarga',icon:Settings2,run:options}
   ]}/>
  {error&&<span role="alert" className="form-error">{error}</span>}
 </>;
}

export function CatalogDownload(props:DownloadProps){
 const {onClose}=props;
 const report=props.report;
 const count=report?report.tables[0]?.rows.length??0:props.products?.length??0;
 const allowDownload=Boolean(report)||count>0;
 const choices=report?formats.map(item=>({...item,label:item.value==='html'?'Documento web':item.label,description:item.value==='pdf'?'Reporte con su formato de impresión. Guardar desde el diálogo del navegador.':item.value==='xlsx'?'Libro de Excel editable, con los datos del reporte.':item.value==='html'?'Documento con encabezados y tablas para abrir en el navegador.':'Datos tabulares compatibles con otros sistemas.'})):formats;
 const ref=useRef<HTMLDialogElement>(null),[format,setFormat]=useState<CatalogDownloadFormat>('pdf'),[busy,setBusy]=useState(false),[error,setError]=useState('');
 useEffect(()=>{const dialog=ref.current;if(dialog&&!dialog.open)dialog.showModal();return()=>{if(dialog?.open)dialog.close();};},[]);
 const close=()=>{ref.current?.close();onClose();};
 const submit=async()=>{
  if(busy||!allowDownload)return;
  setBusy(true);setError('');
  try{await runDownload(props,format);close();}
  catch(cause){setError(cause instanceof Error?cause.message:'No se pudo generar el archivo. Intenta nuevamente.');}
  finally{setBusy(false);}
 };
 return <dialog ref={ref} className="modal catalog-download-dialog no-print" aria-labelledby="catalog-download-title" onCancel={e=>{e.preventDefault();if(!busy)close();}}>
 <header className="catalog-config-header"><span className="catalog-config-mark"><Download size={22}/></span><div className="catalog-config-title"><h2 id="catalog-download-title">{report?'Descargar reporte':'Descargar catálogo'}</h2><p>{report?report.title+' · '+count+' registros':count+' productos · '+(props.options?.sort==='laboratory'?'Por laboratorios':'Orden seleccionado')}</p></div><FarmiButton variant="secondary" size="icon" type="button" className="icon-btn" aria-label="Cerrar" onClick={close} disabled={busy}><X size={18}/></FarmiButton></header>
 <div className="catalog-download-options" role="radiogroup" aria-label="Formato de archivo">{choices.map(({value,label,extension,description,Icon})=><label key={value} className={'catalog-download-option'+(format===value?' selected':'')}><FarmiInput name="catalog-file-format" type="radio" checked={format===value} onChange={()=>setFormat(value)} disabled={busy}/><span className="catalog-section-icon"><Icon size={18}/></span><span className="catalog-download-copy"><strong>{label} <small>{extension}</small></strong><span>{description}</span></span></label>)}</div>
 {error&&<p role="alert" className="form-error">{error}</p>}
 <footer className="catalog-config-footer"><FarmiButton variant="secondary" type="button" className="secondary" onClick={close} disabled={busy}>Cancelar</FarmiButton><FarmiButton variant="primary" type="button" className="primary" onClick={()=>void submit()} disabled={busy||!allowDownload}><Download size={16}/>{busy?'Generando…':format==='pdf'?'Guardar PDF':'Descargar archivo'}</FarmiButton></footer>
 </dialog>;
}
