import {ListPagination} from './ListPagination';
import {FarmiInput,FarmiSelect} from './FarmiFields';
import {FarmiButton} from './FarmiButton';
import {createContext,useContext,useEffect,useId,useLayoutEffect,useMemo,useRef,useState,type ReactNode,type PointerEvent as ReactPointerEvent} from 'react';
import {Flag,Search,Pencil,BellRing,CalendarClock,X,Clock,Settings2,ChevronRight} from 'lucide-react';
import type {Product} from '../domain/types';
import {selectUpcomingExpiryProducts,type SalesPriority} from '../services/salesPriorityService';
const PriorityContext=createContext<ReadonlyMap<number,SalesPriority>>(new Map());
const PriorityReadyContext=createContext(false);
type TickerSettings={enabled:boolean;days:30|60|90|120;speed:'slow'|'normal'|'fast';order:'expiry'|'stock'|'name';hoverPause:boolean};
const defaultTicker:TickerSettings={enabled:true,days:120,speed:'normal',order:'expiry',hoverPause:true};
const TickerContext=createContext<{settings:TickerSettings;save:(value:TickerSettings)=>boolean}>({settings:defaultTicker,save:()=>false});
function readTicker(key:string):TickerSettings{
 try{
  const v=JSON.parse(localStorage.getItem(key)??'null');if(!v||typeof v!=='object')return defaultTicker;
  return {enabled:typeof v.enabled==='boolean'?v.enabled:true,days:[30,60,90,120].includes(v.days)?v.days:120,speed:['slow','normal','fast'].includes(v.speed)?v.speed:'normal',order:['expiry','stock','name'].includes(v.order)?v.order:'expiry',hoverPause:typeof v.hoverPause==='boolean'?v.hoverPause:true};
 }catch{return defaultTicker;}
}
export function SalesPriorityProvider({items,ready,children,userId}:{items:SalesPriority[];ready:boolean;children:ReactNode;userId:string}){
 const index=useMemo(()=>new Map(items.map(p=>[p.product.id,p])),[items]);
 const key='farmi.expiry-ticker.v1:'+userId;
 const [settings,setSettings]=useState<TickerSettings>(()=>readTicker(key));
 const save=(value:TickerSettings)=>{try{localStorage.setItem(key,JSON.stringify(value));}catch{return false;}setSettings(value);return true;};
 return <TickerContext.Provider value={{settings,save}}><PriorityReadyContext.Provider value={ready}><PriorityContext.Provider value={index}>{children}</PriorityContext.Provider></PriorityReadyContext.Provider></TickerContext.Provider>;
}
const label=(p:SalesPriority)=>p.rank<=2?'Vence en '+p.daysRemaining+' d':p.rank===3?'Prioridad comercial':p.rank===4?'Rotación / stock':'Promoción';
export function SalesPriorityMark({productId}:{productId:number}){
 const p=useContext(PriorityContext).get(productId);
 return p?<span className={'sales-priority-mark priority-'+p.rank} title={p.reasons.map(r=>r.text).join(' · ')}><Flag size={12} aria-hidden="true"/>{label(p)}</span>:null;
}
export function SalesExpiryTicker({onSearch,focusSearch}:{onSearch:(value:string)=>void;focusSearch:()=>void}){
 const index=useContext(PriorityContext),ready=useContext(PriorityReadyContext);
 const {settings,save}=useContext(TickerContext);
 const [draft,setDraft]=useState(settings),[storageError,setStorageError]=useState(false),[configOpen,setConfigOpen]=useState(false),[hovered,setHovered]=useState(false);
 const dialog=useRef<HTMLDialogElement>(null),titleId=useId(),keyboardSave=useRef(false);
 const items=useMemo(()=>{
  const list=selectUpcomingExpiryProducts(index.values(),Infinity).filter(p=>p.daysRemaining<=settings.days);
  if(settings.order==='stock')list.sort((a,b)=>b.available-a.available||a.daysRemaining-b.daysRemaining||a.product.id-b.product.id);
  if(settings.order==='name')list.sort((a,b)=>a.product.name.localeCompare(b.product.name,'es')||a.daysRemaining-b.daysRemaining||a.product.id-b.product.id);
  return settings.enabled?list:[];
 },[index,settings.days,settings.order,settings.enabled]);
 const identity=items.map(item=>item.product.id).join(',');
 const pixelsPerSecond=settings.speed==='slow'?35:settings.speed==='fast'?100:65;
 const drag=useRef<{pointerId:number;startX:number;startY:number;left:number;top:number}|null>(null);
 function placeConfig(left:number,top:number){
  const el=dialog.current;if(!el?.open)return;
  const rect=el.getBoundingClientRect(),edge=8;
  el.style.inset='auto';el.style.margin='0';
  el.style.left=Math.max(edge,Math.min(left,window.innerWidth-rect.width-edge))+'px';
  el.style.top=Math.max(edge,Math.min(top,window.innerHeight-rect.height-edge))+'px';
 }
 function beginConfigDrag(e:ReactPointerEvent<HTMLElement>){
  if(e.button!==0||!e.isPrimary||(e.target as Element).closest('button,input,select,textarea,a'))return;
  const el=dialog.current;if(!el?.open)return;
  const rect=el.getBoundingClientRect();
  drag.current={pointerId:e.pointerId,startX:e.clientX,startY:e.clientY,left:rect.left,top:rect.top};
  e.currentTarget.setPointerCapture(e.pointerId);e.preventDefault();
 }
 function moveConfigDrag(e:ReactPointerEvent<HTMLElement>){
  const d=drag.current;if(!d||d.pointerId!==e.pointerId)return;
  placeConfig(d.left+e.clientX-d.startX,d.top+e.clientY-d.startY);
 }
 function endConfigDrag(e:ReactPointerEvent<HTMLElement>){
  if(drag.current?.pointerId!==e.pointerId)return;
  drag.current=null;
  if(e.currentTarget.hasPointerCapture(e.pointerId))e.currentTarget.releasePointerCapture(e.pointerId);
 }
 useEffect(()=>{
  if(!configOpen)return;
  const resize=()=>{const el=dialog.current;if(el?.open&&el.style.left){const rect=el.getBoundingClientRect();placeConfig(rect.left,rect.top);}};
  window.addEventListener('resize',resize);
  return()=>window.removeEventListener('resize',resize);
 },[configOpen]);
 const openSettings=()=>{
  const el=dialog.current;if(!el||el.open)return;
  drag.current=null;keyboardSave.current=false;
  for(const name of ['inset','margin','left','top'])el.style.removeProperty(name);
  setDraft({...settings});setStorageError(false);setHovered(false);setConfigOpen(true);el.showModal();
 };
 const closeSettings=()=>dialog.current?.close();
 const viewport=useRef<HTMLDivElement>(null),track=useRef<HTMLDivElement>(null),group=useRef<HTMLDivElement>(null);
 const count=items.length;
 useLayoutEffect(()=>{
  const v=viewport.current,t=track.current,g=group.current;if(!v||!t||!g||count<2)return;
  const measure=()=>{t.style.setProperty('--expiry-viewport-width',v.clientWidth+'px');const width=g.getBoundingClientRect().width;t.style.setProperty('--expiry-duration',Math.max(1,width/pixelsPerSecond)+'s');};
  measure();
  const observer=typeof ResizeObserver==='undefined'?null:new ResizeObserver(measure);
  observer?.observe(v);observer?.observe(g);
  return()=>observer?.disconnect();
 },[identity,count,pixelsPerSecond]);
 function moveTo(button:HTMLButtonElement){
  const v=viewport.current,t=track.current,g=group.current;if(!v||!t||!g)return;
  const animation=t.getAnimations()[0],duration=animation?.effect?.getTiming().duration;
  const width=g.getBoundingClientRect().width;
  if(animation&&typeof duration==='number'&&width>0){v.scrollLeft=0;animation.currentTime=button.offsetLeft/width*duration;}
  else v.scrollLeft=button.offsetLeft;
 }
 function next(){
  const v=viewport.current,t=track.current,g=group.current;if(!v||!t||!g)return;
  const buttons=Array.from(g.querySelectorAll<HTMLButtonElement>('button'));
  const animation=t.getAnimations()[0],duration=animation?.effect?.getTiming().duration;
  const width=g.getBoundingClientRect().width;
  const position=animation&&typeof duration==='number'&&duration>0&&typeof animation.currentTime==='number'?((animation.currentTime%duration)/duration)*width:v.scrollLeft;
  const target=buttons.find(b=>b.offsetLeft>position+2)??buttons[0];if(target)moveTo(target);
 }
 const message=!settings.enabled?'Banda desactivada':!ready?'Verificando vencimientos…':'Sin vencimientos verificables en los próximos '+settings.days+' días';
 const renderItems=(duplicate=false)=>items.map(item=>{
  const name=item.product.name,days=item.daysRemaining;
  return <button key={item.product.id} type="button" className="sales-expiry-ticker-product" tabIndex={duplicate?-1:undefined} title={name+' · Vence en '+days+' días. Localizar producto'} aria-label={'Localizar '+name+'; vence en '+days+' días'} onMouseDown={duplicate?e=>e.preventDefault():undefined} onFocus={duplicate?undefined:e=>{if(e.currentTarget.matches(':focus-visible'))moveTo(e.currentTarget);}} onClick={()=>onSearch(item.product.code||name)}><span className="sales-expiry-ticker-name">{name}</span><span className="sales-expiry-ticker-days">{days} {days===1?'día':'días'}</span></button>;
 });
 return <div className={'sales-expiry-ticker'+(!count?' is-empty':'')} role="region" aria-label="Próximos vencimientos" data-paused={configOpen} data-hover-pause={settings.hoverPause} data-hovered={hovered} data-moving={count>1} onKeyDown={event=>{if(event.key==='Escape'&&!dialog.current?.open&&!event.defaultPrevented){event.preventDefault();event.stopPropagation();focusSearch();}}}>
  <span className="sales-expiry-ticker-label"><Clock size={13} aria-hidden="true"/><span>Vence pronto</span></span>
  {count>0?<div className="sales-expiry-ticker-viewport" ref={viewport} onPointerMove={event=>{if(event.pointerType==='mouse'&&!dialog.current?.open)setHovered(true);}} onPointerLeave={()=>setHovered(false)}><div className="sales-expiry-ticker-track" ref={track} key={identity}><div className="sales-expiry-ticker-group" ref={group}>{renderItems()}</div>{count>1&&<div className="sales-expiry-ticker-group sales-expiry-ticker-copy" aria-hidden="true">{renderItems(true)}</div>}</div></div>:<span className="sales-expiry-ticker-empty" title={message}>{message}</span>}
  <div className="sales-expiry-ticker-actions"><button type="button" className="sales-expiry-ticker-action" aria-label="Configurar banda de vencimientos" title="Configurar banda" aria-haspopup="dialog" onClick={openSettings}><Settings2 size={15} aria-hidden="true"/></button>{count>1&&<button type="button" className="sales-expiry-ticker-action" aria-label="Siguiente vencimiento" onClick={next}><ChevronRight size={15}/></button>}</div>
  <dialog ref={dialog} className="sales-expiry-dialog sales-expiry-config-dialog" aria-labelledby={titleId} onClose={()=>{drag.current=null;setHovered(false);setConfigOpen(false);}} onClick={e=>{if(e.target!==e.currentTarget)return;const rect=e.currentTarget.getBoundingClientRect();if(e.clientX<rect.left||e.clientX>rect.right||e.clientY<rect.top||e.clientY>rect.bottom)closeSettings();}}>
   <header className="sales-expiry-header sales-expiry-config-drag" onPointerDown={beginConfigDrag} onPointerMove={moveConfigDrag} onPointerUp={endConfigDrag} onPointerCancel={endConfigDrag} onLostPointerCapture={()=>{drag.current=null;}}><div><Settings2 size={19} aria-hidden="true"/><h3 id={titleId}>Configuración de banda</h3></div><FarmiButton variant="secondary" size="icon" type="button" className="icon-button" aria-label="Cerrar configuración de banda" onClick={closeSettings}><X size={18}/></FarmiButton></header>
   <form className="sales-expiry-config-form" onSubmit={e=>{e.preventDefault();const viaKeyboard=keyboardSave.current;keyboardSave.current=false;if(save(draft)){closeSettings();if(viaKeyboard)focusSearch();}else setStorageError(true);}}>
    <label className="sales-expiry-config-check"><FarmiInput type="checkbox" checked={draft.enabled} onChange={e=>setDraft(v=>({...v,enabled:e.target.checked}))}/> Mostrar productos en la banda</label>
    <label>Anticipación de vencimiento<FarmiSelect aria-label="Anticipación de vencimiento" value={draft.days} onChange={e=>setDraft(v=>({...v,days:Number(e.target.value) as TickerSettings['days']}))}>{[30,60,90,120].map(days=><option key={days} value={days}>{days} días</option>)}</FarmiSelect></label>
    <label>Velocidad de desplazamiento<FarmiSelect aria-label="Velocidad de desplazamiento" value={draft.speed} onChange={e=>setDraft(v=>({...v,speed:e.target.value as TickerSettings['speed']}))}><option value="slow">Lenta</option><option value="normal">Normal</option><option value="fast">Rápida</option></FarmiSelect></label>
    <label>Orden de productos<FarmiSelect aria-label="Orden de productos" value={draft.order} onChange={e=>setDraft(v=>({...v,order:e.target.value as TickerSettings['order']}))}><option value="expiry">Vencimiento más próximo</option><option value="stock">Mayor existencia</option><option value="name">Orden alfabético</option></FarmiSelect></label>
    <label className="sales-expiry-config-check"><FarmiInput type="checkbox" checked={draft.hoverPause} onChange={e=>setDraft(v=>({...v,hoverPause:e.target.checked}))}/> Pausar al colocar el cursor sobre la banda</label>
    {storageError&&<p role="alert" className="form-error">No se pudo guardar la preferencia en este navegador.</p>}
    <div className="sales-expiry-config-footer"><FarmiButton variant="secondary" type="button" className="secondary" onClick={()=>setDraft({...defaultTicker})}>Restablecer</FarmiButton><FarmiButton variant="secondary" type="button" className="secondary" onClick={closeSettings}>Cancelar</FarmiButton><FarmiButton variant="primary" type="submit" className="primary" data-farmi-enter-default="true" onClick={event=>{keyboardSave.current=event.detail===0;}}>Guardar cambios</FarmiButton></div>
   </form>
  </dialog>
 </div>;
}
export function SalesExpiryReminder({onSearch}:{onSearch:(value:string)=>void}){
 const index=useContext(PriorityContext);
 const ref=useRef<HTMLDialogElement>(null),id=useId();
 const [range,setRange]=useState<'all'|'30'|'60'|'90'|'120'>('all'),[query,setQuery]=useState('');
 const rows=useMemo(()=>Array.from(index.values()).flatMap(p=>p.expiringLots.map(lot=>({product:p.product,lot}))).sort((a,b)=>a.lot.daysRemaining-b.lot.daysRemaining||a.product.name.localeCompare(b.product.name,'es')||a.lot.key.localeCompare(b.lot.key)),[index]);
 const counts=[rows.filter(r=>r.lot.daysRemaining<=30).length,rows.filter(r=>r.lot.daysRemaining>30&&r.lot.daysRemaining<=60).length,rows.filter(r=>r.lot.daysRemaining>60&&r.lot.daysRemaining<=90).length,rows.filter(r=>r.lot.daysRemaining>90&&r.lot.daysRemaining<=120).length];
 const productCount=new Set(rows.map(r=>r.product.id)).size;
 const shown=rows.filter(({product,lot})=>(range==='all'||(range==='30'?lot.daysRemaining<=30:range==='60'?lot.daysRemaining>30&&lot.daysRemaining<=60:range==='90'?lot.daysRemaining>60&&lot.daysRemaining<=90:lot.daysRemaining>90&&lot.daysRemaining<=120))&&[product.name,product.code,lot.lotCode].join(' ').toLocaleLowerCase('es').includes(query.trim().toLocaleLowerCase('es')));
 const close=()=>ref.current?.close();
 const open=()=>{setRange('all');setQuery('');ref.current?.showModal();};
 return <div className="sales-expiry-control">
  <button type="button" className={'sales-expiry-trigger'+(counts[0]?' has-urgent':'')} aria-haspopup="dialog" onClick={open} title={productCount+' productos próximos a vencer'}><BellRing size={16} aria-hidden="true"/><span>Por vencer</span><span className="sales-expiry-count farmi-button-count">{productCount}</span></button>
  <dialog ref={ref} className="sales-expiry-dialog" aria-labelledby={id} onClick={e=>{if(e.target===e.currentTarget)close();}}>
   <header className="sales-expiry-header"><div><CalendarClock size={20} aria-hidden="true"/><h3 id={id}>Productos próximos a vencer</h3></div><FarmiButton variant="secondary" size="icon" type="button" className="icon-button" aria-label="Cerrar recordatorio" onClick={close}><X size={18}/></FarmiButton></header>
   <div className="sales-expiry-summary">{productCount} productos · {rows.length} registros de vencimiento</div>
    <div className="sales-expiry-ranges" aria-label="Filtrar por vencimiento">
    {([{key:'30',text:'1–30 días',count:counts[0]},{key:'60',text:'31–60 días',count:counts[1]},{key:'90',text:'61–90 días',count:counts[2]},{key:'120',text:'91–120 días',count:counts[3]}] as const).map(r=><button type="button" key={r.key} className={'sales-expiry-range range-'+r.key} aria-pressed={range===r.key} onClick={()=>setRange(v=>v===r.key?'all':r.key)}><span>{r.text}</span><strong>{r.count}</strong><small>lotes</small></button>)}
   </div>
   <div className="sales-expiry-filter"><Search size={16} aria-hidden="true"/><FarmiInput aria-label="Buscar en próximos a vencer" placeholder="Buscar producto, código o lote" value={query} onChange={e=>setQuery(e.target.value)}/><FarmiButton variant="secondary" type="button" className="secondary" onClick={()=>{setRange('all');setQuery('');}}>Ver todos</FarmiButton></div>

   <div className="sales-expiry-list">
    {shown.map(({product,lot})=><div className="sales-expiry-item" key={product.id+':'+lot.key}><div><strong>{product.name}</strong><small>{product.code} · {lot.lotCode?'Lote: '+lot.lotCode:'Sin lote registrado'} · {lot.quantity} unidades disponibles</small><small className={'sales-expiry-days'+(lot.daysRemaining<=30?' urgent':'')}>Vence en {lot.daysRemaining} {lot.daysRemaining===1?'día':'días'} · {lot.expiry.split('-').reverse().join('/')}{lot.source==='product'?' · Ficha de producto':''}</small></div><button type="button" className="icon-button" aria-label={'Buscar '+product.name} title="Localizar producto" onClick={()=>{close();onSearch(product.code||product.name);}}><Search size={17}/></button></div>)}
    {!shown.length&&<p className="muted">No hay productos próximos a vencer para este filtro.</p>}
   </div>
   <p className="sales-priority-disclaimer">Solo existencias vigentes verificables. Antes de dispensar, confirma el lote y que su vigencia cubra el tratamiento o uso previsto. No es una recomendación clínica.</p>
  </dialog>
 </div>;
}
export function SalesPriorityManager({products,canManage,onEdit}:{products:Product[];canManage:boolean;onEdit:(p:Product)=>void}){
 const index=useContext(PriorityContext),[query,setQuery]=useState(''),[onlyPriority,setOnlyPriority]=useState(false),[page,setPage]=useState(0);
 const filtered=products.filter(p=>p.itemType!=='Servicio'&&p.itemType!=='Insumo'&&(!onlyPriority||index.has(p.id))&&[p.name,p.code,p.laboratory].join(' ').toLocaleLowerCase('es').includes(query.trim().toLocaleLowerCase('es'))).sort((a,b)=>(index.get(a.id)?.rank??99)-(index.get(b.id)?.rank??99)||a.name.localeCompare(b.name,'es'));
 const current=Math.min(page,Math.max(0,Math.ceil(filtered.length/20)-1));
 return <section className="card sales-priority-manager"><div className="card-title"><div><h3>Impulso de ventas</h3><p data-farmi-description="">Vencimiento, rotación de esta cuenta, exceso de existencias y campañas.</p></div><Flag size={20}/></div>
  <div className="sales-priority-filters farmi-ordered-controls"><div className="search farmi-page-search-first"><Search size={16}/><FarmiInput aria-label="Buscar producto prioritario" value={query} onChange={e=>{setQuery(e.target.value);setPage(0);}} placeholder="Buscar producto o código"/></div><label><FarmiInput type="checkbox" checked={onlyPriority} onChange={e=>{setOnlyPriority(e.target.checked);setPage(0);}}/> Solo prioritarios</label><span>{filtered.length} productos</span></div>
  <ListPagination position="top" page={current+1} pages={Math.max(1,Math.ceil(filtered.length/20))} total={filtered.length} pageSize={20} setPage={n=>setPage(n-1)} showEmpty/><div className="table-wrap"><table><thead><tr><th>Producto</th><th>Disponible verificado</th><th>Motivos</th><th>Meta de campaña (esta cuenta)</th>{canManage&&<th>Acción</th>}</tr></thead><tbody>{filtered.slice(current*20,current*20+20).map(p=>{const priority=index.get(p.id),manual=p.salesPriority;return <tr key={p.id}><td><strong>{p.name}</strong><small>{p.code}</small></td><td>{priority?.available??'—'}</td><td>{priority?priority.reasons.map(r=><small key={r.kind+r.text}>{r.text}</small>):<small>Sin prioridad verificable</small>}</td><td>{manual?.active&&priority?.campaignUnits!==undefined?<><strong>{priority.campaignUnits}{manual.targetUnits>0?' / '+manual.targetUnits:''}</strong><small>{manual.startsAt} – {manual.endsAt}</small></>:<small>—</small>}</td>{canManage&&<td><FarmiButton variant="secondary" size="icon" type="button" className="icon-btn" aria-label={'Configurar prioridad de '+p.name} onClick={()=>onEdit(p)}><Pencil size={15}/></FarmiButton></td>}</tr>})}{!filtered.length&&<tr><td colSpan={canManage?5:4}>No hay productos que coincidan.</td></tr>}</tbody></table></div>
  <ListPagination position="bottom" page={current+1} pages={Math.max(1,Math.ceil(filtered.length/20))} total={filtered.length} pageSize={20} setPage={n=>setPage(n-1)} showEmpty/>
  <small className="sales-priority-disclaimer">Metas en unidades base; avance de esta cuenta neto de devoluciones. Se excluyen lotes vencidos, fechas no verificadas y existencias FEFO sin conciliar.</small>
 </section>;
}
