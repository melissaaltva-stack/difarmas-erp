import type {SaleRecord} from '../domain/types';
import {requireSupabase} from './supabaseClient';
export type PosHistoryPage={total:number;page:number;rows:SaleRecord[]};
export async function loadPosHistoryPage(revision:string,from:string,to:string,search:string,page:number):Promise<PosHistoryPage|null>{
 const value=JSON.parse(revision);
 if(!Array.isArray(value)||value[0]!=='shared'||(value[2]!==null&&typeof value[2]!=='string'))throw new Error('No se pudo verificar la revisión de facturas.');
 const {data,error}=await requireSupabase().rpc('farmi_pos_history_page',{p_personal_revision:value[2],p_from:from,p_to:to,p_search:search,p_timezone:Intl.DateTimeFormat().resolvedOptions().timeZone||'UTC',p_page:page});
 if(error?.code==='PGRST202'||error?.code==='42883')return null;
 if(error?.code==='40001')throw new Error('Otra sesión modificó las facturas. Actualiza Farmi antes de consultar nuevamente.');
 if(error)throw new Error(error.message);
 if(!data||!Number.isSafeInteger(data.total)||data.total<0||!Number.isSafeInteger(data.page)||data.page<1||data.page>Math.max(1,Math.ceil(data.total/25))||!Array.isArray(data.rows)||data.rows.length!==Math.min(25,Math.max(0,data.total-(data.page-1)*25)))throw new Error('Respuesta de paginación inválida.');
 return data as PosHistoryPage;
}

// Per-POS-session memory only. Cached rows are a non-interactive preview until
// the server revalidates the exact revision and query; no persistence or cross-account cache.
export function createPosHistoryReader(){
 type Entry={data:PosHistoryPage;at:number};
 const entries=new Map<string,Entry>();
 const pending=new Map<string,Promise<PosHistoryPage|null>>();
 const key=(revision:string,from:string,to:string,search:string,page:number)=>JSON.stringify([revision,from,to,search,page]);
 return {
  peek(revision:string,from:string,to:string,search:string,page:number){
   const k=key(revision,from,to,search,page),entry=entries.get(k);
   return entry&&Date.now()-entry.at<60000?entry.data:null;
  },
  read(revision:string,from:string,to:string,search:string,page:number){
   const k=key(revision,from,to,search,page),existing=pending.get(k);
   if(existing)return existing;
   const request=loadPosHistoryPage(revision,from,to,search,page).then(data=>{
    entries.delete(k);
    if(data){entries.set(k,{data,at:Date.now()});while(entries.size>6)entries.delete(entries.keys().next().value!);}
    return data;
   }).catch(error=>{entries.delete(k);throw error;});
   pending.set(k,request);
   void request.finally(()=>{if(pending.get(k)===request)pending.delete(k);}).catch(()=>undefined);
   return request;
  }
 };
}
export type PosHistoryReader=ReturnType<typeof createPosHistoryReader>;
