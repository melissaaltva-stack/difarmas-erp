import type {SaleRecord} from '../domain/types';
import {withHistoricalFiscalData,type LayoutData} from './printLayout';
import {fiscalRegistryEnabled,readInternalFiscalSnapshot} from './fiscalRegistryClient';
import type {InternalFiscalSnapshot} from './fiscalAuthorizationRegistry';
import {requireSupabase} from './supabaseClient';

type Options={remote:boolean;userId:string;requireSnapshot?:boolean};
type Dependencies={enabled:()=>boolean;read:(sale:SaleRecord)=>Promise<InternalFiscalSnapshot|null>;currentUser:()=>Promise<string|undefined>};
const dependencies:Dependencies={
 enabled:fiscalRegistryEnabled,read:readInternalFiscalSnapshot,
 currentUser:async()=>{const {data,error}=await requireSupabase().auth.getSession();return error?undefined:data.session?.user.id;}
};
/** Read-only after a confirmed sale. A print error must never cause a sale retry. */
export async function prepareFiscalInvoicePrint(data:LayoutData,sale:SaleRecord,options:Options,deps:Dependencies=dependencies):Promise<LayoutData>{
 if(!deps.enabled())return data;
 if(!options.remote||!options.userId)throw new Error('Conecta Farmi para confirmar los datos históricos antes de imprimir.');
 if(await deps.currentUser()!==options.userId)throw new Error('La sesión cambió. Abre el historial de la cuenta actual.');
 const snapshot=await deps.read(sale);
 if(await deps.currentUser()!==options.userId)throw new Error('La sesión cambió. No se imprimió el documento.');
 if(snapshot)return withHistoricalFiscalData(data,sale,snapshot);
 if(options.requireSnapshot)throw new Error('La venta está registrada, pero falta confirmar su autorización histórica. Revisa el historial antes de reintentar la impresión.');
 return {...data,values:{...data.values,legend:''}};
}
