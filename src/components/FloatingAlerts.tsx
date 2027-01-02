import {normalizeFloatingAlertPreferences,floatingKindEnabled,type FloatingAlertPreferences} from '../services/systemPreferences';
import {useCallback,useEffect,useLayoutEffect,useRef,useState} from 'react';
import {createPortal} from 'react-dom';
import {CheckCircle2,AlertTriangle,XCircle,Info,X} from 'lucide-react';
import type {FarmiAlert} from '../services/notificationService';
import type {NotificationRoute} from '../services/notificationNavigation';
import {alertKey,batchFloatingAlerts,enqueueFloatingAlerts,FLOATING_FEEDBACK_EVENT,type AlertToast} from '../services/floatingAlerts';
export function useFloatingAlerts(){
 const [toasts,setToasts]=useState<AlertToast[]>([]);
 const dismiss=useCallback((id:string)=>setToasts(old=>old.filter(t=>t.id!==id)),[]);
 const push=useCallback((items:AlertToast[])=>{if(items.length)setToasts(old=>enqueueFloatingAlerts(old,items));},[]);
 const success=useCallback((title:string,description:string)=>push([{id:JSON.stringify(['success',title,description]),kind:'success',title,description}]),[push]);
 useEffect(()=>{const receive=(event:Event)=>{const toast=(event as CustomEvent<AlertToast>).detail;if(toast)push([toast]);};window.addEventListener(FLOATING_FEEDBACK_EVENT,receive);return()=>window.removeEventListener(FLOATING_FEEDBACK_EVENT,receive);},[push]);
 return {toasts,dismiss,push,success};
}
type Model=ReturnType<typeof useFloatingAlerts>;
const icons={success:CheckCircle2,warning:AlertTriangle,error:XCircle,info:Info};
function Toast({toast,onClose,onNavigate,seconds}:{toast:AlertToast;onClose:()=>void;onNavigate?:()=>void;seconds:number}){
 const closeRef=useRef(onClose);closeRef.current=onClose;
 const [paused,setPaused]=useState(false);
 useEffect(()=>{if(toast.kind==='error'||paused)return;const timer=window.setTimeout(()=>closeRef.current(),seconds*1000);return()=>window.clearTimeout(timer);},[toast.id,toast.kind,paused,seconds]);
 const Icon=icons[toast.kind];
 return <article className={'farmi-toast farmi-toast--'+toast.kind} onMouseEnter={()=>setPaused(true)} onMouseLeave={()=>setPaused(false)} onFocus={()=>setPaused(true)} onBlur={e=>{if(!e.currentTarget.contains(e.relatedTarget))setPaused(false);}}>
  <span className="farmi-toast-icon" aria-hidden="true"><Icon size={22}/></span>
  <div className="farmi-toast-copy"><div role={toast.kind==='error'?'alert':'status'}><strong>{toast.title}</strong><p>{toast.description}</p></div>{onNavigate&&<button type="button" className="farmi-toast-open" onClick={onNavigate}>Ver detalle</button>}</div>
  <button type="button" className="farmi-toast-close" aria-label={'Cerrar aviso: '+toast.title} onClick={onClose}><X size={16}/></button>
 </article>;
}
export function FloatingAlerts({model,rows,unread,syncError,ready=true,onNavigate,preferences}:{ready?:boolean;preferences?:FloatingAlertPreferences;model:Model;rows:FarmiAlert[];unread:FarmiAlert[];syncError:boolean;onNavigate:(route:NotificationRoute)=>boolean}){
 const prefs=normalizeFloatingAlertPreferences(preferences);
 const seen=useRef(new Set<string>());
 const [syncDismissed,setSyncDismissed]=useState(false);
 const host=useRef<HTMLElement>(null);
 const [modalTarget,setModalTarget]=useState<HTMLDialogElement|null>(null);
 useLayoutEffect(()=>{const root=document.querySelector('#root .app');if(!root)return;const update=()=>{const dialogs=Array.from(root.querySelectorAll<HTMLDialogElement>('dialog:modal'));setModalTarget(current=>{const next=dialogs[dialogs.length-1]??null;return current===next?current:next;});};update();const observer=new MutationObserver(update);observer.observe(root,{childList:true,subtree:true,attributes:true,attributeFilter:['open']});return()=>observer.disconnect();},[]);
 const {push,dismiss,toasts}=model;
 useEffect(()=>{if(ready&&!syncError){const live=new Set(rows.filter(r=>r.id.startsWith('stock:')).map(alertKey));for(const key of seen.current)if(key.startsWith('["stock:')&&!live.has(key))seen.current.delete(key);}push(batchFloatingAlerts(unread,seen.current));},[rows,unread,ready,syncError,push]);
 useEffect(()=>{if(!syncError)setSyncDismissed(false);},[syncError]);
 useLayoutEffect(()=>{const header=document.querySelector<HTMLElement>('#root .app .topbar');if(!header)return;const update=()=>host.current?.style.setProperty('--farmi-toast-top',Math.max(8,header.getBoundingClientRect().bottom+10)+'px');update();const observer=new ResizeObserver(update);observer.observe(header);window.addEventListener('resize',update);window.addEventListener('scroll',update,true);return()=>{observer.disconnect();window.removeEventListener('resize',update);window.removeEventListener('scroll',update,true);};},[modalTarget]);
 const activeKeys=new Set(rows.map(alertKey));
 const active=toasts.filter(t=>floatingKindEnabled(prefs,t.kind)&&(!t.sources||t.sources.some(k=>activeKeys.has(k))));
 const showSync=syncError&&!syncDismissed;
 const visible=active.slice(0,Math.max(0,prefs.maxVisible-(showSync?1:0)));
 const syncToast:AlertToast={id:'sync-error',kind:'error',title:'Error de sincronización',description:'No se confirmó la conexión con el sistema central. Revisa el aviso de sincronización antes de repetir una operación.'};
 const content=<aside ref={host} className={"farmi-floating-toasts no-print "+(prefs.position==="bottom-right"?"farmi-floating-toasts-bottom":"")} aria-label="Alertas flotantes">{showSync&&<Toast toast={syncToast} seconds={prefs.noticeSeconds} onClose={()=>setSyncDismissed(true)} onNavigate={()=>{if(onNavigate({module:'dashboard'}))setSyncDismissed(true);}}/>}
 {visible.map(t=><Toast key={t.id} toast={t} seconds={t.kind==='success'?prefs.successSeconds:prefs.noticeSeconds} onClose={()=>dismiss(t.id)} onNavigate={t.route?()=>{if(onNavigate(t.route!))dismiss(t.id);}:undefined}/>)}</aside>;
 return modalTarget?.isConnected?createPortal(content,modalTarget):content;
}
