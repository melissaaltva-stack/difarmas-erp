import {requireSupabase} from './supabaseClient';
import {syncCandidateRpc} from './syncCandidateRpc';
import {localActiveSyncEnvironment} from './localEnvironment';
import {localCloudConnection} from './localCloudConnection';

type Policy={revision:string;intake:boolean;portal:boolean;settings:any;methods:{code:string;enabled:boolean}[]};
export async function readSyncStorePolicy(signal?:AbortSignal):Promise<Policy>{
 const query=requireSupabase().rpc('farmi_sync_store_policy_read_candidate');
 const {data,error}=await (signal?query.abortSignal(signal):query);
 if(error)throw error;
 if(!data||typeof data.revision!=='string'||! /^[a-f0-9]{64}$/.test(data.revision)||typeof data.intake!=='boolean'||typeof data.portal!=='boolean'||typeof data.settings?.enabled!=='boolean'||!Array.isArray(data.settings.approvedIds)||!Array.isArray(data.methods))throw Error('Configuración de tienda no confirmada.');
 return data;
}
const flags:Record<string,string>={farmi_store_set_enabled:'enabled',farmi_web_intake_set:'requests_enabled',farmi_store_wholesale_enable:'wholesale_enabled',farmi_store_promotions_enable:'promotions_enabled',farmi_portal_admin_enable:'customer_portal_enabled'};
export function planSyncStorePolicy(name:string,args:Record<string,unknown>,expectedRevision:string){
 if(!/^[a-f0-9]{64}$/.test(expectedRevision))throw Error('Actualiza la configuración de tienda antes de guardar.');
 if(Object.prototype.hasOwnProperty.call(flags,name)&&Object.keys(args).join(',')==='p_enabled'&&typeof args.p_enabled==='boolean')return {mode:'flag',field:flags[name],enabled:args.p_enabled,expectedRevision};
 if(name==='farmi_web_payment_method_set'&&Object.keys(args).sort().join(',')==='p_code,p_enabled'&&typeof args.p_code==='string'&&typeof args.p_enabled==='boolean')return {mode:'method',code:args.p_code,enabled:args.p_enabled,expectedRevision};
 if(['farmi_store_set_product','farmi_store_promotion_authorize'].includes(name)&&Object.keys(args).sort().join(',')==='p_approved,p_product_id'&&typeof args.p_product_id==='string'&&typeof args.p_approved==='boolean')return {mode:name==='farmi_store_set_product'?'product':'promotion',productId:args.p_product_id,approved:args.p_approved,expectedRevision};
 if(name==='farmi_store_wholesale_rule'&&Object.keys(args).sort().join(',')==='p_min_qty,p_product_id'&&typeof args.p_product_id==='string'&&(args.p_min_qty===null||Number.isSafeInteger(args.p_min_qty)))return {mode:'wholesale',productId:args.p_product_id,minQty:args.p_min_qty,expectedRevision};
 if(name==='farmi_store_sanitary_review'&&Object.keys(args).sort().join(',')==='p_decision,p_evidence,p_expected,p_product_id,p_valid_until'&&[args.p_product_id,args.p_decision,args.p_evidence].every(x=>typeof x==='string')&&(args.p_expected===null||typeof args.p_expected==='string')&&(args.p_valid_until===null||typeof args.p_valid_until==='string'))return {mode:'sanitary',productId:args.p_product_id,decision:args.p_decision,evidence:args.p_evidence,expected:args.p_expected,validUntil:args.p_valid_until,expectedRevision};
 throw Error('Esta configuración todavía no está disponible en sincronización.');
}
export async function writeSyncStorePolicy(name:string,args:Record<string,unknown>,expectedRevision:string):Promise<Policy>{
 const command=planSyncStorePolicy(name,args,expectedRevision);
 await requireCloudPolicyAuthority();
 const result=await syncCandidateRpc('farmi_sync_store_policy_write_candidate',{p_command:command});
 if(result.error)throw result.error;
 return readSyncStorePolicy();
}
export async function requireCloudPolicyAuthority(){
 const status=await requireSupabase().rpc('farmi_sync_identity_read_candidate',{p_action:'status'});
 if(status.error||status.data?.canManageAccess!==true)throw Error('Devuelve la autoridad a Farmi Testing antes de publicar cambios en la tienda.');
 if(localActiveSyncEnvironment()){const local=await localCloudConnection.status();if(local.authority!=='cloud'||!local.connected)throw Error('Vincula Farmi Testing antes de publicar cambios en la tienda.');}
}
