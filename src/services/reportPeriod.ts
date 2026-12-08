import {businessDateKey} from './reportingService';
import type {SelectiveRpc} from './selectiveSnapshot';

export type ReportPeriodScope='purchases'|'inventoryMovements'|'paymentTransactions'|'cashMovements'|'cashClosures';
export const reportPeriodScopes:Partial<Record<string,ReportPeriodScope>>={compras:'purchases',movimientos:'inventoryMovements',cobros:'paymentTransactions',caja:'cashMovements',cierres:'cashClosures'};
type Row=Record<string,unknown>;
const record=(v:unknown):v is Row=>typeof v==='object'&&v!==null&&!Array.isArray(v);
const missing=(code?:string)=>code==='PGRST202'||code==='42883';

/** Only the first missing endpoint permits local compatibility fallback.
 * All pages must belong to the same revision and selected business period. */
export async function readReportPeriod(rpc:SelectiveRpc,revision:string,scope:ReportPeriodScope,from:string,to:string):Promise<Row[]|null>{
 const rev:unknown=JSON.parse(revision);
 if(!Array.isArray(rev)||rev[0]!=='shared'||typeof rev[1]!=='string'||(rev[2]!==null&&typeof rev[2]!=='string'))throw new Error('No se pudo verificar la revisión del reporte.');
 if((from&&!/^\d{4}-\d{2}-\d{2}$/.test(from))||(to&&!/^\d{4}-\d{2}-\d{2}$/.test(to)))throw new Error('Período de reporte inválido.');
 const limit=250;
 const rows:Row[]=[];
 let total:number|undefined;
 for(let offset=0;total===undefined||offset<total;offset+=limit){
  const {data,error}=await rpc('farmi_candidate_report_period',{p_scope:scope,p_inventory_revision:rev[1],p_personal_revision:rev[2],p_from:from,p_to:to,p_offset:offset,p_limit:limit});
  if(error){
   if(offset===0&&missing(error.code))return null;
   if(error.code==='40001')throw new Error('El historial cambió en otra sesión. Actualiza Farmi antes de consultar nuevamente.');
   throw new Error(error.message);
  }
  if(!record(data)||data.scope!==scope||data.inventory_revision!==rev[1]||data.personal_revision!==rev[2]||data.offset!==offset||typeof data.total!=='number'||!Number.isSafeInteger(data.total)||data.total<0||(total!==undefined&&data.total!==total)||!Array.isArray(data.rows)||data.rows.length!==Math.min(limit,Math.max(0,data.total-offset)))throw new Error('Respuesta incompleta o inconsistente del reporte.');
  total=data.total;
  for(const row of data.rows){
   if(!record(row)||typeof row.date!=='string')throw new Error('Registro de reporte inválido.');
   const date=businessDateKey(row.date);
   if(!date||(from&&date<from)||(to&&date>to))throw new Error('Registro fuera del período solicitado.');
   rows.push(row);
  }
 }
 return rows;
}
