import {FarmiInput,FarmiSelect,FarmiTextarea} from './FarmiFields';
import {FarmiButton} from './FarmiButton';
import {useId,useMemo,useRef,useState} from 'react';
import {AlertTriangle,Plus,Search,X,Wallet,PackageMinus,CalendarX,RotateCcw,FlaskConical,ClipboardList} from 'lucide-react';
import type {Product,InventoryLot,InventoryMovement,InventoryLossReason} from '../domain/types';
import {inventoryLossReasons,inventoryLossRows,prepareInventoryLoss,inventoryLossSimulationOnly,findLossProducts,lossProductIssue,type InventoryLossInput} from '../services/inventoryLoss';
import {FarmiTable} from './FarmiTable';
import {FarmiFilterBar,FarmiFilterField} from './FarmiFilters';
import './inventory-losses.css';
import {ListPagination,useListPagination} from './ListPagination';
import {ListExportActions} from './ListExportActions';
import {dateKey,localDateKey} from '../utils/dates';
import {inventorySearchText} from '../services/inventorySearchText';
const money=(n:number)=>new Intl.NumberFormat('es-HN',{style:'currency',currency:'HNL'}).format(n);
export function InventoryLosses({products,lots,fefoIds,movements,reservedIds,transferIds,canRegister,onRegister}:{products:Product[];lots:InventoryLot[];fefoIds:number[];movements:InventoryMovement[];reservedIds:number[];transferIds:number[];canRegister:boolean;onRegister?:(input:InventoryLossInput)=>Promise<boolean>}){
 const [search,setSearch]=useState(''),[reasonFilter,setReasonFilter]=useState(''),[month,setMonth]=useState(localDateKey().slice(0,7));
 const [show,setShow]=useState(false),[productSearch,setProductSearch]=useState(''),[productId,setProductId]=useState(''),[lotId,setLotId]=useState(''),[qty,setQty]=useState(''),[reason,setReason]=useState<InventoryLossReason>('Vencimiento'),[note,setNote]=useState(''),[error,setError]=useState(''),[busy,setBusy]=useState(false),[uncertain,setUncertain]=useState(false);
 const lock=useRef(false),attempt=useRef(''),resultsId=useId();
 const [highlight,setHighlight]=useState(-1);
 const simulation=inventoryLossSimulationOnly();
 const [simulationNotice,setSimulationNotice]=useState('');
 const all=useMemo(()=>inventoryLossRows(movements),[movements]);
 const catalogById=useMemo(()=>new Map(products.map(p=>[p.id,p])),[products]);
 const searchTerms=inventorySearchText(search).split(/\s+/).filter(Boolean);
 const filtered=all.filter(m=>(!month||dateKey(m.date).slice(0,7)===month)&&(!reasonFilter||m.loss.reason===reasonFilter)&&searchTerms.every(term=>[m.productName,catalogById.get(m.productId)?.code,m.loss.lotCode,m.loss.reason,m.loss.note,m.loss.id].some(value=>inventorySearchText(value).includes(term))));
 const catalogMatches=useMemo(()=>search.trim()?findLossProducts(products,search,lots):[],[products,search,lots]);
 const page=useListPagination(filtered,JSON.stringify([search,month,reasonFilter]));
 const total=filtered.reduce((sum,m)=>sum+m.loss.totalCost,0),expired=filtered.filter(m=>m.loss.reason==='Vencimiento').reduce((sum,m)=>sum+m.loss.totalCost,0);
 const product=products.find(p=>String(p.id)===productId),tracked=product?fefoIds.includes(product.id):false;
 const productLots=lots.filter(l=>l.productId===product?.id&&l.quantityRemaining>0),lot=productLots.find(l=>l.id===lotId);
 const candidates=useMemo(()=>findLossProducts(products,productSearch,lots),[products,productSearch,lots]);
 const candidatePage=useListPagination(candidates,productSearch,50);
 const productIssue=product?lossProductIssue(product):'';
 const chooseProduct=(value:string)=>{setProductId(value);setLotId('');setQty('');setHighlight(-1);};
 const showSuggestions=Boolean(productSearch.trim())&&!productId;
 const currentHighlight=highlight>=0&&highlight<candidatePage.rows.length?highlight:-1;
 const cost=lot?.unitCost??product?.cost??0,expiry=lot?.expiry??product?.expiry??'';
 const input:InventoryLossInput|null=product&&!productIssue?{id:attempt.current,productId:product.id,lotId:tracked?lotId||undefined:undefined,quantity:Number(qty),reason,note,expectedStock:product.stock,expectedLotStock:lot?.quantityRemaining,expectedCost:cost,expectedExpiry:expiry}:null;
 const plan=input?prepareInventoryLoss(input,{products,lots,fefoIds,movements,reservedIds,transferIds,actorId:'preview',now:new Date(),nextMovementId:()=>0}):null;
 const open=(prefill='',selected?:Product)=>{attempt.current=crypto.randomUUID();chooseProduct(selected?String(selected.id):'');setProductSearch(prefill);candidatePage.setPage(1);setReason('Vencimiento');setNote('');setError('');setSimulationNotice('');setShow(true);};
 const save=async()=>{
  if(lock.current||uncertain||!canRegister||!onRegister||!input||!plan?.ok)return;
  if(simulation){setSimulationNotice('Simulación completada: '+input.quantity+' unidades · '+money(plan.movement.loss!.totalCost)+' de pérdida al costo. No se guardó ni descontó inventario.');setShow(false);return;}
  if(!window.confirm('¿Autorizar la baja definitiva de '+input.quantity+' unidades por '+reason+'? No se registrará un pago ni una salida de caja.'))return;
  lock.current=true;setBusy(true);setError('');
  try{
   if(await onRegister(input)){setShow(false);}
   else{setUncertain(true);setError('No se confirmó la baja. Recarga y verifica el historial antes de repetir.');}
  }catch{setUncertain(true);setError('No se confirmó la baja. Recarga y verifica el historial antes de repetir.');}
  finally{lock.current=false;setBusy(false);}
 };
 return <section className="card inventory-lots-kardex farmi-losses-page" aria-label="Pérdidas y bajas de inventario">
  <div className="losses-header"><div className="losses-heading"><span className="losses-heading-icon"><AlertTriangle size={18}/></span><h3>Pérdidas y bajas de inventario</h3></div><div className="losses-header-actions">{simulation&&<span className="losses-simulation"><FlaskConical size={14}/> Modo simulación</span>}<FarmiButton variant="primary" className="primary" type="button" disabled={!canRegister||uncertain} onClick={()=>open()}><Plus size={16}/> Registrar pérdida</FarmiButton></div></div>
  {simulation&&<p className="losses-safety-note">Vista de Testing: permite simular la baja sin modificar existencias, Kardex ni finanzas. El guardado queda pendiente de validación del servidor.</p>}
  {simulationNotice&&<p role="status" className="invoice-notice">{simulationNotice}</p>}
  {!canRegister&&<p className="helper">Solo un administrador activo con inventario sincronizado puede autorizar una baja.</p>}
  {uncertain&&<p className="form-error" role="alert">Baja sin confirmación. Recarga y revisa el historial antes de registrar otra.</p>}
  <div className="losses-metrics" aria-label="Resumen de pérdidas"><div className="losses-metric"><span className="losses-metric-icon"><Wallet size={18}/></span><div><small>Pérdidas al costo</small><strong>{money(total)}</strong></div></div><div className="losses-metric"><span className="losses-metric-icon"><PackageMinus size={18}/></span><div><small>Unidades perdidas</small><strong>{filtered.reduce((sum,m)=>sum+m.quantity,0)}</strong></div></div><div className="losses-metric"><span className="losses-metric-icon"><CalendarX size={18}/></span><div><small>Por vencimiento</small><strong>{money(expired)}</strong></div></div><div className="losses-metric"><span className="losses-metric-icon"><ClipboardList size={18}/></span><div><small>Registros</small><strong>{filtered.length}</strong></div></div></div>
  <FarmiFilterBar label="Filtros de pérdidas" className="losses-filters">
    <FarmiFilterField label="Mes" icon="date"><FarmiInput aria-label="Mes de pérdidas" type="month" value={month} onChange={e=>setMonth(e.target.value)}/></FarmiFilterField>
    <FarmiFilterField label="Motivo" icon="type"><FarmiSelect aria-label="Filtrar por motivo" value={reasonFilter} onChange={e=>setReasonFilter(e.target.value)}><option value="">Todos los motivos</option>{inventoryLossReasons.map(r=><option key={r}>{r}</option>)}</FarmiSelect></FarmiFilterField>
    <button className="secondary icon-btn" type="button" aria-label="Limpiar filtros" title="Limpiar filtros" onClick={()=>{setSearch('');setReasonFilter('');setMonth('');}}><RotateCcw size={16}/></button>
  </FarmiFilterBar>
  <div className="losses-search-row"><div className="search"><Search size={16}/><FarmiInput aria-label="Buscar pérdidas" value={search} onChange={e=>setSearch(e.target.value)} placeholder="Buscar producto, código, lote o pérdida"/></div><span className="losses-record-count">{filtered.length} de {all.length} registros</span><ListExportActions title="Pérdidas de inventario" rows={filtered} columns={[{title:'Fecha',value:r=>r.date},{title:'Producto',value:r=>r.productName},{title:'Lote',value:r=>r.loss.lotCode},{title:'Motivo',value:r=>r.loss.reason},{title:'Cantidad',value:r=>r.quantity},{title:'Costo pérdida',value:r=>r.loss.totalCost},{title:'Observación',value:r=>r.loss.note},{title:'Referencia',value:r=>r.loss.id}]}/></div>
  {search.trim()&&canRegister&&!uncertain&&<section className="losses-catalog-matches" aria-label="Productos del catálogo">
   <div className="losses-match-title"><strong>Productos del catálogo</strong><span>{catalogMatches.length} coincidencias · selecciona para registrar una baja</span></div>
   {catalogMatches.length? <><div className="losses-match-list">{catalogMatches.slice(0,5).map(p=><FarmiButton type="button" variant="secondary" className="losses-match-row" key={p.id} aria-label={'Registrar pérdida de '+p.name+' · '+(p.code||'Sin código')} onClick={()=>open(search,p)}><span><strong>{p.name}</strong><small>{[p.code,p.presentation,p.laboratory].filter(Boolean).join(' · ')}</small></span><span className="losses-match-meta">Stock: {p.stock}{lossProductIssue(p)&&<small>{lossProductIssue(p)}</small>}</span></FarmiButton>)}</div>{catalogMatches.length>5&&<FarmiButton variant="secondary" type="button" onClick={()=>open(search)}>Ver los {catalogMatches.length} productos</FarmiButton>}</>:<p className="helper">No se encontraron productos del catálogo para esta búsqueda.</p>}
  </section>}
  <div className="losses-list"><ListPagination {...page} position="top"/><div className="table-wrap losses-table-wrap" role="region" aria-label="Historial de pérdidas"><FarmiTable className="losses-table"><thead><tr><th>Fecha</th><th>Producto / lote</th><th>Motivo</th><th>Cantidad</th><th>Pérdida al costo</th><th>Observación / referencia</th></tr></thead><tbody>{page.rows.map(m=><tr key={m.id}><td>{new Date(m.date).toLocaleDateString('es-HN')}</td><td><strong className="losses-product-name">{m.productName}</strong><small>{m.loss.lotCode||'Sin lote'}</small></td><td><span className="losses-reason">{m.loss.reason}</span></td><td>{m.quantity}</td><td>{money(m.loss.totalCost)}</td><td>{m.loss.note}<small title={m.loss.id}>{m.loss.id}</small></td></tr>)}{!filtered.length&&<tr><td colSpan={6}><div className="losses-empty"><ClipboardList size={22}/><span>No hay pérdidas registradas para estos filtros.</span></div></td></tr>}</tbody></FarmiTable></div><ListPagination {...page}/></div>
  {show&&<div className="modal-backdrop" role="presentation"><section className="modal losses-dialog" role="dialog" aria-modal="true" aria-label="Registrar pérdida" style={{width:'min(640px, calc(100vw - 32px))'}}><div className="modal-head"><h2>Registrar pérdida</h2><FarmiButton variant="secondary" size="icon" className="icon-btn" type="button" aria-label="Cerrar" disabled={busy} onClick={()=>setShow(false)}><X size={18}/></FarmiButton></div>
   <div className="form-grid losses-dialog-fields"><div className="losses-full-field"><label>Buscar producto<FarmiInput autoFocus role="combobox" aria-label="Buscar producto para baja" aria-autocomplete="list" aria-expanded={showSuggestions} aria-controls={showSuggestions?resultsId:undefined} aria-activedescendant={showSuggestions&&currentHighlight>=0?resultsId+'-'+currentHighlight:undefined} autoComplete="off" value={productSearch} disabled={busy||uncertain} onChange={e=>{setProductSearch(e.target.value);chooseProduct('');candidatePage.setPage(1);}} onKeyDown={e=>{
    if(e.nativeEvent.isComposing||!showSuggestions||busy||uncertain)return;
    if(e.key==='ArrowDown'||e.key==='ArrowUp'){
     e.preventDefault();e.stopPropagation();if(!candidatePage.rows.length)return;
     const next=e.key==='ArrowDown'?Math.min(currentHighlight+1,candidatePage.rows.length-1):currentHighlight<0?candidatePage.rows.length-1:Math.max(currentHighlight-1,0);
     setHighlight(next);document.getElementById(resultsId+'-'+next)?.scrollIntoView({block:'nearest'});
    }else if(e.key==='Enter'&&!e.repeat){
     e.preventDefault();e.stopPropagation();
     const choice=currentHighlight>=0?candidatePage.rows[currentHighlight]:candidates.length===1?candidates[0]:undefined;
     if(choice)chooseProduct(String(choice.id));else if(candidatePage.rows.length){setHighlight(0);document.getElementById(resultsId+'-0')?.scrollIntoView({block:'nearest'});}
    }
   }} placeholder="Nombre, código, presentación, laboratorio o lote"/></label>
   {showSuggestions&&<div id={resultsId} className="losses-match-list losses-dialog-matches" role="listbox" aria-label="Productos encontrados">
    {candidatePage.rows.length?candidatePage.rows.map((p,index)=><FarmiButton type="button" variant="secondary" className="losses-match-row" key={p.id} role="option" id={resultsId+'-'+index} aria-selected={currentHighlight===index} data-keyboard-active={currentHighlight===index?true:undefined} disabled={busy||uncertain} tabIndex={-1} onMouseDown={e=>e.preventDefault()} onClick={()=>chooseProduct(String(p.id))}><span><strong>{p.name}</strong><small>{[p.code,p.presentation,p.laboratory].filter(Boolean).join(' · ')}</small></span><span className="losses-match-meta">Stock: {p.stock}{lossProductIssue(p)&&<small>{lossProductIssue(p)}</small>}</span></FarmiButton>):<p className="helper">No se encontraron productos. Prueba con otro nombre, código o lote.</p>}
   </div>}
   </div><label className="losses-full-field">Producto<FarmiSelect aria-label="Producto" value={productId} disabled={busy||uncertain} onChange={e=>chooseProduct(e.target.value)}><option value="">{candidates.length?'Seleccionar producto':'Sin resultados'}</option>{product&&!candidatePage.rows.some(p=>p.id===product.id)&&<option value={product.id}>{product.name}</option>}{candidatePage.rows.map(p=><option key={p.id} value={p.id}>{p.name} · {p.code} · Stock: {p.stock}{lossProductIssue(p)?' · '+lossProductIssue(p):''}</option>)}</FarmiSelect></label><div style={{gridColumn:'1/-1'}}><p className="helper" role="status">{candidates.length} productos encontrados. {candidates.length===0?'Revisa el código o nombre del producto.':'Selecciona el producto en la lista.'}</p>{candidatePage.pages>1&&<ListPagination {...candidatePage} pageSize={50} disabled={busy||uncertain}/>}</div>{productIssue&&<p className="form-error" role="alert" style={{gridColumn:'1/-1'}}>{productIssue}</p>}
   {tracked&&!productIssue&&<label>Lote<FarmiSelect aria-label="Lote" value={lotId} disabled={busy||uncertain} onChange={e=>{setLotId(e.target.value);setQty('');}}><option value="">Seleccionar lote</option>{productLots.map(l=><option key={l.id} value={l.id}>{l.lotCode} · {l.expiry} · {l.quantityRemaining} uds.</option>)}</FarmiSelect></label>}
   <label>Motivo<FarmiSelect aria-label="Motivo de pérdida" value={reason} disabled={busy||uncertain} onChange={e=>setReason(e.target.value as InventoryLossReason)}>{inventoryLossReasons.map(r=><option key={r}>{r}</option>)}</FarmiSelect></label><label>Cantidad en unidades base<FarmiInput type="number" min="1" step="1" value={qty} disabled={busy||uncertain} onChange={e=>setQty(e.target.value)}/></label><label>Vencimiento<FarmiInput readOnly value={expiry||'Sin fecha'}/></label><label>Costo por unidad<FarmiInput readOnly value={product?money(cost):'—'}/></label><label style={{gridColumn:'1/-1'}}>Observaciones<FarmiTextarea required maxLength={500} value={note} disabled={busy||uncertain} onChange={e=>setNote(e.target.value)}/></label></div>
   <div className="summary-line"><span>Pérdida al costo</span><strong>{plan?.ok?money(plan.movement.loss!.totalCost):'—'}</strong></div>{plan?.ok&&plan.movement.loss?.potentialSalesValue!==undefined&&<><div className="summary-line"><span>Valor potencial de venta</span><strong>{money(plan.movement.loss.potentialSalesValue)}</strong></div><div className="summary-line"><span>Margen potencial no obtenido</span><strong>{money(plan.movement.loss.potentialSalesValue-plan.movement.loss.totalCost)}</strong></div></>}<p className="helper">La baja no genera un gasto de caja ni asiento contable automático en esta versión.</p>
   {product&&!productIssue&&tracked&&!productLots.length&&<p role="alert" className="form-error">No hay lotes disponibles. Revisa la conciliación FEFO.</p>}{error?<p role="alert" className="form-error">{error}</p>:input&&qty&&note&&plan&&!plan.ok?<p role="alert" className="form-error">{plan.error}</p>:null}
   <div className="modal-actions"><FarmiButton variant="secondary" className="secondary" disabled={busy} type="button" onClick={()=>setShow(false)}>Cancelar</FarmiButton><FarmiButton variant="primary" type="button" className="primary" disabled={busy||uncertain||!canRegister||!plan?.ok} onClick={()=>void save()}>{busy?'Confirmando…':simulation?'Simular baja':'Autorizar baja'}</FarmiButton></div></section></div>}
 </section>;
}
