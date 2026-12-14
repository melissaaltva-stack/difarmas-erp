import { createHash } from 'node:crypto';
import { readFileSync, realpathSync, lstatSync } from 'node:fs';
import { resolve, relative, isAbsolute, sep, join } from 'node:path';
export const PORT=56432, HOST='127.0.0.1', OWNER='farmi_native_owner', DATABASE='farmi_native_pilot';
// inet::text can include /32; host(inet) returns just the address.
export const serverIdentitySql="select json_build_object('user',current_user,'port',inet_server_port(),'host',host(inet_server_addr()),'listen',current_setting('listen_addresses'),'version',current_setting('server_version_num')::integer,'data',current_setting('data_directory'));";
export const postgresStartStdio=()=>['ignore','ignore','ignore'];
export const sha256=text=>createHash('sha256').update(text).digest('hex');
export function cleanEnv(source=process.env) {
 return {...Object.fromEntries(Object.entries(source).filter(([k])=>!/^(PG|SUPABASE|VITE|DATABASE_URL|VERCEL)/i.test(k))),LC_ALL:'C',LANG:'C'};
}
export function normalizedPath(path) {
 const result=resolve(path);
 return process.platform==='win32'?result.toLowerCase():result;
}
export function verifyIdentity(data,expectedPath) {
 if(!data||data.user!==OWNER||data.port!==PORT||data.host!==HOST||data.listen!==HOST||Math.floor(data.version/10000)!==17||typeof data.data!=='string'||normalizedPath(data.data)!==normalizedPath(expectedPath))throw new Error('Servidor distinto del clúster nativo esperado; operación bloqueada.');
}
export function readSchema(root) {
 const base=realpathSync(root);
 const safeRead=p=>{
  if(typeof p!=='string'||isAbsolute(p)||p.split(/[\\/]/).includes('..')||! /^(native\/bootstrap\.sql|supabase\/(migrations|operations|tests)\/[a-zA-Z0-9_]+\.sql|local\/sql\/[a-zA-Z0-9_]+\.sql)$/.test(p))throw new Error('Ruta SQL fuera del plan nativo');
  const abs=realpathSync(join(base,p)),rel=relative(base,abs);
  if(rel.startsWith('..'+sep)||isAbsolute(rel)||!lstatSync(abs).isFile())throw new Error('Archivo SQL externo al repositorio');
  const sql=readFileSync(abs,'utf8').replace(/\r\n/g,'\n');
  if(/^\s*\\/m.test(sql)||/^\s*(commit|rollback|begin)\s*;\s*$/im.test(sql))throw new Error('Comando de cliente o transacción no permitido en el plan: '+p);
  return sql;
 };
 const plan=JSON.parse(readFileSync(join(base,'local','migration-plan.json'),'utf8'));
 if(plan.version!==2||!Array.isArray(plan.files)||plan.files.length!==43||new Set(plan.files).size!==plan.files.length||plan.files.at(-1)!=='local/sql/pilot_guard.sql')throw new Error('Plan distinto del piloto aprobado; requiere revisión explícita');
 const names=['native/bootstrap.sql',...plan.files];
 const scripts=names.map(path=>({path,sql:safeRead(path)}));
 const hash=sha256(JSON.stringify(scripts.map(x=>({path:x.path,hash:sha256(x.sql)}))));
 const sql=scripts.map(x=>'-- '+x.path+'\n'+x.sql+'\n').join('\n')+
`create schema farmi_native;
revoke all on schema farmi_native from public,anon,authenticated,service_role;
create table farmi_native.installation(singleton boolean primary key check(singleton), plan_sha256 text not null, created_at timestamptz not null default now());
insert into farmi_native.installation values(true,'${hash}',now());
`;
 return {hash,sql,count:scripts.length};
}

export function syntheticSmokeDiagnostics(stderr){
 const lines=String(stderr??'').split(/\r?\n/);
 // Only diagnostic headers and explicit test checkpoints; never SQL, DETAIL, HINT,
 // query text, credentials, or multiline context.
 const out=[];
 for(const line of lines){
  const phase=line.match(/^psql:<stdin>:\d+: NOTICE:\s+(?:[0-9A-Z]{5}:\s+)?FARMI_LOT_PHASE: ([a-z0-9_]+)$/);
  if(phase){out.push('Lot smoke phase: '+phase[1]);continue;}
  const err=line.match(/^psql:<stdin>:(\d+): ERROR:\s+([0-9A-Z]{5}):\s+(.+)$/);
  if(err)out.push('Synthetic SQL error at line '+err[1]+' ['+err[2]+']: '+err[3].slice(0,240));
  const context=line.match(/^CONTEXT:\s+PL\/pgSQL function ([a-zA-Z0-9_.(),\s]+) line (\d+) at (?:SQL statement|assignment|RAISE|IF|PERFORM|RETURN|EXECUTE)/);
  if(context)out.push('SQL context: '+context[1]+' line '+context[2]);
 }
 return out.slice(-20);
}
