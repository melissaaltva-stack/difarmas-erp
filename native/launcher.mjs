// Database foundation, NOT an ERP UI or production installer.
// A dedicated user-owned cluster; no Docker, remote credentials or linked projects.
import { spawnSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync, lstatSync, realpathSync } from 'node:fs';
import { join, dirname, resolve, isAbsolute } from 'node:path';
import { homedir } from 'node:os';
import { fileURLToPath } from 'node:url';
import { PORT,HOST,OWNER,DATABASE,cleanEnv,verifyIdentity,readSchema,serverIdentitySql,postgresStartStdio,sha256 } from './native-lib.mjs';
const root=dirname(dirname(fileURLToPath(import.meta.url)));
const win=process.platform==='win32';
const parent=win?process.env.LOCALAPPDATA:homedir();
if(!parent||!isAbsolute(parent))throw new Error('No se pudo determinar el directorio de datos local.');
const home=join(parent,win?'DIFARMAS-FarmiNativePilot-v1':'.farmi-native-pilot-v1');
const data=join(home,'pgdata'), marker=join(home,'installation.json'), secret=join(home,'owner-password'), log=join(home,'postgres.log');
const defaultBin=win?join(process.env.ProgramFiles||'C:\\Program Files','PostgreSQL','17','bin'):'/usr/lib/postgresql/17/bin';
const bin=resolve(process.env.FARMI_PG_BIN||defaultBin);
const env=cleanEnv();
const command=process.argv[2]||'status';
function run(name,args,{input,extraEnv={},allowed=[0],timeout=120000,stdio}={}){
 const executable=join(bin,name+(win?'.exe':''));
 if(!existsSync(executable))throw new Error('No se encontró '+name+' de PostgreSQL 17. Instala los binarios oficiales.');
 const res=spawnSync(executable,args,{encoding:'utf8',input,env:{...env,...extraEnv},windowsHide:true,timeout,maxBuffer:16*1024*1024,...(stdio?{stdio}:{})});
 if(res.error||!allowed.includes(res.status)){
  // Errors may include local data: never print SQL, passwords, or subprocess stderr.
  throw new Error(name+' falló ('+(res.error?.code||res.status||'sin código')+'). Conserva la carpeta local y revisa postgres.log. No se reinicia ni elimina la base.');
 }
 return res;
}
function tool(name,args){
 const res=spawnSync(name,args,{encoding:'utf8',env,windowsHide:true,timeout:30000});
 if(res.error||res.status!==0)throw new Error('No se pudo proteger el directorio de datos de Windows.');
 return res.stdout;
}
function protect(){
 if(win){
  const sid=tool('whoami.exe',['/user','/fo','csv','/nh']).match(/S-1-\d+(?:-\d+)+/)?.[0];
  if(!sid)throw new Error('No se pudo identificar al usuario de Windows.');
  tool('icacls.exe',[home,'/inheritance:r','/grant:r','*'+sid+':(OI)(CI)F']);
 }
}
function checkVersion(){
 if(!/^postgres \(PostgreSQL\) 17\./.test(run('postgres',['--version']).stdout.trim()))throw new Error('Este piloto requiere PostgreSQL 17; no se modificará un clúster de otra versión.');
}
function checkFiles(){
 for(const p of [home,data,marker,secret]){
  if(!existsSync(p)||lstatSync(p).isSymbolicLink())throw new Error('Instalación incompleta o redirigida; no se sobrescribe.');
 }
 const m=JSON.parse(readFileSync(marker,'utf8'));
 if(m.kind!=='FARMI_NATIVE_PILOT'||m.version!==1||m.port!==PORT||m.owner!==OWNER||m.database!==DATABASE)throw new Error('Instalación no reconocida.');
 if(readFileSync(join(data,'PG_VERSION'),'utf8').trim()!=='17')throw new Error('Versión de datos inesperada.');
 if(!/^[a-f0-9]{64}$/.test(readFileSync(secret,'utf8').trim()))throw new Error('Credencial local inválida.');
 return m;
}
function prepare(){
 const schema=readSchema(root);checkVersion();
 if(existsSync(home)){
  const m=checkFiles();
  if(m.plan!==schema.hash)throw new Error('El esquema cambió. No hay migración automática: requiere respaldo y actualización revisada.');
  return schema;
 }
 mkdirSync(home,{mode:0o700});protect();
 const password=randomBytes(32).toString('hex');
 writeFileSync(secret,password+'\n',{mode:0o600,flag:'wx'});
 run('initdb',['-D',data,'--username='+OWNER,'--auth=scram-sha-256','--pwfile='+secret,'--encoding=UTF8','--locale=C']);
 writeFileSync(marker,JSON.stringify({kind:'FARMI_NATIVE_PILOT',version:1,port:PORT,owner:OWNER,database:DATABASE,plan:schema.hash},null,2)+'\n',{mode:0o600,flag:'wx'});
 return schema;
}
function psql(db,sql,{transaction=false}={}){
 if(!['postgres',DATABASE].includes(db))throw new Error('Base ajena al piloto');
 return run('psql',['-X','--no-password','-h',HOST,'-p',String(PORT),'-U',OWNER,'-d',db,'-v','ON_ERROR_STOP=1','-qAt',...(transaction?['--single-transaction']:[]),'-f','-'],{input:sql,extraEnv:{PGPASSWORD:readFileSync(secret,'utf8').trim(),PGCONNECT_TIMEOUT:'5'}}).stdout.trim();
}
function identity(){
 const result=psql('postgres',serverIdentitySql);
 const actual=JSON.parse(result);
 verifyIdentity(actual,realpathSync(data));
}
function running(){return run('pg_ctl',['status','-D',data],{allowed:[0,3]}).status===0;}
function start(){
 const schema=prepare();
 // A Windows postgres child may retain pg_ctl's captured pipe handles.
 // Discard all inherited stdio for this daemon launch; PostgreSQL writes to -l.
 if(!running())run('pg_ctl',['start','-D',data,'-l',log,'-w','-t','60','-o','-h 127.0.0.1 -p 56432'],{stdio:postgresStartStdio(),timeout:90000});
 identity();
 if(psql('postgres',"select 1 from pg_database where datname='farmi_native_pilot';")!=='1')psql('postgres','create database farmi_native_pilot;');
 const exists=psql(DATABASE,"select case when to_regclass('farmi_native.installation') is null then 0 else 1 end;");
 if(exists==='0'){
  const nonempty=psql(DATABASE,"select count(*) from pg_class c join pg_namespace n on n.oid=c.relnamespace where n.nspname in ('public','private','auth','farmi_native') and c.relkind in ('r','p','v','m');");
  if(nonempty!=='0')throw new Error('Base no vacía sin manifiesto; no se ejecutan migraciones.');
  psql(DATABASE,schema.sql,{transaction:true});
 }
 validate(schema.hash);
 console.log('Farmi Native · base piloto iniciada y esquema verificado. Sin Docker. Aún no incluye interfaz ERP ni autenticación.');
}
function validate(hash){
 const record=psql(DATABASE,'select plan_sha256 from farmi_native.installation where singleton;');
 if(record!==hash)throw new Error('La base no corresponde al manifiesto local.');
 const checks=psql(DATABASE,"select case when exists(select 1 from private.farmi_shared_inventory where singleton) and not has_table_privilege('authenticated','public.erp_state','UPDATE') and not exists(select 1 from pg_roles where rolname in ('anon','authenticated','service_role') and rolcanlogin) and exists(select 1 from pg_trigger where tgname='farmi_local_no_cai' and not tgisinternal) then 1 else 0 end;");
 if(checks!=='1')throw new Error('Controles del piloto incompletos.');
}
function status(){
 const m=checkFiles();checkVersion();if(!running()){console.log('Farmi Native detenido. Los datos se conservan.');return;}
 identity();validate(m.plan);console.log('Farmi Native disponible: PostgreSQL 17 local, esquema identificado y controles verificados.');
}
function stop(){
 checkFiles();checkVersion();
 if(running()){identity();run('pg_ctl',['stop','-D',data,'-m','fast','-w','-t','60']);}
 console.log('Base nativa detenida. No se eliminaron archivos.');
}
function smoke(){
 const m=checkFiles();identity();validate(m.plan);
 // Rollback-only synthetic test; no user or commercial record persists.
 psql(DATABASE,readFileSync(join(root,'native','smoke.sql'),'utf8'),{transaction:true});
 console.log('Prueba SQL de permisos, escritura y rollback aprobada.');
}
// Separate additive module: never rewrite the N01 manifest or existing accounts.
function authModuleHash(){
 const sql=readFileSync(join(root,'native','auth-schema.sql'),'utf8').replace(/\r\n/g,'\n');
 return {sql,hash:sha256(sql)};
}
function authPrepare(){
 const m=checkFiles();identity();validate(m.plan);
 const {sql,hash}=authModuleHash();
 const exists=psql(DATABASE,"select case when to_regclass('farmi_native.auth_module') is null then 0 else 1 end;");
 if(exists==='0'){
  const conflicts=psql(DATABASE,"select case when exists(select 1 from pg_namespace where nspname='farmi_native_auth') or exists(select 1 from pg_roles where rolname='farmi_native_auth_gateway') then 1 else 0 end;");
  if(conflicts!=='0')throw new Error('Módulo de autenticación previo sin manifiesto; no se sobrescribe.');
  psql(DATABASE,sql+"\ncreate table farmi_native.auth_module(singleton boolean primary key check(singleton),schema_sha256 text not null);\ninsert into farmi_native.auth_module values(true,'"+hash+"');",{transaction:true});
 }
 authValidate(hash);
 console.log('Núcleo de autenticación local preparado. Aún no hay servicio de login ni usuarios permanentes.');
}
function authValidate(hash){
 if(psql(DATABASE,'select schema_sha256 from farmi_native.auth_module where singleton;')!==hash)throw new Error('El módulo de autenticación cambió; requiere actualización revisada.');
}
function authSmoke(){
 const m=checkFiles();identity();validate(m.plan);authValidate(authModuleHash().hash);
 psql(DATABASE,readFileSync(join(root,'native','auth-smoke.sql'),'utf8'),{transaction:true});
 console.log('Pruebas de límites de autenticación y sesiones aprobadas; datos sintéticos revertidos.');
}
try{
 switch(command){case 'start':start();break;case 'status':status();break;case 'stop':stop();break;case 'smoke':smoke();break;case 'auth-prepare':authPrepare();break;case 'auth-smoke':authSmoke();break;default:throw new Error('Usa start, status, stop, smoke, auth-prepare o auth-smoke.');}
}catch(e){console.error(e.message);process.exitCode=1;}
