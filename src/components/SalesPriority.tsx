import {createContext,useContext,useEffect,useId,useLayoutEffect,useMemo,useRef,useState,type ReactNode} from 'react';
import {Flag,Search,Pencil,BellRing,CalendarClock,X,Clock,Pause,Play,ChevronRight} from 'lucide-react';
import type {Product} from '../domain/types';
import {selectUpcomingExpiryProducts,type SalesPriority} from '../services/salesPriorityService';
const PriorityContext=createContext<ReadonlyMap<number,SalesPriority>>(new Map());
const PriorityReadyContext=createContext(false);
export function SalesPriorityProvider({items,ready,children}:{items:SalesPriority[];ready:boolean;children:ReactNode}){
 const index=useMemo(()=>new Map(items.map(p=>[p.product.id,p])),[items]);
 return <PriorityReadyContext.Provider value={ready}><PriorityContext.Provider value={index}>{children}</PriorityContext.Provider></PriorityReadyContext.Provider>;
}
const label=(p:SalesPriority)=>p.rank<=2?'Vence en '+p.daysRemaining+' d':p.rank===3?'Prioridad comercial':p.rank===4?'Rotación / stock':'Promoción';
export function SalesPriorityMark({productId}:{productId:number}){
 const p=useContext(PriorityContext).get(productId);
 return p?<span className={'sales-priority-mark priority-'+p.rank} title={p.reasons.map(r=>r.text).join(' · ')}><Flag size={12} aria-hidden="true"/>{label(p)}</span>:null;
}
export function SalesExpiryTicker({onSearch}:{onSearch:(value:string)=>void}){
 const index=useContext(PriorityContext),ready=useContext(PriorityReadyContext);
 const items=useMemo(()=>selectUpcomingExpiryProducts(index.values(),Infinity),[index]);
 const identity=items.map(item=>item.product.id).join(',');
 const [paused,setPaused]=useState(false);
 const viewport=useRef<HTMLDivElement>(null),track=useRef<HTMLDivElement>(null),group=useRef<HTMLDivElement>(null);
 const count=items.length;
 useLayoutEffect(()=>{
  const v=viewport.current,t=track.current,g=group.current;if(!v||!t||!g||count<2)return;
  const measure=()=>{t.style.setProperty('--expiry-viewport-width',v.clientWidth+'px');const width=g.getBoundingClientRect().width;t.style.setProperty('--expiry-duration',Math.max(1,width/65)+'s');};
  measure();
  const observer=typeof ResizeObserver==='undefined'?null:new ResizeObserver(measure);
  observer?.observe(v);observer?.observe(g);
  return()=>observer?.disconnect();
 },[identity,count]);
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
 if(!count){
  const message=!ready?'Verificando vencimientos…':'Sin vencimientos verificables en los próximos 120 días';
  return <div className="sales-expiry-ticker is-empty" role="region" aria-label="Próximos vencimientos"><span className="sales-expiry-ticker-label"><Clock size={13} aria-hidden="true"/><span>Vence pronto</span></span><span className="sales-expiry-ticker-empty" title={message}>{message}</span></div>;
 }
 const renderItems=(duplicate=false)=>items.map(item=>{
  const name=item.product.name,days=item.daysRemaining;
  return <button key={item.product.id} type="button" className="sales-expiry-ticker-product" tabIndex={duplicate?-1:undefined} title={name+' · Vence en '+days+' días. Localizar producto'} aria-label={'Localizar '+name+'; vence en '+days+' días'} onMouseDown={duplicate?e=>e.preventDefault():undefined} onFocus={duplicate?undefined:e=>{if(e.currentTarget.matches(':focus-visible'))moveTo(e.currentTarget);}} onClick={()=>onSearch(item.product.code||name)}><span className="sales-expiry-ticker-name">{name}</span><span className="sales-expiry-ticker-days">{days} {days===1?'día':'días'}</span></button>;
 });
 return <div className="sales-expiry-ticker" role="region" aria-label="Próximos vencimientos" data-paused={paused} data-moving={count>1}>
  <span className="sales-expiry-ticker-label"><Clock size={13} aria-hidden="true"/><span>Vence pronto</span></span>
  <div className="sales-expiry-ticker-viewport" ref={viewport}><div className="sales-expiry-ticker-track" ref={track} key={identity}><div className="sales-expiry-ticker-group" ref={group}>{renderItems()}</div>{count>1&&<div className="sales-expiry-ticker-group sales-expiry-ticker-copy" aria-hidden="true">{renderItems(true)}</div>}</div></div>
  {count>1&&<div className="sales-expiry-ticker-actions"><button type="button" className="sales-expiry-ticker-action" aria-label={paused?'Reanudar rotación':'Pausar rotación'} onClick={()=>setPaused(v=>!v)}>{paused?<Play size={13}/>:<Pause size={13}/>}</button><button type="button" className="sales-expiry-ticker-action" aria-label="Siguiente vencimiento" onClick={next}><ChevronRight size={15}/></button></div>}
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
  <button type="button" className={'sales-expiry-trigger'+(counts[0]?' has-urgent':'')} aria-haspopup="dialog" onClick={open} title={productCount+' productos próximos a vencer'}><BellRing size={16} aria-hidden="true"/><span>Por vencer</span><span className="sales-expiry-count">{productCount}</span></button>
  <dialog ref={ref} className="sales-expiry-dialog" aria-labelledby={id} onClick={e=>{if(e.target===e.currentTarget)close();}}>
   <header className="sales-expiry-header"><div><CalendarClock size={20} aria-hidden="true"/><h3 id={id}>Productos próximos a vencer</h3></div><button type="button" className="icon-button" aria-label="Cerrar recordatorio" onClick={close}><X size={18}/></button></header>
   <div className="sales-expiry-ranges" aria-label="Filtrar por vencimiento">
    {([{key:'30',text:'1–30 días',count:counts[0]},{key:'60',text:'31–60 días',count:counts[1]},{key:'90',text:'61–90 días',count:counts[2]},{key:'120',text:'91–120 días',count:counts[3]}] as const).map(r=><button type="button" key={r.key} className={'sales-expiry-range range-'+r.key} aria-pressed={range===r.key} onClick={()=>setRange(v=>v===r.key?'all':r.key)}><span>{r.text}</span><strong>{r.count}</strong><small>lotes</small></button>)}
   </div>
   <div className="sales-expiry-filter"><Search size={16} aria-hidden="true"/><input aria-label="Buscar en próximos a vencer" placeholder="Buscar producto, código o lote" value={query} onChange={e=>setQuery(e.target.value)}/><button type="button" className="secondary" onClick={()=>{setRange('all');setQuery('');}}>Ver todos</button></div>
   <div className="sales-expiry-summary">{productCount} productos · {rows.length} registros de vencimiento</div>
   <div className="sales-expiry-list">
    {shown.map(({product,lot})=><div className="sales-expiry-item" key={product.id+':'+lot.key}><div><strong>{product.name}</strong><small>{product.code} · {lot.lotCode?'Lote: '+lot.lotCode:'Sin lote registrado'} · {lot.quantity} unidades disponibles</small><small className={'sales-expiry-days'+(lot.daysRemaining<=30?' urgent':'')}>Vence en {lot.daysRemaining} {lot.daysRemaining===1?'día':'días'} · {lot.expiry.split('-').reverse().join('/')}{lot.source==='product'?' · Ficha de producto':''}</small></div><button type="button" className="icon-button" aria-label={'Buscar '+product.name} title="Localizar producto" onClick={()=>{onSearch(product.code||product.name);close();}}><Search size={17}/></button></div>)}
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
 return <section className="card sales-priority-manager"><div className="card-title"><div><h3>Impulso de ventas</h3><p>Vencimiento, rotación de esta cuenta, exceso de existencias y campañas.</p></div><Flag size={20}/></div>
  <div className="sales-priority-filters"><div className="search"><Search size={16}/><input aria-label="Buscar producto prioritario" value={query} onChange={e=>{setQuery(e.target.value);setPage(0);}} placeholder="Buscar producto o código"/></div><label><input type="checkbox" checked={onlyPriority} onChange={e=>{setOnlyPriority(e.target.checked);setPage(0);}}/> Solo prioritarios</label><span>{filtered.length} productos</span></div>
  <div className="table-wrap"><table><thead><tr><th>Producto</th><th>Disponible verificado</th><th>Motivos</th><th>Meta de campaña (esta cuenta)</th>{canManage&&<th>Acción</th>}</tr></thead><tbody>{filtered.slice(current*20,current*20+20).map(p=>{const priority=index.get(p.id),manual=p.salesPriority;return <tr key={p.id}><td><strong>{p.name}</strong><small>{p.code}</small></td><td>{priority?.available??'—'}</td><td>{priority?priority.reasons.map(r=><small key={r.kind+r.text}>{r.text}</small>):<small>Sin prioridad verificable</small>}</td><td>{manual?.active&&priority?.campaignUnits!==undefined?<><strong>{priority.campaignUnits}{manual.targetUnits>0?' / '+manual.targetUnits:''}</strong><small>{manual.startsAt} – {manual.endsAt}</small></>:<small>—</small>}</td>{canManage&&<td><button type="button" className="icon-btn" aria-label={'Configurar prioridad de '+p.name} onClick={()=>onEdit(p)}><Pencil size={15}/></button></td>}</tr>})}{!filtered.length&&<tr><td colSpan={canManage?5:4}>No hay productos que coincidan.</td></tr>}</tbody></table></div>
  <div className="sales-priority-pagination"><button className="secondary" type="button" disabled={!current} onClick={()=>setPage(current-1)}>Anterior</button><span>{current+1} / {Math.max(1,Math.ceil(filtered.length/20))}</span><button className="secondary" type="button" disabled={(current+1)*20>=filtered.length} onClick={()=>setPage(current+1)}>Siguiente</button></div>
  <small className="sales-priority-disclaimer">Metas en unidades base; avance de esta cuenta neto de devoluciones. Se excluyen lotes vencidos, fechas no verificadas y existencias FEFO sin conciliar.</small>
 </section>;
}
