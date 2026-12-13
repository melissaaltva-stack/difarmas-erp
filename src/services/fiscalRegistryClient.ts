import { requireSupabase } from './supabaseClient';
import type { FiscalBillingInfo } from '../domain/types';
import { appendFiscalAuthorization } from './fiscalAuthorizationRegistry';
import { businessDateKey } from './reportingService';
import { isValidDateOnly } from '../utils/dates';

export type FiscalHistoryRow={id:string;issuer_rtn:string;cai:string;series:string;range_start:string;range_end:string;recorded_day:string;expiry:string;status:'unverified';recorded_by:string|null};
export const fiscalRegistryEnabled=()=>import.meta.env.VITE_FARMI_STAGED_FISCAL_REGISTRY==='true';
export function parseFiscalHistory(value:unknown):FiscalHistoryRow[]{
 if(!Array.isArray(value)||value.length>100)throw new Error('Respuesta fiscal no válida.');
 return value.map(row=>{
  if(!row||typeof row!=='object'||!['id','issuer_rtn','cai','series','range_start','range_end','recorded_day','expiry'].every(k=>typeof row[k]==='string')||row.status!=='unverified'||(row.recorded_by!==null&&typeof row.recorded_by!=='string')||!/^\d{14}$/.test(row.issuer_rtn)||!/^[A-Z0-9]{6}(?:-[A-Z0-9]{6}){4}-[A-Z0-9]{2}$/.test(row.cai)||!/^\d{3}-\d{3}-01$/.test(row.series)||!/^\d{8}$/.test(row.range_start)||!/^\d{8}$/.test(row.range_end)||Number(row.range_start)<1||Number(row.range_end)<Number(row.range_start)||!isValidDateOnly(row.recorded_day)||!isValidDateOnly(row.expiry)||row.recorded_day>row.expiry)throw new Error('Respuesta fiscal no válida.');
  return {id:row.id,issuer_rtn:row.issuer_rtn,cai:row.cai,series:row.series,range_start:row.range_start,range_end:row.range_end,recorded_day:row.recorded_day,expiry:row.expiry,status:'unverified',recorded_by:row.recorded_by};
 });
}
export async function listFiscalHistory(offset:number):Promise<FiscalHistoryRow[]>{
 if(!fiscalRegistryEnabled())throw new Error('Registro fiscal no habilitado.');
 const {data,error}=await requireSupabase().rpc('farmi_fiscal_list_unverified',{p_limit:25,p_offset:offset});
 if(error)throw new Error('No se pudo consultar el registro fiscal. Verifica permisos y disponibilidad del entorno.');
 return parseFiscalHistory(data);
}
export async function registerFiscalHistory(info:FiscalBillingInfo,rtn:string):Promise<void>{
 if(!fiscalRegistryEnabled())throw new Error('Registro fiscal no habilitado.');
 const v=appendFiscalAuthorization([],'draft',info,rtn,businessDateKey(new Date()))[0];
 const {data,error}=await requireSupabase().rpc('farmi_fiscal_register_unverified',{p_rtn:v.issuerRtn,p_cai:v.cai,p_series:v.series,p_start:v.rangeStart,p_end:v.rangeEnd,p_expiry:v.expiry});
 if(error||typeof data!=='string'||!data)throw new Error('No se confirmó el registro. Revisa permisos, rango y disponibilidad antes de reintentar.');
}
