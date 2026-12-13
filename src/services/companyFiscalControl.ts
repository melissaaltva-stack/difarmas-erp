import {requireSupabase} from './supabaseClient';
import {isValidDateOnly} from '../utils/dates';
import {businessDateKey} from './reportingService';
import {fiscalRegistryEnabled} from './fiscalRegistryClient';
const fields=['base0','base15','base18','tax15','tax18','total'] as const;
export type CompanyFiscalTotals=Record<(typeof fields)[number],number>;
export type CompanyFiscalReport={scope:'company-fiscal-control';from:string;to:string;workspaces:number;invalidWorkspaces:number;sales:number;adjustments:number;invalidDates:number;unreconciled:number;complete:boolean;totals:CompanyFiscalTotals|null};
const record=(v:unknown):v is Record<string,unknown>=>!!v&&typeof v==='object'&&!Array.isArray(v);
const count=(v:unknown):v is number=>typeof v==='number'&&Number.isSafeInteger(v)&&v>=0;
const cents=(v:unknown):v is number=>typeof v==='number'&&Number.isFinite(v)&&Number.isSafeInteger(Math.round(v*100))&&Math.abs(v*100-Math.round(v*100))<0.0001;
export function validCompanyFiscalPeriod(from:string,to:string,today=businessDateKey(new Date())):boolean{
 return isValidDateOnly(from)&&isValidDateOnly(to)&&isValidDateOnly(today)&&from<=to&&to<=today&&(Date.parse(to+'T00:00:00Z')-Date.parse(from+'T00:00:00Z'))/86400000<=366;
}
export function parseCompanyFiscalControl(value:unknown,from:string,to:string):CompanyFiscalReport{
 const fail=()=>{throw new Error('Respuesta de control empresarial inválida o incompleta.');};
 if(!record(value)||value.scope!=='company-fiscal-control'||value.from!==from||value.to!==to||typeof value.complete!=='boolean')return fail();
 const {workspaces,invalidWorkspaces,sales,adjustments,invalidDates,unreconciled,complete,totals}=value;
 if(!count(workspaces)||!count(invalidWorkspaces)||!count(sales)||!count(adjustments)||!count(invalidDates)||!count(unreconciled)||!Number.isSafeInteger(sales+adjustments)||invalidWorkspaces>workspaces||unreconciled>sales+adjustments||complete!==(invalidWorkspaces===0&&invalidDates===0&&unreconciled===0))return fail();
 if(totals===null){if(invalidWorkspaces===0||sales!==0||adjustments!==0)return fail();}
 else{
  if(invalidWorkspaces!==0||!record(totals)||!fields.every(k=>cents(totals[k])))return fail();
  const t=totals as CompanyFiscalTotals;
  const sum=fields.slice(0,5).reduce((n,k)=>n+Math.round(t[k]*100),0);
  if(!Number.isSafeInteger(sum)||sum!==Math.round(t.total*100))return fail();
  if(sales+adjustments===unreconciled&&fields.some(k=>t[k]!==0))return fail();
 }
 return {scope:'company-fiscal-control',from,to,workspaces,invalidWorkspaces,sales,adjustments,invalidDates,unreconciled,complete,totals:totals as CompanyFiscalTotals|null};
}
export async function readCompanyFiscalControl(from:string,to:string,userId:string):Promise<CompanyFiscalReport>{
 if(!fiscalRegistryEnabled()||!userId||!validCompanyFiscalPeriod(from,to))throw new Error('Consulta fiscal no habilitada o período inválido.');
 const client=requireSupabase();
 const verify=async()=>{const {data,error}=await client.auth.getSession();if(error||data.session?.user.id!==userId)throw new Error('La sesión cambió. Vuelve a abrir el reporte.');};
 await verify();
 const {data,error}=await client.rpc('farmi_company_fiscal_control',{p_from:from,p_to:to});
 await verify();
 if(error)throw new Error('No se pudo consultar el control empresarial. Verifica permisos, conexión y versión de Testing.');
 return parseCompanyFiscalControl(data,from,to);
}
