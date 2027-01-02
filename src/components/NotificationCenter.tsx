import {FarmiSelect} from './FarmiFields';
import {FarmiButton} from './FarmiButton';
import {OperationalSearch} from './OperationalSearch';
import {FarmiFilterBar,FarmiFilterField} from './FarmiFilters';
import {directoryMatches} from '../services/directorySearch';
import {FarmiTable,useColumnFilters} from './FarmiTable';
import {SummaryIndicatorIcon} from './SummaryIndicatorIcon';
import {useEffect,useLayoutEffect,useMemo,useRef,useState} from 'react';
import {AlertTriangle,Bell,Check,CheckCheck,ChevronRight,X,Package,Wallet,ClipboardList,ChartNoAxesCombined,ShieldAlert,DatabaseBackup,Store} from 'lucide-react';
import type {Module,Product,SaleRecord,SaleAdjustmentRecord,PurchaseLogisticsRecord} from '../domain/types';
import {businessDateKey} from '../services/reportingService';
import {notificationRoute,type NotificationRoute} from '../services/notificationNavigation';
import {buildNotifications,buildRotationStockAlerts,pruneResolvedStockReads,isRead,pruneRead,parseStoreAlerts,type AlertInput,type BackupHealth,type FarmiAlert} from '../services/notificationService';
import {readFiscalMonitor,fiscalMonitorAlerts} from '../services/fiscalMonitorClient';
import {requireSupabase} from '../services/supabaseClient';
import {ListPagination,useListPagination} from './ListPagination';
const keyFor=(id:string)=>'farmi-notification-read:'+id;
function loadRead(id:string):Record<string,string>{try{const data=JSON.parse(localStorage.getItem(keyFor(id))||'{}');return data&&typeof data==='object'&&!Array.isArray(data)?Object.fromEntries(Object.entries(data).filter(([,v])=>typeof v==='string')) as Record<string,string>:{};}catch{return {};}}
export function useFarmiNotifications(input:Omit<AlertInput,'today'|'backupHealth'|'rotationAlerts'>&{userId:string;ready:boolean;checkBackups:boolean;checkStore:boolean;checkFiscal?:boolean;rotationProducts?:Product[];rotationSales?:SaleRecord[];rotationAdjustments?:SaleAdjustmentRecord[];rotationOrders?:PurchaseLogisticsRecord[];rotationTarget?:'inventario'|'compras'}){
 const {userId,ready,checkBackups,checkStore,checkFiscal,products,lots,fefoIds,orders,receivables,payables,checkMargins,syncError,rotationProducts,rotationSales,rotationAdjustments,rotationOrders,rotationTarget}=input;
 const [today,setToday]=useState(()=>businessDateKey(new Date()));
 const [readState,setReadState]=useState(()=>({userId,read:loadRead(userId)}));
 const read=readState.userId===userId?readState.read:{};
 const [backup,setBackup]=useState<{userId:string;health:BackupHealth}>({userId,health:null});
 const backupHealth=checkBackups&&backup.userId===userId?backup.health:null;
 useEffect(()=>{setReadState({userId,read:loadRead(userId)});},[userId]);
 useEffect(()=>{const timer=window.setInterval(()=>setToday(businessDateKey(new Date())),60000);return()=>window.clearInterval(timer);},[]);
 useEffect(()=>{
  if(!checkBackups)return;
  let cancelled=false,running=false;
  async function check(){if(running)return;running=true;try{
   const {data,error}=await requireSupabase().rpc('farmi_backup_history');
   if(cancelled)return;if(error||!data){setBackup({userId,health:null});return;}
   const latest=Array.isArray(data.backups)?data.backups.find((b:{kind:string})=>b.kind==='automatic'):undefined;
   const last=latest?.created_at as string|undefined;
   let health:BackupHealth=null;
   if(data.lastAutomaticStatus==='failed')health={status:'failed',version:'failed:'+String(last??''),description:'La última ejecución programada falló. Revisa Configuración → Copias de seguridad.'};
   else if(data.scheduled===true&&(!last||Date.now()-Date.parse(last)>8*3600000))health={status:'late',version:'late:'+String(last??''),description:'No se confirmó un respaldo automático en las últimas ocho horas.'};
   setBackup({userId,health});
  }catch{if(!cancelled)setBackup({userId,health:null});}finally{running=false;}}
  void check();const timer=window.setInterval(check,300000);window.addEventListener('focus',check);return()=>{cancelled=true;window.clearInterval(timer);window.removeEventListener('focus',check);};
 },[userId,checkBackups]);
 const [store,setStore]=useState<{userId:string;rows:FarmiAlert[];status:'loading'|'ready'|'error'}>({userId,rows:[],status:'loading'});
 const storeAlerts=checkStore&&store.userId===userId&&store.status==='ready'?store.rows:undefined;
 const storeStatus=checkStore?(store.userId===userId?store.status:'loading'):'disabled';
 useEffect(()=>{
  if(!checkStore){setStore({userId,rows:[],status:'loading'});return;}
  let cancelled=false,running=false;let controller:AbortController|undefined;
  setStore({userId,rows:[],status:'loading'});
  async function check(){if(cancelled||running||document.visibilityState==='hidden')return;running=true;const c=new AbortController();controller=c;const timer=window.setTimeout(()=>c.abort(),15000);
   try{const {data,error}=await requireSupabase().rpc('farmi_store_notification_summary').abortSignal(c.signal);if(error)throw error;const rows=parseStoreAlerts(data);if(!cancelled)setStore({userId,rows,status:'ready'});}
   catch{if(!cancelled)setStore({userId,rows:[],status:'error'});}finally{window.clearTimeout(timer);running=false;}}
  void check();const timer=window.setInterval(check,60000);window.addEventListener('focus',check);document.addEventListener('visibilitychange',check);
  return()=>{cancelled=true;controller?.abort();window.clearInterval(timer);window.removeEventListener('focus',check);document.removeEventListener('visibilitychange',check);};
 },[userId,checkStore]);
 const [fiscal,setFiscal]=useState<{userId:string;rows:FarmiAlert[]}>({userId,rows:[]});
 const fiscalAlerts=checkFiscal&&fiscal.userId===userId?fiscal.rows:undefined;
 useEffect(()=>{
  if(!checkFiscal){setFiscal({userId,rows:[]});return;}
  let cancelled=false,running=false;let controller:AbortController|undefined;
  setFiscal({userId,rows:[]});
  async function check(){if(cancelled||running||document.visibilityState==='hidden')return;running=true;const c=new AbortController();controller=c;const timer=window.setTimeout(()=>c.abort(),15000);
   try{const p=await readFiscalMonitor(userId,100,0,c.signal);if(!cancelled)setFiscal({userId,rows:fiscalMonitorAlerts(p)});}
   catch{if(!cancelled)setFiscal({userId,rows:[{id:'fiscal:unavailable',version:'unavailable',title:'Control fiscal no disponible',description:'No se confirmó el estado de las autorizaciones. Consulta Configuración.',priority:'Media',category:'Sistema',target:'configuracion'}]});}
   finally{window.clearTimeout(timer);running=false;}}
  void check();const timer=window.setInterval(check,300000);window.addEventListener('focus',check);document.addEventListener('visibilitychange',check);
  return()=>{cancelled=true;controller?.abort();window.clearInterval(timer);window.removeEventListener('focus',check);document.removeEventListener('visibilitychange',check);};
 },[userId,checkFiscal]);
 const rotationAlerts=useMemo(()=>ready&&!syncError&&rotationProducts&&rotationSales&&rotationTarget?buildRotationStockAlerts({products:rotationProducts,sales:rotationSales,adjustments:rotationAdjustments,lots,purchaseOrders:rotationOrders,target:rotationTarget}):[],[ready,syncError,rotationProducts,rotationSales,rotationAdjustments,lots,rotationOrders,rotationTarget,today]);
 const rows=useMemo(()=>buildNotifications({products:ready?products:[],lots:ready?lots:[],fefoIds,orders:ready?orders:[],receivables:ready?receivables:[],payables:ready?payables:[],checkMargins,syncError,today,backupHealth,storeAlerts,fiscalAlerts,rotationAlerts}),[ready,products,lots,fefoIds,orders,receivables,payables,checkMargins,syncError,today,backupHealth,storeAlerts,fiscalAlerts,rotationAlerts]);
 const write=(next:Record<string,string>)=>{setReadState({userId,read:next});try{localStorage.setItem(keyFor(userId),JSON.stringify(next));}catch{/* session state remains available */}};
 useEffect(()=>{if(!ready||syncError||readState.userId!==userId)return;const next=pruneResolvedStockReads(rows,readState.read);if(next===readState.read)return;setReadState({userId,read:next});try{localStorage.setItem(keyFor(userId),JSON.stringify(next));}catch{/* session state remains available */}},[rows,ready,syncError,userId,readState]);
 const retainedStoreReads=storeStatus==='loading'||storeStatus==='error'?Object.fromEntries(Object.entries(read).filter(([id])=>id.startsWith('store:'))):{};
 const mark=(row:FarmiAlert)=>write({...retainedStoreReads,...pruneRead(rows,read),[row.id]:row.version});
 const markAll=()=>write({...retainedStoreReads,...Object.fromEntries(rows.map(r=>[r.id,r.version]))});
 const unread=useMemo(()=>rows.filter(r=>!isRead(r,read)),[rows,read]);
 return {rows,unread,read,mark,markAll,ready,storeStatus};
}
type Model=ReturnType<typeof useFarmiNotifications>;
const priorityClass=(r:FarmiAlert)=>r.priority==='Crítica'?'critical':r.priority==='Alta'?'high':'medium';
export function NotificationBell({model,onOpenCenter,onNavigate}:{model:Model;onOpenCenter?:()=>void;onNavigate:(route:NotificationRoute)=>boolean}){
 const [open,setOpen]=useState(false);
 const ref=useRef<HTMLDivElement>(null);
 const triggerRef=useRef<HTMLButtonElement>(null);
 useEffect(()=>{
  if(!open)return;
  const outside=(event:PointerEvent)=>{if(event.target instanceof Node&&!ref.current?.contains(event.target))setOpen(false);};
  const escape=(event:KeyboardEvent)=>{if(event.key==='Escape'){setOpen(false);triggerRef.current?.focus();}};
  document.addEventListener('pointerdown',outside,true);window.addEventListener('keydown',escape);
  return()=>{document.removeEventListener('pointerdown',outside,true);window.removeEventListener('keydown',escape);};
 },[open]);
 useLayoutEffect(()=>{
  if(!open)return;
  const update=()=>{const anchor=triggerRef.current?.getBoundingClientRect();const host=ref.current;if(!anchor||!host)return;
   host.style.setProperty('--farmi-notification-top',Math.round(anchor.bottom+8)+'px');
   host.style.setProperty('--farmi-notification-right',Math.max(8,Math.round(document.documentElement.clientWidth-anchor.right))+'px');
  };
  update();window.addEventListener('resize',update);window.addEventListener('scroll',update,true);
  window.visualViewport?.addEventListener('resize',update);window.visualViewport?.addEventListener('scroll',update);
  return()=>{window.removeEventListener('resize',update);window.removeEventListener('scroll',update,true);window.visualViewport?.removeEventListener('resize',update);window.visualViewport?.removeEventListener('scroll',update);};
 },[open]);
 const preview=useMemo(()=>open?[...model.unread.slice(0,6),...(model.unread.length<6?model.rows.filter(r=>isRead(r,model.read)).slice(0,6-model.unread.length):[])]:[],[open,model.unread,model.rows,model.read]);
 const groups=([{priority:'Crítica',title:'Críticas'},{priority:'Alta',title:'Prioridad alta'},{priority:'Media',title:'Otras alertas'}] as const)
  .map(group=>({...group,rows:preview.filter(row=>row.priority===group.priority)})).filter(group=>group.rows.length);
 const categoryIcons={Inventario:Package,Pedidos:ClipboardList,Finanzas:Wallet,Rentabilidad:ChartNoAxesCombined,Sistema:ShieldAlert,Respaldos:DatabaseBackup,'Tienda en línea':Store} as const;
 return <div className="farmi-notifications" ref={ref}>
  <button ref={triggerRef} type="button" className="farmi-notifications-trigger" aria-haspopup="dialog" aria-controls={open?"farmi-notifications-preview":undefined} aria-label={'Notificaciones: '+model.unread.length+' sin leer'} aria-expanded={open} title="Notificaciones" onClick={()=>setOpen(v=>!v)}><Bell size={19}/>{model.unread.length>0&&<span className="farmi-notification-badge farmi-button-count">{model.unread.length>99?'99+':model.unread.length}</span>}</button>
  {open&&<section id="farmi-notifications-preview" className="farmi-notifications-panel farmi-notification-preview" role="dialog" aria-label="Notificaciones">
   <header><div className="notification-preview-title"><strong>Notificaciones</strong><span className="notification-preview-count" role="status">{model.unread.length} sin leer</span></div><FarmiButton variant="secondary" size="icon" type="button" className="icon-btn" aria-label="Cerrar notificaciones" onClick={()=>{setOpen(false);triggerRef.current?.focus();}}><X size={15}/></FarmiButton></header>
   <div className="notification-preview-body">
    {groups.map(group=><section key={group.priority} className={'notification-preview-group '+priorityClass(group.rows[0])} aria-labelledby={'notification-preview-'+priorityClass(group.rows[0])}>
     <div className="notification-preview-group-heading"><h3 id={'notification-preview-'+priorityClass(group.rows[0])}>{group.title}</h3><span className="notification-preview-group-count">{group.rows.length} {group.rows.length===1?'alerta':'alertas'}</span></div>
     {group.rows.map(r=>{const Icon=r.priority==='Crítica'?AlertTriangle:categoryIcons[r.category];const unread=!isRead(r,model.read);return <button type="button" key={r.id} className="farmi-notification-item" aria-label={r.title+': '+r.description+' · '+r.category+' · '+(unread?'Sin leer':'Leída')} onClick={()=>{if(onNavigate(notificationRoute(r))){model.mark(r);setOpen(false);}}}><span className="notification-item-icon" aria-hidden="true"><Icon size={16}/></span><span className="notification-item-copy"><strong>{r.title}</strong><small>{r.description}</small></span>{unread&&<i className="notification-unread-dot" aria-hidden="true"/>}</button>;})}
    </section>)}
    {model.storeStatus==='error'&&<p className="farmi-notifications-empty" role="status">No se pudieron consultar las alertas de la tienda.</p>}
    {!preview.length&&<p className="farmi-notifications-empty">{model.storeStatus==='error'?'Consulta comercial no disponible.':model.storeStatus==='loading'?'Consultando alertas comerciales…':model.ready?'No hay alertas activas.':'Consultando datos…'}</p>}
   </div>
   <footer><FarmiButton variant="secondary" type="button" className="secondary" disabled={!model.unread.length} onClick={model.markAll}><CheckCheck size={15}/> Marcar leídas</FarmiButton>{onOpenCenter&&<FarmiButton variant="primary" type="button" className="primary" onClick={()=>{setOpen(false);onOpenCenter();}}>Ver todas <ChevronRight size={15}/></FarmiButton>}</footer>
  </section>}
 </div>;
}
export function NotificationCenter({model,onNavigate}:{model:Model;onNavigate:(route:NotificationRoute)=>boolean}){
 const [search,setSearch]=useState(''),[category,setCategory]=useState(''),[priority,setPriority]=useState(''),[status,setStatus]=useState('unread');
 const rowsBase=model.rows.filter(r=>(!category||r.category===category)&&(!priority||r.priority===priority)&&(status==='all'||(status==='unread'?!isRead(r,model.read):isRead(r,model.read)))&&directoryMatches([r.title,r.description],search));
 const notificationColumns=useColumnFilters(rowsBase,{'Notificación':r=>r.title,'Tipo':r=>r.category,'Prioridad':r=>r.priority,'Estado':r=>isRead(r,model.read)?'Leída':'Sin leer'});
 const rows=notificationColumns.rows;
 const visibleIds=new Set(rows.map(row=>row.id));
 const pagination=useListPagination(rows,JSON.stringify([search,category,priority,status,notificationColumns.key]));
 return <div className="content farmi-notification-center"><section className="card"><div className="card-title"><div><h3><Bell size={18}/> Centro de notificaciones</h3></div></div>{model.storeStatus==='error'&&<p className="form-error" role="status">No se pudieron actualizar las alertas comerciales. Se reintentará automáticamente.</p>}<div className="grid metrics farmi-shared-metrics">{[{name:'Alertas activas',value:model.rows.length},{name:'Sin leer',value:model.unread.length},{name:'Críticas',value:model.rows.filter(r=>r.priority==='Crítica').length},{name:'Prioridad alta',value:model.rows.filter(r=>r.priority==='Alta').length}].map(m=><article className="card metric" key={m.name}><SummaryIndicatorIcon label={m.name}/><span>{m.name}</span><strong>{m.value}</strong></article>)}</div><div className="farmi-finance-history-search"><OperationalSearch className="search" label="Buscar notificaciones" clearLabel="Limpiar búsqueda de notificaciones" value={search} onChange={setSearch} placeholder="Producto, cliente o alerta"/><span className="count" role="status">{rows.length} de {model.rows.length} alertas</span></div><FarmiFilterBar label="Filtros de notificaciones" className="notification-center-filters"><FarmiFilterField label="Tipo de notificación" icon="type"><FarmiSelect aria-label="Tipo de notificación" value={category} onChange={e=>setCategory(e.target.value)}><option value="">Todos</option>{['Inventario','Pedidos','Finanzas','Rentabilidad','Sistema','Respaldos','Tienda en línea'].map(c=><option key={c}>{c}</option>)}</FarmiSelect></FarmiFilterField><FarmiFilterField label="Prioridad de notificación" icon="status"><FarmiSelect aria-label="Prioridad de notificación" value={priority} onChange={e=>setPriority(e.target.value)}><option value="">Todas</option>{['Crítica','Alta','Media'].map(p=><option key={p}>{p}</option>)}</FarmiSelect></FarmiFilterField><FarmiFilterField label="Estado de lectura" icon="status"><FarmiSelect aria-label="Estado de lectura" value={status} onChange={e=>setStatus(e.target.value)}><option value="unread">Sin leer</option><option value="read">Leídas</option><option value="all">Todas</option></FarmiSelect></FarmiFilterField><div className="notification-filter-actions"><FarmiButton variant="secondary" type="button" className="secondary" onClick={()=>{setSearch('');setCategory('');setPriority('');setStatus('all');notificationColumns.clearAll();}}>Limpiar</FarmiButton><FarmiButton variant="secondary" type="button" className="secondary notification-mark-all" aria-label="Marcar todas como leídas" title="Marcar todas como leídas" disabled={!model.unread.length} onClick={model.markAll}><CheckCheck size={14} aria-hidden="true"/> Marcar todas</FarmiButton></div></FarmiFilterBar>{model.unread.length>0&&model.unread.some(item=>!visibleIds.has(item.id))&&<p className="muted farmi-report-filter-scope">Marcar todas como leídas incluye las alertas fuera de los filtros; no resuelve su causa.</p>}
 <ListPagination {...pagination} position="top"/><div className="table-wrap"><FarmiTable columnFilters={notificationColumns.headers}><thead><tr><th>Notificación</th><th>Tipo</th><th>Prioridad</th><th>Estado</th><th>Acciones</th></tr></thead><tbody>{pagination.rows.map(r=><tr key={r.id}><td><button type="button" className="notification-table-link" aria-label={'Resolver: '+r.title+' · '+r.description} onClick={()=>{if(onNavigate(notificationRoute(r)))model.mark(r);}}><strong>{r.title}</strong><small>{r.description}</small></button></td><td>{r.category}</td><td><span className={'notification-priority '+priorityClass(r)}>{r.priority}</span></td><td>{isRead(r,model.read)?'Leída':'Sin leer'}</td><td><div className="notification-row-actions"><FarmiButton variant="secondary" size="icon" type="button" className="icon-btn" title="Marcar como leída" aria-label={'Marcar como leída: '+r.title} disabled={isRead(r,model.read)} onClick={()=>model.mark(r)}><Check size={16}/></FarmiButton><FarmiButton variant="secondary" size="icon" type="button" className="icon-btn" title="Abrir módulo" aria-label={'Abrir módulo: '+r.title} onClick={()=>{if(onNavigate(notificationRoute(r)))model.mark(r);}}><ChevronRight size={16}/></FarmiButton></div></td></tr>)}{!rows.length&&<tr><td colSpan={5}>{model.ready?'No hay alertas para los filtros seleccionados.':'Consultando datos…'}</td></tr>}</tbody></FarmiTable></div><ListPagination {...pagination} position="bottom"/></section></div>;
}
