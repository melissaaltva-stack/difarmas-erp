import {FarmiInput,FarmiSelect} from './FarmiFields';
import {FarmiButton} from './FarmiButton';
import {publishFloatingFeedback} from '../services/floatingAlerts';
import {FarmiTable} from './FarmiTable';
import {useEffect,useId,useMemo,useRef,useState} from 'react';
import {Barcode,Check,Plus,Trash2,AlertTriangle,ClipboardList,ArrowDown,ArrowUp,CheckCircle2,RotateCcw,Info,ScanLine,ShieldCheck,Pill} from 'lucide-react';
import './physical-inventory.css';
import type {Product,InventoryLot,InventoryMovement} from '../domain/types';
import {eligiblePhysicalProduct,findPhysicalBarcode,countLine,movementTokens,physicalLineIssue,type PhysicalCountLine} from '../services/physicalInventory';
import {ListPagination,useListPagination} from './ListPagination';
import {ListExportActions} from './ListExportActions';
import {inventorySearchText,rankInventorySearch} from '../services/inventorySearchText';
import {ProductPhoto} from './ProductPhoto';
const storageKey=(id:string)=>'farmi-physical-count:'+id;
function load(id:string):PhysicalCountLine[]{try{const rows=JSON.parse(localStorage.getItem(storageKey(id))||'[]');return Array.isArray(rows)?rows.filter(r=>r&&typeof r.key==='string'&&Number.isFinite(r.productId)&&Number.isSafeInteger(r.counted)&&r.counted>=0):[];}catch{return [];}}
type CountMatch=ReturnType<typeof findPhysicalBarcode>[number];
const matchKey=(m:CountMatch)=>JSON.stringify([m.product.id,m.units,m.label]);
const money=(n:number)=>new Intl.NumberFormat('es-HN',{style:'currency',currency:'HNL'}).format(n);
export function PhysicalInventory({userId,products,lots,fefoIds,movements,reservedProductIds,canApply,onApply}:{userId:string;products:Product[];lots:InventoryLot[];fefoIds:number[];movements:InventoryMovement[];reservedProductIds:number[];canApply:boolean;onApply:(lines:PhysicalCountLine[],note:string)=>Promise<boolean>}){
 const [lines,setLines]=useState<PhysicalCountLine[]>(()=>load(userId)),[barcode,setBarcode]=useState(''),[pending,setPending]=useState(false),[highlight,setHighlight]=useState(-1),[selected,setSelected]=useState(''),[lotId,setLotId]=useState(''),[filter,setFilter]=useState('all'),[note,setNote]=useState(''),[notice,setNotice]=useState(''),[error,setError]=useState(''),[busy,setBusy]=useState(false);
 const scanRef=useRef<HTMLInputElement>(null),lock=useRef(false),resultsId=useId();
 useEffect(()=>{try{localStorage.setItem(storageKey(userId),JSON.stringify(lines));}catch{setError('El navegador no pudo conservar el borrador local. Exporta el conteo antes de salir.');}},[userId,lines]);
 const catalog=useMemo(()=>products.filter(eligiblePhysicalProduct),[products]),tokens=useMemo(()=>movementTokens(movements),[movements]),fefo=useMemo(()=>new Set(fefoIds),[fefoIds]),reserved=useMemo(()=>new Set(reservedProductIds),[reservedProductIds]);
 const searchIndex=useMemo(()=>new Map(catalog.map(p=>[p.id,[p.name,p.code,p.category,p.laboratory,p.presentation].map(inventorySearchText)])),[catalog]);
 const exactMatches=useMemo(()=>[...new Map(findPhysicalBarcode(catalog,barcode).map(m=>[matchKey(m),m])).values()],[catalog,barcode]);
 // Exact barcode (including package barcodes) always retains its verified
 // multiplier. Text search is in base units; it never guesses a pack size.
 const uniqueMatches=useMemo(()=>!barcode.trim()?[]:exactMatches.length?exactMatches:rankInventorySearch(catalog,searchIndex,barcode).map(product=>({product,units:1,label:product.baseUnitName||'Unidad base'})),[catalog,searchIndex,barcode,exactMatches]);
 const visibleMatches=uniqueMatches.slice(0,6);
 const showResults=!pending&&Boolean(barcode.trim())&&visibleMatches.length>0;
 const active=highlight>=0&&highlight<visibleMatches.length?highlight:-1;
 const chosen=uniqueMatches.find(m=>matchKey(m)===selected);
 const product=chosen?.product;
 const productLots=product?lots.filter(l=>l.productId===product.id):[];
 const requiresLot=!!product&&(fefo.has(product.id)||productLots.length>0);
 const issue=(r:PhysicalCountLine)=>physicalLineIssue(r,products,lots,fefo,tokens,reserved);
 const rows=lines.map(r=>({...r,issue:issue(r),difference:r.counted-r.expected})),visible=rows.filter(r=>filter==='all'||(filter==='short'&&r.difference<0)||(filter==='over'&&r.difference>0)||(filter==='equal'&&r.difference===0)||(filter==='review'&&!!r.issue));
 const pagination=useListPagination(visible,filter);
 const applicable=rows.filter(r=>!r.issue&&r.difference!==0);
 function add(p:Product,units:number,lot?:InventoryLot){
  const next=countLine(p,tokens.get(p.id)??'',lot);
  const existing=lines.find(r=>r.key===next.key);
  if(existing&&(existing.expected!==next.expected||existing.movementToken!==next.movementToken)){setError('La existencia cambió desde el primer conteo. Elimina esa línea y vuelve a contar.');return false;}
  if(!Number.isSafeInteger((existing?.counted??0)+units)){setError('Cantidad demasiado alta.');return false;}
  setLines(current=>current.some(r=>r.key===next.key)?current.map(r=>r.key===next.key?{...r,counted:r.counted+units}:r):[...current,{...next,counted:units}]);setError('');setNotice('');publishFloatingFeedback('info','Conteo actualizado',p.name+' · '+units+' unidades agregadas.');return true;
 }
 function clearScan(){setBarcode('');setPending(false);setHighlight(-1);setSelected('');setLotId('');scanRef.current?.focus();}
 function chooseMatch(match:CountMatch){
  if(busy||pending)return;
  setError('');setNotice('');setHighlight(-1);
  if(fefo.has(match.product.id)||lots.some(l=>l.productId===match.product.id)){
   setPending(true);setSelected(matchKey(match));setLotId('');return;
  }
  if(add(match.product,match.units))clearScan();
 }
 function scan(){
  if(busy||pending)return;
  setError('');setNotice('');
  if(!uniqueMatches.length){setError('Código no encontrado. Busca por nombre o código.');return;}
  if(active>=0){chooseMatch(visibleMatches[active]);return;}
  if(uniqueMatches.length===1){chooseMatch(uniqueMatches[0]);return;}
  if(exactMatches.length>1){setPending(true);setSelected('');setLotId('');return;}
  setError('Selecciona un producto de los resultados con las flechas y Enter o con un clic.');
 }
 function completeScan(){
  if(busy||!chosen)return;
  const lot=productLots.find(l=>l.id===lotId);
  if(requiresLot&&!lot){setError('Selecciona el lote del producto.');return;}
  if(add(chosen.product,chosen.units,requiresLot?lot:undefined))clearScan();
 }
 async function apply(){if(lock.current||!canApply||!applicable.length||!note.trim())return;if(applicable.length>250){setError('Máximo 250 diferencias por aplicación. Exporta el conteo y divide la revisión.');return;}if(!window.confirm('¿Aplicar '+applicable.length+' diferencias conciliables? Los registros que requieren revisión se conservarán sin cambios.'))return;lock.current=true;setBusy(true);setError('');setNotice('');try{const saved=await onApply(applicable,note);if(!saved){setError('No se confirmó el ajuste. Verifica la sincronización y vuelve a revisar las existencias.');return;}const done=new Set(applicable.map(r=>r.key));setLines(current=>current.filter(r=>!done.has(r.key)));setNotice('');setNote('');}catch{setError('No se confirmó el ajuste. Revisa el historial antes de repetir.');}finally{lock.current=false;setBusy(false);}}
 return <section className="card physical-inventory physical-count-page"><header className="physical-page-header"><div className="physical-page-title"><span className="physical-title-icon"><Barcode size={22}/></span><div><h3>Inventario físico inteligente</h3><p data-farmi-description="">Conteo de unidades y conciliación de existencias</p></div></div><div className="physical-header-actions"><span className="physical-local-status"><span/>Borrador local</span><FarmiButton variant="secondary" type="button" className="secondary" disabled={busy||!lines.length} onClick={()=>{if(window.confirm('¿Descartar el conteo actual sin modificar existencias?')){setLines([]);setNotice('');setError('');clearScan();}}}><RotateCcw size={15}/> Nuevo conteo</FarmiButton></div></header>
 <div className="physical-controls"><div className="physical-entry-panel"><h4><ScanLine size={17}/> Buscar o escanear producto</h4><form onSubmit={e=>{e.preventDefault();scan();}}><label>Nombre o código de barras<div className="physical-input-icon"><Barcode size={17} aria-hidden="true"/><FarmiInput ref={scanRef} value={barcode} role="combobox" aria-label="Buscar o escanear producto" aria-autocomplete="list" aria-expanded={showResults} aria-controls={showResults?resultsId:undefined} aria-activedescendant={showResults&&active>=0?resultsId+'-'+active:undefined} autoComplete="off" onChange={e=>{setBarcode(e.target.value);setPending(false);setHighlight(-1);setSelected('');setLotId('');setError('');}} onKeyDown={e=>{
 if(e.nativeEvent.isComposing)return;
 if(e.key==='Escape'&&barcode){e.preventDefault();e.stopPropagation();clearScan();setError('');}
 else if(e.key==='ArrowDown'&&showResults){e.preventDefault();setHighlight(v=>v<visibleMatches.length-1?v+1:0);}
 else if(e.key==='ArrowUp'&&showResults){e.preventDefault();setHighlight(v=>v>0?v-1:visibleMatches.length-1);}
 }} placeholder="Escanea o busca por nombre o código" disabled={busy}/></div></label><FarmiButton variant="primary" type="submit" className="primary" disabled={busy||pending||!barcode.trim()}><Plus size={16}/> Contar</FarmiButton></form>
 {showResults&&<div className="results card physical-search-results" id={resultsId} role="listbox" aria-label="Productos encontrados">{visibleMatches.map((m,index)=><div className="pos-result-row" key={matchKey(m)}><button type="button" id={resultsId+'-'+index} role="option" aria-selected={active===index} aria-label={'Contar '+m.product.name+' · '+m.product.code+' · '+m.label} tabIndex={-1} className="pos-result-add" data-keyboard-active={active===index||undefined} disabled={busy} onMouseDown={e=>e.preventDefault()} onClick={()=>chooseMatch(m)}>{m.product.imageUrl?<ProductPhoto productId={m.product.id} src={m.product.imageUrl} alt="" loading="lazy" decoding="async" className="physical-result-thumbnail"/>:<span className="physical-result-thumbnail" aria-hidden="true"><Pill size={20}/></span>}<span className="pos-result-copy"><strong>{m.product.name}</strong><small>{[m.product.code,m.product.presentation,m.product.laboratory].filter(Boolean).join(' · ')} · {m.units} {m.units===1?'unidad':'unidades'} al contar</small></span><b>Stock: {m.product.stock}</b></button></div>)}</div>}
 {!pending&&barcode.trim()&&uniqueMatches.length>6&&<p className="physical-search-hint">Escribe más caracteres para afinar los {uniqueMatches.length} resultados.</p>}
 {!pending&&barcode.trim()&&!uniqueMatches.length&&<p className="physical-search-hint" role="status">No se encontraron productos.</p>}
 {pending&&<div className="physical-scan-resolution"><p role="status">{!chosen&&uniqueMatches.length>1?'El código coincide con varios productos o presentaciones. Selecciona la opción correcta.':chosen?'Producto escaneado: '+chosen.product.name:'El producto ya no está disponible. Vuelve a escanear.'}</p><div className="physical-manual">
 {exactMatches.length>1&&<label>Producto<FarmiSelect value={selected} onChange={e=>{setSelected(e.target.value);setLotId('');}} disabled={busy}><option value="">Seleccionar coincidencia</option>{uniqueMatches.map(m=><option key={matchKey(m)} value={matchKey(m)}>{m.product.name} · {m.product.code} · {m.label}</option>)}</FarmiSelect></label>}
 {requiresLot&&<label>Lote<FarmiSelect value={lotId} onChange={e=>setLotId(e.target.value)} disabled={busy}><option value="">Seleccionar lote</option>{productLots.map(l=><option key={l.id} value={l.id}>{l.lotCode} · {l.expiry}</option>)}</FarmiSelect></label>}
 <FarmiButton variant="primary" type="button" className="primary" disabled={busy||!product||(requiresLot&&!productLots.some(l=>l.id===lotId))} onClick={completeScan}><Plus size={15}/> Agregar al conteo</FarmiButton><FarmiButton type="button" variant="secondary" className="secondary" disabled={busy} onClick={()=>{clearScan();setError('');}}>Cancelar</FarmiButton></div>{requiresLot&&!productLots.length&&<p role="alert">No hay lotes registrados para este producto. Revisa el inventario antes de continuar.</p>}</div>}
 </div></div>
 <div className="physical-metrics">{[{name:'Contados',value:lines.length,id:'all',Icon:ClipboardList},{name:'Faltantes',value:rows.filter(r=>r.difference<0).length,id:'short',Icon:ArrowDown},{name:'Sobrantes',value:rows.filter(r=>r.difference>0).length,id:'over',Icon:ArrowUp},{name:'Conciliados',value:rows.filter(r=>r.difference===0).length,id:'equal',Icon:CheckCircle2},{name:'Revisión requerida',value:rows.filter(r=>r.issue).length,id:'review',Icon:AlertTriangle}].map(x=><button type="button" key={x.id} className={'physical-metric physical-metric-'+x.id+(filter===x.id?' is-selected':'')} aria-pressed={filter===x.id} onClick={()=>setFilter(x.id)}><span className="physical-metric-icon"><x.Icon size={17}/></span><span className="physical-metric-copy"><small>{x.name}</small><strong>{x.value}</strong></span></button>)}</div>
 {error&&<p className="form-error" role="alert">{error}</p>}{notice&&<p className="settings-notice" role="status">{notice}</p>}
 <div className="physical-table-heading"><div><h4>Registros del conteo</h4><span>{visible.length} de {lines.length} registros</span></div><ListExportActions title="Conteo físico" rows={visible} columns={[{title:'Código',value:r=>r.code},{title:'Producto',value:r=>r.name},{title:'Lote',value:r=>r.lotLabel??''},{title:'Unidad',value:r=>r.unit},{title:'Sistema al contar',value:r=>r.expected},{title:'Conteo físico',value:r=>r.counted},{title:'Diferencia',value:r=>r.difference},{title:'Valor al costo estimado',value:r=>r.difference*r.cost},{title:'Revisión',value:r=>r.issue}]}/></div>
 <ListPagination {...pagination} position="top"/><div className="table-wrap physical-count-table"><FarmiTable><thead><tr><th>Producto / lote</th><th>Sistema al contar</th><th>Conteo físico</th><th>Diferencia</th><th>Valor al costo</th><th>Estado</th><th>Acciones</th></tr></thead><tbody>{pagination.rows.map(r=><tr key={r.key}><td><strong>{r.name}</strong><small>{r.code} · {r.unit}{r.lotLabel?' · '+r.lotLabel:''}</small></td><td>{r.expected}</td><td><FarmiInput aria-label={'Conteo de '+r.name} type="number" min="0" step="1" value={r.counted} disabled={busy} onChange={e=>{const value=Number(e.target.value);if(Number.isSafeInteger(value)&&value>=0)setLines(current=>current.map(l=>l.key===r.key?{...l,counted:value}:l));}}/></td><td><span className={'physical-difference '+(r.difference<0?'is-short':r.difference>0?'is-over':'is-equal')}>{r.difference>0?'+':''}{r.difference}</span></td><td>{money(r.difference*r.cost)}</td><td>{r.issue?<span className="physical-warning"><AlertTriangle size={14}/>{r.issue}</span>:<span className={'physical-row-state '+(r.difference<0?'is-short':r.difference>0?'is-over':'is-equal')}>{r.difference===0?'Conciliado':r.difference<0?'Faltante':'Sobrante'}</span>}</td><td><FarmiButton variant="danger" size="icon" type="button" className="icon-btn" disabled={busy} title="Quitar línea del conteo" aria-label={'Quitar '+r.name} onClick={()=>setLines(current=>current.filter(l=>l.key!==r.key))}><Trash2 size={15}/></FarmiButton></td></tr>)}{!visible.length&&<tr><td colSpan={7}><div className="physical-empty"><ClipboardList size={25}/><strong>{lines.length?'Sin registros para este filtro.':'Sin registros en el conteo.'}</strong><span>{lines.length?'Selecciona otro indicador para consultar el conteo.':'Busca por nombre o escanea un código de barras para comenzar.'}</span></div></td></tr>}</tbody></FarmiTable></div><ListPagination {...pagination} position="bottom"/>
 <section className="physical-reconcile"><div className="physical-reconcile-heading"><h4><ShieldCheck size={17}/> Conciliación de existencias</h4><span>{applicable.length} diferencias aplicables</span></div><div className="physical-confirm"><label>Motivo del ajuste<FarmiInput maxLength={500} value={note} onChange={e=>setNote(e.target.value)} disabled={busy} placeholder="Motivo obligatorio para aplicar diferencias"/></label><FarmiButton variant="primary" type="button" className="primary" disabled={busy||!canApply||!applicable.length||!note.trim()} onClick={()=>void apply()}><Check size={16}/>{busy?'Confirmando…':'Aplicar diferencias ('+applicable.length+')'}</FarmiButton></div>
 <p className="physical-info"><Info size={16}/><span>Borrador local por usuario. Cuenta únicamente unidades disponibles, excluyendo pedidos reservados; no se presupone que los productos no contados tengan existencia cero. Los ajustes requieren administrador y confirmación de sincronización. Lotes, fraccionamientos, reservas y cambios concurrentes deben revisarse manualmente. Las líneas aplicadas quedan en el historial de movimientos.</span></p></section></section>;
}
