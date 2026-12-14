// Isolated restore verification only. No operational database replacement.
import {resolve} from 'node:path';
import {HOST,OWNER,PORT,normalizedPath} from './native-lib.mjs';
export const RESTORE_PORT=56434;
export const restoreRolesSql=[
 'anon','authenticated','service_role','farmi_native_auth_gateway','farmi_native_auth_service'
].map(role=>'create role '+role+' nologin noinherit nosuperuser nocreatedb nocreaterole noreplication nobypassrls;').join('\n');
export function verifyRestoreIdentity(actual,expected,source){
 if(RESTORE_PORT===PORT||normalizedPath(expected)===normalizedPath(source)||!actual||actual.user!==OWNER||actual.port!==RESTORE_PORT||actual.host!==HOST||actual.listen!==HOST||Math.floor(actual.version/10000)!==17||typeof actual.data!=='string'||normalizedPath(actual.data)!==normalizedPath(expected))throw Error('Clúster de restauración no identificado; operación bloqueada.');
}
export const REQUIRED_TABLES=['public.erp_state','private.farmi_shared_inventory','auth.users','farmi_native.installation'];
export const PILOT_TABLES=[...REQUIRED_TABLES,'farmi_native_auth.credentials','private.farmi_native_fiscal_drafts','private.farmi_native_cash_shifts','private.farmi_native_cash_entries','private.farmi_native_cash_closures','private.farmi_native_debt_trial_payments','private.farmi_native_debt_cash_links'];
// Fixed internal identifiers only. No user-provided SQL, no data is printed.
export function fingerprintSql(table){
 if(!PILOT_TABLES.includes(table))throw Error('Tabla fuera de la verificación.');
 return "set timezone='UTC'; set datestyle='ISO, YMD'; select json_build_object('count',count(*),'sha256',encode(sha256(convert_to(coalesce(string_agg(h,'' order by h),''),'UTF8')),'hex')) from (select encode(sha256(convert_to(to_jsonb(t)::text,'UTF8')),'hex') h from "+table+" t) q;";
}
export function verifyFingerprint(value){
 if(!value||!Number.isSafeInteger(value.count)||value.count<0||typeof value.sha256!=='string'||!/^[a-f0-9]{64}$/.test(value.sha256))throw Error('Huella de tabla inválida.');
 return value;
}
