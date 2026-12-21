import {FarmiInput,FarmiSelect} from './FarmiFields';
import {FarmiButton} from './FarmiButton';
import {ProductPhoto} from './ProductPhoto';
import {CustomerSearchInput} from './CustomerSearchInput';
import {useEffect,useMemo,useRef,useState} from 'react';
import {Smartphone,Search,Plus,Minus,ShoppingCart,Trash2,ArrowRight,UsersRound} from 'lucide-react';
import type {Product,Customer} from '../domain/types';
import type {useOrderWorkspace,OrderDraft} from '../hooks/useSessionWorkspaces';
import {draftKey} from '../hooks/useSessionWorkspaces';
import {mobileOptions,mobileOrderItems,type MobileLine,type MobilePriceList} from '../services/mobileOrder';
import {orderAmounts} from '../services/printLayout';
import {WorkspaceStatus} from './WorkspaceStatus';
import {ListPagination,useListPagination} from './ListPagination';
const money=(n:number)=>new Intl.NumberFormat('es-HN',{style:'currency',currency:'HNL'}).format(n);
const norm=(s:string)=>s.normalize('NFD').replace(/[\u0300-\u036f]/g,'').trim().toLowerCase();
type Draft={customerId:string;priceList:MobilePriceList;lines:MobileLine[]};
const initial:Draft={customerId:'',priceList:'Precio de venta mayoreo',lines:[]};
const storageKey=(id:string)=>'farmi-mobile-draft:'+id;
const transferKey=(id:string)=>'farmi-mobile-transfer:'+id;
function loadPending(id:string){try{return localStorage.getItem(transferKey(id))??'';}catch{return '';}}
function loadDraft(id:string):Draft{try{const d=JSON.parse(localStorage.getItem(storageKey(id))||'null');if(!d||!Array.isArray(d.lines))return initial;return {customerId:typeof d.customerId==='string'?d.customerId:'',priceList:d.priceList==='Precio de venta 1'?'Precio de venta 1':'Precio de venta mayoreo',lines:d.lines.filter((l:MobileLine)=>Number.isFinite(l.productId)&&typeof l.unitId==='string'&&Number.isSafeInteger(l.qty)&&l.qty>0)};}catch{return initial;}}
export function FarmiMobile({userId,products,customers,workspace,remoteReady,onOpenOrders}:{userId:string;products:Product[];customers:Customer[];workspace:ReturnType<typeof useOrderWorkspace>;remoteReady:boolean;onOpenOrders:()=>void}){
 const [draft,setDraft]=useState<Draft>(()=>loadDraft(userId)),[query,setQuery]=useState(''),[customerQuery,setCustomerQuery]=useState(''),[customerPickerOpen,setCustomerPickerOpen]=useState(false),[category,setCategory]=useState(''),[tab,setTab]=useState<'catalog'|'cart'>('catalog'),[notice,setNotice]=useState(''),[error,setError]=useState(''),[pendingId,setPendingId]=useState(()=>loadPending(userId));
 const locked=useRef(false);
 useEffect(()=>{try{localStorage.setItem(storageKey(userId),JSON.stringify(draft));}catch{setError('No se pudo conservar el borrador en este navegador.');}},[userId,draft]);
 const catalog=useMemo(()=>products.filter(p=>!p.archivedAt&&p.itemType!=='Servicio'),[products]);
 const results=useMemo(()=>catalog.filter(p=>(!category||p.category===category)&&norm([p.name,p.code,p.laboratory,p.presentation,...(p.activeIngredients??[]),...(p.unitPresentations??[]).map(u=>u.barcode??'')].join(' ')).includes(norm(query))),[catalog,query,category]);
 const pagination=useListPagination(results,JSON.stringify([query,category]));
 const catalogGrid=useRef<HTMLDivElement>(null);
 const changePage=(page:number)=>{pagination.setPage(page);catalogGrid.current?.scrollIntoView({block:'start'});};
 const customer=customers.find(c=>c.active&&String(c.id)===draft.customerId);
 const activeCustomers=useMemo(()=>customers.filter(c=>c.active),[customers]);
 const plan=useMemo(()=>mobileOrderItems(products,draft.lines,draft.priceList),[products,draft.lines,draft.priceList]);
 const totals=orderAmounts(plan.items);
 const units=draft.lines.reduce((n,l)=>n+l.qty,0);
 const waiting=!!pendingId;
 const ready=remoteReady&&workspace.loaded&&workspace.status==='ready'&&!waiting;
 const prepareReason=waiting?'Esperando confirmación del borrador.':!remoteReady?'Espera a que Farmi termine de sincronizar.':workspace.status==='error'?'No se pudo sincronizar el espacio de pedidos.':!workspace.loaded||workspace.status!=='ready'?'Sincronizando pedidos…':!customer?'Selecciona un cliente activo para preparar el pedido.':plan.errors.length?'Revisa los productos, precios y existencias del pedido.':!plan.items.length?'Agrega al menos un producto al pedido.':'';
 useEffect(()=>{
  if(!pendingId||workspace.status!=='ready'||!workspace.confirmed||!workspace.value.drafts.some(d=>d.id===pendingId))return;
  if(!workspace.cloud){try{localStorage.setItem(draftKey(userId),JSON.stringify(workspace.value.drafts));}catch{setError('No se pudo guardar el espacio de pedidos local. El borrador móvil se conserva.');return;}}
  try{localStorage.removeItem(storageKey(userId));localStorage.removeItem(transferKey(userId));}catch{/* local storage may be unavailable */}
  setDraft(initial);setPendingId('');onOpenOrders();
 },[pendingId,workspace.status,workspace.cloud,workspace.confirmed,workspace.value.drafts,userId,onOpenOrders]);
 function setQuantity(productId:number,unitId:string,delta:number){
  if(waiting)return;setNotice('');setError('');
  const existing=draft.lines.find(l=>l.productId===productId&&l.unitId===unitId);
  const qty=(existing?.qty??0)+delta;
  const lines=draft.lines.filter(l=>!(l.productId===productId&&l.unitId===unitId));
  if(qty>0)lines.push({productId,unitId,qty});
  if(delta>0&&mobileOrderItems(products,lines,draft.priceList).errors.length){setError('Revisa el precio y la existencia disponible antes de agregar más unidades.');return;}
  setDraft(d=>({...d,lines}));
 }
 function chooseCustomer(c:Customer|null){if(waiting)return;setCustomerQuery(c?.name??'');setCustomerPickerOpen(false);setDraft(d=>({...d,customerId:c?String(c.id):'',priceList:c?.priceList==='Precio de venta 1'?'Precio de venta 1':c?.priceList==='Precio de venta mayoreo'?'Precio de venta mayoreo':d.priceList}));}
 function transfer(){
  if(locked.current||!ready||!customer||!plan.items.length||plan.errors.length)return;
  locked.current=true;setError('');
  const id='mobile-'+crypto.randomUUID();
  const order:OrderDraft={id,tabTitle:'Móvil · '+customer.name,customer:customer.name,customerRtn:customer.rtn??'',items:plan.items,priceList:draft.priceList};
  try{localStorage.setItem(transferKey(userId),id);}catch{/* current session still retains the pending identifier */}
  setPendingId(id);workspace.setValue(current=>({...current,drafts:[order,...current.drafts]}));
 }
 return <div className="content farmi-mobile-page">
 <div className="page-intro mobile-page-heading"><div><h2><Smartphone size={20} aria-hidden="true"/> Farmi Móvil</h2><p data-farmi-description="">Catálogo y preparación de pedidos</p></div><FarmiButton variant="secondary" type="button" className="secondary" onClick={onOpenOrders}><ShoppingCart size={16}/> Pedidos</FarmiButton></div>
 <WorkspaceStatus {...workspace}/>
 <section className="card mobile-customer" aria-label="Cliente y precios">
  <div className="mobile-field mobile-customer-picker"><label htmlFor="mobile-customer-query"><UsersRound size={15} aria-hidden="true"/> Cliente</label><CustomerSearchInput id="mobile-customer-query" customers={activeCustomers} query={customer?.name??customerQuery} open={customerPickerOpen&&!waiting} disabled={waiting} onOpenChange={setCustomerPickerOpen} onQueryChange={value=>{setCustomerQuery(value);setDraft(d=>({...d,customerId:''}));}} onSelect={chooseCustomer} placeholder="Buscar cliente por nombre, código o RTN"/></div>
  <div className="mobile-field"><label htmlFor="mobile-customer-rtn">RTN del cliente</label><FarmiInput id="mobile-customer-rtn" value={customer?.rtn??''} placeholder="RTN del cliente" readOnly/></div>
  <div className="mobile-field"><label htmlFor="mobile-price-list">Lista de precios</label><FarmiSelect id="mobile-price-list" value={draft.priceList} disabled={waiting} onChange={e=>setDraft(d=>({...d,priceList:e.target.value as MobilePriceList}))}><option>Precio de venta mayoreo</option><option>Precio de venta 1</option></FarmiSelect></div>
  {customer&&(customer.phone||customer.address)&&<small className="mobile-customer-info">{[customer.phone,customer.address].filter(Boolean).join(' · ')}</small>}
 </section>
 <div className="mobile-view-tabs" role="group" aria-label="Vista de Farmi Móvil"><button type="button" className={tab==='catalog'?'primary':'secondary'} aria-pressed={tab==='catalog'} onClick={()=>setTab('catalog')}><Search size={16}/> Catálogo</button><button type="button" className={tab==='cart'?'primary':'secondary'} aria-pressed={tab==='cart'} onClick={()=>setTab('cart')}><ShoppingCart size={16}/> Pedido ({units})</button></div>
 {error&&<p className="form-error" role="alert">{error}</p>}{notice&&<p role="status">{notice}</p>}
 {tab==='catalog'?<><div className="card mobile-search" aria-label="Filtros del catálogo"><div className="mobile-field"><label htmlFor="mobile-product-query">Buscar producto</label><div className="search mobile-search-control"><Search size={16} aria-hidden="true"/><FarmiInput id="mobile-product-query" value={query} onChange={e=>{setQuery(e.target.value);pagination.setPage(1);}} placeholder="Nombre, código, laboratorio…"/></div></div><div className="mobile-field"><label htmlFor="mobile-category">Categoría</label><FarmiSelect id="mobile-category" value={category} onChange={e=>{setCategory(e.target.value);pagination.setPage(1);}}><option value="">Todas</option>{[...new Set(catalog.map(p=>p.category).filter(Boolean))].sort().map(c=><option key={c}>{c}</option>)}</FarmiSelect></div></div><ListPagination {...pagination} setPage={changePage} position="top"/><div ref={catalogGrid} className="mobile-product-grid">{pagination.rows.map(p=><article className="card mobile-product" key={p.id}><div className="mobile-product-heading">{p.imageUrl&&<ProductPhoto productId={p.id} src={p.imageUrl} alt="" loading="lazy"/>}<div><strong>{p.name}</strong><small>{p.code} · {p.laboratory}</small><small>{p.stock} disponibles · {p.baseUnitName||p.presentation||'Unidad'}</small></div></div>{mobileOptions(p,draft.priceList).map(o=>{const qty=draft.lines.find(l=>l.productId===p.id&&l.unitId===o.id)?.qty??0;const used=draft.lines.filter(l=>l.productId===p.id).reduce((n,l)=>n+l.qty*(mobileOptions(p,draft.priceList).find(x=>x.id===l.unitId)?.units??1),0);return <div className="mobile-option" key={o.id}><div><small>{o.name}{o.units>1?' · '+o.units+' unidades':''}</small><strong>{money(o.price)}</strong></div><div className="mobile-stepper"><button type="button" className="icon-btn" disabled={waiting||qty===0} aria-label={'Quitar '+p.name+' '+o.name} onClick={()=>setQuantity(p.id,o.id,-1)}><Minus size={16}/></button><span>{qty}</span><button type="button" className="icon-btn" disabled={waiting||!Number.isFinite(o.price)||o.price<=0||used+o.units>p.stock} aria-label={'Agregar '+p.name+' '+o.name} onClick={()=>setQuantity(p.id,o.id,1)}><Plus size={16}/></button></div></div>;})}</article>)}</div>{!results.length&&<p className="muted">No hay productos para esta búsqueda.</p>}<ListPagination {...pagination} setPage={changePage} position="bottom"/></>:<section className="card mobile-cart"><div className="card-title mobile-cart-heading"><h3>Detalle del pedido</h3></div>{draft.lines.map(l=>{const p=products.find(x=>x.id===l.productId),o=p?mobileOptions(p,draft.priceList).find(x=>x.id===l.unitId):undefined;return <article className="mobile-cart-line" key={l.productId+':'+l.unitId}><div className="mobile-cart-product"><strong>{p?.name??'Producto no disponible'}</strong><small>{o?.name??'Presentación no disponible'} · {o?money(o.price):'—'} por presentación</small></div><strong className="mobile-line-total">{o?money(o.price*l.qty):'—'}</strong><div className="mobile-stepper"><button type="button" className="icon-btn" disabled={waiting} aria-label="Reducir cantidad" onClick={()=>setQuantity(l.productId,l.unitId,-1)}><Minus size={16}/></button><span>{l.qty}</span><button type="button" className="icon-btn" disabled={waiting} aria-label="Aumentar cantidad" onClick={()=>setQuantity(l.productId,l.unitId,1)}><Plus size={16}/></button><button type="button" className="icon-btn" disabled={waiting} aria-label="Eliminar línea" onClick={()=>setDraft(d=>({...d,lines:d.lines.filter(x=>x.productId!==l.productId||x.unitId!==l.unitId)}))}><Trash2 size={16}/></button></div></article>;})}{!draft.lines.length&&<p className="muted">Agrega productos desde el catálogo.</p>}{plan.errors.map((e,i)=><p key={i} className="form-error">{e}</p>)}<div className="mobile-totals"><span>Subtotal <strong>{money(totals.subtotal)}</strong></span><span>ISV <strong>{money(totals.taxTotal)}</strong></span><span>Total <strong>{money(totals.total)}</strong></span></div></section>}
 <div className="card mobile-order-footer"><div className="mobile-footer-summary"><small>{units} presentaciones · Total estimado</small><strong>{money(totals.total)}</strong></div><div className="mobile-prepare-actions">{workspace.status==='error'&&!workspace.loaded&&<FarmiButton variant="secondary" type="button" className="secondary" onClick={workspace.retryLoad}>Reintentar carga</FarmiButton>}<FarmiButton variant="primary" type="button" className="primary" disabled={!!prepareReason} aria-describedby={prepareReason?'mobile-prepare-reason':undefined} onClick={transfer}>{waiting?'Guardando borrador…':'Preparar pedido'} <ArrowRight size={16}/></FarmiButton></div>{prepareReason&&<p id="mobile-prepare-reason" className="mobile-prepare-reason" role="status">{prepareReason}</p>}</div>
 {waiting&&(workspace.status==='error'||(workspace.loaded&&workspace.status==='ready'&&!workspace.value.drafts.some(d=>d.id===pendingId)))&&<div className="form-error"><p>No se pudo verificar el borrador transferido. Las líneas del teléfono se conservan; revisa Pedidos y su historial antes de repetir.</p><FarmiButton variant="secondary" type="button" className="secondary" onClick={()=>{if(window.confirm('¿Has comprobado que este pedido no está guardado ni pendiente? Solo se desbloqueará el borrador local.')){try{localStorage.removeItem(transferKey(userId));}catch{}locked.current=false;setPendingId('');}}}>Desbloquear borrador</FarmiButton></div>}
 <p className="muted">El borrador móvil no reserva existencias. Revisa y guarda el pedido en el módulo Pedidos para confirmarlo. Los precios e inventario se consultan en la sesión actual; no se confirma una venta sin conexión.</p>
 </div>;
}
