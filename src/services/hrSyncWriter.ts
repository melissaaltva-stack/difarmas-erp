type Mode='employee'|'attendance'|'leave.create'|'leave.review';
type Row=Record<string,unknown>;
type Result={data:unknown;error:{code?:string;message?:string}|null};
type Rpc=(name:string,args:Record<string,unknown>)=>Promise<Result>;
function fingerprint(mode:Mode,row:Row,expected:string|null){
 const stable={...row};
 delete stable.updated_at;delete stable.reviewed_at;
 if(expected===null&&mode!=='leave.review'){delete stable.id;delete stable.created_at;delete stable.requested_at;}
 return JSON.stringify([mode,expected,Object.entries(stable).sort(([a],[b])=>a.localeCompare(b))]);
}
// Keep only an in-memory copy of the exact pending HR record; the browser's
// durable journal retains only operation ID/hash/time, never personnel data.
export function createHrSyncWriter(rpc:Rpc){
 let pending:{hash:string;args:Record<string,unknown>}|null=null;
 return async(mode:Mode,row:Row,expected:string|null):Promise<Result>=>{
  const hash=fingerprint(mode,row,expected),args=pending?.hash===hash?pending.args:{p_mode:mode,p_row:row,p_expected_updated_at:expected};
  if(!pending)pending={hash,args};
  const result=await rpc('farmi_sync_hr_write_candidate',args);
  if(!result.error||result.error.code==='FARMI_SYNC_RECONCILED'||result.error.code==='40001'&&/no se registró/i.test(result.error.message??''))pending=null;
  return result;
 };
}
