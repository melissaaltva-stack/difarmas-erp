import {localTestingEnvironment} from './localEnvironment';
import {syncCandidateRequested,syncCandidateRpc} from './syncCandidateRpc';
import {requireSupabase} from './supabaseClient';
export type BranchInput={name:string;code:string;location:string};
export type DirectoryBranch=BranchInput&{id:string;status:'operational'|'pending';units?:number};
export type BranchDirectory={canManage:boolean;branches:DirectoryBranch[]};

const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const isObject=(v:unknown):v is Record<string,unknown>=>v!==null&&typeof v==='object'&&!Array.isArray(v);
export function validateBranchInput(input:BranchInput):BranchInput{
 const name=input.name.trim(),code=input.code.trim().toUpperCase(),location=input.location.trim();
 if(!name||name.length>100||/[\x00-\x1f\x7f]/.test(name)||! /^[A-Z0-9-]{1,10}$/.test(code)||location.length>240||/[\x00-\x1f\x7f]/.test(location))throw new Error('Escribe un nombre y un código válido (1 a 10 letras, números o guiones).');
 return {name,code,location};
}
function parseRow(value:unknown,admin:boolean):DirectoryBranch{
 if(!isObject(value)||typeof value.id!=='string'||!uuid.test(value.id)||typeof value.name!=='string'||typeof value.code!=='string'||typeof value.location!=='string'||(value.status!=='operational'&&value.status!=='pending'))throw new Error('Directorio de sucursales inválido.');
 const input=validateBranchInput({name:value.name,code:value.code,location:value.location});
 if(input.name!==value.name||input.code!==value.code||input.location!==value.location)throw new Error('Directorio de sucursales inválido.');
 if(admin){
  if(typeof value.units!=='number'||!Number.isFinite(value.units)||(value.status==='pending'&&value.units!==0))throw new Error('Existencias de sucursal inválidas.');
  return {...input,id:value.id,status:value.status,units:value.units};
 }
 if(value.status!=='operational'||Object.prototype.hasOwnProperty.call(value,'units'))throw new Error('Ámbito de sucursales inválido.');
 return {...input,id:value.id,status:value.status};
}
export function parseBranchDirectory(value:unknown):BranchDirectory{
 if(!isObject(value)||typeof value.canManage!=='boolean'||!Array.isArray(value.branches))throw new Error('Directorio de sucursales inválido.');
 const canManage=value.canManage,branches=value.branches.map(b=>parseRow(b,canManage));
 if(branches.filter(b=>b.status==='operational').length!==1||new Set(branches.map(b=>b.id)).size!==branches.length||new Set(branches.map(b=>b.code)).size!==branches.length||new Set(branches.map(b=>b.name.toLowerCase())).size!==branches.length)throw new Error('Directorio de sucursales inconsistente.');
 return {canManage,branches};
}
export const branchDirectoryEnabled=()=>localTestingEnvironment()||['https://euqvcpoicbyzdhemzlwu.supabase.co','https://farmi-e2e.invalid'].includes(import.meta.env.VITE_SUPABASE_URL?.trim());
export async function readBranchDirectory():Promise<BranchDirectory>{
 const {data,error}=await requireSupabase().rpc('farmi_branch_directory_read');
 if(error)throw new Error('No se pudo consultar el directorio de sucursales. Revisa tu conexión o permisos.');
 return parseBranchDirectory(data);
}
export async function saveBranch(id:string|null,raw:BranchInput,expected:BranchInput|null=null):Promise<DirectoryBranch>{
 const input=validateBranchInput(raw);
 if(id!==null&&!uuid.test(id))throw new Error('Sucursal inválida.');
 if(syncCandidateRequested()){
  if(id!==null&&!expected)throw new Error('Actualiza el directorio antes de editar.');
  const {data,error}=await syncCandidateRpc('farmi_sync_branch_write_candidate',{p_id:id,p_input:input,p_expected:expected});
  if(error)throw new Error(error.message||'No se confirmó el registro. Revisa el directorio antes de volver a intentarlo.');
  const savedId=data?.branch_id;
  if(typeof savedId!=='string'||!uuid.test(savedId))throw new Error('El registro no fue confirmado.');
  const row=(await readBranchDirectory()).branches.find(b=>b.id===savedId);
  if(!row)throw new Error('No se confirmó la lectura del directorio después del registro.');
  return row;
 }
 const {data,error}=await requireSupabase().rpc('farmi_branch_directory_save',{p_id:id,p_name:input.name,p_code:input.code,p_location:input.location});
 if(error)throw new Error(error.code==='23505'?'Ya existe una sucursal con ese nombre o código.':'No se confirmó el registro. Actualiza el directorio antes de volver a intentarlo.');
 return parseRow(data,true);
}
