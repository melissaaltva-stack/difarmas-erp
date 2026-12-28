import {FarmiSelect,FarmiInput,FarmiTextarea} from './FarmiFields';
import {FarmiButton} from './FarmiButton';
import { logoFileAccept, readCompanyLogo } from '../services/companyLogo';
import type {DocumentLayout,LayoutField} from '../domain/types';
import {layoutFor,normalizeLayout,saveLayout,fieldLabels,columnLabels,exampleData,renderLayoutHtml,paperDimensions,editableTextBindings,isRequiredField,isRequiredColumn,savedOrderPrintData} from '../services/printLayout';
import {useEffect,useRef,useState} from 'react';
import {FileText,Eye,Save,RotateCcw,Settings2,Printer} from 'lucide-react';
import type {Customer,DocumentTemplate,ErpSettings,OrderRecord,PrintDesignKey,PrintDesignStyle,StandardPrintFormat,InvoicePrintFormatConfig,QuotePrintFormatConfig} from '../domain/types';
import {designStyle,designMargins,standardDefaults,invoiceDefaults,quoteDefaults} from '../services/documentDesign';
import './document-designer.css';

const choices:{key:PrintDesignKey;label:string}[]=[
 {key:'standard',label:'Factura estándar'},{key:'pos-ticket',label:'Ticket POS · 80 mm'},{key:'pos-letter',label:'Factura POS · carta'},
 {key:'quote',label:'Cotización'},{key:'order',label:'Pedido de venta · formato habitual'},{key:'order-ticket',label:'Pedido de venta · ticket 80 mm'},{key:'factura',label:'Plantilla base de factura'},
 {key:'orden_compra',label:'Orden de compra'},{key:'nota_debito',label:'Nota de débito'},
 {key:'nota_credito',label:'Nota de crédito'},{key:'orden_entrega',label:'Orden de entrega'},
];
type Draft={title:string;subtitle:string;footer:string;paperSize:'ticket'|'carta'|'A4'|'A5';marginsMm:number;showLogo:boolean;showSignatures:boolean;showCustomer:boolean;showPrices:boolean;showPaymentDetails:boolean;showFiscalData:boolean;showBusinessData:boolean;showProductCodes:boolean;showDiscount:boolean;showNotes:boolean;showTaxLines:boolean;customFields:string[];name:string;style:PrintDesignStyle};
export function readDocumentDesign(settings:ErpSettings,key:PrintDesignKey):Draft{
 const base:Draft={title:'',subtitle:'',footer:'',paperSize:'A4',marginsMm:10,showLogo:true,showSignatures:false,showCustomer:true,showPrices:true,showPaymentDetails:true,showFiscalData:true,showBusinessData:true,showProductCodes:true,showDiscount:true,showNotes:true,showTaxLines:true,customFields:[],name:'',style:designStyle(settings,key)};
 if(key==='standard'){const f={...standardDefaults,...settings.standardPrintFormat};return {...base,...f,style:designStyle(settings,key,f.paperSize==='ticket')};}
 if(key==='pos-ticket'||key==='pos-letter'){const format=key==='pos-ticket'?'ticket':'carta';return {...base,...invoiceDefaults[format],...settings.invoicePrintFormats?.[format],paperSize:format,style:designStyle(settings,key,format==='ticket')};}
 if(key==='quote'){const f={...quoteDefaults,...settings.quotePrintFormat};return {...base,...f,showCustomer:f.showClientData,style:designStyle(settings,key,f.paperSize==='ticket')};}
 const t=settings.templates.find(t=>t.id===key);return {...base,...t,style:designStyle(settings,key,t?.paperSize==='ticket')};
}
export function writeDocumentDesign(settings:ErpSettings,key:PrintDesignKey,d:Draft):ErpSettings{
 const common={title:d.title,subtitle:d.subtitle,footer:d.footer,showLogo:d.showLogo};
 const next={...settings,printDesignStyles:{...settings.printDesignStyles,[key]:d.style}};
 if(key==='standard'){const standardPrintFormat:StandardPrintFormat={...common,paperSize:d.paperSize==='carta'?'carta':'ticket',marginsMm:designMargins(d.marginsMm,d.paperSize==='ticket'?12:25),showSignatures:d.showSignatures};return {...next,standardPrintFormat};}
 if(key==='pos-ticket'||key==='pos-letter'){const format=key==='pos-ticket'?'ticket':'carta';const f:InvoicePrintFormatConfig={...common,marginsMm:designMargins(d.marginsMm,format==='ticket'?12:25),showSignatures:d.showSignatures,showFiscalData:d.showFiscalData,showCustomer:d.showCustomer,showPrices:d.showPrices,showPaymentDetails:d.showPaymentDetails};return {...next,invoicePrintFormats:{...invoiceDefaults,...settings.invoicePrintFormats,[format]:f}};}
 if(key==='quote'){const quotePrintFormat:QuotePrintFormatConfig={...common,paperSize:d.paperSize==='carta'?'A4':d.paperSize,marginsMm:designMargins(d.marginsMm,d.paperSize==='ticket'?12:25),showBusinessData:d.showBusinessData,showClientData:d.showCustomer,showProductCodes:d.showProductCodes,showDiscount:d.showDiscount,showNotes:d.showNotes};return {...next,quotePrintFormat};}
 return {...next,templates:settings.templates.map(t=>t.id===key?{...t,...common,name:d.name||t.name,paperSize:d.paperSize==='carta'?'A4':d.paperSize,showTaxLines:d.showTaxLines,showSignatures:d.showSignatures,customFields:d.customFields}:t)};
}
const allBindings=Object.keys(fieldLabels);
export function DocumentDesigner({settings,orders,customers,onSave,onDraftStateChange,initialKey='standard'}:{initialKey?:PrintDesignKey;onDraftStateChange?:(state:{dirty:boolean;busy:boolean})=>void;settings:ErpSettings;orders:readonly OrderRecord[];customers:readonly Customer[];onSave:(settings:ErpSettings)=>Promise<boolean>}){
 const [key,setKey]=useState<PrintDesignKey>(initialKey),[layout,setLayout]=useState(()=>layoutFor(settings,initialKey)),[dirty,setDirty]=useState(false),[selected,setSelected]=useState('title'),[preview,setPreview]=useState(false),[newBinding,setNewBinding]=useState('custom'),[drag,setDrag]=useState<string|null>(null),[zoom,setZoom]=useState(0);
 const [logoLoading,setLogoLoading]=useState(false);
 const [logoError,setLogoError]=useState('');
 const [saving,setSaving]=useState(false);
 useEffect(()=>{onDraftStateChange?.({dirty,busy:saving||logoLoading});},[dirty,saving,logoLoading,onDraftStateChange]);
 const [viewportWidth,setViewportWidth]=useState(0);
 const [renderedHeight,setRenderedHeight]=useState(0);
 const [previewOrderId,setPreviewOrderId]=useState('');
 const viewport=useRef<HTMLDivElement>(null);
 const printFrame=useRef<HTMLIFrameElement>(null);
 const lastSelectedField=useRef('');
 const revealSelectedField=()=>{
  const pane=viewport.current,frame=printFrame.current;
  if(!pane||!frame||preview)return;
  const field=Array.from(frame.contentDocument?.querySelectorAll<HTMLElement>('[data-layout-id]')??[]).find(element=>element.dataset.layoutId===selected);
  if(!field)return;
  const paneRect=pane.getBoundingClientRect(),frameRect=frame.getBoundingClientRect(),fieldRect=field.getBoundingClientRect();
  const ratio=frameRect.width/(frame.clientWidth||1);
  const top=frameRect.top+fieldRect.top*ratio-paneRect.top-pane.clientTop;
  const bottom=top+fieldRect.height*ratio;
  const available=pane.clientHeight;
  if(top<8||bottom>available-8){
   const target=fieldRect.height*ratio>available-16?top-8:top-(available-fieldRect.height*ratio)/2;
   pane.scrollTop=Math.max(0,pane.scrollTop+target);
  }
 };
 useEffect(()=>{
  const element=viewport.current;
  if(!element)return;
  const observer=new ResizeObserver(([entry])=>setViewportWidth(entry.contentRect.width));
  observer.observe(element);
  return ()=>observer.disconnect();
 },[]);
 useEffect(()=>{if(!dirty)setLayout(layoutFor(settings,key));},[settings,key,dirty]);
 const change=(p:Partial<DocumentLayout>)=>{setLayout(old=>({...old,...p}));setDirty(true)};
 const current=layout.fields.find(f=>f.id===selected),choice=choices.find(c=>c.key===key)!;
 const pendingOrders=(key==='order'||key==='order-ticket')&&preview?orders.filter(order=>order.status==='Pendiente'):[];
 const previewOrder=pendingOrders.find(order=>String(order.id)===previewOrderId);
 const data=previewOrder?savedOrderPrintData(previewOrder,settings,customers):exampleData(settings,key);
 const ticket=layout.paper==='ticket',locked=isRequiredField(current?.binding??'',key);
 const update=(p:Partial<LayoutField>)=>change({fields:layout.fields.map(f=>f.id===selected?{...f,...p}:f)});
 const uploadLogo=async(file?:File)=>{
  if(!file||logoLoading)return;
  setLogoLoading(true);
  setLogoError('');
  try{
   const logoDataUrl=await readCompanyLogo(file);
   change({logoDataUrl});
  }catch(error){
   setLogoError(error instanceof Error?error.message:'No se pudo cargar el logotipo.');
  }finally{
   setLogoLoading(false);
  }
 };
 const pick=(k:PrintDesignKey)=>{if(k===key||logoLoading||saving)return;if(dirty&&!window.confirm('¿Descartar cambios sin guardar?'))return;setLogoError('');lastSelectedField.current='';if(viewport.current)viewport.current.scrollTop=0;setKey(k);setLayout(layoutFor(settings,k));setSelected('title');setDirty(false);setPreview(false)};
 const reorder=(from:string,to:string)=>{const fields=[...layout.fields],a=fields.findIndex(f=>f.id===from),b=fields.findIndex(f=>f.id===to);if(a<0||b<0||a===b)return;const [f]=fields.splice(a,1);fields.splice(b,0,f);change({fields});setSelected(from)};
 const columnOrder=(layout.columnOrder??Object.keys(layout.columns)).filter(k=>k!=='lab');
 const moveColumn=(index:number,direction:number)=>{
  const next=[...columnOrder];
  const [column]=next.splice(index,1);
  next.splice(index+direction,0,column);
  change({columnOrder:next});
 };
 const move=(delta:number)=>{const i=layout.fields.findIndex(f=>f.id===selected);const to=layout.fields[i+delta];if(to)reorder(selected,to.id)};
 const insert=()=>{const id='field-'+Date.now()+'-'+Math.random().toString(36).slice(2,6);change({fields:[...layout.fields,{id,binding:newBinding,label:['custom','line','logo','items','title','subtitle','footer','signatures'].includes(newBinding)?'':fieldLabels[newBinding]+': ',text:newBinding==='custom'?'Texto nuevo':newBinding==='signatures'?'Firma autorizada':'',visible:true,width:100,size:9,align:'left',bold:false,space:1}]});setSelected(id);setPreview(false)};
 const reset=()=>{if(!window.confirm('¿Restablecer el diseño?'))return;setLogoError('');setLayout(layoutFor({...settings,documentLayouts:{...settings.documentLayouts,[key]:undefined}},key));setSelected('title');setDirty(true)};
 const selectField=(id:string)=>{setSelected(id);setPreview(false)};
 const saveFormat=async()=>{
  if(saving||logoLoading)return;
  setSaving(true);
  try{
   if(await onSave(saveLayout(settings,key,layout)))setDirty(false);
  }finally{
   setSaving(false);
  }
 };
 const documentLayout=normalizeLayout(layout,layoutFor(settings,key),key);
 const paper=paperDimensions(documentLayout);
 const fit=Math.min(1,viewportWidth/(paper.width*96/25.4));
 const scale=zoom?zoom/100:fit||1;
 const paperStyle={width:paper.width+'mm',height:documentLayout.paper==='ticket'?Math.max(1,renderedHeight||Math.ceil(paper.height*96/25.4)):Math.max(Math.ceil(paper.height*96/25.4),renderedHeight),zoom:scale};
 return <section className="card document-designer full-designer">
 <div className="designer-toolbar"><div><h3>Diseñador de documentos</h3><small role="status" className="farmi-draft-state" data-state={saving||logoLoading?'busy':dirty?'dirty':'clean'}>{saving?'Guardando formato…':logoLoading?'Cargando imagen…':dirty?'Cambios sin guardar':'Configuración del formato'}</small></div><div className="designer-tools"><FarmiButton variant="secondary" type="button" className="secondary" aria-pressed={preview} disabled={logoLoading} onClick={()=>setPreview(v=>!v)}><Eye size={16}/>{preview?'Volver al diseño':'Vista previa'}</FarmiButton><FarmiButton variant="secondary" type="button" className="secondary" disabled={logoLoading||saving} onClick={reset}><RotateCcw size={16}/>Restablecer</FarmiButton><FarmiButton variant="primary" type="button" className="primary" disabled={logoLoading||saving} onClick={()=>void saveFormat()}><Save size={16}/>{saving?'Guardando formato…':'Guardar formato'}</FarmiButton></div></div>
 <div className={'designer-layout '+(preview?'designer-preview-mode':'')} inert={saving}>
 <aside className="designer-sidebar"><h4>Documentos</h4>{choices.map(c=><button type="button" key={c.key} className={key===c.key?'selected':''} aria-pressed={key===c.key} disabled={logoLoading||saving} onClick={()=>pick(c.key)}><FileText size={15}/><span>{c.label}</span></button>)}{!preview&&<><h4>Elementos de la hoja</h4><div className="designer-fields">{layout.fields.map(f=><button type="button" draggable key={f.id} className={selected===f.id?'selected':''} onDragStart={e=>{setDrag(f.id);e.dataTransfer.setData('text/plain',f.id)}} onDragOver={e=>e.preventDefault()} onDrop={e=>{e.preventDefault();reorder(drag||e.dataTransfer.getData('text/plain'),f.id);setDrag(null)}} onClick={()=>selectField(f.id)}><span>☷ {fieldLabels[f.binding]||f.binding}{!f.visible?' (oculto)':''}</span></button>)}</div><label>Agregar elemento<FarmiSelect value={newBinding} onChange={e=>setNewBinding(e.target.value)}>{allBindings.map(k=><option value={k} key={k}>{fieldLabels[k]}</option>)}</FarmiSelect></label><FarmiButton variant="secondary" type="button" className="secondary" onClick={insert}>+ Agregar a la hoja</FarmiButton></>}</aside>
 <div className="designer-workspace"><div className="designer-canvas-title"><strong>{choice.label}</strong><label>Zoom <FarmiSelect value={zoom} onChange={e=>setZoom(Number(e.target.value))}><option value={0}>Ajustar al ancho</option><option value={75}>75%</option><option value={100}>100%</option><option value={125}>125%</option></FarmiSelect></label>
 {pendingOrders.length>0?<label>Pedido para vista previa <FarmiSelect value={previewOrder?previewOrderId:''} onChange={e=>setPreviewOrderId(e.target.value)}>
  <option value="">Datos de ejemplo</option>
  {pendingOrders.map(order=><option key={order.id} value={order.id}>{order.number}</option>)}
 </FarmiSelect></label>:<small>Datos de ejemplo</small>}</div>
 <div className="designer-paper-scroll" ref={viewport} tabIndex={0} role="region" aria-label="Documento editable y vista previa">
 <iframe
  title={preview?'Vista previa de impresión':'Diseño de impresión'}
  className="designer-print-frame"
  ref={printFrame}
  style={paperStyle}
  sandbox="allow-same-origin"
  srcDoc={renderLayoutHtml(documentLayout,data,preview?undefined:selected)}
  onLoad={event=>{
   const doc=event.currentTarget.contentDocument;
   if(!doc?.body)return;
   setRenderedHeight(Math.ceil(doc.querySelector<HTMLElement>('.receipt')?.getBoundingClientRect().height??doc.body.offsetHeight));
   if(!preview){
    const selectionKey=key+':'+selected;
    if(lastSelectedField.current!==selectionKey){lastSelectedField.current=selectionKey;requestAnimationFrame(revealSelectedField);}
   }else lastSelectedField.current='';
   // Wheel events inside an iframe do not reliably reach the outer paper pane.
   doc.addEventListener('wheel',event=>{
    const pane=viewport.current;
    if(!pane||event.ctrlKey||event.metaKey)return;
    const factor=event.deltaMode===1?16:event.deltaMode===2?pane.clientHeight:1;
    const dy=event.deltaY*factor,dx=event.deltaX*factor;
    const canY=(dy<0&&pane.scrollTop>0)||(dy>0&&pane.scrollTop+pane.clientHeight<pane.scrollHeight-1);
    const canX=(dx<0&&pane.scrollLeft>0)||(dx>0&&pane.scrollLeft+pane.clientWidth<pane.scrollWidth-1);
    if(canY||canX){event.preventDefault();pane.scrollBy({top:dy,left:dx,behavior:'instant'});}
   },{passive:false});
   if(!preview)doc.addEventListener('click',event=>{
    const field=(event.target as Element|null)?.closest?.<HTMLElement>('[data-layout-id]');
    if(field?.dataset.layoutId)selectField(field.dataset.layoutId);
   });
  }}
 />
 </div>
 </div>
 {!preview&&<aside className="designer-properties" tabIndex={0} aria-label="Opciones de edición de formato"><h4><Settings2 size={15}/> Propiedades de página</h4><label>Papel<FarmiSelect value={layout.paper} disabled={key==='pos-ticket'||key==='pos-letter'||key==='order-ticket'} onChange={e=>change({paper:e.target.value as DocumentLayout['paper'],margin:e.target.value==='ticket'?4:10,orientation:'portrait'})}>{(key==='standard'?['ticket','carta']:key==='pos-ticket'||key==='pos-letter'||key==='order-ticket'?[layout.paper]:['A4','A5','carta','ticket']).map(p=><option value={p} key={p}>{p==='ticket'?'Térmico 80 mm':p==='carta'?'Carta':p}</option>)}</FarmiSelect></label><label>{ticket?'Márgenes laterales (mm)':'Márgenes (mm)'}<FarmiInput type="number" min={0} max={ticket?12:25} value={layout.margin} onChange={e=>change({margin:designMargins(Number(e.target.value),ticket?12:25)})}/></label>{ticket&&<><label>Distribución del ticket<FarmiSelect value={layout.ticketStyle??'receipt'} onChange={e=>change({ticketStyle:e.target.value==='table'?'table':'receipt'})}><option value="receipt">Tipo recibo (como vista previa)</option><option value="table">Tabla clásica</option></FarmiSelect></label><small>En tipo recibo, los productos se presentan por bloques y los importes originales se conservan. Los anchos de columnas se aplican a la tabla clásica.</small></>}<label>Fuente<FarmiSelect value={layout.font} onChange={e=>change({font:e.target.value as DocumentLayout['font']})}>{['Arial','Verdana','Georgia'].map(f=><option key={f}>{f}</option>)}</FarmiSelect></label>{!ticket&&<label>Orientación<FarmiSelect value={layout.orientation} onChange={e=>change({orientation:e.target.value as DocumentLayout['orientation']})}><option value="portrait">Vertical</option><option value="landscape">Horizontal</option></FarmiSelect></label>}
 {current&&<><hr/><h4>{fieldLabels[current.binding]}</h4><div className="designer-tools"><FarmiButton variant="secondary" type="button" className="secondary" onClick={()=>move(-1)}>↑ Subir</FarmiButton><FarmiButton variant="secondary" type="button" className="secondary" onClick={()=>move(1)}>↓ Bajar</FarmiButton></div><label className="designer-check"><FarmiInput type="checkbox" disabled={locked} checked={current.visible} onChange={e=>update({visible:e.target.checked})}/> Visible</label>{editableTextBindings.has(current.binding)?<label>Texto<FarmiTextarea rows={3} value={current.text} maxLength={500} onChange={e=>update({text:e.target.value})}/></label>:!['items','logo','line','signatures'].includes(current.binding)&&<label>Etiqueta<FarmiInput value={current.label} maxLength={120} onChange={e=>update({label:e.target.value})}/></label>}
 <label>Ancho (%)<FarmiInput type="number" min={10} max={100} value={current.width} onChange={e=>update({width:Math.max(10,Math.min(100,Number(e.target.value)||10))})}/></label><label>Tamaño de letra (pt)<FarmiInput type="number" min={6} max={24} step={.5} value={current.size} onChange={e=>update({size:Math.max(6,Math.min(24,Number(e.target.value)||6))})}/></label><label>Alineación<FarmiSelect value={current.align} onChange={e=>update({align:e.target.value as LayoutField['align']})}><option value="left">Izquierda</option><option value="center">Centro</option><option value="right">Derecha</option></FarmiSelect></label><label>Espacio inferior (mm)<FarmiInput type="number" min={0} max={15} value={current.space} onChange={e=>update({space:Math.max(0,Math.min(15,Number(e.target.value)||0))})}/></label><label className="designer-check"><FarmiInput type="checkbox" checked={current.bold} onChange={e=>update({bold:e.target.checked})}/> Negrita</label>{current.binding==='logo'&&<>
  <p className="designer-logo-source">{layout.logoDataUrl?'Logotipo de este formato':'Logotipo de la empresa'}</p>
  <label className="secondary business-logo-upload">
   {logoLoading?'Cargando imagen…':'Cambiar imagen en este formato'}
   <FarmiInput type="file" aria-label="Cambiar imagen en este formato" accept={logoFileAccept} disabled={logoLoading} onChange={event=>{
    const file=event.currentTarget.files?.[0];
    event.currentTarget.value='';
    void uploadLogo(file);
   }}/>
  </label>
  {layout.logoDataUrl&&<FarmiButton variant="secondary" type="button" className="secondary" disabled={logoLoading} onClick={()=>{
   setLogoError('');
   change({logoDataUrl:undefined});
  }}>Usar logotipo de la empresa</FarmiButton>}
  {logoError&&<p className="error-text" role="alert">{logoError}</p>}
  <label>Ancho del logotipo (mm)<FarmiInput type="number" min={8} max={65} value={layout.logoWidth} onChange={e=>change({logoWidth:Math.max(8,Math.min(65,Number(e.target.value)||8))})}/></label>
  <label>Altura máxima del logotipo (mm)<FarmiInput type="number" min={8} max={60} value={layout.logoHeight??25} onChange={e=>change({logoHeight:Math.max(8,Math.min(60,Number(e.target.value)||8))})}/></label>
 </>}
 {current.binding==='items'&&<><h4>Columnas de productos</h4><p className="helper">El laboratorio registrado se incluye en la descripción del producto.</p>{columnOrder.map((k,index)=>{const c=layout.columns[k];return <div className="designer-column" key={k}><label className="designer-check"><FarmiInput type="checkbox" disabled={isRequiredColumn(k,key)} checked={c.visible} onChange={e=>change({columns:{...layout.columns,[k]:{...c,visible:e.target.checked}}})}/>{columnLabels[k]}</label><label>Encabezado<FarmiInput value={c.label} maxLength={50} onChange={e=>change({columns:{...layout.columns,[k]:{...c,label:e.target.value}}})}/></label><label>Ancho relativo<FarmiInput type="number" min={5} max={100} value={c.width} onChange={e=>change({columns:{...layout.columns,[k]:{...c,width:Math.max(5,Math.min(100,Number(e.target.value)||5))}}})}/></label><label>Alineación<FarmiSelect value={c.align} onChange={e=>change({columns:{...layout.columns,[k]:{...c,align:e.target.value as LayoutField['align']}}})}><option value="left">Izq.</option><option value="center">Centro</option><option value="right">Der.</option></FarmiSelect></label><div className="designer-tools">
  <FarmiButton variant="secondary" type="button" className="secondary" aria-label={'Mover '+columnLabels[k]+' a la izquierda'} disabled={index===0} onClick={()=>moveColumn(index,-1)}>←</FarmiButton>
  <FarmiButton variant="secondary" type="button" className="secondary" aria-label={'Mover '+columnLabels[k]+' a la derecha'} disabled={index===columnOrder.length-1} onClick={()=>moveColumn(index,1)}>→</FarmiButton>
 </div></div>})}</>}
 <FarmiButton variant="secondary" type="button" className="secondary" disabled={locked} onClick={()=>{change({fields:layout.fields.filter(f=>f.id!==selected)});setSelected('title')}}>Eliminar elemento</FarmiButton></>}
 </aside>}
 </div><p className="designer-status"><Printer size={15}/>El formato guardado se aplica al imprimir.</p></section>
}
