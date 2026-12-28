import {FarmiInput,FarmiSelect,FarmiTextarea} from './FarmiFields';
import {FarmiButton} from './FarmiButton';
import {useEffect,useId,useMemo,useRef,useState} from 'react';
import {AlertTriangle,Search,X,Wallet,PackageMinus,CalendarX,RotateCcw,FlaskConical,ClipboardList,Pill} from 'lucide-react';
import type {Product,InventoryLot,InventoryMovement,InventoryLossReason} from '../domain/types';
import {inventoryLossReasons,inventoryLossRows,prepareInventoryLoss,inventoryLossSimulationOnly,findLossProducts,lossProductIssue,inventoryLossExpiryDays,inventoryLossExpiryIssue,inventoryLossUpcomingDays,type InventoryLossInput} from '../services/inventoryLoss';
import {FarmiTable} from './FarmiTable';
import {FarmiFilterBar,FarmiFilterField} from './FarmiFilters';
import {OperationalSearch} from './OperationalSearch';
import {ProductPhoto} from './ProductPhoto';
import './inventory-losses.css';
import {ListPagination,useListPagination} from './ListPagination';
import {ListExportActions} from './ListExportActions';
import {dateKey,isValidDateOnly,localDateKey} from '../utils/dates';
import {inventorySearchText} from '../services/inventorySearchText';
const money=(n:number)=>new Intl.NumberFormat('es-HN',{style:'currency',currency:'HNL'}).format(n);
const RESULT_LIMIT=6;
// Reuse the exact POS result-row structure, rather than generic action
// buttons. The click chooses a product; it never authorizes a loss.
function LossProductSearchRow({product,onSelect,label,optionId,active=false,disabled=false}:{product:Product;onSelect:()=>void;label:string;optionId?:string;active?:boolean;disabled?:boolean}){
 const issue=lossProductIssue(product);
 return <div className="pos-result-row losses-result-row">
  <button type="button" className="pos-result-add" aria-label={label} id={optionId} role={optionId?'option':undefined} aria-selected={optionId?active:undefined} data-keyboard-active={active||undefined} tabIndex={optionId?-1:undefined} disabled={disabled} onMouseDown={optionId?e=>e.preventDefault():undefined} onClick={onSelect}>
   {product.imageUrl?<ProductPhoto productId={product.id} src={product.imageUrl} alt="" loading="lazy" decoding="async" className="losses-result-thumbnail"/>:<span className="losses-result-thumbnail losses-result-placeholder" aria-hidden="true"><Pill size={21}/></span>}
   <span className="pos-result-copy"><strong>{product.name}</strong><small>{[product.code,product.presentation,product.laboratory].filter(Boolean).join(' · ')}</small>{issue&&<small>{issue}</small>}</span>
   <b className="losses-result-stock">Stock: {product.stock}</b>
  </button>
 </div>;
}
export function InventoryLosses({products,lots,fefoIds,movements,reservedIds,transferIds,canRegister,onRegister}:{products:Product[];lots:InventoryLot[];fefoIds:number[];movements:InventoryMovement[];reservedIds:number[];transferIds:number[];canRegister:boolean;onRegister?:(input:InventoryLossInput)=>Promise<boolean>}){
 const [search,setSearch]=useState(''),[reasonFilter,setReasonFilter]=useState(''),[month,setMonth]=useState(localDateKey().slice(0,7));
 const [show,setShow]=useState(false),[productSearch,setProductSearch]=useState(''),[productId,setProductId]=useState(''),[lotId,setLotId]=useState(''),[qty,setQty]=useState(''),[reason,setReason]=useState<InventoryLossReason|''>(''),[note,setNote]=useState(''),[error,setError]=useState(''),[busy,setBusy]=useState(false),[uncertain,setUncertain]=useState(false);
 const lock=useRef(false),attempt=useRef(''),resultsId=useId();
 const [highlight,setHighlight]=useState(-1),[review,setReview]=useState(false),[observedExpiry,setObservedExpiry]=useState('');
 const backRef=useRef<HTMLButtonElement>(null),lotRef=useRef<HTMLSelectElement>(null),expiryRef=useRef<HTMLInputElement>(null),reasonRef=useRef<HTMLSelectElement>(null),quantityRef=useRef<HTMLInputElement>(null);
 useEffect(()=>{if(review)backRef.current?.focus();},[review]);
 const simulation=inventoryLossSimulationOnly();
 const [simulationNotice,setSimulationNotice]=useState('');
 const all=useMemo(()=>inventoryLossRows(movements),[movements]);
 const catalogById=useMemo(()=>new Map(products.map(p=>[p.id,p])),[products]);
 const searchTerms=inventorySearchText(search).split(/\s+/).filter(Boolean);
 const filtered=all.filter(m=>(!month||dateKey(m.date).slice(0,7)===month)&&(!reasonFilter||m.loss.reason===reasonFilter)&&searchTerms.every(term=>[m.productName,catalogById.get(m.productId)?.code,m.loss.lotCode,m.loss.reason,m.loss.note,m.loss.id].some(value=>inventorySearchText(value).includes(term))));
 const catalogMatches=useMemo(()=>search.trim()?findLossProducts(products,search,lots):[],[products,search,lots]);
 const page=useListPagination(filtered,JSON.stringify([search,month,reasonFilter]));
 const total=filtered.reduce((sum,m)=>sum+m.loss.totalCost,0),expired=filtered.filter(m=>(m.loss.reason==='Vencimiento'||m.loss.reason==='Próximo a vencer')).reduce((sum,m)=>sum+m.loss.totalCost,0);
 const product=products.find(p=>String(p.id)===productId),tracked=product?fefoIds.includes(product.id):false;
 const productLots=lots.filter(l=>l.productId===product?.id&&l.quantityRemaining>0),lot=productLots.find(l=>l.id===lotId);
 const candidates=useMemo(()=>findLossProducts(products,productSearch,lots),[products,productSearch,lots]);
 const visibleCandidates=candidates.slice(0,RESULT_LIMIT);
 const productIssue=product?lossProductIssue(product):'';
 const defaultReason=(expiry:string):InventoryLossReason|''=>(inventoryLossExpiryDays(expiry)??0)<0?'Vencimiento':'';
 const chooseProduct=(value:string)=>{
  setProductId(value);setQty('');setHighlight(-1);setReview(false);setObservedExpiry('');setNote('');
  const p=products.find(row=>String(row.id)===value);
  const eligible=p&&fefoIds.includes(p.id)?lots.filter(l=>l.productId===p.id&&l.quantityRemaining>0):[];
  const onlyLot=eligible.length===1?eligible[0]:undefined;
  setLotId(onlyLot?.id??'');
  setReason(defaultReason(onlyLot?.expiry??(p&&!fefoIds.includes(p.id)?p.expiry??'':'')));
  if(p)setProductSearch(p.name);
 };
 const chooseLot=(value:string)=>{
  setLotId(value);setQty('');setReview(false);setObservedExpiry('');
  const nextLot=productLots.find(row=>row.id===value);
  setReason(current=>current&&current!=='Vencimiento'&&current!=='Próximo a vencer'?current:defaultReason(nextLot?.expiry??''));
 };
 const showSuggestions=!productId&&Boolean(productSearch.trim());
 const currentHighlight=highlight>=0&&highlight<visibleCandidates.length?highlight:-1;
 const cost=lot?.unitCost??product?.cost??0,registeredExpiry=tracked?(lot?.expiry??''):(product?.expiry??'');
 const canEnterExpiry=Boolean(product&&!tracked&&!isValidDateOnly(registeredExpiry));
 const expiry=canEnterExpiry?observedExpiry:registeredExpiry;
 const available=tracked?lot?.quantityRemaining??0:product?.stock??0;
 const qtyIssue=qty&&(!Number.isSafeInteger(Number(qty))||Number(qty)<1||Number(qty)>available)?'Ingresa una cantidad válida. Disponibles: '+available+' unidades.':'';
 const expiryIssue=(!tracked||lot)?inventoryLossExpiryIssue(reason,expiry):'';
 const remainingDays=inventoryLossExpiryDays(expiry);
 const input:InventoryLossInput|null=product&&!productIssue&&reason?{id:attempt.current,productId:product.id,lotId:tracked?lotId||undefined:undefined,quantity:Number(qty),reason,note,expectedStock:product.stock,expectedLotStock:lot?.quantityRemaining,expectedCost:cost,expectedExpiry:registeredExpiry,observedExpiry:canEnterExpiry&&observedExpiry?observedExpiry:undefined}:null;
 const plan=input?prepareInventoryLoss(input,{products,lots,fefoIds,movements,reservedIds,transferIds,actorId:'preview',now:new Date(),nextMovementId:()=>0}):null;
 useEffect(()=>{
  if(!show||review||!productId||productIssue)return;
  const field=tracked&&!lot?lotRef.current:canEnterExpiry&&!observedExpiry?expiryRef.current:!reason?reasonRef.current:quantityRef.current;
  field?.focus({preventScroll:true});
 },[show,review,productId]);
 const open=(prefill='',selected?:Product)=>{attempt.current=crypto.randomUUID();chooseProduct(selected?String(selected.id):'');setProductSearch(prefill||selected?.name||'');setReview(false);setNote('');setError('');setSimulationNotice('');setShow(true);};
 const save=async()=>{
  if(lock.current||uncertain||!canRegister||!onRegister||!input||!plan?.ok)return;
  if(simulation){setSimulationNotice('Simulación completada: '+input.quantity+' unidades · '+money(plan.movement.loss!.totalCost)+' de pérdida al costo. No se guardó ni descontó inventario.');setShow(false);return;}
  if(!review)return;
  lock.current=true;setBusy(true);setError('');
  try{
   if(await onRegister(input)){setShow(false);}
   else{setUncertain(true);setError('No se confirmó la baja. Recarga y verifica el historial antes de repetir.');}
  }catch{setUncertain(true);setError('No se confirmó la baja. Recarga y verifica el historial antes de repetir.');}
  finally{lock.current=false;setBusy(false);}
 };
 return <section className="card inventory-lots-kardex farmi-losses-page" aria-label="Pérdidas y bajas de inventario">
  <div className="losses-header"><div className="losses-heading"><span className="losses-heading-icon"><AlertTriangle size={18}/></span><h3>Pérdidas y bajas de inventario</h3></div>{simulation&&<div className="losses-header-actions"><span className="losses-simulation"><FlaskConical size={14}/> Modo simulación</span></div>}</div>
  {simulation&&<p className="losses-safety-note">Vista de Testing: permite simular la baja sin modificar existencias, Kardex ni finanzas. El guardado queda pendiente de validación del servidor.</p>}
  {simulationNotice&&<p role="status" className="invoice-notice">{simulationNotice}</p>}
  {!canRegister&&<p className="helper">Solo un administrador activo con inventario sincronizado puede autorizar una baja.</p>}
  {uncertain&&<p className="form-error" role="alert">Baja sin confirmación. Recarga y revisa el historial antes de registrar otra.</p>}
  <div className="losses-metrics" aria-label="Resumen de pérdidas"><div className="losses-metric"><span className="losses-metric-icon"><Wallet size={18}/></span><div><small>Pérdidas al costo</small><strong>{money(total)}</strong></div></div><div className="losses-metric"><span className="losses-metric-icon"><PackageMinus size={18}/></span><div><small>Unidades perdidas</small><strong>{filtered.reduce((sum,m)=>sum+m.quantity,0)}</strong></div></div><div className="losses-metric"><span className="losses-metric-icon"><CalendarX size={18}/></span><div><small>Por vencimiento (incl. próximos)</small><strong>{money(expired)}</strong></div></div><div className="losses-metric"><span className="losses-metric-icon"><ClipboardList size={18}/></span><div><small>Registros</small><strong>{filtered.length}</strong></div></div></div>
  <div className="losses-search-row"><OperationalSearch className="search" label="Buscar pérdidas" clearLabel="Limpiar búsqueda de pérdidas" placeholder="Buscar producto o registro de pérdida" value={search} onChange={setSearch} onEnter={()=>{if(canRegister&&!uncertain&&catalogMatches.length===1)open(search,catalogMatches[0]);}}/><span className="losses-record-count">{filtered.length} de {all.length} registros</span><ListExportActions title="Pérdidas de inventario" rows={filtered} columns={[{title:'Fecha',value:r=>r.date},{title:'Producto',value:r=>r.productName},{title:'Lote',value:r=>r.loss.lotCode},{title:'Vencimiento',value:r=>r.loss.expiry||'Sin fecha'},{title:'Origen vencimiento',value:r=>r.loss.expirySource==='observed'?'Observado en envase':r.loss.expiry?'Registrado':'Sin fecha'},{title:'Motivo',value:r=>r.loss.reason},{title:'Cantidad',value:r=>r.quantity},{title:'Costo pérdida',value:r=>r.loss.totalCost},{title:'Observación',value:r=>r.loss.note},{title:'Referencia',value:r=>r.loss.id}]}/></div>
    <FarmiFilterBar label="Filtros de pérdidas" className="losses-filters">
    <FarmiFilterField label="Mes" icon="date"><FarmiInput aria-label="Mes de pérdidas" type="month" value={month} onChange={e=>setMonth(e.target.value)}/></FarmiFilterField>
    <FarmiFilterField label="Motivo" icon="type"><FarmiSelect aria-label="Filtrar por motivo" value={reasonFilter} onChange={e=>setReasonFilter(e.target.value)}><option value="">Todos los motivos</option>{inventoryLossReasons.map(r=><option key={r}>{r}</option>)}</FarmiSelect></FarmiFilterField>
    <button className="secondary icon-btn" type="button" aria-label="Limpiar filtros" title="Limpiar filtros" onClick={()=>{setSearch('');setReasonFilter('');setMonth('');}}><RotateCcw size={16}/></button>
  </FarmiFilterBar>

  {search.trim()&&canRegister&&!uncertain&&<section className="losses-catalog-matches" aria-label="Productos del catálogo">
   <div className="losses-match-title"><strong>Productos del catálogo</strong><span>{catalogMatches.length>RESULT_LIMIT?`Mostrando ${RESULT_LIMIT} de ${catalogMatches.length} · afina la búsqueda`:`${catalogMatches.length} coincidencias · selecciona un producto`}</span></div>
   {catalogMatches.length?<div className="results card losses-pos-results">{catalogMatches.slice(0,RESULT_LIMIT).map(p=><LossProductSearchRow key={p.id} product={p} label={'Registrar pérdida de '+p.name+' · '+(p.code||'Sin código')} onSelect={()=>open(search,p)}/>)}</div>:<p className="helper">No se encontraron productos del catálogo para esta búsqueda.</p>}
  </section>}
  <div className="losses-list"><ListPagination {...page} position="top"/><div className="table-wrap losses-table-wrap" role="region" aria-label="Historial de pérdidas"><FarmiTable className="losses-table"><thead><tr><th>Fecha</th><th>Producto / lote</th><th>Motivo</th><th>Cantidad</th><th>Pérdida al costo</th><th>Observación / referencia</th></tr></thead><tbody>{page.rows.map(m=><tr key={m.id}><td>{new Date(m.date).toLocaleDateString('es-HN')}</td><td><strong className="losses-product-name">{m.productName}</strong><small>{m.loss.lotCode||'Sin lote'}</small>{m.loss.expiry&&<small>Vence: {m.loss.expiry}{m.loss.expirySource==='observed'?' · Observado':''}</small>}</td><td><span className="losses-reason">{m.loss.reason}</span></td><td>{m.quantity}</td><td>{money(m.loss.totalCost)}</td><td>{m.loss.note}<small title={m.loss.id}>{m.loss.id}</small></td></tr>)}{!filtered.length&&<tr><td colSpan={6}><div className="losses-empty"><ClipboardList size={22}/><span>No hay pérdidas registradas para estos filtros.</span></div></td></tr>}</tbody></FarmiTable></div><ListPagination {...page}/></div>
  {show&&<div className="modal-backdrop" role="presentation"><section className="modal losses-dialog" role="dialog" aria-modal="true" aria-label="Registrar pérdida" style={{width:'min(640px, calc(100vw - 32px))'}}><div className="modal-head"><h2>Registrar pérdida</h2><FarmiButton variant="secondary" size="icon" className="icon-btn" type="button" aria-label="Cerrar" disabled={busy} onClick={()=>{setShow(false);setReview(false);}}><X size={18}/></FarmiButton></div>
   <div className="losses-step" role="status">{review?'3. Confirmar baja':product?'2. Datos de la baja':'1. Seleccionar producto'}</div>
   {!review?<><div className="form-grid losses-dialog-fields">{!product&&<div className="losses-full-field"><div className="search losses-pos-search"><Search size={17} aria-hidden="true"/><FarmiInput autoFocus role="combobox" aria-label="Buscar producto para baja" aria-autocomplete="list" aria-expanded={showSuggestions} aria-controls={showSuggestions?resultsId:undefined} aria-activedescendant={showSuggestions&&currentHighlight>=0?resultsId+'-'+currentHighlight:undefined} autoComplete="off" value={productSearch} disabled={busy||uncertain} onChange={e=>{chooseProduct('');setProductSearch(e.target.value);}} onKeyDown={e=>{
    if(e.nativeEvent.isComposing||!showSuggestions||busy||uncertain)return;
    if(e.key==='ArrowDown'||e.key==='ArrowUp'){
     e.preventDefault();e.stopPropagation();if(!visibleCandidates.length)return;
     const next=e.key==='ArrowDown'?Math.min(currentHighlight+1,visibleCandidates.length-1):currentHighlight<0?visibleCandidates.length-1:Math.max(currentHighlight-1,0);
     setHighlight(next);document.getElementById(resultsId+'-'+next)?.scrollIntoView({block:'nearest'});
    }else if(e.key==='Enter'&&!e.repeat){
     e.preventDefault();e.stopPropagation();
     const choice=currentHighlight>=0?visibleCandidates[currentHighlight]:candidates.length===1?candidates[0]:undefined;
     if(choice)chooseProduct(String(choice.id));else if(visibleCandidates.length){setHighlight(0);document.getElementById(resultsId+'-0')?.scrollIntoView({block:'nearest'});}
    }
   }} placeholder="Buscar o escanear código de producto"/>{productSearch&&<FarmiButton variant="secondary" type="button" size="icon" className="icon-btn" aria-label="Limpiar búsqueda de producto" onClick={()=>{chooseProduct('');setProductSearch('');}}><X size={15}/></FarmiButton>}</div>
   {showSuggestions&&<div id={resultsId} className="results card losses-pos-results losses-dialog-matches" role="listbox" aria-label="Productos encontrados">
    {visibleCandidates.length?visibleCandidates.map((p,index)=><LossProductSearchRow key={p.id} product={p} optionId={resultsId+'-'+index} active={currentHighlight===index} disabled={busy||uncertain} label={p.name+' · '+(p.code||'Sin código')+' · Stock: '+p.stock} onSelect={()=>chooseProduct(String(p.id))}/>):<p className="helper">No se encontraron productos. Prueba con otro nombre, código o lote.</p>}
   </div>}
   </div>}{product?<section className="losses-full-field losses-selected-product" aria-label="Producto seleccionado"><div><strong>{product.name}</strong><small>{[product.code,product.presentation,product.laboratory].filter(Boolean).join(' · ')}</small><small>Stock: {product.stock} unidades{tracked&&lot?' · Lote: '+lot.quantityRemaining+' unidades':''}</small></div><FarmiButton variant="secondary" type="button" disabled={busy||uncertain} onClick={()=>{chooseProduct('');setProductSearch('');}}>Cambiar</FarmiButton></section>:<div className="losses-full-field"><p role="status" className="helper">{productSearch.trim()?candidates.length+' productos encontrados. Selecciona un resultado.':'Escribe un nombre, código, presentación, laboratorio o lote para buscar.'}</p>{productSearch.trim()&&candidates.length>RESULT_LIMIT&&<p className="helper">Mostrando {RESULT_LIMIT} de {candidates.length}. Escribe más para afinar la búsqueda.</p>}</div>}{productIssue&&<p className="form-error" role="alert" style={{gridColumn:'1/-1'}}>{productIssue}</p>}
   {product&&!productIssue&&<>{tracked&&<label>Lote<FarmiSelect ref={lotRef} aria-label="Lote" value={lotId} disabled={busy||uncertain} onChange={e=>chooseLot(e.target.value)}><option value="">Seleccionar lote</option>{productLots.map(l=><option key={l.id} value={l.id}>{l.lotCode} · {l.expiry} · {l.quantityRemaining} uds.</option>)}</FarmiSelect></label>}
   <label>Motivo<FarmiSelect ref={reasonRef} aria-label="Motivo de pérdida" value={reason} disabled={busy||uncertain} onChange={e=>setReason(e.target.value as InventoryLossReason|'')}><option value="">Seleccionar motivo</option>{inventoryLossReasons.map(r=><option key={r}>{r}</option>)}</FarmiSelect>{reason==='Próximo a vencer'&&<small className="helper">{remainingDays!==null&&remainingDays>=0&&remainingDays<=inventoryLossUpcomingDays?(remainingDays===0?'Vence hoy.':'Vence en '+remainingDays+' días.'):'Vence hoy o dentro de los próximos '+inventoryLossUpcomingDays+' días.'} La fecha real se conserva.</small>}</label><label>Cantidad en unidades base<FarmiInput ref={quantityRef} type="number" min="1" max={available} step="1" value={qty} disabled={busy||uncertain||(tracked&&!lot)} aria-invalid={Boolean(qtyIssue)} onChange={e=>setQty(e.target.value)}/></label><label>Fecha de vencimiento<FarmiInput ref={expiryRef} type="date" aria-label="Fecha de vencimiento" value={isValidDateOnly(expiry)?expiry:''} readOnly={!canEnterExpiry} disabled={busy||uncertain||(tracked&&!lot)} onChange={e=>{if(canEnterExpiry)setObservedExpiry(e.target.value);}}/><small className="helper">{canEnterExpiry?'Fecha observada en el envase; no modifica el catálogo.':tracked?'Fecha registrada del lote.':'Fecha registrada del producto.'}</small></label><div className="losses-readonly-cost"><span>Costo por unidad</span><strong>{product?money(cost):'—'}</strong></div><label style={{gridColumn:'1/-1'}}>Observaciones (opcional)<FarmiTextarea aria-label="Observaciones" placeholder="Agregar observación si es necesario" maxLength={500} value={note} disabled={busy||uncertain} onChange={e=>setNote(e.target.value)}/></label></>}</div>
   {product&&!productIssue&&<><div className="summary-line"><span>Pérdida al costo</span><strong>{plan?.ok?money(plan.movement.loss!.totalCost):'—'}</strong></div>{plan?.ok&&plan.movement.loss?.potentialSalesValue!==undefined&&<><div className="summary-line"><span>Valor potencial de venta</span><strong>{money(plan.movement.loss.potentialSalesValue)}</strong></div><div className="summary-line"><span>Margen potencial no obtenido</span><strong>{money(plan.movement.loss.potentialSalesValue-plan.movement.loss.totalCost)}</strong></div></>}<p className="helper">No genera salida de caja ni asiento contable automático.</p></>}
   {product&&!productIssue&&tracked&&!productLots.length&&<p role="alert" className="form-error">No hay lotes disponibles. Revisa la conciliación FEFO.</p>}
   {qtyIssue||expiryIssue?<p role="alert" className="form-error">{qtyIssue||expiryIssue}</p>:input&&qty&&plan&&!plan.ok?<p role="alert" className="form-error">{plan.error}</p>:null}
   {product&&!productIssue&&!plan?.ok&&!qtyIssue&&!expiryIssue&&<p className="helper">Completa {tracked&&!lot?'el lote, ':''}{!reason?'el motivo, ':''}{!qty?'la cantidad.':'los campos pendientes.'}</p>}
   <div className="modal-actions"><FarmiButton variant="secondary" className="secondary" disabled={busy} type="button" onClick={()=>setShow(false)}>Cancelar</FarmiButton>{product&&<FarmiButton variant="primary" type="button" className="primary" disabled={busy||uncertain||!canRegister||!plan?.ok} onClick={()=>{if(simulation){void save();}else setReview(true);}}>{simulation?'Simular baja':'Revisar baja'}</FarmiButton>}</div></>:<>
   <section className="losses-review" aria-label="Confirmación de baja">
    <h3>Confirma la baja definitiva</h3><p>Revisa los datos antes de descontar existencias.</p>
    <div className="losses-review-data"><div><span>Producto</span><strong>{product?.name} · {product?.code}</strong></div><div><span>Lote</span><strong>{lot?.lotCode||product?.lot||'Sin lote'}</strong></div><div><span>Motivo</span><strong>{reason}</strong></div><div><span>Vencimiento{canEnterExpiry&&observedExpiry?' observado':''}</span><strong>{expiry||'Sin fecha'}</strong></div><div><span>Cantidad</span><strong>{qty} unidades</strong></div><div><span>Existencia disponible</span><strong>{available} → {available-Number(qty)} unidades</strong></div><div><span>Pérdida al costo</span><strong>{plan?.ok?money(plan.movement.loss!.totalCost):'—'}</strong></div><div className="losses-review-note"><span>Observación</span><strong>{note.trim()||'Sin observaciones'}</strong></div></div>
    <p className="helper">Se actualizará inventario y Kardex. No se realizará una salida de caja.</p>
    {error&&<p role="alert" className="form-error">{error}</p>}
   </section>
   <div className="modal-actions"><FarmiButton ref={backRef} variant="secondary" type="button" disabled={busy||uncertain} onClick={()=>setReview(false)}>Volver</FarmiButton><FarmiButton actionTone="danger" variant="primary" type="button" disabled={busy||uncertain||!canRegister||!plan?.ok} onClick={()=>void save()}>{busy?'Confirmando…':'Confirmar baja'}</FarmiButton></div></>}</section></div>}
 </section>;
}
