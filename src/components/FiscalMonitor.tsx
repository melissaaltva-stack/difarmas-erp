import {ListPagination} from './ListPagination';
import {FarmiButton} from './FarmiButton';
import {useEffect,useRef,useState} from 'react';
import {RefreshCw,ShieldCheck} from 'lucide-react';
import {fiscalRegistryEnabled} from '../services/fiscalRegistryClient';
import {readFiscalMonitor,type FiscalMonitorPage} from '../services/fiscalMonitorClient';
export function FiscalMonitor({userId}:{userId:string}){
 const [page,setPage]=useState<FiscalMonitorPage|null>(null),[busy,setBusy]=useState(false),[error,setError]=useState('');
 const request=useRef(0);const controller=useRef<AbortController|null>(null);
 useEffect(()=>()=>{request.current++;controller.current?.abort();},[]);
 const load=async(offset=0)=>{if(busy)return;const id=++request.current;const c=new AbortController();controller.current=c;setPage(null);setBusy(true);setError('');const timer=window.setTimeout(()=>c.abort(),15000);try{const result=await readFiscalMonitor(userId,25,offset,c.signal);if(id===request.current)setPage(result);}catch(e){if(id===request.current)setError(e instanceof Error?e.message:'Consulta no disponible.');}finally{window.clearTimeout(timer);if(id===request.current)setBusy(false);}};
 return <div id="farmi-fiscal-monitor" className="settings-editor"><div className="settings-section-head"><div><h3><ShieldCheck size={18}/> Control de rangos fiscales</h3><p>Registro interno y simulación. No acredita vigencia ni disponibilidad oficial del SAR.</p></div></div>
 {!fiscalRegistryEnabled()?<p className="settings-hint">Control central aún no habilitado en este entorno.</p>:<><FarmiButton variant="secondary" className="secondary" type="button" disabled={busy} onClick={()=>void load()}><RefreshCw size={16}/> {busy?'Consultando…':'Actualizar control fiscal'}</FarmiButton>
 {error&&<p role="alert">{error}</p>}
 {page&&<><p>Consulta del {page.businessDay} · {page.total} autorizaciones no verificadas</p><div className="table-wrap"><table><thead><tr><th>Serie / tipo</th><th>Rango</th><th>Vencimiento</th><th>Registrados / capacidad</th><th>Restantes orientativos</th><th>Conciliación</th></tr></thead><tbody>{page.rows.map(r=><tr key={r.id}><td>{r.series}<br/>{r.counterKind==='simulation'?'Simulación':'Factura interna'}</td><td>{r.rangeStart} – {r.rangeEnd}</td><td>{r.expiry}<br/>{r.expired?'Fecha vencida':r.expiring?'Vence en '+r.daysUntilExpiry+' días':'Fecha registrada'}</td><td>{r.registered} / {r.capacity}</td><td>{r.remainingAfterHighWater}{r.lowRange?' · Rango bajo':''}</td><td>{r.requiresReconciliation?r.gaps+' huecos / '+r.unlinked+' sin vínculo':'Sin diferencias detectadas'}</td></tr>)}</tbody></table>{!page.rows.length&&<p>No hay autorizaciones registradas en esta página.</p>}</div><ListPagination position="bottom" page={Math.floor(page.offset/page.limit)+1} pages={Math.max(1,Math.ceil(page.total/page.limit))} total={page.total} pageSize={page.limit} setPage={n=>void load((n-1)*page.limit)} showEmpty disabled={busy}/><p className="settings-hint">El remanente no considera números usados fuera del sistema ni autoriza su uso. Las notas 06/07 son simulaciones.</p></>}
 </>}</div>;
}
