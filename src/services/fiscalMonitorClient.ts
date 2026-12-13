import {requireSupabase} from './supabaseClient';
import {fiscalRegistryEnabled} from './fiscalRegistryClient';
import {isValidDateOnly} from '../utils/dates';
import type {FarmiAlert} from './notificationService';
export type FiscalMonitorRow={id:string;issuerRtn:string;series:string;rangeStart:string;rangeEnd:string;expiry:string;recordedDay:string;counterKind:'internal-invoice'|'simulation';capacity:number;registered:number;linked:number;unlinked:number;gaps:number;remainingAfterHighWater:number;daysUntilExpiry:number;expired:boolean;expiring:boolean;lowRange:boolean;requiresReconciliation:boolean;status:'unverified'};
export type FiscalMonitorPage={scope:'internal-fiscal-monitor';businessDay:string;offset:number;limit:number;total:number;rows:FiscalMonitorRow[]};
const record=(v:unknown):v is Record<string,unknown>=>!!v&&typeof v==='object'&&!Array.isArray(v);
const count=(v:unknown):v is number=>typeof v==='number'&&Number.isSafeInteger(v)&&v>=0;
const dayDiff=(a:string,b:string)=>(Date.parse(b+'T00:00:00Z')-Date.parse(a+'T00:00:00Z'))/86400000;
export function parseFiscalMonitor(value:unknown,limit:number,offset:number):FiscalMonitorPage{
 const fail=()=>{throw new Error('Respuesta de control fiscal inválida.');};
 if(!record(value)||value.scope!=='internal-fiscal-monitor'||value.offset!==offset||value.limit!==limit||typeof value.businessDay!=='string'||!isValidDateOnly(value.businessDay)||!count(value.total)||!Array.isArray(value.rows)||value.rows.length!==Math.min(limit,Math.max(0,value.total-offset)))return fail();
 const day=value.businessDay,seen=new Set<string>();
 const rows=value.rows.map((r:unknown):FiscalMonitorRow=>{
  if(!record(r)||typeof r.id!=='string'||!r.id||seen.has(r.id)||typeof r.issuerRtn!=='string'||!/^\d{14}$/.test(r.issuerRtn)||typeof r.series!=='string'||!/^\d{3}-\d{3}-(01|06|07)$/.test(r.series)||typeof r.rangeStart!=='string'||typeof r.rangeEnd!=='string'||!/^\d{8}$/.test(r.rangeStart)||!/^\d{8}$/.test(r.rangeEnd)||Number(r.rangeStart)<1||Number(r.rangeEnd)<Number(r.rangeStart)||typeof r.expiry!=='string'||typeof r.recordedDay!=='string'||!isValidDateOnly(r.expiry)||!isValidDateOnly(r.recordedDay)||r.recordedDay>r.expiry||r.status!=='unverified'||r.counterKind!==(r.series.endsWith('-01')?'internal-invoice':'simulation'))return fail();
  const {capacity,registered,linked,unlinked,gaps,remainingAfterHighWater,daysUntilExpiry}=r;
  if(!count(capacity)||!count(registered)||!count(linked)||!count(unlinked)||!count(gaps)||!count(remainingAfterHighWater)||capacity!==Number(r.rangeEnd)-Number(r.rangeStart)+1||linked+unlinked!==registered||registered+gaps+remainingAfterHighWater!==capacity||daysUntilExpiry!==dayDiff(day,r.expiry)||r.expired!==((daysUntilExpiry as number)<0)||r.expiring!==((daysUntilExpiry as number)>=0&&(daysUntilExpiry as number)<=30)||r.lowRange!==(remainingAfterHighWater<=50)||r.requiresReconciliation!==(gaps>0||unlinked>0))return fail();
  seen.add(r.id);return r as unknown as FiscalMonitorRow;
 });
 return {scope:'internal-fiscal-monitor',businessDay:day,offset,limit,total:value.total,rows};
}
export async function readFiscalMonitor(userId:string,limit=25,offset=0,signal?:AbortSignal):Promise<FiscalMonitorPage>{
 if(!fiscalRegistryEnabled()||!userId||!count(limit)||limit<1||limit>100||!count(offset)||offset>100000)throw Error('Control fiscal no habilitado o página inválida.');
 const client=requireSupabase();
 const verify=async()=>{const {data,error}=await client.auth.getSession();if(error||data.session?.user.id!==userId||signal?.aborted)throw Error('La sesión cambió o la consulta fue cancelada.');};
 await verify();
 const rpc=client.rpc('farmi_fiscal_monitor_unverified',{p_limit:limit,p_offset:offset});
 const {data,error}=await (signal?rpc.abortSignal(signal):rpc);
 await verify();
 if(error)throw Error('No se pudo consultar el control fiscal. Verifica permisos, conexión y versión de Testing.');
 return parseFiscalMonitor(data,limit,offset);
}
/** Only the confirmed page is represented. Historic authorizations remain
 * visible in the panel; avoid repeated critical alerts for every old range.
 * Simulations never generate real renewal/consumption claims. */
export function fiscalMonitorAlerts(page:FiscalMonitorPage):FarmiAlert[]{
 const rows:FarmiAlert[]=[];
 for(const r of page.rows){
  const sim=r.counterKind==='simulation',label=sim?'Simulación '+r.series:'Serie interna '+r.series;
  const add=(code:string,version:string,title:string,description:string,priority:FarmiAlert['priority'])=>rows.push({id:'fiscal:'+r.id+':'+code,version,title,description:label+' · '+description,priority,category:'Sistema',target:'configuracion'});
  if(r.requiresReconciliation)add('reconcile',r.gaps+':'+r.unlinked,'Control fiscal: numeración por conciliar',r.gaps+' hueco(s) y '+r.unlinked+' registro(s) sin vínculo',sim?'Media':'Alta');
  if(!r.expired&&r.expiring)add('expiry',r.expiry,'Control fiscal: vigencia próxima a vencer','Fecha límite '+r.expiry+' · autorización no verificada',sim?'Media':'Alta');
  if(!r.expired&&r.lowRange)add('range',r.remainingAfterHighWater===0?'empty':'low','Control fiscal: rango interno bajo',r.remainingAfterHighWater+' números orientativos después del máximo registrado; no es disponibilidad SAR',sim?'Media':r.remainingAfterHighWater===0?'Crítica':'Alta');
 }
 if(page.total>page.rows.length)rows.push({id:'fiscal:partial',version:String(page.total),title:'Control fiscal: consulta parcial',description:'Revisa todas las páginas en Configuración. El resumen de alertas solo cubre la primera página.',priority:'Media',category:'Sistema',target:'configuracion'});
 return rows;
}
