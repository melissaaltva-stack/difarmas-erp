import {FarmiSelect,FarmiInput,FarmiTextarea} from './FarmiFields';
import {OperationalSearch} from './OperationalSearch';
import {FarmiButton} from './FarmiButton';
import {FarmiFilterBar,FarmiFilterField} from './FarmiFilters';
import {FarmiTable} from './FarmiTable';
import {useEffect,useMemo,useRef,useState} from 'react';
import {ArrowLeft,Check,CheckCircle2,ClipboardList,Clock3,Eye,History,Link2,PackageCheck,Plus,Printer,Send,ShoppingCart,Truck,Trash2,X} from 'lucide-react';
import type {ErpSettings,Product,ProcurementLine,ProcurementOffer,PurchaseItem,PurchaseLogisticsRecord,Supplier} from '../domain/types';
import {buildCatalogSearchIndex,searchCatalog} from '../services/catalogSearch';
import {canReceiveProcurement,convertProcurement,lineDescription,newProcurement,offerComplete,offerTotal,procurementItems,procurementLine,remainingProcurementItems,validateProcurementDetails,comparisonForProcurement,type ProcurementSelection} from '../services/procurement';
import {businessValues,printDocument,printDate} from '../services/printLayout';
import {localDateKey} from '../utils/dates';
import {ListPagination,useListPagination} from './ListPagination';
import './purchase-orders.css';

const money=(n:number)=>new Intl.NumberFormat('es-HN',{style:'currency',currency:'HNL'}).format(n);
const normalized=(value:unknown)=>String(value??'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().trim();
const number=(row:PurchaseLogisticsRecord)=>row.procurement?.orderNumber??row.procurement?.requestNumber??row.id;
const stateLabel=(row:PurchaseLogisticsRecord)=>row.status==='Cancelada'?'Cancelada':row.procurement?.generatedOrderIds?.length?'Cotización convertida':row.procurement?.kind==='solicitud'?'Por cotizar':row.status;
const stateClass=(row:PurchaseLogisticsRecord)=>'procurement-state'+(row.status==='Cancelada'?' is-canceled':row.status==='Recibida'||row.status==='Confirmada'||row.procurement?.generatedOrderIds?.length?' is-confirmed':row.status==='Incidencia'?' is-incident':' is-pending');
const stateShortcuts=[{label:'Por cotizar',icon:ClipboardList},{label:'Confirmada',icon:CheckCircle2},{label:'Recepción parcial',icon:Truck},{label:'Recibida',icon:PackageCheck}] as const;
type ReceiptRow=PurchaseItem&{receiptRowId:string};
const receiptKey=(item:PurchaseItem)=>item.purchaseLineId??String(item.id);
type Props={historyOnly?:boolean;onEditorStateChange?:(dirty:boolean,busy:boolean)=>void;initialRecordId?:string;settings:ErpSettings;products:Product[];suppliers:Supplier[];records:PurchaseLogisticsRecord[];fefoIds:number[];ready:boolean;onSave:(record:PurchaseLogisticsRecord)=>Promise<boolean>;onAllocate?:(requestId:string,selections:readonly ProcurementSelection[])=>Promise<boolean>;onReceive:(id:string,items:PurchaseItem[])=>Promise<boolean>;onOpenNewProduct?:(seed:Partial<Product>)=>void};
export function PurchaseOrders({historyOnly=false,onEditorStateChange,initialRecordId,settings,products,suppliers,records,fefoIds,ready,onSave,onAllocate,onReceive,onOpenNewProduct}:Props){
 const [draft,setDraft]=useState<PurchaseLogisticsRecord|null>(()=>{const record=records.find(r=>r.id===initialRecordId);return record?structuredClone(record):historyOnly?null:newProcurement();}),[filter,setFilter]=useState(''),[status,setStatus]=useState(''),[query,setQuery]=useState(''),[manual,setManual]=useState<ProcurementLine|null>(null),[linkTarget,setLinkTarget]=useState<string|null>(null),[vendor,setVendor]=useState(''),[error,setError]=useState(''),[notice,setNotice]=useState(''),[busy,setBusy]=useState(false),[batch,setBatch]=useState<ReceiptRow[]|null>(null);
 const [panel,setPanel]=useState<'history'|'offers'|null>(null);
 const [selection,setSelection]=useState<Record<string,string>>({});
 const lock=useRef(false),manualDialog=useRef<HTMLDialogElement>(null),panelDialog=useRef<HTMLDialogElement>(null);
 useEffect(()=>{const dialog=panelDialog.current;if(panel&&dialog&&!dialog.open)dialog.showModal();return()=>{if(dialog?.open)dialog.close();};},[panel]);
 const index=useMemo(()=>buildCatalogSearchIndex(products.filter(p=>p.itemType!=='Servicio'),p=>[p.code,p.name,p.laboratory,p.presentation,...(p.activeIngredients??[]),...(p.activeIngredientDetails??[]).map(x=>x.name+' '+x.strength+' '+x.unit)].map(normalized)),[products]);
 const results=useMemo(()=>query.trim()?searchCatalog(index,normalized(query),8):[],[index,query]);
 const rows=useMemo(()=>records.filter(r=>(!status||stateLabel(r)===status)&&normalized([number(r),r.procurement?.requestNumber,r.supplier,r.status,...(r.procurement?.lines.map(l=>l.name)??r.items.map(i=>i.name))].join(' ')).includes(normalized(filter))).sort((a,b)=>b.createdAt.localeCompare(a.createdAt)),[records,status,filter]);
 const pagination=useListPagination(rows,filter+'|'+status);
 const saved=draft?records.find(r=>r.id===draft.id):undefined;
 const details=draft?.procurement;
 const comparison=useMemo(()=>details?comparisonForProcurement(details,suppliers):[],[details,suppliers]);
 const selections:ProcurementSelection[]=comparison.flatMap(row=>row.options.some(o=>o.eligible&&o.offer.id===selection[row.line.id])?[{lineId:row.line.id,offerId:selection[row.line.id]}]:[]);
 const selectedSubtotal=comparison.reduce((sum,row)=>sum+(row.options.find(o=>o.eligible&&o.offer.id===selection[row.line.id])?.quote?.unitCost??0)*row.line.quantity,0);
 const selectedSupplierCount=new Set(selections.map(s=>s.offerId)).size;
 const editable=Boolean(draft&&details&&ready&&!busy&&!batch&&!details.generatedOrderIds?.length&&draft.status!=='Cancelada'&&draft.status!=='Recibida'&&!draft.receivedItems?.length&&!draft.purchaseRegistered);
 const requestEditable=editable&&details?.kind==='solicitud';
 const linesEditable=requestEditable&&!details?.offers.length;
 const pristine=Boolean(draft&&!saved&&details?.kind==='solicitud'&&!details.lines.length&&!details.offers.length&&!draft.notes.trim()&&!draft.expectedDate);
 const dirty=Boolean(draft&&!pristine&&(!saved||JSON.stringify(saved)!==JSON.stringify(draft)));
 useEffect(()=>{onEditorStateChange?.(dirty||Boolean(batch),busy);},[dirty,batch,busy,onEditorStateChange]);
 useEffect(()=>{const dialog=manualDialog.current;if(manual&&dialog&&!dialog.open)dialog.showModal();return()=>{if(dialog?.open)dialog.close();};},[Boolean(manual)]);
 const close=()=>{if(busy)return;if((dirty||batch)&&!window.confirm('¿Descartar cambios sin guardar?'))return;setDraft(null);setPanel(null);setBatch(null);setManual(null);setError('');setNotice('');};
 const open=(record:PurchaseLogisticsRecord)=>{setSelection({});setPanel(null);setDraft(structuredClone(record));setQuery('');setLinkTarget(null);setVendor('');setError('');setNotice('');setBatch(null);};
 const startNew=()=>{if(!ready||busy)return;if((dirty||batch)&&!window.confirm('¿Descartar cambios sin guardar?'))return;open(newProcurement());};
 const change=(patch:Partial<PurchaseLogisticsRecord>)=>setDraft(d=>d?{...d,...patch}:d);
 const updateDetails=(next:typeof details)=>{if(!draft||!next)return;try{change({procurement:next,items:procurementItems(next,products)});setError('');}catch(e){setError(e instanceof Error?e.message:'No se pudo actualizar la orden.');}};
 const editLine=(id:string,patch:Partial<ProcurementLine>)=>{if(details&&linesEditable)updateDetails({...details,lines:details.lines.map(l=>l.id===id?{...l,...patch}:l)});};
 const addProduct=(p:Product)=>{
  if(!details||!editable)return;
  if(details.lines.some(l=>l.productId===p.id&&l.id!==linkTarget)){setError('Este producto ya está incluido.');return;}
  if(linkTarget){
   const line=details.lines.find(l=>l.id===linkTarget);
   if(!line)return;
   if(line.unit!==(p.baseUnitName||'Unidad')){setError('La unidad de compra no coincide. Vincula un producto con la misma unidad.');return;}
   updateDetails({...details,lines:details.lines.map(l=>l.id===linkTarget?{...l,productId:p.id}:l)});
   setLinkTarget(null);
  }else if(linesEditable)updateDetails({...details,lines:[...details.lines,procurementLine(p)]});
  setQuery('');
 };
 const addManual=()=>{
  if(!details||!linesEditable||!manual?.name.trim())return;
  if(!Number.isSafeInteger(manual.quantity)||manual.quantity<=0||!manual.unit.trim()||(manual.estimatedCost!==null&&(!Number.isFinite(manual.estimatedCost)||manual.estimatedCost<0))){setError('Revisa la cantidad, unidad y costo.');return;}
  updateDetails({...details,lines:[...details.lines,{...manual,name:manual.name.trim()}]});setManual(null);setQuery('');
 };
 const save=async(record:PurchaseLogisticsRecord,success='Registro guardado.'):Promise<boolean>=>{
  if(!ready||lock.current)return false;
  const issue=record.procurement?validateProcurementDetails(record.procurement):'Registro inválido.';
  if(issue){setError(issue);return false;}
  lock.current=true;setBusy(true);setError('');setNotice('');
  try{const ok=await onSave(record);if(!ok){setError('No se confirmó el guardado. Revisa la sincronización antes de repetir.');return false;}setDraft(structuredClone(record));setNotice('');return true;}
  catch(e){setError(e instanceof Error?e.message:'No se pudo guardar.');return false;}
  finally{lock.current=false;setBusy(false);}
 };
 const addOffer=()=>{
  if(!details||!requestEditable||!details.lines.length)return;
  const supplier=suppliers.find(s=>s.active&&String(s.id)===vendor);
  if(!supplier||details.offers.some(o=>o.supplierId===supplier.id))return;
  const offer:ProcurementOffer={id:crypto.randomUUID(),supplierId:supplier.id,supplier:supplier.name,date:localDateKey(),notes:'',lines:details.lines.map(l=>({lineId:l.id,quoted:false,unitCost:null,availableQty:0}))};
  updateDetails({...details,offers:[...details.offers,offer]});setVendor('');
 };
 const editOffer=(id:string,patch:Partial<ProcurementOffer>)=>{if(details&&requestEditable)updateDetails({...details,offers:details.offers.map(o=>o.id===id?{...o,...patch}:o)});};
 const convert=(offerId:string)=>{if(!draft||!requestEditable)return;try{const next=convertProcurement(draft,offerId,products);void save(next,'Orden de compra creada. El inventario no ha cambiado.').then(ok=>{if(ok)setPanel(null);});}catch(e){setError(e instanceof Error?e.message:'No se pudo convertir.');}};
 const chooseBest=()=>setSelection(Object.fromEntries(comparison.flatMap(row=>row.bestOfferId?[[row.line.id,row.bestOfferId]]:[])));
 const generateOrders=async()=>{
  if(!draft||!saved||dirty||!requestEditable||!onAllocate||lock.current||!selections.length||selections.length!==details?.lines.length)return;
  if(!window.confirm('¿Generar '+selectedSupplierCount+' órdenes de compra? La solicitud quedará cerrada para nuevas conversiones.'))return;
  lock.current=true;setBusy(true);setError('');
  try{
   if(!await onAllocate(draft.id,selections)){setError('No se confirmaron las órdenes. Verifica el historial antes de repetir.');return;}
   setPanel(null);setDraft(null);setSelection({});setStatus('');setNotice('Órdenes de compra generadas.');
  }catch(e){setError(e instanceof Error?e.message:'No se pudieron generar las órdenes.');}
  finally{lock.current=false;setBusy(false);}
 };
 const print=async()=>{
  if(!saved||dirty||!saved.procurement)return;
  const d=saved.procurement,selected=d.offers.find(o=>o.id===d.selectedOfferId);
  const title=d.kind==='orden'?'Orden de compra':'Solicitud de cotización';
  const lines=d.lines.map(l=>{const price=selected?.lines.find(x=>x.lineId===l.id)?.unitCost??null;return {code:products.find(p=>p.id===l.productId)?.code??'',name:lineDescription({...l,laboratory:''}),qty:String(l.quantity),unit:l.unit,price:price===null?'':money(price),tax:l.purchaseTaxRate===undefined?'':l.purchaseTaxRate+'%',total:price===null?'':money(price*l.quantity),lab:l.laboratory};});
  const provider=suppliers.find(s=>s.id===selected?.supplierId);
  const hasTax=d.lines.some(l=>l.purchaseTaxRate!==undefined);
  const subtotal=selected?offerTotal(d,selected)??0:0;
  const tax=selected?d.lines.reduce((sum,l)=>sum+l.quantity*(selected.lines.find(q=>q.lineId===l.id)?.unitCost??0)*(l.purchaseTaxRate??0)/100,0):0;
  try{await printDocument(settings,'orden_compra',{title,logo:settings.logoDataUrl,fiscal:false,rows:lines,values:{...businessValues(settings),title,legend:d.kind==='solicitud'?'SOLICITUD DE COTIZACIÓN — no es una orden confirmada':'ORDEN DE COMPRA',number:number(saved),date:printDate(saved.createdAt),reference:d.requestNumber,customer:saved.supplier||'Proveedor por cotizar',customerRtn:provider?.rtn??'',customerPhone:provider?.phone??'',customerAddress:provider?.address??'',due:printDate(saved.expectedDate),payment:saved.paymentMethod,terms:saved.paymentTerms,notes:saved.notes,subtotal:selected?money(subtotal):'',tax:hasTax?money(tax):'',total:selected?money(subtotal+tax):''}});}catch{setError('No se pudo abrir la impresión.');}
 };
 const share=(supplierId:number)=>{
  if(!saved||dirty||!saved.procurement)return;
  const supplier=suppliers.find(s=>s.id===supplierId);
  if(!supplier)return;
  const d=saved.procurement,selected=d.offers.find(o=>o.id===d.selectedOfferId);
  const message=[d.kind==='solicitud'?'Solicitud de cotización '+d.requestNumber:'Orden de compra '+number(saved),settings.businessName,'Proveedor: '+supplier.name,'',...d.lines.map(l=>{const cost=selected?.lines.find(q=>q.lineId===l.id)?.unitCost;return l.quantity+' '+l.unit+' — '+lineDescription(l)+(cost!==undefined&&cost!==null?' — '+money(cost):'')+(l.notes?' ('+l.notes+')':'');}),saved.notes,'Favor confirmar disponibilidad, precio y fecha de entrega.'].filter(Boolean).join('\n');
  const raw=supplier.phone.replace(/\D/g,'');const phone=raw.length===8?'504'+raw:raw;
  if(phone.length<8){setError('El proveedor no tiene un teléfono válido.');return;}
  window.open('https://wa.me/'+phone+'?text='+encodeURIComponent(message),'_blank','noopener,noreferrer');
 };
 const receive=async()=>{
  if(!draft||!saved||dirty||!batch||!ready||lock.current)return;
  const items=batch.filter(i=>i.qty>0).map(({receiptRowId,...item})=>item);
  if(!items.length){setError('Indica la cantidad recibida.');return;}
  if(batch.some(i=>!Number.isSafeInteger(i.qty)||i.qty<0)||remainingProcurementItems(draft).some(ordered=>items.filter(i=>receiptKey(i)===receiptKey(ordered)).reduce((sum,i)=>sum+i.qty,0)>ordered.qty)){setError('La cantidad por lotes supera la cantidad pendiente.');return;}
  if(items.some(i=>!Number.isSafeInteger(i.qty)||i.qty<=0||!Number.isFinite(i.unitCost)||i.unitCost<0||fefoIds.includes(i.id)&&(!i.expiry||!i.lot.trim()))){setError('Revisa las cantidades, costos, lotes y vencimientos FEFO.');return;}
  lock.current=true;setBusy(true);setError('');
  try{if(!await onReceive(draft.id,items)){setError('No se confirmó la recepción. Conserva los datos y verifica la sincronización.');return;}setBatch(null);setDraft(null);setNotice('');}
  catch(e){setError(e instanceof Error?e.message:'No se confirmó la recepción.');}
  finally{lock.current=false;setBusy(false);}
 };
 const openFromHistory=(record:PurchaseLogisticsRecord)=>{if(busy)return;if((dirty||batch)&&!window.confirm('¿Descartar cambios sin guardar?'))return;open(record);};
 const historyContent=()=> <>
  <div className="grid metrics farmi-shared-metrics procurement-shortcuts" role="group" aria-label="Estados de órdenes de compra">
   {stateShortcuts.map(({label,icon:Icon})=><button type="button" className="card metric procurement-status-filter" key={label} onClick={()=>{setStatus(status===label?'':label);pagination.setPage(1);}} aria-pressed={status===label}><span className="farmi-metric-label"><Icon size={18} aria-hidden="true"/>{label}</span><strong>{records.filter(r=>stateLabel(r)===label).length}</strong></button>)}
  </div>
    <div className="card farmi-filter-search-row"><OperationalSearch className="search" label="Buscar órdenes de compra" clearLabel="Limpiar buscar órdenes de compra" placeholder="Buscar orden, producto o proveedor..." value={filter} onChange={value=>{setFilter(value);pagination.setPage(1);}}/></div>
    <FarmiFilterBar label="Filtros de órdenes de compra" className="procurement-toolbar">

   <FarmiFilterField label="Estado" icon="status"><FarmiSelect aria-label="Filtrar órdenes por estado" value={status} onChange={e=>{setStatus(e.target.value);pagination.setPage(1);}}><option value="">Todos los estados</option>{['Por cotizar','Cotización convertida','Solicitada','Confirmada','En tránsito','Incidencia','Recepción parcial','Recibida','Cancelada'].map(s=><option key={s}>{s}</option>)}</FarmiSelect></FarmiFilterField>
   <FarmiButton variant="secondary" type="button" className="secondary procurement-clear" disabled={!filter&&!status} onClick={()=>{setFilter('');setStatus('');pagination.setPage(1);}}>Limpiar filtros</FarmiButton>
   <span className="count">{pagination.total} {pagination.total===1?'registro':'registros'}</span>
   {!historyOnly&&<FarmiButton variant="primary" className="primary" type="button" disabled={!ready} onClick={startNew}><Plus size={17}/> Nueva solicitud</FarmiButton>}
  </FarmiFilterBar>
  {notice&&<p className="helper procurement-message" role="status">{notice}</p>}
  <ListPagination {...pagination} position="top"/><section className="card table-wrap procurement-list-table" aria-label="Registros de órdenes de compra">
   <FarmiTable><colgroup><col className="procurement-col-reference"/><col/><col className="procurement-col-date"/><col className="procurement-col-state"/><col className="procurement-col-quantity"/><col className="procurement-col-total"/><col className="procurement-col-actions"/></colgroup><thead><tr><th>Referencia</th><th>Proveedor</th><th>Fecha</th><th>Estado</th><th className="procurement-numeric">Productos</th><th className="procurement-numeric">Total</th><th className="procurement-action-cell">Acciones</th></tr></thead><tbody>
   {pagination.rows.map(r=><tr key={r.id}><td><button className="procurement-reference" type="button" onClick={()=>openFromHistory(r)} title={number(r)}>{number(r)}</button><small>{r.procurement?.kind==='solicitud'?'Solicitud de cotización':'Orden de compra'}</small></td><td>{r.supplier||'Por seleccionar'}</td><td className="procurement-date">{printDate(r.createdAt)}</td><td><span className={stateClass(r)}>{stateLabel(r)}</span></td><td className="procurement-numeric">{r.procurement?.lines.length??r.items.length}</td><td className="procurement-numeric"><strong>{r.procurement?.kind==='solicitud'?'—':money(r.total)}</strong></td><td className="procurement-action-cell"><FarmiButton variant="secondary" size="icon" className="icon-btn" type="button" title="Ver detalle" aria-label={'Ver '+number(r)} onClick={()=>openFromHistory(r)}><Eye size={16}/></FarmiButton></td></tr>)}
   {!rows.length&&<tr><td colSpan={7}><div className="empty procurement-empty"><ClipboardList size={28}/><strong>{records.length?'No se encontraron órdenes':'No hay órdenes o solicitudes registradas'}</strong></div></td></tr>}
   </tbody></FarmiTable>
  </section>
  <ListPagination {...pagination} position="bottom"/>
 </>;
 if(!draft)return <div className="content procurement-content"><section id="procurement-panel" className="procurement-page">{historyContent()}</section></div>;
 if(!details)return <div className="content procurement-content"><section className="card"><div className="card-title"><h2>{number(draft)}</h2><FarmiButton variant="secondary" className="secondary" type="button" onClick={close}><ArrowLeft size={16}/> Volver</FarmiButton></div><p>Registro anterior de mercancía solicitada. Se conserva sin modificar.</p><p>{draft.supplier} · {draft.status}</p><ul>{draft.items.map((i,n)=><li key={n}>{i.name} — {i.qty}</li>)}</ul></section></div>;
 const canLink=editable&&details.kind==='orden';
 const remaining=remainingProcurementItems(draft);
 const batchInvalid=Boolean(batch&&(batch.some(i=>!Number.isSafeInteger(i.qty)||i.qty<0)||remaining.some(ordered=>batch.filter(i=>receiptKey(i)===receiptKey(ordered)).reduce((sum,i)=>sum+i.qty,0)>ordered.qty)));
 const estimatedTotal=details.lines.every(l=>l.estimatedCost!==null&&Number.isFinite(l.estimatedCost)&&l.estimatedCost>=0&&Number.isFinite(l.quantity))?details.lines.reduce((sum,l)=>sum+l.quantity*l.estimatedCost!,0):null;
 const selectedOffer=details.offers.find(o=>o.id===details.selectedOfferId);
 const quotedSubtotal=selectedOffer?offerTotal(details,selectedOffer):null;
 const quotedTax=selectedOffer?details.lines.reduce((sum,l)=>sum+l.quantity*(selectedOffer.lines.find(q=>q.lineId===l.id)?.unitCost??0)*(l.purchaseTaxRate??0)/100,0):0;
 const quotedTotal=quotedSubtotal===null?null:quotedSubtotal+quotedTax;
 const displayTotal=details.kind==='orden'?quotedTotal:estimatedTotal;
 return <div className="content procurement-content"><section className="procurement-page procurement-editor" id="procurement-panel">
 <div className="page-intro standard-invoice-shortcuts procurement-top-tools" role="group" aria-label="Consultas de órdenes de compra">
  <button type="button" title="Consultar órdenes registradas" className="orders-pending-shortcut" disabled={busy} aria-label="Historial de órdenes" aria-haspopup="dialog" aria-expanded={panel==='history'} onClick={()=>historyOnly?close():setPanel('history')}><span className="orders-pending-shortcut-icon"><History size={18} aria-hidden="true"/></span><span className="orders-pending-shortcut-copy"><strong>Historial de órdenes</strong><small>Consultar órdenes registradas</small></span></button>
  <button type="button" title="Consultar y comparar ofertas" className="orders-pending-shortcut" disabled={busy} aria-label="Ofertas de proveedores" aria-haspopup="dialog" aria-expanded={panel==='offers'} onClick={()=>{setError('');setPanel('offers');}}><span className="orders-pending-shortcut-icon"><Truck size={18} aria-hidden="true"/></span><span className="orders-pending-shortcut-copy"><strong>Ofertas de proveedores</strong><small>Consultar y comparar ofertas</small></span></button>
 </div>
 {error&&<p className="form-error procurement-message" role="alert">{error}</p>}{notice&&<p className="helper procurement-message" role="status">{notice}</p>}
 <div className="purchase-grid purchase-grid-stacked procurement-purchase-grid">
 <section>
 <div className="card purchase-head procurement-data-card">
  <div className="purchase-inline-header">
   <div className="purchase-inline-header-top"><h2 className="procurement-purchase-title">{details.kind==='solicitud'?'Solicitud de cotización':'Orden de compra'}</h2><span className={stateClass(draft)}>{stateLabel(draft)}</span></div>
   <div className="purchase-inline-header-form procurement-document-fields">
    <label>N.º de {details.kind==='solicitud'?'solicitud':'orden'}<FarmiInput value={number(draft)} readOnly/></label>
    <label>Proveedor<FarmiInput value={draft.supplier||'Por seleccionar en ofertas'} readOnly/></label>
    <label>Fecha de emisión<FarmiInput value={printDate(draft.createdAt)} readOnly/></label>
    <label>Fecha prevista de entrega<FarmiInput type="date" disabled={!editable} value={draft.expectedDate} onChange={e=>change({expectedDate:e.target.value})}/></label>
   </div>
  </div>
 {(linesEditable||canLink&&linkTarget)&&<div className="procurement-search"><div className="procurement-search-toolbar"><OperationalSearch className="search" label="Buscar producto para cotizar" clearLabel="Limpiar buscar producto para cotizar" placeholder={linkTarget?'Vincular al catálogo...':'Buscar producto para agregar...'} value={query} onChange={value=>setQuery(value)}/>
 {linkTarget&&<FarmiButton variant="secondary" className="secondary" type="button" onClick={()=>{setLinkTarget(null);setQuery('');}}>Cancelar vinculación</FarmiButton>}</div>
 {query.trim()&&<div className="procurement-search-results">{results.map(p=><button type="button" key={p.id} onClick={()=>addProduct(p)}><span><strong>{p.name}</strong><small>{p.code} · {p.laboratory} · Stock: {p.stock} · Último costo: {money(p.cost)} / {p.baseUnitName||'unidad'}</small></span><Plus size={16}/></button>)}{!results.length&&<small className="procurement-no-results">Sin coincidencias en el catálogo.</small>}</div>}</div>}
 </div>
 <div className="card cart-card purchase-detail-card procurement-purchase-detail" id="procurement-detail">
  <div className="purchase-detail-heading"><div><h3>Detalle de {details.kind==='solicitud'?'solicitud':'orden'}</h3><span className="purchase-detail-heading-count">{details.lines.length} {details.lines.length===1?'producto':'productos'}</span></div>
   {linesEditable&&!linkTarget&&<FarmiButton variant="secondary" className="secondary purchase-add-product" type="button" onClick={()=>setManual({...procurementLine(),name:query.trim()})}><Plus size={15}/> Agregar producto no registrado</FarmiButton>}
  </div>
 {requestEditable&&details.offers.length>0&&<small>Elimina las ofertas para modificar productos o cantidades de la solicitud.</small>}
 {!details.lines.length?<div className="purchase-detail-empty"><ShoppingCart size={24}/><strong>Aún no hay productos</strong><span>Busca un producto arriba para añadirlo a esta solicitud.</span></div>:<div className="table-wrap procurement-inner-table procurement-products-table"><FarmiTable><colgroup><col/><col className="procurement-product-quantity"/><col className="procurement-product-unit"/><col className="procurement-product-cost"/><col className="procurement-product-actions"/></colgroup><thead><tr><th>Producto</th><th className="procurement-numeric">Cantidad</th><th>Unidad</th><th className="procurement-numeric">Costo estimado</th><th className="procurement-action-cell">Acciones</th></tr></thead><tbody>{details.lines.map(l=><tr key={l.id}><td><strong>{lineDescription(l)}</strong><small className="procurement-subline">{l.productId!==undefined?'Vinculado al catálogo':'No registrado'}{l.notes?' · '+l.notes:''}</small></td><td className="procurement-numeric">{linesEditable?<FarmiInput type="number" min="1" step="1" aria-label={'Cantidad de '+l.name} value={l.quantity} onChange={e=>editLine(l.id,{quantity:Number(e.target.value)})}/>:l.quantity}</td><td>{l.unit}</td><td className="procurement-numeric">{l.estimatedCost===null?'—':money(l.estimatedCost)}</td><td className="procurement-action-cell"><div className="procurement-actions procurement-row-actions">{linesEditable&&<FarmiButton variant="danger" size="icon" type="button" className="icon-btn" title="Quitar producto" aria-label={'Quitar '+l.name} onClick={()=>updateDetails({...details,lines:details.lines.filter(x=>x.id!==l.id)})}><Trash2 size={16}/></FarmiButton>}{canLink&&(l.productId===undefined||!products.some(p=>p.id===l.productId&&!p.archivedAt))&&<FarmiButton variant="secondary" size="icon" className="icon-btn" type="button" title="Vincular al catálogo" aria-label="Vincular" onClick={()=>{setLinkTarget(l.id);setQuery(l.name);}}><Link2 size={16}/></FarmiButton>}{canLink&&l.productId===undefined&&onOpenNewProduct&&<FarmiButton variant="secondary" size="icon" className="icon-btn" type="button" title="Registrar producto" aria-label="Registrar producto" onClick={()=>onOpenNewProduct?.({name:[l.name,l.strength].filter(Boolean).join(' '),laboratory:l.laboratory,presentation:l.presentation,baseUnitName:l.unit,supplier:draft.supplier,cost:details.offers.find(o=>o.id===details.selectedOfferId)?.lines.find(q=>q.lineId===l.id)?.unitCost??0,stock:0})}><Plus size={16}/></FarmiButton>}</div></td></tr>)}</tbody></FarmiTable></div>}
 {canLink&&details.lines.some(l=>l.productId===undefined||!products.some(p=>p.id===l.productId&&!p.archivedAt))&&<div className="procurement-actions"><small>Si no existe el producto confirmado, regístralo en Inventario con stock inicial cero y después vincúlalo a la orden.</small></div>}
 <div className="purchase-detail-footer"><div className="purchase-detail-counts"><span>Productos <strong>{details.lines.length}</strong></span><span>Cantidad solicitada <strong>{details.lines.reduce((sum,l)=>sum+l.quantity,0)}</strong></span></div></div>
 </div>
 </section>
 <aside className="card checkout procurement-summary">
  <h3>Resumen de {details.kind==='solicitud'?'solicitud':'orden'}</h3>
  <div className="purchase-invoice-summary"><span>{details.kind==='solicitud'?'Solicitud de cotización':'Orden de compra'}</span><strong>{number(draft)}</strong><small>{printDate(draft.createdAt)}</small></div>
  <div className="summary-line"><span>Productos solicitados</span><strong>{details.lines.length}</strong></div>
  <div className="summary-line"><span>Cantidad solicitada</span><strong>{details.lines.reduce((sum,l)=>sum+l.quantity,0)}</strong></div>
  <div className="summary-line"><span>Ofertas de proveedores</span><strong>{details.offers.length}</strong></div>
  {Boolean(details.generatedOrderIds?.length)&&<section className="procurement-receipt-section"><h3>Órdenes generadas</h3>{records.filter(r=>details.generatedOrderIds?.includes(r.id)).map(r=><FarmiButton actionTone="neutral" key={r.id} variant="secondary" type="button" className="secondary" onClick={()=>open(r)}>{number(r)} · {r.supplier}</FarmiButton>)}<small>Solicitud convertida. No se pueden generar más órdenes.</small></section>}{details.sourceRequestId&&<div className="summary-line"><span>Solicitud de origen</span><strong>{details.requestNumber}</strong></div>}{details.kind==='orden'&&<div className="summary-line"><span>Proveedor seleccionado</span><strong>{draft.supplier}</strong></div>}
  <div className="grand"><span>{details.kind==='solicitud'?'Total estimado':'Total de la oferta'}</span><strong>{displayTotal===null?'Pendiente':money(displayTotal)}</strong></div>
  {details.kind==='orden'&&<section className="procurement-receipt-section"><div className="card-title"><h3>Recepción de mercancía</h3></div><div className="form-grid procurement-fields procurement-receipt-fields"><label>N.º de factura del proveedor<FarmiInput disabled={!editable} value={draft.invoiceNumber} onChange={e=>change({invoiceNumber:e.target.value})}/></label><label>Fecha de factura<FarmiInput type="date" disabled={!editable} value={draft.invoiceDate} onChange={e=>change({invoiceDate:e.target.value})}/></label><label>Forma de pago<FarmiSelect disabled={!editable} value={draft.paymentMethod} onChange={e=>{const paymentMethod=e.target.value as PurchaseLogisticsRecord['paymentMethod'];change({paymentMethod,paymentTerms:paymentMethod==='Crédito'?'Crédito':paymentMethod==='Transferencia'?'Contado - Transferencia':'Contado - Efectivo',dueDate:''});}}><option>Efectivo</option><option>Transferencia</option><option>Crédito</option></FarmiSelect></label>{draft.paymentMethod==='Crédito'&&<label>Fecha de vencimiento<FarmiInput type="date" disabled={!editable} value={draft.dueDate} onChange={e=>change({dueDate:e.target.value})}/></label>}<label>Total real de factura (L)<FarmiInput type="number" min="0" step="0.01" disabled={!editable} value={draft.total} onChange={e=>change({total:Number(e.target.value)})}/></label></div>
 <p className="helper procurement-receipt-note">Guarda la factura y vincula todos los productos antes de recibir. Las recepciones parciales corresponden a una misma factura; la deuda completa se registra una sola vez cuando se confirma la primera recepción.</p>
 <div className="procurement-receipt-footer">{remaining.length>0&&<span className="count"><Clock3 size={15}/> {remaining.reduce((sum,i)=>sum+i.qty,0)} unidades vinculadas pendientes</span>}
 {!batch&&<FarmiButton variant="primary" type="button" className="primary" disabled={!ready||busy||dirty||!canReceiveProcurement(draft,products)||(draft.paymentMethod==='Crédito'&&!draft.dueDate)} onClick={()=>setBatch(remaining.map(i=>({...i,qty:i.qty,lot:'',expiry:'',receiptRowId:crypto.randomUUID()})))}><PackageCheck size={16}/> Recibir mercancía</FarmiButton>}</div>
 {batch&&<div className="procurement-receipt"><div className="table-wrap procurement-inner-table"><FarmiTable><thead><tr><th>Producto</th><th>Recibido</th><th>Costo unitario</th><th>Lote</th><th>Vencimiento</th><th>Lotes</th></tr></thead><tbody>{batch.map((i,n)=>{const key=receiptKey(i),lotIndex=batch.slice(0,n).filter(r=>receiptKey(r)===key).length,max=remaining.find(r=>receiptKey(r)===key)?.qty??0;return <tr key={i.receiptRowId}><td>{i.name} <small>Máx. total {max}{lotIndex>0?' · Lote '+(lotIndex+1):''}</small></td>{(['qty','unitCost','lot','expiry'] as const).map(field=><td key={field}><FarmiInput aria-label={field+' '+i.name+(lotIndex>0?' lote '+(lotIndex+1):'')} type={field==='expiry'?'date':field==='lot'?'text':'number'} min={field==='qty'||field==='unitCost'?0:undefined} max={field==='qty'?max:undefined} step={field==='qty'?1:field==='unitCost'?0.0001:undefined} disabled={busy} value={i[field]} onChange={e=>setBatch(current=>current?.map((row,j)=>j===n?{...row,[field]:field==='qty'||field==='unitCost'?Number(e.target.value):e.target.value}:row)??null)}/></td>)}<td>{fefoIds.includes(i.id)&&(lotIndex===0?<FarmiButton variant="secondary" size="icon" type="button" className="icon-btn" title="Agregar lote" aria-label={'Agregar lote '+i.name} disabled={busy} onClick={()=>setBatch(current=>current?[...current,{...i,qty:0,lot:'',expiry:'',receiptRowId:crypto.randomUUID()}]:null)}><Plus size={16}/></FarmiButton>:<FarmiButton variant="danger" size="icon" type="button" className="icon-btn" title="Quitar lote" aria-label={'Quitar lote '+i.name+' '+(lotIndex+1)} disabled={busy} onClick={()=>setBatch(current=>current?.filter(r=>r.receiptRowId!==i.receiptRowId)??null)}><Trash2 size={16}/></FarmiButton>)}</td></tr>;})}</tbody></FarmiTable></div><div className="procurement-actions procurement-offer-actions"><FarmiButton variant="secondary" className="secondary" type="button" disabled={busy} onClick={()=>setBatch(null)}>Cancelar recepción</FarmiButton><FarmiButton variant="primary" className="primary" type="button" disabled={busy||!batch.some(i=>i.qty>0)||batchInvalid} onClick={()=>void receive()}>{busy?'Confirmando…':'Confirmar recepción'}</FarmiButton></div></div>}
 </section>}
 <div className="procurement-actions procurement-header-actions">{!historyOnly&&saved&&<FarmiButton variant="secondary" type="button" className="secondary" disabled={!ready||busy} onClick={startNew}><Plus size={16}/> Nueva solicitud</FarmiButton>}<FarmiButton variant="secondary" type="button" className="secondary" onClick={()=>void print()} disabled={!saved||dirty||busy}><Printer size={16}/> Imprimir / PDF</FarmiButton>{editable&&<FarmiButton variant="primary" className="primary" type="button" disabled={busy||!dirty} onClick={()=>void save(draft)}><Check size={16}/> Guardar</FarmiButton>}</div>
 </aside>
 </div>
 <label className="purchase-notes-label purchase-detail-notes purchase-page-notes procurement-notes">Observaciones<FarmiTextarea rows={2} disabled={!editable} value={draft.notes} onChange={e=>change({notes:e.target.value})}/></label>
 {editable&&saved&&!dirty&&<div className="procurement-cancel"><FarmiButton actionTone="danger" variant="secondary" className="secondary" type="button" onClick={()=>{if(window.confirm('¿Cancelar esta solicitud u orden? Se conservará su historial.'))void save({...draft,status:'Cancelada'},'Registro cancelado.');}}>Cancelar {details.kind==='solicitud'?'solicitud':'orden'}</FarmiButton></div>}
 {panel&&<dialog ref={panelDialog} className="modal procurement-panel-dialog" aria-label={panel==='history'?'Historial de órdenes':'Ofertas de proveedores'} onCancel={e=>{e.preventDefault();if(!busy)setPanel(null);}} onClick={e=>{if(e.target===e.currentTarget&&!busy)setPanel(null);}}>
  <header className="modal-head"><h2>{panel==='history'?'Historial de órdenes':'Ofertas de proveedores'}</h2><FarmiButton variant="secondary" size="icon" type="button" className="icon-btn" aria-label="Cerrar" disabled={busy} onClick={()=>setPanel(null)}><X size={18}/></FarmiButton></header>
  <div className="procurement-panel-body">{panel==='history'?historyContent():<>{error&&<p className="form-error" role="alert">{error}</p>}<section className="card procurement-section"><div className="card-title"><h3>Ofertas de la solicitud</h3><span className="count">{details.offers.length} {details.offers.length===1?'proveedor':'proveedores'}</span></div>{requestEditable&&<div className="procurement-actions procurement-supplier-row"><label>Proveedor<FarmiSelect aria-label="Proveedor para cotizar" value={vendor} onChange={e=>setVendor(e.target.value)}><option value="">Seleccionar proveedor</option>{suppliers.filter(s=>s.active&&!details.offers.some(o=>o.supplierId===s.id)).map(s=><option key={s.id} value={s.id}>{s.name}</option>)}</FarmiSelect></label><FarmiButton variant="primary" type="button" className="primary" disabled={!vendor||!details.lines.length} onClick={addOffer}><Plus size={16}/> Agregar proveedor</FarmiButton></div>}
 <div className="procurement-offers">{details.offers.map(o=><div className="card procurement-offer" key={o.id}><div className="card-title procurement-offer-header"><span className="procurement-offer-name"><Truck size={17}/><strong>{o.supplier}</strong></span><span className="procurement-offer-total">{offerTotal(details,o)===null?'Oferta incompleta':money(offerTotal(details,o)!)}</span>{requestEditable&&<FarmiButton variant="danger" size="icon" type="button" className="icon-btn" title="Quitar proveedor" aria-label={'Quitar proveedor '+o.supplier} onClick={()=>updateDetails({...details,offers:details.offers.filter(x=>x.id!==o.id)})}><Trash2 size={16}/></FarmiButton>}</div>
 <div className="form-grid procurement-fields procurement-quote-conditions">
 <label>Entrega prevista<FarmiInput type="date" aria-label={'Entrega prevista '+o.supplier} disabled={!requestEditable} value={o.expectedDate??''} onChange={e=>editOffer(o.id,{expectedDate:e.target.value})}/></label>
 <label>Forma de pago<FarmiSelect aria-label={'Forma de pago '+o.supplier} disabled={!requestEditable} value={o.paymentMethod??''} onChange={e=>editOffer(o.id,{paymentMethod:(e.target.value||undefined) as ProcurementOffer['paymentMethod']})}><option value="">Por definir</option><option>Efectivo</option><option>Transferencia</option><option>Crédito</option></FarmiSelect></label>
 <label>Términos de pago<FarmiInput aria-label={'Términos de pago '+o.supplier} disabled={!requestEditable} value={o.paymentTerms??''} onChange={e=>editOffer(o.id,{paymentTerms:e.target.value})}/></label>
 <label>Observaciones<FarmiInput aria-label={'Observaciones '+o.supplier} disabled={!requestEditable} value={o.notes} onChange={e=>editOffer(o.id,{notes:e.target.value})}/></label>
 </div>
 <div className="table-wrap procurement-inner-table procurement-offer-table"><FarmiTable><thead><tr><th>Producto</th><th className="procurement-numeric">Precio unitario sin ISV</th><th className="procurement-numeric">Disponibles</th><th>Vencimiento ofrecido</th><th className="procurement-action-cell">Cotizado</th></tr></thead><tbody>{details.lines.map(l=>{const q=o.lines.find(x=>x.lineId===l.id);return <tr key={l.id}><td>{l.name}</td><td className="procurement-numeric">{requestEditable?<FarmiInput type="number" step="0.01" min="0" aria-label={'Precio '+l.name+' '+o.supplier} value={q?.unitCost??''} onChange={e=>editOffer(o.id,{lines:o.lines.map(x=>x.lineId===l.id?{...x,unitCost:e.target.value===''?null:Number(e.target.value)}:x)})}/>:q?.unitCost===null||q?.unitCost===undefined?'—':money(q.unitCost)}</td><td className="procurement-numeric">{requestEditable?<FarmiInput type="number" min="0" step="1" aria-label={'Disponibilidad '+l.name+' '+o.supplier} value={q?.availableQty??0} onChange={e=>editOffer(o.id,{lines:o.lines.map(x=>x.lineId===l.id?{...x,availableQty:Number(e.target.value)}:x)})}/>:q?.availableQty??0}</td><td>{requestEditable?<FarmiInput type="date" aria-label={'Vencimiento ofrecido '+l.name+' '+o.supplier} value={q?.expiry??''} onChange={e=>editOffer(o.id,{lines:o.lines.map(x=>x.lineId===l.id?{...x,expiry:e.target.value}:x)})}/>:q?.expiry?printDate(q.expiry):'—'}</td><td className="procurement-action-cell"><FarmiInput type="checkbox" aria-label={'Cotizado '+l.name+' '+o.supplier} checked={q?.quoted??false} disabled={!requestEditable} onChange={e=>editOffer(o.id,{lines:o.lines.map(x=>x.lineId===l.id?{...x,quoted:e.target.checked}:x)})}/></td></tr>;})}</tbody></FarmiTable></div>
 <div className="procurement-actions procurement-offer-actions">{(!dirty&&saved&&!details.generatedOrderIds?.length&&(details.kind==='solicitud'||details.selectedOfferId===o.id))&&<FarmiButton variant="secondary" className="secondary" type="button" onClick={()=>share(o.supplierId)}><Send size={16}/> WhatsApp</FarmiButton>}{requestEditable&&<FarmiButton variant="primary" type="button" className="primary" disabled={!offerComplete(details,o)||busy} onClick={()=>convert(o.id)}>Crear orden con este proveedor</FarmiButton>}{details.selectedOfferId===o.id&&<span className="procurement-state is-confirmed"><CheckCircle2 size={14}/> Oferta seleccionada</span>}</div></div>)}</div>
 {details.kind==='solicitud'&&details.offers.length>0&&onAllocate&&<section className="card procurement-comparison">
 <div className="card-title"><h3>Comparación por producto</h3><span className="count">{selections.length}/{details.lines.length} seleccionados</span></div>
 <p className="helper">Se compara el precio neto por unidad. Selecciona proveedores cotizados con disponibilidad suficiente para toda la cantidad de cada producto.</p>
 <div className="table-wrap procurement-inner-table procurement-comparison-table"><FarmiTable><thead><tr><th>Producto</th><th>Cantidad</th>{details.offers.map(o=><th key={o.id}>{o.supplier}</th>)}{requestEditable&&<th>Proveedor elegido</th>}</tr></thead><tbody>{comparison.map(row=><tr key={row.line.id}><td>{row.line.name}</td><td>{row.line.quantity} {row.line.unit}</td>{row.options.map(o=><td key={o.offer.id} className={row.bestOfferId===o.offer.id?'procurement-best-offer':undefined}>{o.quote?.quoted&&o.quote.unitCost!==null?<><strong>{money(o.quote.unitCost)}</strong><small>{o.quote.availableQty} disponibles{o.quote.expiry?' · Vence '+printDate(o.quote.expiry):''}</small>{!o.eligible&&<small>No elegible</small>}{row.bestOfferId===o.offer.id&&<small>Mejor precio</small>}</>:'Sin cotizar'}</td>)}{requestEditable&&<td><FarmiSelect aria-label={'Proveedor para '+row.line.name} value={selections.find(s=>s.lineId===row.line.id)?.offerId??''} onChange={e=>setSelection(prev=>({...prev,[row.line.id]:e.target.value}))}><option value="">Seleccionar</option>{row.options.filter(o=>o.eligible).map(o=><option key={o.offer.id} value={o.offer.id}>{o.offer.supplier} — {money(o.quote!.unitCost!)}</option>)}</FarmiSelect></td>}</tr>)}</tbody></FarmiTable></div>
 {requestEditable&&<><div className="summary-line"><span>Subtotal seleccionado (sin ISV)</span><strong>{money(selectedSubtotal)} · {selectedSupplierCount} proveedores</strong></div><div className="procurement-actions procurement-comparison-actions"><FarmiButton variant="secondary" className="secondary" type="button" disabled={!comparison.some(r=>r.bestOfferId)} onClick={chooseBest}>Seleccionar mejores precios</FarmiButton><FarmiButton variant="secondary" className="secondary" type="button" disabled={!dirty||busy} onClick={()=>draft&&void save(draft)}>Guardar ofertas</FarmiButton><FarmiButton variant="primary" className="primary" type="button" disabled={dirty||!saved||!selections.length||selections.length!==details.lines.length||busy} onClick={()=>void generateOrders()}>Generar órdenes por proveedor</FarmiButton></div>{dirty&&<p className="helper">Guarda las ofertas antes de generar las órdenes.</p>}</>}
 </section>}
 {!details.offers.length&&<div className="empty procurement-empty procurement-inline-empty"><Truck size={18} aria-hidden="true"/><span>Sin ofertas registradas</span></div>}</section></>}</div>
 </dialog>}
 {manual&&<dialog ref={manualDialog} className="modal procurement-manual" onCancel={e=>{e.preventDefault();setManual(null);}} aria-label="Producto no registrado"><div className="modal-head"><h2>Producto por cotizar</h2><FarmiButton variant="secondary" size="icon" type="button" className="icon-btn" aria-label="Cerrar" onClick={()=>setManual(null)}><X size={18}/></FarmiButton></div><div className="form-grid procurement-fields procurement-manual-fields">{(['name','strength','presentation','laboratory','unit'] as const).map((field,n)=><label key={field}>{['Nombre del producto *','Concentración','Presentación','Laboratorio','Unidad de compra *'][n]}<FarmiInput value={manual[field]} onChange={e=>setManual({...manual,[field]:e.target.value})}/></label>)}<label>Cantidad *<FarmiInput type="number" min="1" value={manual.quantity} onChange={e=>setManual({...manual,quantity:Number(e.target.value)})}/></label><label>Costo estimado (opcional)<FarmiInput type="number" min="0" step="0.01" value={manual.estimatedCost??''} onChange={e=>setManual({...manual,estimatedCost:e.target.value===''?null:Number(e.target.value)})}/></label><label>Observaciones<FarmiTextarea value={manual.notes} onChange={e=>setManual({...manual,notes:e.target.value})}/></label></div><div className="modal-actions"><FarmiButton variant="secondary" className="secondary" type="button" onClick={()=>setManual(null)}>Cancelar</FarmiButton><FarmiButton variant="primary" className="primary" type="button" data-farmi-enter-default="true" disabled={!manual.name.trim()||manual.quantity<1} onClick={addManual}>Agregar a la solicitud</FarmiButton></div></dialog>}
 </section></div>;
}
