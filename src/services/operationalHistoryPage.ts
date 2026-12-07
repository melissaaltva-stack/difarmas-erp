import {requireSupabase} from './supabaseClient';
export type HistoryScope='purchases'|'inventoryMovements';
export type HistoryFilters={from:string;to:string;search:string;supplier?:string;payment?:string};
export type HistoryPage<T>={total:number;page:number;rows:T[]};
export async function loadOperationalHistoryPage<T>(scope:HistoryScope,revision:string,filters:HistoryFilters,page:number):Promise<HistoryPage<T>|null>{
 const value=JSON.parse(revision);
 if(!Array.isArray(value)||value[0]!=='shared'||typeof value[1]!=='string'||(value[2]!==null&&typeof value[2]!=='string'))throw new Error('No se pudo verificar la revisión del historial.');
 const {data,error}=await requireSupabase().rpc('farmi_operational_history_page',{p_scope:scope,p_inventory_revision:value[1],p_personal_revision:value[2],p_from:filters.from,p_to:filters.to,p_search:filters.search,p_supplier:filters.supplier??'',p_payment:filters.payment??'',p_timezone:Intl.DateTimeFormat().resolvedOptions().timeZone||'UTC',p_page:page});
 if(error?.code==='PGRST202'||error?.code==='42883')return null;
 if(error?.code==='40001')throw new Error('El historial cambió en otra sesión. Actualiza Farmi antes de consultar nuevamente.');
 if(error)throw new Error(error.message);
 if(!data||!Number.isSafeInteger(data.total)||data.total<0||!Number.isSafeInteger(data.page)||data.page<1||data.page>Math.max(1,Math.ceil(data.total/25))||!Array.isArray(data.rows)||data.rows.length!==Math.min(25,Math.max(0,data.total-(data.page-1)*25)))throw new Error('Respuesta de paginación inválida.');
 return data as HistoryPage<T>;
}
/** Read the complete filter at the exact same revision. Never export a partial
 * result if a page fails, the revision changes, or the endpoint disappears. */
export async function loadOperationalHistoryExport<T>(scope:HistoryScope,revision:string,filters:HistoryFilters,total:number):Promise<T[]>{
 const rows:T[]=[];
 for(let page=1;page<=Math.max(1,Math.ceil(total/25));page++){
  const result=await loadOperationalHistoryPage<T>(scope,revision,filters,page);
  if(!result||result.total!==total||result.page!==page)throw new Error('El historial cambió durante la exportación. Actualiza Farmi e inténtalo nuevamente.');
  rows.push(...result.rows);
 }
 if(rows.length!==total)throw new Error('No se recuperaron todos los registros.');
 return rows;
}
