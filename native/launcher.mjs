// Database foundation, NOT an ERP UI or production installer.
// A dedicated user-owned cluster; no Docker, remote credentials or linked projects.
import { spawnSync } from 'node:child_process';
import { randomBytes,randomUUID } from 'node:crypto';
import {hashPassword,normalizeUsername,tokenDigest} from './auth-core.mjs';
import {localBackupRoot,createLocalBackup,verifyBackup,backupNames,archiveDigest} from './backup-lib.mjs';
import {RESTORE_PORT,verifyRestoreIdentity,restoreRolesSql,PILOT_TABLES,REQUIRED_TABLES,fingerprintSql,verifyFingerprint} from './restore-lib.mjs';
import {newRecoveryKey,readRecoveryKey,exportEncrypted,importEncrypted,decryptArchive,retentionReport,outsideTree} from './backup-protection.mjs';
import {pinUpdateKey,readTrustedUpdateKey,uiIdentity,verifyUpdatePackage,stageUpdate,activeUi,activateUpdate,rollbackUpdate,recoverActiveUi} from './update-lib.mjs';
import {createAuthService,SERVICE_HOST,SERVICE_PORT} from './auth-service.mjs';
import { existsSync, mkdirSync, readFileSync, writeFileSync, lstatSync, realpathSync, mkdtempSync, copyFileSync, rmSync, constants } from 'node:fs';
import { join, dirname, resolve, isAbsolute } from 'node:path';
import { homedir } from 'node:os';
import { fileURLToPath } from 'node:url';
import { PORT,HOST,OWNER,DATABASE,cleanEnv,verifyIdentity,readSchema,serverIdentitySql,postgresStartStdio,sha256,syntheticSmokeDiagnostics } from './native-lib.mjs';
const root=dirname(dirname(fileURLToPath(import.meta.url)));
const win=process.platform==='win32';
const parent=win?process.env.LOCALAPPDATA:homedir();
if(!parent||!isAbsolute(parent))throw new Error('No se pudo determinar el directorio de datos local.');
const home=join(parent,win?'DIFARMAS-FarmiNativePilot-v1':'.farmi-native-pilot-v1');
const data=join(home,'pgdata'), marker=join(home,'installation.json'), secret=join(home,'owner-password'), log=join(home,'postgres.log'), serviceSecret=join(home,'auth-service-password');
const defaultBin=win?join(process.env.ProgramFiles||'C:\\Program Files','PostgreSQL','17','bin'):'/usr/lib/postgresql/17/bin';
const command=process.argv[2]||'status';
const scheduled=command==='backup-scheduled';
if(scheduled&&(!win||process.argv.length!==5||!isAbsolute(process.argv[3]||'')||!isAbsolute(process.argv[4]||'')||resolve(process.argv[4]).toLowerCase()!==resolve(home).toLowerCase()))throw Error('Ruta o cuenta de tarea programada incorrecta.');
const bin=resolve(scheduled?process.argv[3]:(process.env.FARMI_PG_BIN||defaultBin));
const env=cleanEnv();
function run(name,args,{input,extraEnv={},allowed=[0],timeout=120000,stdio,syntheticDiagnostic=false}={}){
 const executable=join(bin,name+(win?'.exe':''));
 if(!existsSync(executable))throw new Error('No se encontró '+name+' de PostgreSQL 17. Instala los binarios oficiales.');
 const res=spawnSync(executable,args,{encoding:'utf8',input,env:{...env,...extraEnv},windowsHide:true,timeout,maxBuffer:16*1024*1024,...(stdio?{stdio}:{})});
 if(res.error||!allowed.includes(res.status)){
  // Detailed diagnostics are only enabled for the explicit, synthetic hosted CI fixture.
  if(syntheticDiagnostic&&name==='psql'&&process.env.GITHUB_ACTIONS==='true'&&process.env.RUNNER_ENVIRONMENT==='github-hosted'&&['lot-smoke','adjustment-smoke','purchase-smoke','history-smoke','comparison-smoke','multi-purchase-smoke','priced-purchase-smoke','initial-purchase-smoke','purchase-order-smoke','order-receipt-smoke','partial-receipt-smoke','purchase-request-smoke','purchase-offer-smoke','offer-convert-smoke','manual-request-smoke','request-link-smoke','initial-order-smoke','offer-edit-smoke','pos-trial-smoke','standard-trial-smoke','trial-rounding-smoke','sales-history-smoke','fiscal-draft-smoke','fiscal-store-smoke','fiscal-audit-smoke','finance-overview-smoke','cash-shift-smoke','cash-entries-smoke','cash-closing-smoke','debt-accounts-smoke','debt-trial-smoke','debt-trial-history-smoke','debt-trial-cash-smoke'].includes(command))for(const line of syntheticSmokeDiagnostics(res.stderr))console.error(line);
  // Normal local errors may include data: never print SQL, passwords, or raw subprocess stderr.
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
function psql(db,sql,{transaction=false,syntheticDiagnostic=false}={}){
 if(!['postgres',DATABASE].includes(db))throw new Error('Base ajena al piloto');
 return run('psql',['-X','--no-password','-h',HOST,'-p',String(PORT),'-U',OWNER,'-d',db,'-v','ON_ERROR_STOP=1','-qAt',...(syntheticDiagnostic?['-v','VERBOSITY=verbose','-v','SHOW_CONTEXT=always']:[]),...(transaction?['--single-transaction']:[]),'-f','-'],{input:sql,syntheticDiagnostic,extraEnv:{PGPASSWORD:readFileSync(secret,'utf8').trim(),PGCONNECT_TIMEOUT:'5'}}).stdout.trim();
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
// Explicit additive service setup, leaving the N01/N02.1 hashes unchanged.
const serviceRole='farmi_native_auth_service';
function serviceModule(){
 const sql=readFileSync(join(root,'native','auth-service-schema.sql'),'utf8').replace(/\r\n/g,'\n');
 return {sql,hash:sha256(sql)};
}
// Text parameters are hex-encoded before fixed SQL interpolation. Never accept SQL from HTTP.
const sqlText=value=>{
 if(typeof value!=='string')throw new Error('Parámetro inválido');
 return "convert_from(decode('"+Buffer.from(value,'utf8').toString('hex')+"','hex'),'UTF8')";
};
function servicePassword(){
 if(!existsSync(serviceSecret)||!lstatSync(serviceSecret).isFile()||lstatSync(serviceSecret).isSymbolicLink())throw new Error('Credencial del servicio ausente o redirigida.');
 const pwd=readFileSync(serviceSecret,'utf8').trim();
 if(!/^[a-f0-9]{64}$/.test(pwd))throw new Error('Credencial del servicio inválida.');
 return pwd;
}
function serviceQuery(password,expression){
 // expression only from fixed internal adapter methods below.
 const sql="set local role farmi_native_auth_gateway;\nselect coalesce(("+expression+")::jsonb,'null'::jsonb)::text;";
 const result=run('psql',['-X','--no-password','-h',HOST,'-p',String(PORT),'-U',serviceRole,'-d',DATABASE,'-v','ON_ERROR_STOP=1','-qAt','--single-transaction','-f','-'],{input:sql,extraEnv:{PGPASSWORD:password,PGCONNECT_TIMEOUT:'3'},timeout:10000}).stdout.trim();
 return JSON.parse(result);
}
function serviceCheck(){
 const m=checkFiles();identity();validate(m.plan);authValidate(authModuleHash().hash);
 if(psql(DATABASE,'select schema_sha256 from farmi_native.auth_service_module where singleton;')!==serviceModule().hash)throw new Error('Manifiesto del servicio diferente.');
 const permissions=psql(DATABASE,"select case when exists(select 1 from pg_roles where rolname='farmi_native_auth_service' and rolcanlogin and not rolinherit and not rolsuper and not rolcreaterole and not rolcreatedb and not rolreplication and not rolbypassrls) and pg_has_role('farmi_native_auth_service','farmi_native_auth_gateway','MEMBER') and not pg_has_role('farmi_native_auth_service','authenticated','MEMBER') and not pg_has_role('farmi_native_auth_service','service_role','MEMBER') and not has_table_privilege('farmi_native_auth_service','auth.users','SELECT') and not has_table_privilege('farmi_native_auth_service','farmi_native_auth.credentials','SELECT') and not has_table_privilege('farmi_native_auth_service','public.erp_state','UPDATE') then 1 else 0 end;");
 if(permissions!=='1')throw new Error('Permisos del servicio inesperados.');
 const password=servicePassword(),actual=serviceQuery(password,'farmi_native_auth.service_identity()');
 if(actual?.database!==DATABASE||actual.plan!==m.plan||actual.user!==serviceRole)throw new Error('Identidad del servicio inesperada.');
 verifyIdentity({...actual,user:OWNER,listen:HOST},realpathSync(data));
 return password;
}
function servicePrepare(){
 const m=checkFiles();identity();validate(m.plan);authValidate(authModuleHash().hash);
 const {sql,hash}=serviceModule();
 const present=psql(DATABASE,"select case when to_regclass('farmi_native.auth_service_module') is null then 0 else 1 end;");
 if(present==='0'){
  if(existsSync(serviceSecret)||psql(DATABASE,"select count(*) from pg_roles where rolname='farmi_native_auth_service';")!=='0')throw new Error('Servicio incompleto sin manifiesto; no se sobrescribe.');
  const password=randomBytes(32).toString('hex');
  writeFileSync(serviceSecret,password+'\n',{mode:0o600,flag:'wx'});
  psql(DATABASE,sql+"\nalter role farmi_native_auth_service login password '"+password+"';\ncreate table farmi_native.auth_service_module(singleton boolean primary key check(singleton),schema_sha256 text not null);\ninsert into farmi_native.auth_service_module values(true,'"+hash+"');",{transaction:true});
 }
 serviceCheck();console.log('Servicio local preparado con rol de ejecución limitado.');
}
async function createAdmin(){
 const m=checkFiles();identity();validate(m.plan);authValidate(authModuleHash().hash);
 const username=process.argv[3]??'admin-local',email=normalizeUsername(username);
 const password='Fl!'+randomBytes(18).toString('base64url')+'9',hash=await hashPassword(password),id=randomUUID();
 // No update/upsert: once any credential/account exists, refuse a second bootstrap.
 psql(DATABASE,"lock table auth.users,farmi_native_auth.credentials in share row exclusive mode;\n"+
 "do $bootstrap$ begin if exists(select 1 from auth.users) or exists(select 1 from farmi_native_auth.credentials) then raise exception 'Ya existe una cuenta; no se sobrescribe';end if;end $bootstrap$;\n"+
 "insert into auth.users(id,email,raw_app_meta_data) values ("+sqlText(id)+"::uuid,"+sqlText(email)+",'"+'{"farmi_active":true,"farmi_role":"Administrador"}'+"');\n"+
 "insert into farmi_native_auth.credentials(user_id,password_hash) values("+sqlText(id)+"::uuid,"+sqlText(hash)+");",{transaction:true});
 console.log('Usuario: '+email.split('@')[0]+'\nContraseña generada: '+password+'\nGuárdala de forma segura; no se volverá a mostrar.');
}
function serveAuth(withUi=false,recoverUi=false,onReady=null){
 const password=serviceCheck();
 if(withUi){uiValidate();inventorySearchValidate();catalogValidate();lotValidate();adjustmentValidate();directoryValidate();purchaseValidate();historyValidate();comparisonValidate();multiPurchaseValidate();pricedPurchaseValidate();initialPurchaseValidate();purchaseOrderValidate();orderReceiptValidate();partialReceiptValidate();purchaseRequestValidate();purchaseOfferValidate();offerConvertValidate();manualRequestValidate();requestLinkValidate();initialOrderValidate();offerEditValidate();offerHistoryValidate();suggestionsValidate();posPreviewValidate();salesHistoryValidate();fiscalDraftValidate();fiscalStoreValidate();fiscalAuditValidate();financeOverviewValidate();cashShiftValidate();cashEntriesValidate();cashClosingValidate();debtAccountsValidate();debtTrialValidate();debtTrialHistoryValidate();debtTrialCashValidate();debtTrialCashLinkValidate();}
 const query=expression=>serviceQuery(password,expression);
 const store={
  credential:email=>query("farmi_native_auth.credential_for("+sqlText(email)+")"),
  issue:(id,hash,digest)=>query("farmi_native_auth.issue_session("+sqlText(id)+"::uuid,"+sqlText(hash)+","+sqlText(digest)+")"),
  user:digest=>query("farmi_native_auth.session_user("+sqlText(digest)+")"),
  revoke:digest=>query("to_jsonb(farmi_native_auth.revoke_session("+sqlText(digest)+"))")
 };
 let assets=null;
 if(withUi){
  store.inventory=(digest,offset)=>{
   if(!Number.isInteger(offset)||offset<0||offset>1000000)throw new Error('Página inválida');
   return query("farmi_native_auth.inventory_page("+sqlText(digest)+","+offset+")");
  };
  store.inventorySearch=(digest,offset,q,stock)=>{
   if(!Number.isInteger(offset)||offset<0||offset>1000000||offset%50!==0||typeof q!=='string'||[...q].length>100||!['all','available','low','zero','archived'].includes(stock))throw new Error('Filtro inválido');
   return query("farmi_native_auth.inventory_search("+sqlText(digest)+","+offset+","+sqlText(q)+","+sqlText(stock)+")");
  };
  const idSql=id=>{if(id===null)return 'null::bigint';if(!Number.isSafeInteger(id)||id<=0)throw new Error('Producto inválido');return String(id)+'::bigint';};
  store.catalogDetail=(digest,id)=>query("farmi_native_auth.catalog_detail("+sqlText(digest)+","+idSql(id)+")");
  store.catalogSave=(digest,id,revision,fields)=>query("farmi_native_auth.catalog_save("+sqlText(digest)+","+idSql(id)+","+sqlText(revision)+"::uuid,"+sqlText(JSON.stringify(fields))+"::jsonb)");
  store.lotDetail=(digest,id)=>query("farmi_native_auth.lot_detail("+sqlText(digest)+","+idSql(id)+")");
  store.lotOpen=(digest,id,revision,fields)=>query("farmi_native_auth.lot_open("+sqlText(digest)+","+idSql(id)+","+sqlText(revision)+"::uuid,"+sqlText(JSON.stringify(fields))+"::jsonb)");
  store.lotAdjust=(digest,id,revision,fields)=>query("farmi_native_auth.lot_adjust("+sqlText(digest)+","+idSql(id)+","+sqlText(revision)+"::uuid,"+sqlText(JSON.stringify(fields))+"::jsonb)");
  store.directoryPage=(digest,kind,q,offset)=>{
   if(!Number.isInteger(offset)||offset<0||offset>1000000||offset%50!==0)throw new Error('Página inválida');
   return query("farmi_native_auth.directory_page("+sqlText(digest)+","+sqlText(kind)+","+sqlText(q)+","+offset+")");
  };
  store.directorySave=(digest,kind,id,revision,fields)=>query("farmi_native_auth.directory_save("+sqlText(digest)+","+sqlText(kind)+","+idSql(id)+","+(revision===null?'null::timestamptz':sqlText(revision)+"::timestamptz")+","+sqlText(JSON.stringify(fields))+"::jsonb)");
  store.purchaseReceive=(digest,id,revision,personalRevision,fields)=>query("farmi_native_auth.purchase_receive("+sqlText(digest)+","+idSql(id)+","+sqlText(revision)+"::uuid,"+sqlText(personalRevision)+"::timestamptz,"+sqlText(JSON.stringify(fields))+"::jsonb)");
  store.purchaseHistory=(digest,kind,supplier,product,invoice,offset)=>{
   if(!Number.isInteger(offset)||offset<0||offset>1000000||offset%50!==0)throw new Error('Página inválida');
   return query("farmi_native_auth.purchase_history("+[digest,kind,supplier,product,invoice].map(sqlText).join(",")+","+offset+")");
  };
  store.supplierComparison=(digest,id,offset)=>{
   if(!Number.isInteger(offset)||offset<0||offset>1000000||offset%50!==0)throw new Error('Página inválida');
   return query("farmi_native_auth.supplier_comparison("+sqlText(digest)+","+idSql(id)+","+offset+")");
  };
  store.purchaseReceiveMulti=(digest,revision,personalRevision,fields)=>query("farmi_native_auth.purchase_receive_multi("+sqlText(digest)+","+sqlText(revision)+"::uuid,"+sqlText(personalRevision)+"::timestamptz,"+sqlText(JSON.stringify(fields))+"::jsonb)");
  store.purchaseReceivePriced=(digest,revision,personalRevision,fields)=>query("farmi_native_auth.purchase_receive_priced("+sqlText(digest)+","+sqlText(revision)+"::uuid,"+sqlText(personalRevision)+"::timestamptz,"+sqlText(JSON.stringify(fields))+"::jsonb)");
  store.purchaseReceiveInitial=(digest,revision,personalRevision,fields)=>query("farmi_native_auth.purchase_receive_initial("+sqlText(digest)+","+sqlText(revision)+"::uuid,"+sqlText(personalRevision)+"::timestamptz,"+sqlText(JSON.stringify(fields))+"::jsonb)");
  store.purchaseOrderPage=(digest,q,status,offset)=>{
   if(!Number.isInteger(offset)||offset<0||offset>1000000||offset%50!==0)throw new Error('Página inválida');
   return query("farmi_native_auth.purchase_order_page("+[digest,q,status].map(sqlText).join(",")+","+offset+")");
  };
  store.purchaseOrderDetail=(digest,id)=>query("farmi_native_auth.purchase_order_detail_v2("+sqlText(digest)+","+sqlText(id)+"::uuid)");
  store.purchaseOrderCreate=(digest,revision,personalRevision,fields)=>query("farmi_native_auth.purchase_order_create("+sqlText(digest)+","+sqlText(revision)+"::uuid,"+sqlText(personalRevision)+"::timestamptz,"+sqlText(JSON.stringify(fields))+"::jsonb)");
  store.purchaseOrderCancel=(digest,id,personalRevision)=>query("farmi_native_auth.purchase_order_cancel("+sqlText(digest)+","+sqlText(id)+"::uuid,"+sqlText(personalRevision)+"::timestamptz)");
  store.purchaseOrderReceive=(digest,revision,personalRevision,fields)=>query("farmi_native_auth.purchase_order_receive("+sqlText(digest)+","+sqlText(revision)+"::uuid,"+sqlText(personalRevision)+"::timestamptz,"+sqlText(JSON.stringify(fields))+"::jsonb)");
  store.purchaseOrderReceivePartial=(digest,revision,personalRevision,fields)=>query("farmi_native_auth.purchase_order_receive_partial("+sqlText(digest)+","+sqlText(revision)+"::uuid,"+sqlText(personalRevision)+"::timestamptz,"+sqlText(JSON.stringify(fields))+"::jsonb)");
  store.purchaseOrderProgress=(digest,id)=>query("farmi_native_auth.purchase_order_progress("+sqlText(digest)+","+sqlText(id)+"::uuid)");
  store.purchaseRequestPage=(digest,q,status,offset)=>{
   if(!Number.isInteger(offset)||offset<0||offset>1000000||offset%50!==0)throw new Error('Página inválida');
   return query("farmi_native_auth.purchase_request_page("+[digest,q,status].map(sqlText).join(",")+","+offset+")");
  };
  store.purchaseRequestDetail=(digest,id)=>query("farmi_native_auth.purchase_request_detail_v2("+sqlText(digest)+","+sqlText(id)+"::uuid)");
  store.purchaseRequestCreate=(digest,revision,personalRevision,fields)=>query("farmi_native_auth.purchase_request_create_v2("+sqlText(digest)+","+sqlText(revision)+"::uuid,"+(personalRevision===null?"null":sqlText(personalRevision))+"::timestamptz,"+sqlText(JSON.stringify(fields))+"::jsonb)");
  store.purchaseRequestCancel=(digest,id,personalRevision)=>query("farmi_native_auth.purchase_request_cancel("+sqlText(digest)+","+sqlText(id)+"::uuid,"+sqlText(personalRevision)+"::timestamptz)");
  store.purchaseRequestLink=(digest,id,lineId,productId,revision,personalRevision)=>query("farmi_native_auth.purchase_request_link("+sqlText(digest)+","+sqlText(id)+"::uuid,"+sqlText(lineId)+"::uuid,"+productId+","+sqlText(revision)+"::uuid,"+sqlText(personalRevision)+"::timestamptz)");
  store.purchaseOfferCompare=(digest,id)=>query("farmi_native_auth.purchase_offer_compare("+sqlText(digest)+","+sqlText(id)+"::uuid)");
  store.purchaseOfferAdd=(digest,id,personalRevision,fields)=>query("farmi_native_auth.purchase_offer_add("+sqlText(digest)+","+sqlText(id)+"::uuid,"+sqlText(personalRevision)+"::timestamptz,"+sqlText(JSON.stringify(fields))+"::jsonb)");
  store.purchaseOfferEdit=(digest,id,personalRevision,fields)=>query("farmi_native_auth.purchase_offer_edit("+sqlText(digest)+","+sqlText(id)+"::uuid,"+sqlText(personalRevision)+"::timestamptz,"+sqlText(JSON.stringify(fields))+"::jsonb)");
  store.purchaseOfferHistory=(digest,id,offerId)=>query("farmi_native_auth.purchase_offer_history("+sqlText(digest)+","+sqlText(id)+"::uuid,"+sqlText(offerId)+"::uuid)");
  store.purchaseSuggestions=(digest,days,cover,queryText,offset)=>query("farmi_native_auth.purchase_suggestions("+sqlText(digest)+","+days+"::integer,"+cover+"::integer,"+sqlText(queryText)+","+offset+"::integer)");
  store.posPreview=(digest,revision,items)=>query("farmi_native_auth.pos_preview("+sqlText(digest)+","+(revision===null?"null":sqlText(revision))+"::uuid,"+sqlText(JSON.stringify(items))+"::jsonb)");
  store.salesHistory=(digest,queryText,kind,offset,id)=>query("farmi_native_auth.sales_trial_history("+sqlText(digest)+","+sqlText(queryText)+","+sqlText(kind)+","+offset+"::integer,"+(id===null?"null":id)+"::bigint)");
  store.fiscalDraft=(digest,fields)=>query("farmi_native_auth.fiscal_draft_check("+sqlText(digest)+","+sqlText(JSON.stringify(fields))+"::jsonb)");
  store.fiscalDraftRead=digest=>query("farmi_native_auth.fiscal_draft_read("+sqlText(digest)+")");
  store.fiscalDraftAudit=(digest,offset)=>query("farmi_native_auth.fiscal_draft_audit("+sqlText(digest)+","+offset+"::integer)");
  store.financeOverview=(digest,start,end)=>query("farmi_native_auth.finance_overview("+sqlText(digest)+","+sqlText(start)+"::date,"+sqlText(end)+"::date)");
  store.cashShiftCurrent=digest=>query("farmi_native_auth.cash_shift_current("+sqlText(digest)+")");
  store.cashShiftOpen=(digest,operation,amount)=>query("farmi_native_auth.cash_shift_open("+sqlText(digest)+","+sqlText(operation)+"::uuid,"+sqlText(String(amount))+"::numeric)");
  store.cashEntries=(digest,id,offset)=>query("farmi_native_auth.cash_entries("+sqlText(digest)+","+sqlText(id)+"::uuid,"+offset+"::integer)");
  store.cashEntryAdd=(digest,id,revision,operation,kind,amount,concept)=>query("farmi_native_auth.cash_entry_add("+sqlText(digest)+","+sqlText(id)+"::uuid,"+sqlText(revision)+"::uuid,"+sqlText(operation)+"::uuid,"+sqlText(kind)+","+sqlText(String(amount))+"::numeric,"+sqlText(concept)+")");
  store.cashShiftClose=(digest,id,revision,operation,counted,reason)=>query("farmi_native_auth.cash_shift_close("+sqlText(digest)+","+sqlText(id)+"::uuid,"+sqlText(revision)+"::uuid,"+sqlText(operation)+"::uuid,"+sqlText(String(counted))+"::numeric,"+sqlText(reason)+")");
  store.cashClosures=(digest,offset)=>query("farmi_native_auth.cash_closures("+sqlText(digest)+","+offset+"::integer)");
  store.debtAccounts=(digest,kind,q,status,offset,id,historyOffset)=>query("farmi_native_auth.debt_accounts("+sqlText(digest)+","+sqlText(kind)+","+sqlText(q)+","+sqlText(status)+","+offset+"::integer,"+(id===null?"null":String(id))+"::bigint,"+historyOffset+"::integer)");
  store.debtTrial=(digest,kind,id,operation,revision,amount,method,reference)=>query("farmi_native_auth.debt_trial_payment("+sqlText(digest)+","+sqlText(kind)+","+id+"::bigint,true,"+(operation===null?"null":sqlText(operation))+"::uuid,"+(revision===null?"null":sqlText(revision))+","+(amount===null?"null":sqlText(String(amount)))+"::numeric,"+(method===null?"null":sqlText(method))+","+(reference===null?"null":sqlText(reference))+")");
  store.debtTrialHistory=(digest,kind,id,offset,payment)=>query("farmi_native_auth.debt_trial_history("+sqlText(digest)+","+sqlText(kind)+","+id+"::bigint,"+offset+"::integer,"+(payment===null?"null":String(payment))+"::bigint)");
  store.debtTrialCash=(digest,kind,id,operation,revision,amount,reference,shift,shiftRevision)=>query("farmi_native_auth.debt_trial_cash_pay("+sqlText(digest)+","+sqlText(kind)+","+id+"::bigint,true,"+sqlText(operation)+"::uuid,"+sqlText(revision)+","+sqlText(String(amount))+"::numeric,"+sqlText(reference)+","+sqlText(shift)+"::uuid,"+sqlText(shiftRevision)+"::uuid)");
  store.debtTrialCashLink=(digest,kind,id,payment)=>query("farmi_native_auth.debt_trial_cash_link("+sqlText(digest)+","+sqlText(kind)+","+id+"::bigint,"+payment+"::bigint)");
  store.fiscalDraftSave=(digest,revision,fields)=>query("farmi_native_auth.fiscal_draft_save("+sqlText(digest)+","+(revision===null?"null":sqlText(revision))+"::uuid,"+sqlText(JSON.stringify(fields))+"::jsonb)");
  store.purchaseOfferConvert=(digest,id,personalRevision,fields)=>query("farmi_native_auth.purchase_offer_convert("+sqlText(digest)+","+sqlText(id)+"::uuid,"+sqlText(personalRevision)+"::timestamptz,"+sqlText(JSON.stringify(fields))+"::jsonb)");
  const uiOptions={home,uiDir:join(root,'native','ui'),plan:checkFiles().plan};
  const selectedUi=recoverUi?recoverActiveUi(uiOptions):activeUi(uiOptions);
  if(selectedUi.recovered)console.log('Interfaz dañada release '+selectedUi.failedRelease+'; recuperada release '+selectedUi.state.active.release+'. PostgreSQL intacto.');
  assets=Object.fromEntries([['/','index.html','text/html; charset=utf-8'],['/ui.css','ui.css','text/css; charset=utf-8'],['/ui.js','ui.js','text/javascript; charset=utf-8']].map(([route,file,type])=>[route,{type,content:selectedUi.contents.get(file)}]));
 }
 const server=createAuthService(store,{assets});
 server.on('error',()=>{console.error('No se pudo abrir el puerto local de autenticación.');process.exitCode=1;});
 server.listen(SERVICE_PORT,SERVICE_HOST,()=>{console.log('Autenticación Farmi Native: http://'+SERVICE_HOST+':'+SERVICE_PORT+' (piloto local).');if(onReady)onReady();});
 for(const signal of ['SIGINT','SIGTERM'])process.once(signal,()=>server.close());
 return server;
}
function uiModule(){
 const sql=readFileSync(join(root,'native','ui-schema.sql'),'utf8').replace(/\r\n/g,'\n');
 return {sql,hash:sha256(sql)};
}
function uiValidate(){
 if(psql(DATABASE,'select schema_sha256 from farmi_native.ui_module where singleton;')!==uiModule().hash)throw new Error('Manifiesto de interfaz diferente.');
}
function uiPrepare(){
 serviceCheck();
 const {sql,hash}=uiModule();
 const present=psql(DATABASE,"select case when to_regclass('farmi_native.ui_module') is null then 0 else 1 end;");
 if(present==='0'){
  if(psql(DATABASE,"select case when to_regprocedure('farmi_native_auth.inventory_page(text,integer)') is null then 0 else 1 end;")!=='0')throw new Error('Módulo previo no identificado.');
  psql(DATABASE,sql+"\ncreate table farmi_native.ui_module(singleton boolean primary key check(singleton),schema_sha256 text not null);\ninsert into farmi_native.ui_module values(true,'"+hash+"');",{transaction:true});
 }
 uiValidate();console.log('Interfaz local: esquema de lectura preparado.');
}
function uiSmoke(){
 serviceCheck();uiValidate();
 psql(DATABASE,readFileSync(join(root,'native','ui-smoke.sql'),'utf8'),{transaction:true});
 console.log('Proyección de inventario, permisos y rollback aprobados.');
}
function inventorySearchModule(){
 const sql=readFileSync(join(root,'native','inventory-search.sql'),'utf8').replace(/\r\n/g,'\n');
 return {sql,hash:sha256(sql)};
}
function inventorySearchValidate(){
 if(psql(DATABASE,'select schema_sha256 from farmi_native.inventory_search_module where singleton;')!==inventorySearchModule().hash)throw new Error('Manifiesto de búsqueda diferente.');
}
function inventorySearchPrepare(){
 serviceCheck();uiValidate();
 const {sql,hash}=inventorySearchModule();
 if(psql(DATABASE,"select case when to_regclass('farmi_native.inventory_search_module') is null then 0 else 1 end;")==='0'){
  if(psql(DATABASE,"select case when to_regprocedure('farmi_native_auth.inventory_search(text,integer,text,text)') is null then 0 else 1 end;")!=='0')throw new Error('Búsqueda previa sin manifiesto.');
  psql(DATABASE,sql+"\ncreate table farmi_native.inventory_search_module(singleton boolean primary key check(singleton),schema_sha256 text not null);\ninsert into farmi_native.inventory_search_module values(true,'"+hash+"');",{transaction:true});
 }
 inventorySearchValidate();console.log('Búsqueda de inventario preparada.');
}
function inventorySearchSmoke(){
 serviceCheck();uiValidate();inventorySearchValidate();
 psql(DATABASE,readFileSync(join(root,'native','inventory-search-smoke.sql'),'utf8'),{transaction:true});
 console.log('Filtros, paginación, proyección y permisos verificados con rollback.');
}
function catalogModule(){
 const sql=readFileSync(join(root,'native','catalog-write.sql'),'utf8').replace(/\r\n/g,'\n');return {sql,hash:sha256(sql)};
}
function catalogValidate(){
 if(psql(DATABASE,'select schema_sha256 from farmi_native.catalog_module where singleton;')!==catalogModule().hash)throw new Error('Manifiesto de catálogo diferente.');
}
function catalogPrepare(){
 serviceCheck();uiValidate();inventorySearchValidate();const {sql,hash}=catalogModule();
 if(psql(DATABASE,"select case when to_regclass('farmi_native.catalog_module') is null then 0 else 1 end;")==='0'){
  if(psql(DATABASE,"select count(*) from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='farmi_native_auth' and p.proname in ('catalog_detail','catalog_save');")!=='0')throw new Error('Catálogo previo sin manifiesto.');
  psql(DATABASE,sql+"\ncreate table farmi_native.catalog_module(singleton boolean primary key check(singleton),schema_sha256 text not null);\ninsert into farmi_native.catalog_module values(true,'"+hash+"');",{transaction:true});
 }
 catalogValidate();console.log('Catálogo transaccional preparado.');
}
function catalogSmoke(){
 serviceCheck();catalogValidate();psql(DATABASE,readFileSync(join(root,'native','catalog-write-smoke.sql'),'utf8'),{transaction:true});console.log('Alta, edición, conflicto y auditoría de catálogo verificados con rollback.');
}
function lotModule(){
 const sql=readFileSync(join(root,'native','lot-opening.sql'),'utf8').replace(/\r\n/g,'\n');return {sql,hash:sha256(sql)};
}
function lotValidate(){
 if(psql(DATABASE,'select schema_sha256 from farmi_native.lot_module where singleton;')!==lotModule().hash)throw new Error('Manifiesto de lotes diferente.');
}
function lotPrepare(){
 serviceCheck();uiValidate();inventorySearchValidate();catalogValidate();const {sql,hash}=lotModule();
 if(psql(DATABASE,"select case when to_regclass('farmi_native.lot_module') is null then 0 else 1 end;")==='0'){
  if(psql(DATABASE,"select count(*) from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='farmi_native_auth' and p.proname in ('lot_detail','lot_open');")!=='0')throw new Error('Lotes previos sin manifiesto.');
  psql(DATABASE,sql+"\ncreate table farmi_native.lot_module(singleton boolean primary key check(singleton),schema_sha256 text not null);\ninsert into farmi_native.lot_module values(true,'"+hash+"');",{transaction:true});
 }
 lotValidate();console.log('Apertura de lotes y consulta de Kardex preparadas.');
}
function lotSmoke(){
 serviceCheck();lotValidate();psql(DATABASE,readFileSync(join(root,'native','lot-opening-smoke.sql'),'utf8'),{transaction:true,syntheticDiagnostic:process.argv.includes('--synthetic-ci-diagnostic')&&process.env.GITHUB_ACTIONS==='true'&&process.env.RUNNER_ENVIRONMENT==='github-hosted'});console.log('Apertura, stock, Kardex, permisos y auditoría verificados con rollback.');
}
function adjustmentModule(){
 const sql=readFileSync(join(root,'native','lot-adjustment.sql'),'utf8').replace(/\r\n/g,'\n');return {sql,hash:sha256(sql)};
}
function adjustmentValidate(){
 if(psql(DATABASE,'select schema_sha256 from farmi_native.adjustment_module where singleton;')!==adjustmentModule().hash)throw new Error('Manifiesto de ajustes diferente.');
}
function adjustmentPrepare(){
 serviceCheck();uiValidate();inventorySearchValidate();catalogValidate();lotValidate();const {sql,hash}=adjustmentModule();
 if(psql(DATABASE,"select case when to_regclass('farmi_native.adjustment_module') is null then 0 else 1 end;")==='0'){
  if(psql(DATABASE,"select case when to_regprocedure('farmi_native_auth.lot_adjust(text,bigint,uuid,jsonb)') is null then 0 else 1 end;")!=='0')throw new Error('Ajustes previos sin manifiesto.');
  psql(DATABASE,sql+"\ncreate table farmi_native.adjustment_module(singleton boolean primary key check(singleton),schema_sha256 text not null);\ninsert into farmi_native.adjustment_module values(true,'"+hash+"');",{transaction:true});
 }
 adjustmentValidate();console.log('Ajustes de lotes preparados.');
}
function adjustmentSmoke(){
 serviceCheck();adjustmentValidate();psql(DATABASE,readFileSync(join(root,'native','lot-adjustment-smoke.sql'),'utf8'),{transaction:true,syntheticDiagnostic:process.argv.includes('--synthetic-ci-diagnostic')&&process.env.GITHUB_ACTIONS==='true'&&process.env.RUNNER_ENVIRONMENT==='github-hosted'});console.log('Ajustes, conciliación y auditoría verificados con rollback.');
}
function directoryModule(){
 const sql=readFileSync(join(root,'native','directory.sql'),'utf8').replace(/\r\n/g,'\n');return {sql,hash:sha256(sql)};
}
function directoryValidate(){
 if(psql(DATABASE,'select schema_sha256 from farmi_native.directory_module where singleton;')!==directoryModule().hash)throw new Error('Manifiesto de directorios diferente.');
}
function directoryPrepare(){
 serviceCheck();uiValidate();inventorySearchValidate();catalogValidate();lotValidate();adjustmentValidate();const {sql,hash}=directoryModule();
 if(psql(DATABASE,"select case when to_regclass('farmi_native.directory_module') is null then 0 else 1 end;")==='0'){
  if(psql(DATABASE,"select count(*) from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='farmi_native_auth' and p.proname in ('directory_page','directory_save');")!=='0')throw new Error('Directorios previos sin manifiesto.');
  psql(DATABASE,sql+"\ncreate table farmi_native.directory_module(singleton boolean primary key check(singleton),schema_sha256 text not null);\ninsert into farmi_native.directory_module values(true,'"+hash+"');",{transaction:true});
 }
 directoryValidate();console.log('Directorios locales preparados.');
}
function directorySmoke(){
 serviceCheck();directoryValidate();psql(DATABASE,readFileSync(join(root,'native','directory-smoke.sql'),'utf8'),{transaction:true});console.log('Directorios, aislamiento, revisión y desactivación verificados con rollback.');
}
function purchaseModule(){
 const sql=readFileSync(join(root,'native','purchase-receipt.sql'),'utf8').replace(/\r\n/g,'\n');return {sql,hash:sha256(sql)};
}
function purchaseValidate(){
 if(psql(DATABASE,'select schema_sha256 from farmi_native.purchase_module where singleton;')!==purchaseModule().hash)throw new Error('Manifiesto de compras diferente.');
}
function purchasePrepare(){
 serviceCheck();uiValidate();inventorySearchValidate();catalogValidate();lotValidate();adjustmentValidate();directoryValidate();const {sql,hash}=purchaseModule();
 if(psql(DATABASE,"select case when to_regclass('farmi_native.purchase_module') is null then 0 else 1 end;")==='0'){
  if(psql(DATABASE,"select case when to_regprocedure('farmi_native_auth.purchase_receive(text,bigint,uuid,timestamptz,jsonb)') is null then 0 else 1 end;")!=='0')throw new Error('Compras previas sin manifiesto.');
  psql(DATABASE,sql+"\ncreate table farmi_native.purchase_module(singleton boolean primary key check(singleton),schema_sha256 text not null);\ninsert into farmi_native.purchase_module values(true,'"+hash+"');",{transaction:true});
 }
 purchaseValidate();console.log('Recepción directa piloto preparada.');
}
function purchaseSmoke(){
 serviceCheck();purchaseValidate();psql(DATABASE,readFileSync(join(root,'native','purchase-receipt-smoke.sql'),'utf8'),{transaction:true,syntheticDiagnostic:process.argv.includes('--synthetic-ci-diagnostic')&&process.env.GITHUB_ACTIONS==='true'&&process.env.RUNNER_ENVIRONMENT==='github-hosted'});console.log('Compra, costo ponderado, lotes, deuda y auditoría verificados con rollback.');
}
function historyModule(){
 const sql=readFileSync(join(root,'native','purchase-history.sql'),'utf8').replace(/\r\n/g,'\n');return {sql,hash:sha256(sql)};
}
function historyValidate(){
 if(psql(DATABASE,'select schema_sha256 from farmi_native.history_module where singleton;')!==historyModule().hash)throw new Error('Manifiesto de historial diferente.');
}
function historyPrepare(){
 serviceCheck();uiValidate();inventorySearchValidate();catalogValidate();lotValidate();adjustmentValidate();directoryValidate();purchaseValidate();const {sql,hash}=historyModule();
 if(psql(DATABASE,"select case when to_regclass('farmi_native.history_module') is null then 0 else 1 end;")==='0'){
  if(psql(DATABASE,"select case when to_regprocedure('farmi_native_auth.purchase_history(text,text,text,text,text,integer)') is null then 0 else 1 end;")!=='0')throw new Error('Historial previo sin manifiesto.');
  psql(DATABASE,sql+"\ncreate table farmi_native.history_module(singleton boolean primary key check(singleton),schema_sha256 text not null);\ninsert into farmi_native.history_module values(true,'"+hash+"');",{transaction:true});
 }
 historyValidate();console.log('Historial de compras preparado.');
}
function historySmoke(){
 serviceCheck();historyValidate();psql(DATABASE,readFileSync(join(root,'native','purchase-history-smoke.sql'),'utf8'),{transaction:true,syntheticDiagnostic:process.argv.includes('--synthetic-ci-diagnostic')&&process.env.GITHUB_ACTIONS==='true'&&process.env.RUNNER_ENVIRONMENT==='github-hosted'});console.log('Historial, filtros, paginación, permisos y aislamiento verificados con rollback.');
}
function comparisonModule(){
 const sql=readFileSync(join(root,'native','supplier-comparison.sql'),'utf8').replace(/\r\n/g,'\n');return {sql,hash:sha256(sql)};
}
function comparisonValidate(){
 if(psql(DATABASE,'select schema_sha256 from farmi_native.comparison_module where singleton;')!==comparisonModule().hash)throw new Error('Manifiesto de comparación diferente.');
}
function comparisonPrepare(){
 serviceCheck();uiValidate();inventorySearchValidate();catalogValidate();lotValidate();adjustmentValidate();directoryValidate();purchaseValidate();historyValidate();const {sql,hash}=comparisonModule();
 if(psql(DATABASE,"select case when to_regclass('farmi_native.comparison_module') is null then 0 else 1 end;")==='0'){
  if(psql(DATABASE,"select case when to_regprocedure('farmi_native_auth.supplier_comparison(text,bigint,integer)') is null then 0 else 1 end;")!=='0')throw new Error('Comparación previa sin manifiesto.');
  psql(DATABASE,sql+"\ncreate table farmi_native.comparison_module(singleton boolean primary key check(singleton),schema_sha256 text not null);\ninsert into farmi_native.comparison_module values(true,'"+hash+"');",{transaction:true});
 }
 comparisonValidate();console.log('Comparador histórico de proveedores preparado.');
}
function comparisonSmoke(){
 serviceCheck();comparisonValidate();psql(DATABASE,readFileSync(join(root,'native','supplier-comparison-smoke.sql'),'utf8'),{transaction:true,syntheticDiagnostic:process.argv.includes('--synthetic-ci-diagnostic')&&process.env.GITHUB_ACTIONS==='true'&&process.env.RUNNER_ENVIRONMENT==='github-hosted'});console.log('Comparación, agrupación por factura, aumentos y aislamiento verificados con rollback.');
}
function multiPurchaseModule(){
 const sql=readFileSync(join(root,'native','purchase-multi.sql'),'utf8').replace(/\r\n/g,'\n');return {sql,hash:sha256(sql)};
}
function multiPurchaseValidate(){
 if(psql(DATABASE,'select schema_sha256 from farmi_native.multi_purchase_module where singleton;')!==multiPurchaseModule().hash)throw new Error('Manifiesto de compra multiproducto diferente.');
}
function multiPurchasePrepare(){
 serviceCheck();uiValidate();inventorySearchValidate();catalogValidate();lotValidate();adjustmentValidate();directoryValidate();purchaseValidate();historyValidate();comparisonValidate();const {sql,hash}=multiPurchaseModule();
 if(psql(DATABASE,"select case when to_regclass('farmi_native.multi_purchase_module') is null then 0 else 1 end;")==='0'){
  if(psql(DATABASE,"select case when to_regprocedure('farmi_native_auth.purchase_receive_multi(text,uuid,timestamptz,jsonb)') is null then 0 else 1 end;")!=='0')throw new Error('Compra multiproducto previa sin manifiesto.');
  psql(DATABASE,sql+"\ncreate table farmi_native.multi_purchase_module(singleton boolean primary key check(singleton),schema_sha256 text not null);\ninsert into farmi_native.multi_purchase_module values(true,'"+hash+"');",{transaction:true});
 }
 multiPurchaseValidate();console.log('Recepción multiproducto piloto preparada.');
}
function multiPurchaseSmoke(){
 serviceCheck();multiPurchaseValidate();psql(DATABASE,readFileSync(join(root,'native','purchase-multi-smoke.sql'),'utf8'),{transaction:true,syntheticDiagnostic:process.argv.includes('--synthetic-ci-diagnostic')&&process.env.GITHUB_ACTIONS==='true'&&process.env.RUNNER_ENVIRONMENT==='github-hosted'});console.log('Compra multiproducto, deuda única, atomicidad y auditoría verificadas con rollback.');
}
function pricedPurchaseModule(){
 const sql=readFileSync(join(root,'native','purchase-priced.sql'),'utf8').replace(/\r\n/g,'\n');return {sql,hash:sha256(sql)};
}
function pricedPurchaseValidate(){
 if(psql(DATABASE,'select schema_sha256 from farmi_native.priced_purchase_module where singleton;')!==pricedPurchaseModule().hash)throw new Error('Manifiesto de compra con ISV y descuento diferente.');
}
function pricedPurchasePrepare(){
 serviceCheck();uiValidate();inventorySearchValidate();catalogValidate();lotValidate();adjustmentValidate();directoryValidate();purchaseValidate();historyValidate();comparisonValidate();multiPurchaseValidate();const {sql,hash}=pricedPurchaseModule();
 if(psql(DATABASE,"select case when to_regclass('farmi_native.priced_purchase_module') is null then 0 else 1 end;")==='0'){
  if(psql(DATABASE,"select case when to_regprocedure('farmi_native_auth.purchase_receive_priced(text,uuid,timestamptz,jsonb)') is null then 0 else 1 end;")!=='0')throw new Error('Compra con ISV y descuento previa sin manifiesto.');
  psql(DATABASE,sql+"\ncreate table farmi_native.priced_purchase_module(singleton boolean primary key check(singleton),schema_sha256 text not null);\ninsert into farmi_native.priced_purchase_module values(true,'"+hash+"');",{transaction:true});
 }
 pricedPurchaseValidate();console.log('Recepción con ISV y descuento piloto preparada.');
}
function pricedPurchaseSmoke(){
 serviceCheck();pricedPurchaseValidate();psql(DATABASE,readFileSync(join(root,'native','purchase-priced-smoke.sql'),'utf8'),{transaction:true,syntheticDiagnostic:process.argv.includes('--synthetic-ci-diagnostic')&&process.env.GITHUB_ACTIONS==='true'&&process.env.RUNNER_ENVIRONMENT==='github-hosted'});console.log('Compra con ISV y descuento, deuda única, atomicidad y auditoría verificadas con rollback.');
}
function initialPurchaseModule(){
 const sql=readFileSync(join(root,'native','purchase-initial.sql'),'utf8').replace(/\r\n/g,'\n');return {sql,hash:sha256(sql)};
}
function initialPurchaseValidate(){
 if(psql(DATABASE,'select schema_sha256 from farmi_native.initial_purchase_module where singleton;')!==initialPurchaseModule().hash)throw new Error('Manifiesto de primera recepción diferente.');
 if(psql(DATABASE,"select case when (length(pg_get_functiondef('private.farmi_validate_fefo(jsonb,jsonb,jsonb)'::regprocedure))-length(replace(pg_get_functiondef('private.farmi_validate_fefo(jsonb,jsonb,jsonb)'::regprocedure),'private.farmi_native_first_receipt_ok','')))=2*length('private.farmi_native_first_receipt_ok') then 1 else 0 end;")!=='1')throw new Error('Validador FEFO nativo no instalado.');
}
function initialPurchasePrepare(){
 serviceCheck();uiValidate();inventorySearchValidate();catalogValidate();lotValidate();adjustmentValidate();directoryValidate();purchaseValidate();historyValidate();comparisonValidate();multiPurchaseValidate();pricedPurchaseValidate();const {sql,hash}=initialPurchaseModule();
 if(psql(DATABASE,"select case when to_regclass('farmi_native.initial_purchase_module') is null then 0 else 1 end;")==='0'){
  if(psql(DATABASE,"select case when to_regprocedure('farmi_native_auth.purchase_receive_initial(text,uuid,timestamptz,jsonb)') is null then 0 else 1 end;")!=='0')throw new Error('Primera recepción previa sin manifiesto.');
  psql(DATABASE,sql+"\ncreate table farmi_native.initial_purchase_module(singleton boolean primary key check(singleton),schema_sha256 text not null);\ninsert into farmi_native.initial_purchase_module values(true,'"+hash+"');",{transaction:true});
 }
 initialPurchaseValidate();console.log('Primera recepción piloto preparada.');
}
function initialPurchaseSmoke(){
 serviceCheck();initialPurchaseValidate();psql(DATABASE,readFileSync(join(root,'native','purchase-initial-smoke.sql'),'utf8'),{transaction:true,syntheticDiagnostic:process.argv.includes('--synthetic-ci-diagnostic')&&process.env.GITHUB_ACTIONS==='true'&&process.env.RUNNER_ENVIRONMENT==='github-hosted'});console.log('Primera recepción, deuda única, atomicidad y auditoría verificadas con rollback.');
}
function purchaseOrderModule(){
 const sql=readFileSync(join(root,'native','purchase-orders.sql'),'utf8').replace(/\r\n/g,'\n');return {sql,hash:sha256(sql)};
}
function purchaseOrderValidate(){
 if(psql(DATABASE,'select schema_sha256 from farmi_native.purchase_order_module where singleton;')!==purchaseOrderModule().hash)throw new Error('Manifiesto de órdenes diferente.');
}
function purchaseOrderPrepare(){
 serviceCheck();uiValidate();inventorySearchValidate();catalogValidate();lotValidate();adjustmentValidate();directoryValidate();purchaseValidate();historyValidate();comparisonValidate();multiPurchaseValidate();pricedPurchaseValidate();initialPurchaseValidate();const {sql,hash}=purchaseOrderModule();
 if(psql(DATABASE,"select case when to_regclass('farmi_native.purchase_order_module') is null then 0 else 1 end;")==='0'){
  if(psql(DATABASE,"select count(*) from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='farmi_native_auth' and p.proname in ('purchase_order_page','purchase_order_detail','purchase_order_create','purchase_order_cancel');")!=='0')throw new Error('Órdenes previas sin manifiesto.');
  psql(DATABASE,sql+"\ncreate table farmi_native.purchase_order_module(singleton boolean primary key check(singleton),schema_sha256 text not null);\ninsert into farmi_native.purchase_order_module values(true,'"+hash+"');",{transaction:true});
 }
 purchaseOrderValidate();console.log('Órdenes de compra piloto preparadas.');
}
function purchaseOrderSmoke(){
 serviceCheck();purchaseOrderValidate();psql(DATABASE,readFileSync(join(root,'native','purchase-orders-smoke.sql'),'utf8'),{transaction:true,syntheticDiagnostic:process.argv.includes('--synthetic-ci-diagnostic')&&process.env.GITHUB_ACTIONS==='true'&&process.env.RUNNER_ENVIRONMENT==='github-hosted'});console.log('Órdenes, cancelación, aislamiento y ausencia de movimientos verificados con rollback.');
}
function orderReceiptModule(){
 const sql=readFileSync(join(root,'native','purchase-order-receipt.sql'),'utf8').replace(/\r\n/g,'\n');return {sql,hash:sha256(sql)};
}
function orderReceiptValidate(){
 if(psql(DATABASE,'select schema_sha256 from farmi_native.order_receipt_module where singleton;')!==orderReceiptModule().hash)throw new Error('Manifiesto de recepción de órdenes diferente.');
}
function orderReceiptPrepare(){
 serviceCheck();uiValidate();inventorySearchValidate();catalogValidate();lotValidate();adjustmentValidate();directoryValidate();purchaseValidate();historyValidate();comparisonValidate();multiPurchaseValidate();pricedPurchaseValidate();initialPurchaseValidate();purchaseOrderValidate();const {sql,hash}=orderReceiptModule();
 if(psql(DATABASE,"select case when to_regclass('farmi_native.order_receipt_module') is null then 0 else 1 end;")==='0'){
  if(psql(DATABASE,"select case when to_regprocedure('farmi_native_auth.purchase_order_receive(text,uuid,timestamptz,jsonb)') is null then 0 else 1 end;")!=='0')throw new Error('Recepción de órdenes previa sin manifiesto.');
  psql(DATABASE,sql+"\ncreate table farmi_native.order_receipt_module(singleton boolean primary key check(singleton),schema_sha256 text not null);\ninsert into farmi_native.order_receipt_module values(true,'"+hash+"');",{transaction:true});
 }
 orderReceiptValidate();console.log('Recepción completa de órdenes preparada.');
}
function orderReceiptSmoke(){
 serviceCheck();orderReceiptValidate();psql(DATABASE,readFileSync(join(root,'native','purchase-order-receipt-smoke.sql'),'utf8'),{transaction:true,syntheticDiagnostic:process.argv.includes('--synthetic-ci-diagnostic')&&process.env.GITHUB_ACTIONS==='true'&&process.env.RUNNER_ENVIRONMENT==='github-hosted'});console.log('Recepción vinculada, deuda, stock y rechazo de cantidades verificados con rollback.');
}
function partialReceiptModule(){
 const sql=readFileSync(join(root,'native','purchase-order-partial.sql'),'utf8').replace(/\r\n/g,'\n');return {sql,hash:sha256(sql)};
}
function partialReceiptValidate(){
 if(psql(DATABASE,'select schema_sha256 from farmi_native.partial_receipt_module where singleton;')!==partialReceiptModule().hash)throw new Error('Manifiesto de entregas parciales diferente.');
}
function partialReceiptPrepare(){
 serviceCheck();uiValidate();inventorySearchValidate();catalogValidate();lotValidate();adjustmentValidate();directoryValidate();purchaseValidate();historyValidate();comparisonValidate();multiPurchaseValidate();pricedPurchaseValidate();initialPurchaseValidate();purchaseOrderValidate();orderReceiptValidate();const {sql,hash}=partialReceiptModule();
 if(psql(DATABASE,"select case when to_regclass('farmi_native.partial_receipt_module') is null then 0 else 1 end;")==='0'){
  if(psql(DATABASE,"select count(*) from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='farmi_native_auth' and p.proname in ('purchase_order_receive_partial','purchase_order_progress');")!=='0')throw new Error('Entregas parciales previas sin manifiesto.');
  psql(DATABASE,sql+"\ncreate table farmi_native.partial_receipt_module(singleton boolean primary key check(singleton),schema_sha256 text not null);\ninsert into farmi_native.partial_receipt_module values(true,'"+hash+"');",{transaction:true});
 }
 partialReceiptValidate();console.log('Recepciones parciales preparadas.');
}
function partialReceiptSmoke(){
 serviceCheck();partialReceiptValidate();psql(DATABASE,readFileSync(join(root,'native','purchase-order-partial-smoke.sql'),'utf8'),{transaction:true,syntheticDiagnostic:process.argv.includes('--synthetic-ci-diagnostic')&&process.env.GITHUB_ACTIONS==='true'&&process.env.RUNNER_ENVIRONMENT==='github-hosted'});console.log('Dos entregas, factura única, deuda única, pendientes y duplicidad verificados con rollback.');
}
function purchaseRequestModule(){
 const sql=readFileSync(join(root,'native','purchase-requests.sql'),'utf8').replace(/\r\n/g,'\n');return {sql,hash:sha256(sql)};
}
function purchaseRequestValidate(){
 if(psql(DATABASE,'select schema_sha256 from farmi_native.purchase_request_module where singleton;')!==purchaseRequestModule().hash)throw new Error('Manifiesto de solicitudes de cotización diferente.');
}
function purchaseRequestPrepare(){
 serviceCheck();uiValidate();inventorySearchValidate();catalogValidate();lotValidate();adjustmentValidate();directoryValidate();purchaseValidate();historyValidate();comparisonValidate();multiPurchaseValidate();pricedPurchaseValidate();initialPurchaseValidate();purchaseOrderValidate();orderReceiptValidate();partialReceiptValidate();const {sql,hash}=purchaseRequestModule();
 if(psql(DATABASE,"select case when to_regclass('farmi_native.purchase_request_module') is null then 0 else 1 end;")==='0'){
  if(psql(DATABASE,"select count(*) from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='farmi_native_auth' and p.proname in ('purchase_request_page','purchase_request_detail','purchase_request_create','purchase_request_cancel');")!=='0')throw new Error('Solicitudes previas sin manifiesto.');
  psql(DATABASE,sql+"\ncreate table farmi_native.purchase_request_module(singleton boolean primary key check(singleton),schema_sha256 text not null);\ninsert into farmi_native.purchase_request_module values(true,'"+hash+"');",{transaction:true});
 }
 purchaseRequestValidate();console.log('Solicitudes de cotización preparadas.');
}
function purchaseRequestSmoke(){
 serviceCheck();purchaseRequestValidate();psql(DATABASE,readFileSync(join(root,'native','purchase-requests-smoke.sql'),'utf8'),{transaction:true,syntheticDiagnostic:process.argv.includes('--synthetic-ci-diagnostic')&&process.env.GITHUB_ACTIONS==='true'&&process.env.RUNNER_ENVIRONMENT==='github-hosted'});console.log('Solicitudes, cancelación, permisos y ausencia de compra/stock verificados con rollback.');
}
function purchaseOfferModule(){
 const sql=readFileSync(join(root,'native','purchase-offers.sql'),'utf8').replace(/\r\n/g,'\n');return {sql,hash:sha256(sql)};
}
function purchaseOfferValidate(){
 if(psql(DATABASE,'select schema_sha256 from farmi_native.purchase_offer_module where singleton;')!==purchaseOfferModule().hash)throw new Error('Manifiesto de ofertas diferente.');
}
function purchaseOfferPrepare(){
 serviceCheck();uiValidate();inventorySearchValidate();catalogValidate();lotValidate();adjustmentValidate();directoryValidate();purchaseValidate();historyValidate();comparisonValidate();multiPurchaseValidate();pricedPurchaseValidate();initialPurchaseValidate();purchaseOrderValidate();orderReceiptValidate();partialReceiptValidate();purchaseRequestValidate();const {sql,hash}=purchaseOfferModule();
 if(psql(DATABASE,"select case when to_regclass('farmi_native.purchase_offer_module') is null then 0 else 1 end;")==='0'){
  if(psql(DATABASE,"select count(*) from pg_proc p join pg_namespace n on n.oid=p.pronamespace where (n.nspname='farmi_native_auth' and p.proname in ('purchase_offer_add','purchase_offer_compare')) or (n.nspname='private' and p.proname='farmi_native_offer_summary');")!=='0')throw new Error('Ofertas previas sin manifiesto.');
  psql(DATABASE,sql+"\ncreate table farmi_native.purchase_offer_module(singleton boolean primary key check(singleton),schema_sha256 text not null);\ninsert into farmi_native.purchase_offer_module values(true,'"+hash+"');",{transaction:true});
 }
 purchaseOfferValidate();console.log('Ofertas de proveedores preparadas.');
}
function purchaseOfferSmoke(){
 serviceCheck();purchaseOfferValidate();psql(DATABASE,readFileSync(join(root,'native','purchase-offers-smoke.sql'),'utf8'),{transaction:true,syntheticDiagnostic:process.argv.includes('--synthetic-ci-diagnostic')&&process.env.GITHUB_ACTIONS==='true'&&process.env.RUNNER_ENVIRONMENT==='github-hosted'});console.log('Ofertas, disponibilidad, ranking, aislamiento y rollback verificados.');
}
function offerConvertModule(){
 const sql=readFileSync(join(root,'native','purchase-offer-convert.sql'),'utf8').replace(/\r\n/g,'\n');return {sql,hash:sha256(sql)};
}
function offerConvertValidate(){
 if(psql(DATABASE,'select schema_sha256 from farmi_native.offer_convert_module where singleton;')!==offerConvertModule().hash)throw new Error('Manifiesto de conversión de ofertas diferente.');
}
function offerConvertPrepare(){
 serviceCheck();uiValidate();inventorySearchValidate();catalogValidate();lotValidate();adjustmentValidate();directoryValidate();purchaseValidate();historyValidate();comparisonValidate();multiPurchaseValidate();pricedPurchaseValidate();initialPurchaseValidate();purchaseOrderValidate();orderReceiptValidate();partialReceiptValidate();purchaseRequestValidate();purchaseOfferValidate();const {sql,hash}=offerConvertModule();
 if(psql(DATABASE,"select case when to_regclass('farmi_native.offer_convert_module') is null then 0 else 1 end;")==='0'){
  if(psql(DATABASE,"select count(*) from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='farmi_native_auth' and p.proname in ('purchase_offer_convert','purchase_order_detail_v2');")!=='0')throw new Error('Conversión previa sin manifiesto.');
  psql(DATABASE,sql+"\ncreate table farmi_native.offer_convert_module(singleton boolean primary key check(singleton),schema_sha256 text not null);\ninsert into farmi_native.offer_convert_module values(true,'"+hash+"');",{transaction:true});
 }
 offerConvertValidate();console.log('Conversión de ofertas preparada.');
}
function offerConvertSmoke(){
 serviceCheck();offerConvertValidate();psql(DATABASE,readFileSync(join(root,'native','purchase-offer-convert-smoke.sql'),'utf8'),{transaction:true,syntheticDiagnostic:process.argv.includes('--synthetic-ci-diagnostic')&&process.env.GITHUB_ACTIONS==='true'&&process.env.RUNNER_ENVIRONMENT==='github-hosted'});console.log('Conversión única, precios elegidos, historial, recepción y rollback verificados.');
}
function manualRequestModule(){
 const sql=readFileSync(join(root,'native','purchase-request-manual.sql'),'utf8').replace(/\r\n/g,'\n');return {sql,hash:sha256(sql)};
}
function manualRequestValidate(){
 if(psql(DATABASE,'select schema_sha256 from farmi_native.manual_request_module where singleton;')!==manualRequestModule().hash)throw new Error('Manifiesto de solicitudes manuales diferente.');
}
function manualRequestPrepare(){
 serviceCheck();uiValidate();inventorySearchValidate();catalogValidate();lotValidate();adjustmentValidate();directoryValidate();purchaseValidate();historyValidate();comparisonValidate();multiPurchaseValidate();pricedPurchaseValidate();initialPurchaseValidate();purchaseOrderValidate();orderReceiptValidate();partialReceiptValidate();purchaseRequestValidate();purchaseOfferValidate();offerConvertValidate();const {sql,hash}=manualRequestModule();
 if(psql(DATABASE,"select case when to_regclass('farmi_native.manual_request_module') is null then 0 else 1 end;")==='0'){
  if(psql(DATABASE,"select count(*) from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='farmi_native_auth' and p.proname in ('purchase_request_create_v2','purchase_request_detail_v2');")!=='0')throw new Error('Solicitudes manuales previas sin manifiesto.');
  psql(DATABASE,sql+"\ncreate table farmi_native.manual_request_module(singleton boolean primary key check(singleton),schema_sha256 text not null);\ninsert into farmi_native.manual_request_module values(true,'"+hash+"');",{transaction:true});
 }
 manualRequestValidate();console.log('Solicitudes mixtas preparadas.');
}
function manualRequestSmoke(){
 serviceCheck();manualRequestValidate();psql(DATABASE,readFileSync(join(root,'native','purchase-request-manual-smoke.sql'),'utf8'),{transaction:true,syntheticDiagnostic:process.argv.includes('--synthetic-ci-diagnostic')&&process.env.GITHUB_ACTIONS==='true'&&process.env.RUNNER_ENVIRONMENT==='github-hosted'});console.log('Solicitudes mixtas, manuales, ofertas, bloqueo de conversión y rollback verificados.');
}
function requestLinkModule(){
 const sql=readFileSync(join(root,'native','purchase-request-link.sql'),'utf8').replace(/\r\n/g,'\n');return {sql,hash:sha256(sql)};
}
function requestLinkValidate(){
 if(psql(DATABASE,'select schema_sha256 from farmi_native.request_link_module where singleton;')!==requestLinkModule().hash)throw new Error('Manifiesto de vinculación de solicitudes diferente.');
}
function requestLinkPrepare(){
 serviceCheck();uiValidate();inventorySearchValidate();catalogValidate();lotValidate();adjustmentValidate();directoryValidate();purchaseValidate();historyValidate();comparisonValidate();multiPurchaseValidate();pricedPurchaseValidate();initialPurchaseValidate();purchaseOrderValidate();orderReceiptValidate();partialReceiptValidate();purchaseRequestValidate();purchaseOfferValidate();offerConvertValidate();manualRequestValidate();const {sql,hash}=requestLinkModule();
 if(psql(DATABASE,"select case when to_regclass('farmi_native.request_link_module') is null then 0 else 1 end;")==='0'){
  if(psql(DATABASE,"select count(*) from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='farmi_native_auth' and p.proname='purchase_request_link';")!=='0')throw new Error('Vinculación previa sin manifiesto.');
  psql(DATABASE,sql+"\ncreate table farmi_native.request_link_module(singleton boolean primary key check(singleton),schema_sha256 text not null);\ninsert into farmi_native.request_link_module values(true,'"+hash+"');",{transaction:true});
 }
 requestLinkValidate();console.log('Vinculación de solicitudes preparada.');
}
function requestLinkSmoke(){
 serviceCheck();requestLinkValidate();psql(DATABASE,readFileSync(join(root,'native','purchase-request-link-smoke.sql'),'utf8'),{transaction:true,syntheticDiagnostic:process.argv.includes('--synthetic-ci-diagnostic')&&process.env.GITHUB_ACTIONS==='true'&&process.env.RUNNER_ENVIRONMENT==='github-hosted'});console.log('Vinculación, ofertas, conversión y rollback verificados.');
}
function initialOrderModule(){
 const sql=readFileSync(join(root,'native','purchase-order-initial.sql'),'utf8').replace(/\r\n/g,'\n');return {sql,hash:sha256(sql)};
}
function initialOrderValidate(){
 if(psql(DATABASE,'select schema_sha256 from farmi_native.initial_order_module where singleton;')!==initialOrderModule().hash)throw new Error('Manifiesto de primera recepción por orden diferente.');
}
function initialOrderPrepare(){
 serviceCheck();uiValidate();inventorySearchValidate();catalogValidate();lotValidate();adjustmentValidate();directoryValidate();purchaseValidate();historyValidate();comparisonValidate();multiPurchaseValidate();pricedPurchaseValidate();initialPurchaseValidate();purchaseOrderValidate();orderReceiptValidate();partialReceiptValidate();purchaseRequestValidate();purchaseOfferValidate();offerConvertValidate();manualRequestValidate();requestLinkValidate();const {sql,hash}=initialOrderModule();
 if(psql(DATABASE,"select case when to_regclass('farmi_native.initial_order_module') is null then 0 else 1 end;")==='0'){
  if(psql(DATABASE,"select count(*) from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='private' and p.proname in ('farmi_native_first_order_receipt_ok','farmi_native_order_only_history');")!=='0')throw new Error('Primera recepción previa sin manifiesto.');
  psql(DATABASE,sql+"\ncreate table farmi_native.initial_order_module(singleton boolean primary key check(singleton),schema_sha256 text not null);\ninsert into farmi_native.initial_order_module values(true,'"+hash+"');",{transaction:true});
 }
 initialOrderValidate();console.log('Primera recepción por orden preparada.');
}
function initialOrderSmoke(){
 serviceCheck();initialOrderValidate();psql(DATABASE,readFileSync(join(root,'native','purchase-order-initial-smoke.sql'),'utf8'),{transaction:true,syntheticDiagnostic:process.argv.includes('--synthetic-ci-diagnostic')&&process.env.GITHUB_ACTIONS==='true'&&process.env.RUNNER_ENVIRONMENT==='github-hosted'});console.log('Primera recepción por orden, FEFO y rollback verificados.');
}
function offerEditModule(){
 const sql=readFileSync(join(root,'native','purchase-offer-edit.sql'),'utf8').replace(/\r\n/g,'\n');return {sql,hash:sha256(sql)};
}
function offerEditValidate(){
 if(psql(DATABASE,'select schema_sha256 from farmi_native.offer_edit_module where singleton;')!==offerEditModule().hash)throw new Error('Manifiesto de edición de ofertas diferente.');
}
function offerEditPrepare(){
 serviceCheck();uiValidate();inventorySearchValidate();catalogValidate();lotValidate();adjustmentValidate();directoryValidate();purchaseValidate();historyValidate();comparisonValidate();multiPurchaseValidate();pricedPurchaseValidate();initialPurchaseValidate();purchaseOrderValidate();orderReceiptValidate();partialReceiptValidate();purchaseRequestValidate();purchaseOfferValidate();offerConvertValidate();manualRequestValidate();requestLinkValidate();initialOrderValidate();const {sql,hash}=offerEditModule();
 if(psql(DATABASE,"select case when to_regclass('farmi_native.offer_edit_module') is null then 0 else 1 end;")==='0'){
  if(psql(DATABASE,"select count(*) from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='farmi_native_auth' and p.proname='purchase_offer_edit';")!=='0')throw new Error('Edición previa sin manifiesto.');
  psql(DATABASE,sql+"\ncreate table farmi_native.offer_edit_module(singleton boolean primary key check(singleton),schema_sha256 text not null);\ninsert into farmi_native.offer_edit_module values(true,'"+hash+"');",{transaction:true});
 }
 offerEditValidate();console.log('Edición de ofertas preparada.');
}
function offerEditSmoke(){
 serviceCheck();offerEditValidate();psql(DATABASE,readFileSync(join(root,'native','purchase-offer-edit-smoke.sql'),'utf8'),{transaction:true,syntheticDiagnostic:process.argv.includes('--synthetic-ci-diagnostic')&&process.env.GITHUB_ACTIONS==='true'&&process.env.RUNNER_ENVIRONMENT==='github-hosted'});console.log('Edición, historial, ranking y rollback verificados.');
}
function offerHistoryModule(){
 const sql=readFileSync(join(root,'native','purchase-offer-history.sql'),'utf8').replace(/\r\n/g,'\n');return {sql,hash:sha256(sql)};
}
function offerHistoryValidate(){
 if(psql(DATABASE,'select schema_sha256 from farmi_native.offer_history_module where singleton;')!==offerHistoryModule().hash)throw new Error('Manifiesto de historial de ofertas diferente.');
}
function offerHistoryPrepare(){
 serviceCheck();uiValidate();inventorySearchValidate();catalogValidate();lotValidate();adjustmentValidate();directoryValidate();purchaseValidate();historyValidate();comparisonValidate();multiPurchaseValidate();pricedPurchaseValidate();initialPurchaseValidate();purchaseOrderValidate();orderReceiptValidate();partialReceiptValidate();purchaseRequestValidate();purchaseOfferValidate();offerConvertValidate();manualRequestValidate();requestLinkValidate();initialOrderValidate();offerEditValidate();const {sql,hash}=offerHistoryModule();
 if(psql(DATABASE,"select case when to_regclass('farmi_native.offer_history_module') is null then 0 else 1 end;")==='0'){
  if(psql(DATABASE,"select count(*) from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='farmi_native_auth' and p.proname='purchase_offer_history';")!=='0')throw new Error('Historial previo sin manifiesto.');
  psql(DATABASE,sql+"\ncreate table farmi_native.offer_history_module(singleton boolean primary key check(singleton),schema_sha256 text not null);\ninsert into farmi_native.offer_history_module values(true,'"+hash+"');",{transaction:true});
 }
 offerHistoryValidate();console.log('Historial de ofertas preparado.');
}
function suggestionsModule(){
 const sql=readFileSync(join(root,'native','purchase-suggestions.sql'),'utf8').replace(/\r\n/g,'\n');return {sql,hash:sha256(sql)};
}
function suggestionsValidate(){
 if(psql(DATABASE,'select schema_sha256 from farmi_native.suggestions_module where singleton;')!==suggestionsModule().hash)throw new Error('Manifiesto de compras inteligentes diferente.');
}
function suggestionsPrepare(){
 serviceCheck();uiValidate();inventorySearchValidate();catalogValidate();lotValidate();adjustmentValidate();directoryValidate();purchaseValidate();historyValidate();comparisonValidate();multiPurchaseValidate();pricedPurchaseValidate();initialPurchaseValidate();purchaseOrderValidate();orderReceiptValidate();partialReceiptValidate();purchaseRequestValidate();purchaseOfferValidate();offerConvertValidate();manualRequestValidate();requestLinkValidate();initialOrderValidate();offerEditValidate();offerHistoryValidate();const {sql,hash}=suggestionsModule();
 if(psql(DATABASE,"select case when to_regclass('farmi_native.suggestions_module') is null then 0 else 1 end;")==='0'){
  if(psql(DATABASE,"select count(*) from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='farmi_native_auth' and p.proname='purchase_suggestions';")!=='0')throw new Error('Módulo previo sin manifiesto.');
  psql(DATABASE,sql+"\ncreate table farmi_native.suggestions_module(singleton boolean primary key check(singleton),schema_sha256 text not null);\ninsert into farmi_native.suggestions_module values(true,'"+hash+"');",{transaction:true});
 }
 suggestionsValidate();console.log('Compras inteligentes preparadas.');
}
function suggestionsSmoke(){serviceCheck();suggestionsValidate();psql(DATABASE,readFileSync(join(root,'native','purchase-suggestions-smoke.sql'),'utf8'),{transaction:true});console.log('Rotación y cantidades sugeridas verificadas con datos sintéticos.');}
function posPreviewModule(){
 const sql=readFileSync(join(root,'native','pos-preview.sql'),'utf8').replace(/\r\n/g,'\n');return {sql,hash:sha256(sql)};
}
function posPreviewValidate(){
 if(psql(DATABASE,'select schema_sha256 from farmi_native.pos_preview_module where singleton;')!==posPreviewModule().hash)throw new Error('Manifiesto de previsualización POS diferente.');
}
function posPreviewPrepare(){
 serviceCheck();uiValidate();inventorySearchValidate();catalogValidate();lotValidate();adjustmentValidate();directoryValidate();purchaseValidate();historyValidate();comparisonValidate();multiPurchaseValidate();pricedPurchaseValidate();initialPurchaseValidate();purchaseOrderValidate();orderReceiptValidate();partialReceiptValidate();purchaseRequestValidate();purchaseOfferValidate();offerConvertValidate();manualRequestValidate();requestLinkValidate();initialOrderValidate();offerEditValidate();offerHistoryValidate();suggestionsValidate();const {sql,hash}=posPreviewModule();
 if(psql(DATABASE,"select case when to_regclass('farmi_native.pos_preview_module') is null then 0 else 1 end;")==='0'){
  if(psql(DATABASE,"select count(*) from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='farmi_native_auth' and p.proname='pos_preview';")!=='0')throw new Error('Módulo previo sin manifiesto.');
  psql(DATABASE,sql+"\ncreate table farmi_native.pos_preview_module(singleton boolean primary key check(singleton),schema_sha256 text not null);\ninsert into farmi_native.pos_preview_module values(true,'"+hash+"');",{transaction:true});
 }
 posPreviewValidate();console.log('Previsualización POS preparada.');
}
function posPreviewSmoke(){serviceCheck();posPreviewValidate();psql(DATABASE,readFileSync(join(root,'native','pos-preview-smoke.sql'),'utf8'),{transaction:true});console.log('Previsualización POS, precios, impuestos y FEFO verificados.');}
function posTrialModule(){
 const sql=readFileSync(join(root,'native','pos-trial.sql'),'utf8').replace(/\r\n/g,'\n');return {sql,hash:sha256(sql)};
}
function posTrialValidate(){
 if(psql(DATABASE,'select schema_sha256 from farmi_native.pos_trial_module where singleton;')!==posTrialModule().hash)throw new Error('Manifiesto de transacción piloto POS diferente.');
}
function posTrialPrepare(){
 serviceCheck();uiValidate();inventorySearchValidate();catalogValidate();lotValidate();adjustmentValidate();directoryValidate();purchaseValidate();historyValidate();comparisonValidate();multiPurchaseValidate();pricedPurchaseValidate();initialPurchaseValidate();purchaseOrderValidate();orderReceiptValidate();partialReceiptValidate();purchaseRequestValidate();purchaseOfferValidate();offerConvertValidate();manualRequestValidate();requestLinkValidate();initialOrderValidate();offerEditValidate();offerHistoryValidate();suggestionsValidate();posPreviewValidate();const {sql,hash}=posTrialModule();
 if(psql(DATABASE,"select case when to_regclass('farmi_native.pos_trial_module') is null then 0 else 1 end;")==='0'){
  if(psql(DATABASE,"select count(*) from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='private' and p.proname='farmi_native_pos_trial_commit';")!=='0')throw new Error('Módulo previo sin manifiesto.');
  psql(DATABASE,sql+"\ncreate table farmi_native.pos_trial_module(singleton boolean primary key check(singleton),schema_sha256 text not null);\ninsert into farmi_native.pos_trial_module values(true,'"+hash+"');",{transaction:true});
 }
 posTrialValidate();console.log('Transacción piloto POS preparada.');
}
function posTrialSmoke(){serviceCheck();posTrialValidate();psql(DATABASE,readFileSync(join(root,'native','pos-trial-smoke.sql'),'utf8'),{transaction:true,syntheticDiagnostic:process.argv.includes('--synthetic-ci-diagnostic')&&process.env.GITHUB_ACTIONS==='true'&&process.env.RUNNER_ENVIRONMENT==='github-hosted'});console.log('Venta piloto, FEFO, atomicidad e idempotencia verificadas.');}
function standardTrialModule(){
 const sql=readFileSync(join(root,'native','standard-trial.sql'),'utf8').replace(/\r\n/g,'\n');return {sql,hash:sha256(sql)};
}
function standardTrialValidate(){
 if(psql(DATABASE,'select schema_sha256 from farmi_native.standard_trial_module where singleton;')!==standardTrialModule().hash)throw new Error('Manifiesto de facturación estándar piloto diferente.');
}
function standardTrialPrepare(){
 serviceCheck();uiValidate();inventorySearchValidate();catalogValidate();lotValidate();adjustmentValidate();directoryValidate();purchaseValidate();historyValidate();comparisonValidate();multiPurchaseValidate();pricedPurchaseValidate();initialPurchaseValidate();purchaseOrderValidate();orderReceiptValidate();partialReceiptValidate();purchaseRequestValidate();purchaseOfferValidate();offerConvertValidate();manualRequestValidate();requestLinkValidate();initialOrderValidate();offerEditValidate();offerHistoryValidate();suggestionsValidate();posPreviewValidate();posTrialValidate();const {sql,hash}=standardTrialModule();
 if(psql(DATABASE,"select case when to_regclass('farmi_native.standard_trial_module') is null then 0 else 1 end;")==='0'){
  if(psql(DATABASE,"select count(*) from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='private' and p.proname='farmi_native_standard_trial_commit';")!=='0')throw new Error('Módulo previo sin manifiesto.');
  psql(DATABASE,sql+"\ncreate table farmi_native.standard_trial_module(singleton boolean primary key check(singleton),schema_sha256 text not null);\ninsert into farmi_native.standard_trial_module values(true,'"+hash+"');",{transaction:true});
 }
 standardTrialValidate();console.log('Facturación estándar piloto preparada.');
}
function standardTrialSmoke(){serviceCheck();standardTrialValidate();psql(DATABASE,readFileSync(join(root,'native','standard-trial-smoke.sql'),'utf8'),{transaction:true,syntheticDiagnostic:process.argv.includes('--synthetic-ci-diagnostic')&&process.env.GITHUB_ACTIONS==='true'&&process.env.RUNNER_ENVIRONMENT==='github-hosted'});console.log('Facturación estándar piloto, ISV y pagos verificados.');}
function trialRoundingModule(){
 const sql=readFileSync(join(root,'native','trial-rounding.sql'),'utf8').replace(/\r\n/g,'\n');return {sql,hash:sha256(sql)};
}
function trialRoundingValidate(){
 if(psql(DATABASE,'select schema_sha256 from farmi_native.trial_rounding_module where singleton;')!==trialRoundingModule().hash)throw new Error('Manifiesto de redondeo ISV piloto diferente.');
}
function trialRoundingPrepare(){
 serviceCheck();uiValidate();inventorySearchValidate();catalogValidate();lotValidate();adjustmentValidate();directoryValidate();purchaseValidate();historyValidate();comparisonValidate();multiPurchaseValidate();pricedPurchaseValidate();initialPurchaseValidate();purchaseOrderValidate();orderReceiptValidate();partialReceiptValidate();purchaseRequestValidate();purchaseOfferValidate();offerConvertValidate();manualRequestValidate();requestLinkValidate();initialOrderValidate();offerEditValidate();offerHistoryValidate();suggestionsValidate();posPreviewValidate();posTrialValidate();standardTrialValidate();const {sql,hash}=trialRoundingModule();
 if(psql(DATABASE,"select case when to_regclass('farmi_native.trial_rounding_module') is null then 0 else 1 end;")==='0'){
  if(psql(DATABASE,"select count(*) from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='private' and p.proname='farmi_native_trial_tax';")!=='0')throw new Error('Módulo previo sin manifiesto.');
  psql(DATABASE,sql+"\ncreate table farmi_native.trial_rounding_module(singleton boolean primary key check(singleton),schema_sha256 text not null);\ninsert into farmi_native.trial_rounding_module values(true,'"+hash+"');",{transaction:true});
 }
 trialRoundingValidate();console.log('Redondeo ISV piloto preparado.');
}
function trialRoundingSmoke(){serviceCheck();trialRoundingValidate();psql(DATABASE,readFileSync(join(root,'native','trial-rounding-smoke.sql'),'utf8'),{transaction:true,syntheticDiagnostic:process.argv.includes('--synthetic-ci-diagnostic')&&process.env.GITHUB_ACTIONS==='true'&&process.env.RUNNER_ENVIRONMENT==='github-hosted'});console.log('Redondeo ISV 15/18, integridad de impuestos y rollback verificados.');}
function salesHistoryModule(){
 const sql=readFileSync(join(root,'native','sales-history.sql'),'utf8').replace(/\r\n/g,'\n');return {sql,hash:sha256(sql)};
}
function salesHistoryValidate(){
 if(psql(DATABASE,'select schema_sha256 from farmi_native.sales_history_module where singleton;')!==salesHistoryModule().hash)throw new Error('Manifiesto de historial ventas piloto diferente.');
}
function salesHistoryPrepare(){
 serviceCheck();uiValidate();inventorySearchValidate();catalogValidate();lotValidate();adjustmentValidate();directoryValidate();purchaseValidate();historyValidate();comparisonValidate();multiPurchaseValidate();pricedPurchaseValidate();initialPurchaseValidate();purchaseOrderValidate();orderReceiptValidate();partialReceiptValidate();purchaseRequestValidate();purchaseOfferValidate();offerConvertValidate();manualRequestValidate();requestLinkValidate();initialOrderValidate();offerEditValidate();offerHistoryValidate();suggestionsValidate();posPreviewValidate();posTrialValidate();standardTrialValidate();trialRoundingValidate();const {sql,hash}=salesHistoryModule();
 if(psql(DATABASE,"select case when to_regclass('farmi_native.sales_history_module') is null then 0 else 1 end;")==='0'){
  if(psql(DATABASE,"select count(*) from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='farmi_native_auth' and p.proname='sales_trial_history';")!=='0')throw new Error('Módulo previo sin manifiesto.');
  psql(DATABASE,sql+"\ncreate table farmi_native.sales_history_module(singleton boolean primary key check(singleton),schema_sha256 text not null);\ninsert into farmi_native.sales_history_module values(true,'"+hash+"');",{transaction:true});
 }
 salesHistoryValidate();console.log('Historial de ventas piloto preparado.');
}
function salesHistorySmoke(){serviceCheck();salesHistoryValidate();psql(DATABASE,readFileSync(join(root,'native','sales-history-smoke.sql'),'utf8'),{transaction:true,syntheticDiagnostic:process.argv.includes('--synthetic-ci-diagnostic')&&process.env.GITHUB_ACTIONS==='true'&&process.env.RUNNER_ENVIRONMENT==='github-hosted'});console.log('Historial, detalle, aislamiento y rollback verificados.');}
function fiscalDraftModule(){
 const sql=readFileSync(join(root,'native','fiscal-draft.sql'),'utf8').replace(/\r\n/g,'\n');return {sql,hash:sha256(sql)};
}
function fiscalDraftValidate(){
 if(psql(DATABASE,'select schema_sha256 from farmi_native.fiscal_draft_module where singleton;')!==fiscalDraftModule().hash)throw new Error('Manifiesto de borrador fiscal diferente.');
}
function fiscalDraftPrepare(){
 serviceCheck();uiValidate();inventorySearchValidate();catalogValidate();lotValidate();adjustmentValidate();directoryValidate();purchaseValidate();historyValidate();comparisonValidate();multiPurchaseValidate();pricedPurchaseValidate();initialPurchaseValidate();purchaseOrderValidate();orderReceiptValidate();partialReceiptValidate();purchaseRequestValidate();purchaseOfferValidate();offerConvertValidate();manualRequestValidate();requestLinkValidate();initialOrderValidate();offerEditValidate();offerHistoryValidate();suggestionsValidate();posPreviewValidate();posTrialValidate();standardTrialValidate();trialRoundingValidate();salesHistoryValidate();const {sql,hash}=fiscalDraftModule();
 if(psql(DATABASE,"select case when to_regclass('farmi_native.fiscal_draft_module') is null then 0 else 1 end;")==='0'){
  if(psql(DATABASE,"select count(*) from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='farmi_native_auth' and p.proname='fiscal_draft_check';")!=='0')throw new Error('Módulo previo sin manifiesto.');
  psql(DATABASE,sql+"\ncreate table farmi_native.fiscal_draft_module(singleton boolean primary key check(singleton),schema_sha256 text not null);\ninsert into farmi_native.fiscal_draft_module values(true,'"+hash+"');",{transaction:true});
 }
 fiscalDraftValidate();console.log('Validador de borrador fiscal preparado.');
}
function fiscalDraftSmoke(){serviceCheck();fiscalDraftValidate();psql(DATABASE,readFileSync(join(root,'native','fiscal-draft-smoke.sql'),'utf8'),{transaction:true,syntheticDiagnostic:process.argv.includes('--synthetic-ci-diagnostic')&&process.env.GITHUB_ACTIONS==='true'&&process.env.RUNNER_ENVIRONMENT==='github-hosted'});console.log('Borrador fiscal, rangos, vencimiento y registro sin cambios verificados.');}
function fiscalStoreModule(){
 const sql=readFileSync(join(root,'native','fiscal-store.sql'),'utf8').replace(/\r\n/g,'\n');return {sql,hash:sha256(sql)};
}
function fiscalStoreValidate(){
 if(psql(DATABASE,'select schema_sha256 from farmi_native.fiscal_store_module where singleton;')!==fiscalStoreModule().hash)throw new Error('Manifiesto de almacenamiento fiscal piloto diferente.');
}
function fiscalStorePrepare(){
 serviceCheck();uiValidate();inventorySearchValidate();catalogValidate();lotValidate();adjustmentValidate();directoryValidate();purchaseValidate();historyValidate();comparisonValidate();multiPurchaseValidate();pricedPurchaseValidate();initialPurchaseValidate();purchaseOrderValidate();orderReceiptValidate();partialReceiptValidate();purchaseRequestValidate();purchaseOfferValidate();offerConvertValidate();manualRequestValidate();requestLinkValidate();initialOrderValidate();offerEditValidate();offerHistoryValidate();suggestionsValidate();posPreviewValidate();posTrialValidate();standardTrialValidate();trialRoundingValidate();salesHistoryValidate();fiscalDraftValidate();const {sql,hash}=fiscalStoreModule();
 if(psql(DATABASE,"select case when to_regclass('farmi_native.fiscal_store_module') is null then 0 else 1 end;")==='0'){
  if(psql(DATABASE,"select count(*) from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='farmi_native_auth' and p.proname='fiscal_draft_save';")!=='0')throw new Error('Módulo previo sin manifiesto.');
  psql(DATABASE,sql+"\ncreate table farmi_native.fiscal_store_module(singleton boolean primary key check(singleton),schema_sha256 text not null);\ninsert into farmi_native.fiscal_store_module values(true,'"+hash+"');",{transaction:true});
 }
 fiscalStoreValidate();console.log('Almacenamiento fiscal piloto preparado.');
}
function fiscalStoreSmoke(){serviceCheck();fiscalStoreValidate();psql(DATABASE,readFileSync(join(root,'native','fiscal-store-smoke.sql'),'utf8'),{transaction:true,syntheticDiagnostic:process.argv.includes('--synthetic-ci-diagnostic')&&process.env.GITHUB_ACTIONS==='true'&&process.env.RUNNER_ENVIRONMENT==='github-hosted'});console.log('Borradores ficticios, revisiones y aislamiento verificados.');}
function fiscalAuditModule(){
 const sql=readFileSync(join(root,'native','fiscal-audit.sql'),'utf8').replace(/\r\n/g,'\n');return {sql,hash:sha256(sql)};
}
function fiscalAuditValidate(){
 if(psql(DATABASE,'select schema_sha256 from farmi_native.fiscal_audit_module where singleton;')!==fiscalAuditModule().hash)throw new Error('Manifiesto de auditoría fiscal piloto diferente.');
}
function fiscalAuditPrepare(){
 serviceCheck();uiValidate();inventorySearchValidate();catalogValidate();lotValidate();adjustmentValidate();directoryValidate();purchaseValidate();historyValidate();comparisonValidate();multiPurchaseValidate();pricedPurchaseValidate();initialPurchaseValidate();purchaseOrderValidate();orderReceiptValidate();partialReceiptValidate();purchaseRequestValidate();purchaseOfferValidate();offerConvertValidate();manualRequestValidate();requestLinkValidate();initialOrderValidate();offerEditValidate();offerHistoryValidate();suggestionsValidate();posPreviewValidate();posTrialValidate();standardTrialValidate();trialRoundingValidate();salesHistoryValidate();fiscalDraftValidate();fiscalStoreValidate();const {sql,hash}=fiscalAuditModule();
 if(psql(DATABASE,"select case when to_regclass('farmi_native.fiscal_audit_module') is null then 0 else 1 end;")==='0'){
  if(psql(DATABASE,"select count(*) from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='farmi_native_auth' and p.proname='fiscal_draft_audit';")!=='0')throw new Error('Módulo previo sin manifiesto.');
  psql(DATABASE,sql+"\ncreate table farmi_native.fiscal_audit_module(singleton boolean primary key check(singleton),schema_sha256 text not null);\ninsert into farmi_native.fiscal_audit_module values(true,'"+hash+"');",{transaction:true});
 }
 fiscalAuditValidate();console.log('Auditoría fiscal piloto preparada.');
}
function fiscalAuditSmoke(){serviceCheck();fiscalAuditValidate();psql(DATABASE,readFileSync(join(root,'native','fiscal-audit-smoke.sql'),'utf8'),{transaction:true,syntheticDiagnostic:process.argv.includes('--synthetic-ci-diagnostic')&&process.env.GITHUB_ACTIONS==='true'&&process.env.RUNNER_ENVIRONMENT==='github-hosted'});console.log('Auditoría de borradores, revisiones y aislamiento verificados.');}
function financeOverviewModule(){
 const sql=readFileSync(join(root,'native','finance-overview.sql'),'utf8').replace(/\r\n/g,'\n');return {sql,hash:sha256(sql)};
}
function financeOverviewValidate(){
 if(psql(DATABASE,'select schema_sha256 from farmi_native.finance_overview_module where singleton;')!==financeOverviewModule().hash)throw new Error('Manifiesto de resumen financiero piloto diferente.');
}
function financeOverviewPrepare(){
 serviceCheck();uiValidate();inventorySearchValidate();catalogValidate();lotValidate();adjustmentValidate();directoryValidate();purchaseValidate();historyValidate();comparisonValidate();multiPurchaseValidate();pricedPurchaseValidate();initialPurchaseValidate();purchaseOrderValidate();orderReceiptValidate();partialReceiptValidate();purchaseRequestValidate();purchaseOfferValidate();offerConvertValidate();manualRequestValidate();requestLinkValidate();initialOrderValidate();offerEditValidate();offerHistoryValidate();suggestionsValidate();posPreviewValidate();posTrialValidate();standardTrialValidate();trialRoundingValidate();salesHistoryValidate();fiscalDraftValidate();fiscalStoreValidate();fiscalAuditValidate();const {sql,hash}=financeOverviewModule();
 if(psql(DATABASE,"select case when to_regclass('farmi_native.finance_overview_module') is null then 0 else 1 end;")==='0'){
  if(psql(DATABASE,"select count(*) from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='farmi_native_auth' and p.proname='finance_overview';")!=='0')throw new Error('Módulo previo sin manifiesto.');
  psql(DATABASE,sql+"\ncreate table farmi_native.finance_overview_module(singleton boolean primary key check(singleton),schema_sha256 text not null);\ninsert into farmi_native.finance_overview_module values(true,'"+hash+"');",{transaction:true});
 }
 financeOverviewValidate();console.log('Resumen financiero piloto preparado.');
}
function financeOverviewSmoke(){serviceCheck();financeOverviewValidate();psql(DATABASE,readFileSync(join(root,'native','finance-overview-smoke.sql'),'utf8'),{transaction:true,syntheticDiagnostic:process.argv.includes('--synthetic-ci-diagnostic')&&process.env.GITHUB_ACTIONS==='true'&&process.env.RUNNER_ENVIRONMENT==='github-hosted'});console.log('Resumen financiero, importes registrados y aislamiento verificados.');}
function cashShiftModule(){
 const sql=readFileSync(join(root,'native','cash-shift.sql'),'utf8').replace(/\r\n/g,'\n');return {sql,hash:sha256(sql)};
}
function cashShiftValidate(){
 if(psql(DATABASE,'select schema_sha256 from farmi_native.cash_shift_module where singleton;')!==cashShiftModule().hash)throw new Error('Manifiesto de apertura de caja piloto diferente.');
}
function cashShiftPrepare(){
 serviceCheck();uiValidate();inventorySearchValidate();catalogValidate();lotValidate();adjustmentValidate();directoryValidate();purchaseValidate();historyValidate();comparisonValidate();multiPurchaseValidate();pricedPurchaseValidate();initialPurchaseValidate();purchaseOrderValidate();orderReceiptValidate();partialReceiptValidate();purchaseRequestValidate();purchaseOfferValidate();offerConvertValidate();manualRequestValidate();requestLinkValidate();initialOrderValidate();offerEditValidate();offerHistoryValidate();suggestionsValidate();posPreviewValidate();posTrialValidate();standardTrialValidate();trialRoundingValidate();salesHistoryValidate();fiscalDraftValidate();fiscalStoreValidate();fiscalAuditValidate();financeOverviewValidate();const {sql,hash}=cashShiftModule();
 if(psql(DATABASE,"select case when to_regclass('farmi_native.cash_shift_module') is null then 0 else 1 end;")==='0'){
  if(psql(DATABASE,"select count(*) from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='farmi_native_auth' and p.proname='cash_shift_open';")!=='0')throw new Error('Módulo previo sin manifiesto.');
  psql(DATABASE,sql+"\ncreate table farmi_native.cash_shift_module(singleton boolean primary key check(singleton),schema_sha256 text not null);\ninsert into farmi_native.cash_shift_module values(true,'"+hash+"');",{transaction:true});
 }
 cashShiftValidate();console.log('Apertura de caja piloto preparada.');
}
function cashShiftSmoke(){serviceCheck();cashShiftValidate();psql(DATABASE,readFileSync(join(root,'native','cash-shift-smoke.sql'),'utf8'),{transaction:true,syntheticDiagnostic:process.argv.includes('--synthetic-ci-diagnostic')&&process.env.GITHUB_ACTIONS==='true'&&process.env.RUNNER_ENVIRONMENT==='github-hosted'});console.log('Apertura, idempotencia y aislamiento de caja verificados.');}
function cashEntriesModule(){
 const sql=readFileSync(join(root,'native','cash-entries.sql'),'utf8').replace(/\r\n/g,'\n');return {sql,hash:sha256(sql)};
}
function cashEntriesValidate(){
 if(psql(DATABASE,'select schema_sha256 from farmi_native.cash_entries_module where singleton;')!==cashEntriesModule().hash)throw new Error('Manifiesto de movimientos de caja piloto diferente.');
}
function cashEntriesPrepare(){
 serviceCheck();uiValidate();inventorySearchValidate();catalogValidate();lotValidate();adjustmentValidate();directoryValidate();purchaseValidate();historyValidate();comparisonValidate();multiPurchaseValidate();pricedPurchaseValidate();initialPurchaseValidate();purchaseOrderValidate();orderReceiptValidate();partialReceiptValidate();purchaseRequestValidate();purchaseOfferValidate();offerConvertValidate();manualRequestValidate();requestLinkValidate();initialOrderValidate();offerEditValidate();offerHistoryValidate();suggestionsValidate();posPreviewValidate();posTrialValidate();standardTrialValidate();trialRoundingValidate();salesHistoryValidate();fiscalDraftValidate();fiscalStoreValidate();fiscalAuditValidate();financeOverviewValidate();cashShiftValidate();const {sql,hash}=cashEntriesModule();
 if(psql(DATABASE,"select case when to_regclass('farmi_native.cash_entries_module') is null then 0 else 1 end;")==='0'){
  if(psql(DATABASE,"select count(*) from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='farmi_native_auth' and p.proname='cash_entry_add';")!=='0')throw new Error('Módulo previo sin manifiesto.');
  psql(DATABASE,sql+"\ncreate table farmi_native.cash_entries_module(singleton boolean primary key check(singleton),schema_sha256 text not null);\ninsert into farmi_native.cash_entries_module values(true,'"+hash+"');",{transaction:true});
 }
 cashEntriesValidate();console.log('Movimientos de caja piloto preparados.');
}
function cashEntriesSmoke(){serviceCheck();cashEntriesValidate();psql(DATABASE,readFileSync(join(root,'native','cash-entries-smoke.sql'),'utf8'),{transaction:true,syntheticDiagnostic:process.argv.includes('--synthetic-ci-diagnostic')&&process.env.GITHUB_ACTIONS==='true'&&process.env.RUNNER_ENVIRONMENT==='github-hosted'});console.log('Ingresos, egresos, saldo e aislamiento de caja verificados.');}
function cashClosingModule(){
 const sql=readFileSync(join(root,'native','cash-closing.sql'),'utf8').replace(/\r\n/g,'\n');return {sql,hash:sha256(sql)};
}
function cashClosingValidate(){
 if(psql(DATABASE,'select schema_sha256 from farmi_native.cash_closing_module where singleton;')!==cashClosingModule().hash)throw new Error('Manifiesto de cierre de caja piloto diferente.');
}
function cashClosingPrepare(){
 serviceCheck();uiValidate();inventorySearchValidate();catalogValidate();lotValidate();adjustmentValidate();directoryValidate();purchaseValidate();historyValidate();comparisonValidate();multiPurchaseValidate();pricedPurchaseValidate();initialPurchaseValidate();purchaseOrderValidate();orderReceiptValidate();partialReceiptValidate();purchaseRequestValidate();purchaseOfferValidate();offerConvertValidate();manualRequestValidate();requestLinkValidate();initialOrderValidate();offerEditValidate();offerHistoryValidate();suggestionsValidate();posPreviewValidate();posTrialValidate();standardTrialValidate();trialRoundingValidate();salesHistoryValidate();fiscalDraftValidate();fiscalStoreValidate();fiscalAuditValidate();financeOverviewValidate();cashShiftValidate();cashEntriesValidate();const {sql,hash}=cashClosingModule();
 if(psql(DATABASE,"select case when to_regclass('farmi_native.cash_closing_module') is null then 0 else 1 end;")==='0'){
  if(psql(DATABASE,"select count(*) from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='farmi_native_auth' and p.proname='cash_shift_close';")!=='0')throw new Error('Módulo previo sin manifiesto.');
  psql(DATABASE,sql+"\ncreate table farmi_native.cash_closing_module(singleton boolean primary key check(singleton),schema_sha256 text not null);\ninsert into farmi_native.cash_closing_module values(true,'"+hash+"');",{transaction:true});
 }
 cashClosingValidate();console.log('Cierre de caja piloto preparado.');
}
function cashClosingSmoke(){serviceCheck();cashClosingValidate();psql(DATABASE,readFileSync(join(root,'native','cash-closing-smoke.sql'),'utf8'),{transaction:true,syntheticDiagnostic:process.argv.includes('--synthetic-ci-diagnostic')&&process.env.GITHUB_ACTIONS==='true'&&process.env.RUNNER_ENVIRONMENT==='github-hosted'});console.log('Arqueo, cierre, diferencias y aislamiento verificados.');}
function debtAccountsModule(){
 const sql=readFileSync(join(root,'native','debt-accounts.sql'),'utf8').replace(/\r\n/g,'\n');return {sql,hash:sha256(sql)};
}
function debtAccountsValidate(){
 if(psql(DATABASE,'select schema_sha256 from farmi_native.debt_accounts_module where singleton;')!==debtAccountsModule().hash)throw new Error('Manifiesto de cuentas pendientes piloto diferente.');
}
function debtAccountsPrepare(){
 serviceCheck();uiValidate();inventorySearchValidate();catalogValidate();lotValidate();adjustmentValidate();directoryValidate();purchaseValidate();historyValidate();comparisonValidate();multiPurchaseValidate();pricedPurchaseValidate();initialPurchaseValidate();purchaseOrderValidate();orderReceiptValidate();partialReceiptValidate();purchaseRequestValidate();purchaseOfferValidate();offerConvertValidate();manualRequestValidate();requestLinkValidate();initialOrderValidate();offerEditValidate();offerHistoryValidate();suggestionsValidate();posPreviewValidate();posTrialValidate();standardTrialValidate();trialRoundingValidate();salesHistoryValidate();fiscalDraftValidate();fiscalStoreValidate();fiscalAuditValidate();financeOverviewValidate();cashShiftValidate();cashEntriesValidate();cashClosingValidate();const {sql,hash}=debtAccountsModule();
 if(psql(DATABASE,"select case when to_regclass('farmi_native.debt_accounts_module') is null then 0 else 1 end;")==='0'){
  if(psql(DATABASE,"select count(*) from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='farmi_native_auth' and p.proname='debt_accounts';")!=='0')throw new Error('Módulo previo sin manifiesto.');
  psql(DATABASE,sql+"\ncreate table farmi_native.debt_accounts_module(singleton boolean primary key check(singleton),schema_sha256 text not null);\ninsert into farmi_native.debt_accounts_module values(true,'"+hash+"');",{transaction:true});
 }
 debtAccountsValidate();console.log('Consulta de cuentas pendientes preparada.');
}
function debtAccountsSmoke(){serviceCheck();debtAccountsValidate();psql(DATABASE,readFileSync(join(root,'native','debt-accounts-smoke.sql'),'utf8'),{transaction:true,syntheticDiagnostic:process.argv.includes('--synthetic-ci-diagnostic')&&process.env.GITHUB_ACTIONS==='true'&&process.env.RUNNER_ENVIRONMENT==='github-hosted'});console.log('Saldos, historial y aislamiento de cuentas verificados.');}
function debtTrialModule(){
 const sql=readFileSync(join(root,'native','debt-trial.sql'),'utf8').replace(/\r\n/g,'\n');return {sql,hash:sha256(sql)};
}
function debtTrialValidate(){
 if(psql(DATABASE,'select schema_sha256 from farmi_native.debt_trial_module where singleton;')!==debtTrialModule().hash)throw new Error('Manifiesto de abonos ficticios diferente.');
}
function debtTrialPrepare(){
 serviceCheck();uiValidate();inventorySearchValidate();catalogValidate();lotValidate();adjustmentValidate();directoryValidate();purchaseValidate();historyValidate();comparisonValidate();multiPurchaseValidate();pricedPurchaseValidate();initialPurchaseValidate();purchaseOrderValidate();orderReceiptValidate();partialReceiptValidate();purchaseRequestValidate();purchaseOfferValidate();offerConvertValidate();manualRequestValidate();requestLinkValidate();initialOrderValidate();offerEditValidate();offerHistoryValidate();suggestionsValidate();posPreviewValidate();posTrialValidate();standardTrialValidate();trialRoundingValidate();salesHistoryValidate();fiscalDraftValidate();fiscalStoreValidate();fiscalAuditValidate();financeOverviewValidate();cashShiftValidate();cashEntriesValidate();cashClosingValidate();debtAccountsValidate();const {sql,hash}=debtTrialModule();
 if(psql(DATABASE,"select case when to_regclass('farmi_native.debt_trial_module') is null then 0 else 1 end;")==='0'){
  if(psql(DATABASE,"select count(*) from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='farmi_native_auth' and p.proname='debt_trial_payment';")!=='0')throw new Error('Módulo previo sin manifiesto.');
  psql(DATABASE,sql+"\ncreate table farmi_native.debt_trial_module(singleton boolean primary key check(singleton),schema_sha256 text not null);\ninsert into farmi_native.debt_trial_module values(true,'"+hash+"');",{transaction:true});
 }
 debtTrialValidate();console.log('Motor de abonos ficticios preparado.');
}
function debtTrialSmoke(){serviceCheck();debtTrialValidate();psql(DATABASE,readFileSync(join(root,'native','debt-trial-smoke.sql'),'utf8'),{transaction:true,syntheticDiagnostic:process.argv.includes('--synthetic-ci-diagnostic')&&process.env.GITHUB_ACTIONS==='true'&&process.env.RUNNER_ENVIRONMENT==='github-hosted'});console.log('Abonos ficticios, reintentos, saldos y aislamiento verificados.');}
function debtTrialHistoryModule(){
 const sql=readFileSync(join(root,'native','debt-trial-history.sql'),'utf8').replace(/\r\n/g,'\n');return {sql,hash:sha256(sql)};
}
function debtTrialHistoryValidate(){
 if(psql(DATABASE,'select schema_sha256 from farmi_native.debt_trial_history_module where singleton;')!==debtTrialHistoryModule().hash)throw new Error('Manifiesto de historial de abonos diferente.');
}
function debtTrialHistoryPrepare(){
 serviceCheck();uiValidate();inventorySearchValidate();catalogValidate();lotValidate();adjustmentValidate();directoryValidate();purchaseValidate();historyValidate();comparisonValidate();multiPurchaseValidate();pricedPurchaseValidate();initialPurchaseValidate();purchaseOrderValidate();orderReceiptValidate();partialReceiptValidate();purchaseRequestValidate();purchaseOfferValidate();offerConvertValidate();manualRequestValidate();requestLinkValidate();initialOrderValidate();offerEditValidate();offerHistoryValidate();suggestionsValidate();posPreviewValidate();posTrialValidate();standardTrialValidate();trialRoundingValidate();salesHistoryValidate();fiscalDraftValidate();fiscalStoreValidate();fiscalAuditValidate();financeOverviewValidate();cashShiftValidate();cashEntriesValidate();cashClosingValidate();debtAccountsValidate();debtTrialValidate();const {sql,hash}=debtTrialHistoryModule();
 if(psql(DATABASE,"select case when to_regclass('farmi_native.debt_trial_history_module') is null then 0 else 1 end;")==='0'){
  if(psql(DATABASE,"select count(*) from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='farmi_native_auth' and p.proname='debt_trial_history';")!=='0')throw new Error('Módulo previo sin manifiesto.');
  psql(DATABASE,sql+"\ncreate table farmi_native.debt_trial_history_module(singleton boolean primary key check(singleton),schema_sha256 text not null);\ninsert into farmi_native.debt_trial_history_module values(true,'"+hash+"');",{transaction:true});
 }
 debtTrialHistoryValidate();console.log('Historial de abonos ficticios preparado.');
}
function debtTrialHistorySmoke(){serviceCheck();debtTrialHistoryValidate();psql(DATABASE,readFileSync(join(root,'native','debt-trial-history-smoke.sql'),'utf8'),{transaction:true,syntheticDiagnostic:process.argv.includes('--synthetic-ci-diagnostic')&&process.env.GITHUB_ACTIONS==='true'&&process.env.RUNNER_ENVIRONMENT==='github-hosted'});console.log('Historial, paginación y aislamiento verificados.');}
function debtTrialCashModule(){
 const sql=readFileSync(join(root,'native','debt-trial-cash.sql'),'utf8').replace(/\r\n/g,'\n');return {sql,hash:sha256(sql)};
}
function debtTrialCashValidate(){
 if(psql(DATABASE,'select schema_sha256 from farmi_native.debt_trial_cash_module where singleton;')!==debtTrialCashModule().hash)throw new Error('Manifiesto de caja vinculada diferente.');
}
function debtTrialCashPrepare(){
 serviceCheck();uiValidate();inventorySearchValidate();catalogValidate();lotValidate();adjustmentValidate();directoryValidate();purchaseValidate();historyValidate();comparisonValidate();multiPurchaseValidate();pricedPurchaseValidate();initialPurchaseValidate();purchaseOrderValidate();orderReceiptValidate();partialReceiptValidate();purchaseRequestValidate();purchaseOfferValidate();offerConvertValidate();manualRequestValidate();requestLinkValidate();initialOrderValidate();offerEditValidate();offerHistoryValidate();suggestionsValidate();posPreviewValidate();posTrialValidate();standardTrialValidate();trialRoundingValidate();salesHistoryValidate();fiscalDraftValidate();fiscalStoreValidate();fiscalAuditValidate();financeOverviewValidate();cashShiftValidate();cashEntriesValidate();cashClosingValidate();debtAccountsValidate();debtTrialValidate();debtTrialHistoryValidate();const {sql,hash}=debtTrialCashModule();
 if(psql(DATABASE,"select case when to_regclass('farmi_native.debt_trial_cash_module') is null then 0 else 1 end;")==='0'){
  if(psql(DATABASE,"select count(*) from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='farmi_native_auth' and p.proname='debt_trial_cash_pay';")!=='0')throw new Error('Módulo previo sin manifiesto.');
  psql(DATABASE,sql+"\ncreate table farmi_native.debt_trial_cash_module(singleton boolean primary key check(singleton),schema_sha256 text not null);\ninsert into farmi_native.debt_trial_cash_module values(true,'"+hash+"');",{transaction:true});
 }
 debtTrialCashValidate();console.log('Abonos vinculados a caja piloto preparados.');
}
function debtTrialCashSmoke(){serviceCheck();debtTrialCashValidate();psql(DATABASE,readFileSync(join(root,'native','debt-trial-cash-smoke.sql'),'utf8'),{transaction:true,syntheticDiagnostic:process.argv.includes('--synthetic-ci-diagnostic')&&process.env.GITHUB_ACTIONS==='true'&&process.env.RUNNER_ENVIRONMENT==='github-hosted'});console.log('Abonos, caja y cierre vinculados verificados.');}
function debtTrialCashLinkModule(){
 const sql=readFileSync(join(root,'native','debt-trial-cash-link.sql'),'utf8').replace(/\r\n/g,'\n');return {sql,hash:sha256(sql)};
}
function debtTrialCashLinkValidate(){
 if(psql(DATABASE,'select schema_sha256 from farmi_native.debt_trial_cash_link_module where singleton;')!==debtTrialCashLinkModule().hash)throw new Error('Manifiesto de consulta de vínculo diferente.');
}
function debtTrialCashLinkPrepare(){
 serviceCheck();uiValidate();inventorySearchValidate();catalogValidate();lotValidate();adjustmentValidate();directoryValidate();purchaseValidate();historyValidate();comparisonValidate();multiPurchaseValidate();pricedPurchaseValidate();initialPurchaseValidate();purchaseOrderValidate();orderReceiptValidate();partialReceiptValidate();purchaseRequestValidate();purchaseOfferValidate();offerConvertValidate();manualRequestValidate();requestLinkValidate();initialOrderValidate();offerEditValidate();offerHistoryValidate();suggestionsValidate();posPreviewValidate();posTrialValidate();standardTrialValidate();trialRoundingValidate();salesHistoryValidate();fiscalDraftValidate();fiscalStoreValidate();fiscalAuditValidate();financeOverviewValidate();cashShiftValidate();cashEntriesValidate();cashClosingValidate();debtAccountsValidate();debtTrialValidate();debtTrialHistoryValidate();debtTrialCashValidate();const {sql,hash}=debtTrialCashLinkModule();
 if(psql(DATABASE,"select case when to_regclass('farmi_native.debt_trial_cash_link_module') is null then 0 else 1 end;")==='0'){
  if(psql(DATABASE,"select count(*) from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='farmi_native_auth' and p.proname='debt_trial_cash_link';")!=='0')throw new Error('Módulo previo sin manifiesto.');
  psql(DATABASE,sql+"\ncreate table farmi_native.debt_trial_cash_link_module(singleton boolean primary key check(singleton),schema_sha256 text not null);\ninsert into farmi_native.debt_trial_cash_link_module values(true,'"+hash+"');",{transaction:true});
 }
 debtTrialCashLinkValidate();console.log('Consulta de vínculo de caja preparada.');
}
// Disposable Windows hosted CI only. No HTTP or gateway grant for writing sales.
function salesCiRecord(){
 if(!win||process.env.GITHUB_ACTIONS!=='true'||process.env.RUNNER_ENVIRONMENT!=='github-hosted'||!process.argv.includes('--synthetic-ci-sales'))throw Error('Registro reservado a la prueba sintética hospedada.');
 serviceCheck();posTrialValidate();standardTrialValidate();trialRoundingValidate();salesHistoryValidate();
 const raw=readFileSync(0,'utf8');if(raw.length>4096)throw Error('Solicitud sintética inválida.');
 const input=JSON.parse(raw),digest=tokenDigest(input.token),uuid=v=>typeof v==='string'&&/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(v);
 if(!uuid(input.revision)||!uuid(input.operation)||!Number.isSafeInteger(input.productId)||input.productId<1||!Number.isFinite(input.total)||input.total<0.01||input.total>1000000||Math.abs(input.total*100-Math.round(input.total*100))>0.00001)throw Error('Datos sintéticos inválidos.');
 const items=JSON.stringify([{productId:input.productId,quantity:2,priceMode:'wholesale'}]);
 const payment=JSON.stringify({method:'Transferencia',amount:input.total,reference:'CI-FICTICIA-001'});
 const saleCall="private.farmi_native_standard_trial_commit("+sqlText(digest)+","+sqlText(input.revision)+"::uuid,"+sqlText(input.operation)+"::uuid,"+sqlText(items)+"::jsonb,"+String(input.total)+"::numeric,"+sqlText(payment)+"::jsonb)";
 const setup=`do $ci$
 declare u jsonb; actor uuid; cfg jsonb;
 begin
  select * from farmi_native_auth.session_user(${sqlText(digest)}) into u;
  if u is null or u#>>'{app_metadata,farmi_role}' is distinct from 'Administrador' then raise exception 'Synthetic session missing';end if;
  actor:=(u->>'id')::uuid;
  if (select count(*) from auth.users)<>1 or not exists(select 1 from auth.users where id=actor and email='admin-local@users.farmi.invalid') then raise exception 'Not the isolated CI account';end if;
  perform 1 from private.farmi_shared_inventory where singleton for update;
  if not exists(select 1 from private.farmi_shared_inventory v cross join lateral jsonb_array_elements(v.state->'products') p where v.singleton and p->>'code'='EDGE-NATIVE-001' and p->'id'=to_jsonb(${input.productId}::bigint) and p->'stock'='30'::jsonb)
   or exists(select 1 from private.farmi_shared_inventory v cross join lateral jsonb_array_elements(v.state->'products') p where v.singleton and coalesce(p->>'code','') not like 'EDGE-%') then raise exception 'Not the synthetic Edge catalog';end if;
  select state->'settings' into cfg from public.erp_state where user_id=actor for update;
  if not found or nullif(btrim(cfg#>>'{billingInfo,cai}'),'') is not null or exists(select 1 from public.erp_state e cross join lateral jsonb_array_elements(coalesce(e.state->'sales','[]')) s) then raise exception 'Not an unused synthetic sales account';end if;
  update public.erp_state set state=jsonb_set(state,'{settings}',coalesce(cfg,'{}')||jsonb_build_object('nativeStandardTrial',true,'documentNumbering',jsonb_build_object('factura',jsonb_build_object('prefix','PILOTO-','nextNumber',1)))) where user_id=actor;
 end $ci$;
 create temporary table farmi_ci_result(result jsonb) on commit drop;
 insert into farmi_ci_result values (${saleCall});
 do $verify$ declare r jsonb; again jsonb;
 begin
  select result into r from farmi_ci_result;
  if r is null or r->'duplicate' is distinct from 'false'::jsonb or r->'total' is distinct from to_jsonb(${input.total}::numeric) or jsonb_typeof(r->'id') is distinct from 'number' then raise exception 'Synthetic sale rejected';end if;
  again:=${saleCall};
  if again->'duplicate' is distinct from 'true'::jsonb or again->'id' is distinct from r->'id' then raise exception 'Synthetic retry mismatch';end if;
 end $verify$;
 select result from farmi_ci_result;`;
 console.log(psql(DATABASE,setup,{transaction:true}));
}


function backupContext(){
 const m=checkFiles();checkVersion();if(!running())throw Error('Inicia Farmi Native antes de respaldar.');identity();validate(m.plan);
 if(!/^pg_dump \(PostgreSQL\) 17\./.test(run('pg_dump',['--version']).stdout.trim())||!/^pg_restore \(PostgreSQL\) 17\./.test(run('pg_restore',['--version']).stdout.trim()))throw Error('Herramientas de respaldo PostgreSQL 17 requeridas.');
 const backupRoot=localBackupRoot(home);
 const listArchive=file=>run('pg_restore',['--list',file],{timeout:120000}).stdout;
 const dumpArchive=file=>run('pg_dump',['--format=custom','--no-password','--host',HOST,'--port',String(PORT),'--username',OWNER,'--dbname',DATABASE,'--file',file],{timeout:900000,extraEnv:{PGPASSWORD:readFileSync(secret,'utf8').trim(),PGCONNECT_TIMEOUT:'5'}});
 return {root:backupRoot,plan:m.plan,listArchive,dumpArchive};
}
function backupCreate(daily=false){
 const result=createLocalBackup({...backupContext(),daily});
 console.log((result.created?'Respaldo local creado: ':'Respaldo diario existente verificado: ')+result.manifest.id+' · '+result.manifest.bytes+' bytes. SHA-256 y catálogo verificados; restauración aún no probada.');
}
function backupVerify(){
 const ctx=backupContext(),name=process.argv[3]||backupNames(ctx.root)[0];
 if(!name)throw Error('No hay respaldos locales.');
 const m=verifyBackup(ctx.root,name,ctx.listArchive);
 console.log('Respaldo verificado: '+m.id+' · '+m.bytes+' bytes. Verificación de archivo, no de restauración.');
}


function backupRestoreCheck(){
 const ctx=backupContext(),name=process.argv[3]&&process.argv[3]!=='--compare-synthetic-source'?process.argv[3]:backupNames(ctx.root)[0];
 return restoreVerifiedPackage(ctx,name,process.argv.includes('--compare-synthetic-source'));
}
function restoreVerifiedPackage(ctx,name,compare=false){
 if(!name)throw Error('No hay respaldos locales.');
 if(compare&&!(process.env.GITHUB_ACTIONS==='true'&&process.env.RUNNER_ENVIRONMENT==='github-hosted'))throw Error('Comparación con origen permitida solo en CI sintética.');
 const m=verifyBackup(ctx.root,name,ctx.listArchive);
 if(m.plan!==ctx.plan)throw Error('El respaldo corresponde a otro plan; requiere restaurador compatible.');
 // Fresh private directory, no user-supplied target and no existing cluster.
 const sandbox=mkdtempSync(join(home,'restore-check-')),rd=join(sandbox,'pgdata'),pwdFile=join(sandbox,'restore-password'),archive=join(sandbox,'database.dump');
 let initialized=false,report=null;
 const password=randomBytes(32).toString('hex');
 const conn=['--no-password','-h',HOST,'-p',String(RESTORE_PORT),'-U',OWNER];
 const authEnv={PGPASSWORD:password,PGCONNECT_TIMEOUT:'5'};
 const localSql=(db,sql)=>run('psql',['-X',...conn,'-d',db,'-v','ON_ERROR_STOP=1','-qAt','-f','-'],{input:sql,extraEnv:authEnv,timeout:120000}).stdout.trim();
 const assertRestore=()=>verifyRestoreIdentity(JSON.parse(localSql('postgres',serverIdentitySql)),realpathSync(rd),realpathSync(data));
 try{
  copyFileSync(join(ctx.root,name,m.archive),archive,constants.COPYFILE_EXCL);
  const copied=archiveDigest(archive);if(copied.bytes!==m.bytes||copied.sha256!==m.sha256)throw Error('El respaldo cambió durante la copia.');
  writeFileSync(pwdFile,password+'\n',{mode:0o600,flag:'wx'});
  run('initdb',['-D',rd,'--username='+OWNER,'--auth=scram-sha-256','--pwfile='+pwdFile,'--encoding=UTF8','--locale=C']);initialized=true;
  run('pg_ctl',['start','-D',rd,'-l',join(sandbox,'restore.log'),'-w','-t','60','-o','-h 127.0.0.1 -p '+RESTORE_PORT],{stdio:postgresStartStdio(),timeout:90000});
  assertRestore();
  localSql('postgres',restoreRolesSql+'\ncreate database '+DATABASE+';');
  assertRestore();
  run('pg_restore',['--exit-on-error','--single-transaction',...conn,'--dbname',DATABASE,archive],{extraEnv:authEnv,timeout:900000});
  assertRestore();
  if(localSql(DATABASE,'select plan_sha256 from farmi_native.installation where singleton;')!==m.plan)throw Error('Plan recuperado no coincide.');
  const guard=localSql(DATABASE,"select case when exists(select 1 from private.farmi_shared_inventory where singleton) and not has_table_privilege('authenticated','public.erp_state','UPDATE') and not exists(select 1 from pg_roles where rolname in ('anon','authenticated','service_role','farmi_native_auth_gateway','farmi_native_auth_service') and rolcanlogin) and exists(select 1 from pg_trigger where tgname='farmi_local_no_cai' and not tgisinternal) then 1 else 0 end;");
  if(guard!=='1')throw Error('Controles restaurados incompletos.');
  const fingerprints={};
  for(const table of PILOT_TABLES){
   const exists=localSql(DATABASE,"select case when to_regclass('"+table+"') is null then 0 else 1 end;");
   if(exists!=='1'){if(REQUIRED_TABLES.includes(table))throw Error('Tabla requerida no recuperada.');continue;}
   fingerprints[table]=verifyFingerprint(JSON.parse(localSql(DATABASE,fingerprintSql(table))));
  }
  if(compare){
   // CI is quiescent after the synthetic browser test; never compare a changing live source.
   identity();
   for(const table of PILOT_TABLES){
    const exists=psql(DATABASE,"select case when to_regclass('"+table+"') is null then 0 else 1 end;")==='1';
    if(exists!==Object.hasOwn(fingerprints,table))throw Error('Inventario de tablas recuperadas distinto.');
    if(exists){const src=verifyFingerprint(JSON.parse(psql(DATABASE,fingerprintSql(table))));if(src.count!==fingerprints[table].count||src.sha256!==fingerprints[table].sha256)throw Error('Huella de origen y restauración distinta: '+table);}
   }
  }
  report={kind:'FARMI_NATIVE_RESTORE_CHECK',version:1,backupId:m.id,archiveSha256:m.sha256,verifiedAt:new Date().toISOString(),isolated:true,sourceCompared:compare,applicationLoginVerified:false,operationalReplacement:false,tables:fingerprints};
 }finally{
  // Stop exclusively the disposable directory. Never delete a possibly running cluster.
  if(initialized){
   const status=run('pg_ctl',['status','-D',rd],{allowed:[0,3]}).status;
   if(status===0)run('pg_ctl',['stop','-D',rd,'-m','fast','-w','-t','60']);
   if(run('pg_ctl',['status','-D',rd],{allowed:[0,3]}).status!==3)throw Error('No se confirmó la detención del clúster aislado; directorio conservado.');
  }
  rmSync(sandbox,{recursive:true,force:true});
 }
 if(!report)throw Error('Restauración no confirmada.');
 identity();
 const evidence=join(ctx.root,m.id,'restore-proof-'+randomUUID()+'.json');
 writeFileSync(evidence,JSON.stringify(report,null,2)+'\n',{mode:0o600,flag:'wx'});
 console.log('Restauración aislada verificada: '+m.id+' · '+Object.keys(report.tables).length+' tablas comprobadas.'+(compare?' Huellas de origen sintético iguales.':' No se comparó con una base activa.')+' Base original intacta.');
}


// End-to-end test: real pg_dump, encrypted export, independently imported package,
 // then isolated pg_restore and comparison against the disposable source.
function backupProtectionCi(){
 if(!(process.env.GITHUB_ACTIONS==='true'&&process.env.RUNNER_ENVIRONMENT==='github-hosted'))throw Error('Prueba exclusiva de CI sintética.');
 const ctx=backupContext(),name=backupNames(ctx.root)[0];if(!name)throw Error('Respaldo sintético requerido.');
 const fixture=mkdtempSync(join(home,'backup-protection-ci-')),destination=join(fixture,'external'),recovered=join(fixture,'recovered'),keyPath=join(fixture,'recovery.key');
 let key=null;
 try{
  mkdirSync(destination,{mode:0o700});mkdirSync(recovered,{mode:0o700});newRecoveryKey(keyPath);key=readRecoveryKey(keyPath);
  const original=verifyBackup(ctx.root,name,ctx.listArchive);
  exportEncrypted({...ctx,name,destination,key});
  const encrypted=join(destination,name+'.encrypted','database.farmi');
  const imported=importEncrypted({root:recovered,file:encrypted,key,listArchive:ctx.listArchive});
  if(imported.sha256!==original.sha256||imported.bytes!==original.bytes||imported.id!==original.id)throw Error('Copia cifrada recuperada distinta.');
  restoreVerifiedPackage({...ctx,root:recovered},name,true);
  verifyBackup(ctx.root,name,ctx.listArchive);
  console.log('Cadena PostgreSQL: respaldo, cifrado, importación y restauración aislada comprobadas.');
 }finally{if(key)key.fill(0);rmSync(fixture,{recursive:true,force:true});}
}

function protectionContext(){
 checkFiles();checkVersion();
 if(!/^pg_restore \(PostgreSQL\) 17\./.test(run('pg_restore',['--version']).stdout.trim()))throw Error('pg_restore 17 requerido.');
 return {root:localBackupRoot(home),listArchive:file=>run('pg_restore',['--list',file]).stdout};
}
function backupKeyCreate(){
 checkFiles();const key=join(home,'backup-recovery.key');newRecoveryKey(key);
 console.log('Clave de recuperación creada en directorio privado. Conserva una copia separada y segura; nunca junto al respaldo externo.');
}
function backupProtected(action){
 const ctx=protectionContext();
 if(action==='retention'){
  const days=process.argv[3]===undefined?30:Number(process.argv[3]);const report=retentionReport({...ctx,days});
  console.log(JSON.stringify(report,null,2));return;
 }
 const path=process.argv[3],keyPath=process.argv[4]||join(home,'backup-recovery.key');
 if(!path||!isAbsolute(path)||!isAbsolute(keyPath))throw Error('Indica ruta absoluta de destino/archivo y, opcionalmente, de clave.');
 if(action==='export'&&(!outsideTree(home,path)||!outsideTree(path,home)||!outsideTree(path,keyPath)))throw Error('Destino externo separado de instalación y clave requerido.');
 const key=readRecoveryKey(keyPath);
 try{
  if(action==='export'){
   const name=process.argv[5]||backupNames(ctx.root)[0];if(!name)throw Error('No hay respaldos.');
   const result=exportEncrypted({...ctx,name,destination:path,key});console.log('Copia cifrada verificada: '+result.id+'.encrypted');
  }else if(action==='import'){
   const m=importEncrypted({...ctx,file:path,key});console.log('Respaldo autenticado importado: '+m.id+'. No se modificó la base.');
  }else{
   const m=decryptArchive(path,key);console.log('Archivo cifrado autenticado: '+m.id+'. Restauración no comprobada.');
  }
 }finally{key.fill(0);}
}


function updateTrust(){
 checkFiles();const path=process.argv[3],fingerprint=process.argv[4];if(process.argv.length!==5||!path||!fingerprint)throw Error('Indica clave pública y huella confiable independiente.');
 const fp=pinUpdateKey(home,path,fingerprint);console.log('Clave pública de actualizaciones fijada: '+fp+'. No se instala ningún paquete.');
}
function updateCandidate(stage=false){
 const m=checkFiles(),packageDir=process.argv[3];if(process.argv.length!==4||!packageDir||!isAbsolute(packageDir))throw Error('Indica directorio absoluto de paquete firmado.');
 const selected=activeUi({home,uiDir:join(root,'native','ui'),plan:m.plan});
 const opts={packageDir,key:readTrustedUpdateKey(home),current:selected.state.active.release,plan:m.plan,baseUiSha256:selected.state.active.uiSha256};
 const verified=verifyUpdatePackage(opts);
 if(verified.manifest.release<=selected.state.highWater)throw Error('Versión ya utilizada o anterior.');
 if(!stage){console.log('Paquete firmado compatible: '+verified.manifest.version+' · release '+verified.manifest.release+'. No instalado.');return;}
 const ctx=backupContext();if(ctx.plan!==opts.plan)throw Error('Plan local cambió.');
 const backup=createLocalBackup({...ctx,daily:false}).manifest;
 const latest=activeUi({home,uiDir:join(root,'native','ui'),plan:m.plan}).state;
 if(latest.active.release!==opts.current||latest.active.uiSha256!==opts.baseUiSha256||verified.manifest.release<=latest.highWater)throw Error('Interfaz local cambió; no se prepara la actualización.');
 const receipt=stageUpdate({home,verified,backup,confirmBackup:b=>{const actual=verifyBackup(ctx.root,b.id,ctx.listArchive);if(actual.sha256!==b.sha256||actual.plan!==b.plan)throw Error('Respaldo previo cambió.');}});
 console.log('Actualización preparada: release '+receipt.release+' · respaldo '+receipt.backupId+'. No instalada ni activada.');
}


function updateActivateCommand(){
 const release=Number(process.argv[3]);if(process.argv.length!==4||!Number.isSafeInteger(release)||release<2)throw Error('Indica número de release preparado.');
 const ctx=backupContext(),m=checkFiles();
 const state=activateUpdate({home,uiDir:join(root,'native','ui'),plan:m.plan,release,
  confirmBackup:receipt=>{
   const staged=verifyBackup(ctx.root,receipt.backupId,ctx.listArchive);if(staged.sha256!==receipt.backupSha256||staged.plan!==m.plan)throw Error('Respaldo de preparación no coincide.');
   const fresh=createLocalBackup({...ctx,daily:false}).manifest;verifyBackup(ctx.root,fresh.id,ctx.listArchive);
  },
  preflight:contents=>{
   const tmp=mkdtempSync(join(home,'update-check-'));
   try{
    const file=join(tmp,'ui.js');writeFileSync(file,contents.get('ui.js'),{flag:'wx',mode:0o600});
    const result=spawnSync(process.execPath,['--check',file],{env,stdio:'ignore',timeout:30000,windowsHide:true});
    if(result.error||result.status!==0)throw Error('Sintaxis de interfaz inválida.');
   }finally{rmSync(tmp,{recursive:true,force:true});}
  }});
 console.log('Release '+state.active.release+' seleccionada para el siguiente inicio de interfaz. No se modificó PostgreSQL; aún no se comprobó funcionamiento visual.');
}
function updateRollbackCommand(){
 const m=checkFiles();const state=rollbackUpdate({home,uiDir:join(root,'native','ui'),plan:m.plan});
 console.log('Versión '+state.active.release+' seleccionada para el siguiente inicio. No se restauró ni modificó la base.');
}
function updateStatusCommand(){
 const m=checkFiles();const {state}=activeUi({home,uiDir:join(root,'native','ui'),plan:m.plan});
 console.log(JSON.stringify({selectedRelease:state.active.release,previousRelease:state.previous?.release??null,highWater:state.highWater,appliesOnNextStart:true},null,2));
}


function desktopPrepare(){
 if(!win||process.argv.length!==3)throw Error('Preparación inicial exclusiva de Windows.');
 if(existsSync(home))throw Error('Ya existe una instalación local. No se reinicializa ni sobrescribe.');
 start();
 for(const prepareModule of [authPrepare,servicePrepare,uiPrepare,inventorySearchPrepare,catalogPrepare,lotPrepare,adjustmentPrepare,directoryPrepare,purchasePrepare,historyPrepare,comparisonPrepare,multiPurchasePrepare,pricedPurchasePrepare,initialPurchasePrepare,purchaseOrderPrepare,orderReceiptPrepare,partialReceiptPrepare,purchaseRequestPrepare,purchaseOfferPrepare,offerConvertPrepare,manualRequestPrepare,requestLinkPrepare,initialOrderPrepare,offerEditPrepare,offerHistoryPrepare,suggestionsPrepare,posPreviewPrepare,posTrialPrepare,standardTrialPrepare,trialRoundingPrepare,salesHistoryPrepare,fiscalDraftPrepare,fiscalStorePrepare,fiscalAuditPrepare,financeOverviewPrepare,cashShiftPrepare,cashEntriesPrepare,cashClosingPrepare,debtAccountsPrepare,debtTrialPrepare,debtTrialHistoryPrepare,debtTrialCashPrepare,debtTrialCashLinkPrepare])prepareModule();
 console.log('Preparación inicial completa. Crea el administrador local mediante auth-admin antes de utilizar Farmi.');
}
async function desktopSetup(){
 // Explicit first-installation action only. desktopPrepare refuses any existing home.
 desktopPrepare();
 await createAdmin();
}
function desktopRun(){
 if(!win||process.argv.length!==3)throw Error('Lanzador de escritorio exclusivo de Windows.');
 const m=checkFiles();checkVersion();const schema=readSchema(root);
 if(m.plan!==schema.hash)throw Error('Plan distinto del instalado. Actualización revisada requerida.');
 // Existing installations only. Unlike start(), never create a database/schema.
 if(!running())run('pg_ctl',['start','-D',data,'-l',log,'-w','-t','60','-o','-h 127.0.0.1 -p 56432'],{stdio:postgresStartStdio(),timeout:90000});
 identity();validate(m.plan);serviceCheck();
 posTrialValidate();standardTrialValidate();trialRoundingValidate();
 const server=serveAuth(true,true,()=>console.log('FARMI_DESKTOP_READY'));
 // Parent launcher can request HTTP shutdown; PostgreSQL is not stopped.
 let pending='',closing=false;
 const shutdown=()=>{
  if(closing)return;closing=true;
  process.stdin.pause();process.stdin.removeAllListeners('data');
  server.close(()=>{process.stdin.destroy();});
 };
 server.once('error',()=>{process.stdin.destroy();});
 process.stdin.setEncoding('utf8');
 process.stdin.once('end',shutdown);
 process.stdin.on('data',chunk=>{
  pending+=chunk;if(pending.length>128){pending='';return;}
  if(pending.split(/\r?\n/).slice(0,-1).includes('FARMI_DESKTOP_STOP'))shutdown();
  else if(pending.includes('\n'))pending=pending.slice(pending.lastIndexOf('\n')+1);
 });
}

async function main(){
 switch(command){case 'start':start();break;case 'status':status();break;case 'stop':stop();break;case 'smoke':smoke();break;case 'auth-prepare':authPrepare();break;case 'auth-smoke':authSmoke();break;case 'auth-service-prepare':servicePrepare();break;case 'auth-admin':await createAdmin();break;case 'auth-serve':serveAuth();break;case 'ui-prepare':uiPrepare();break;case 'ui-smoke':uiSmoke();break;case 'ui-serve':serveAuth(true);break;case 'ui-serve-recover':serveAuth(true,true);break;case 'desktop-prepare':desktopPrepare();break;case 'desktop-setup':await desktopSetup();break;case 'desktop-run':desktopRun();break;case 'inventory-search-prepare':inventorySearchPrepare();break;case 'inventory-search-smoke':inventorySearchSmoke();break;case 'catalog-prepare':catalogPrepare();break;case 'catalog-smoke':catalogSmoke();break;case 'lot-prepare':lotPrepare();break;case 'lot-smoke':lotSmoke();break;case 'adjustment-prepare':adjustmentPrepare();break;case 'adjustment-smoke':adjustmentSmoke();break;case 'directory-prepare':directoryPrepare();break;case 'directory-smoke':directorySmoke();break;case 'purchase-prepare':purchasePrepare();break;case 'purchase-smoke':purchaseSmoke();break;case 'history-prepare':historyPrepare();break;case 'history-smoke':historySmoke();break;case 'comparison-prepare':comparisonPrepare();break;case 'comparison-smoke':comparisonSmoke();break;case 'multi-purchase-prepare':multiPurchasePrepare();break;case 'multi-purchase-smoke':multiPurchaseSmoke();break;case 'priced-purchase-prepare':pricedPurchasePrepare();break;case 'priced-purchase-smoke':pricedPurchaseSmoke();break;case 'initial-purchase-prepare':initialPurchasePrepare();break;case 'initial-purchase-smoke':initialPurchaseSmoke();break;case 'purchase-order-prepare':purchaseOrderPrepare();break;case 'purchase-order-smoke':purchaseOrderSmoke();break;case 'order-receipt-prepare':orderReceiptPrepare();break;case 'order-receipt-smoke':orderReceiptSmoke();break;case 'partial-receipt-prepare':partialReceiptPrepare();break;case 'partial-receipt-smoke':partialReceiptSmoke();break;case 'purchase-request-prepare':purchaseRequestPrepare();break;case 'purchase-request-smoke':purchaseRequestSmoke();break;case 'purchase-offer-prepare':purchaseOfferPrepare();break;case 'purchase-offer-smoke':purchaseOfferSmoke();break;case 'offer-convert-prepare':offerConvertPrepare();break;case 'offer-convert-smoke':offerConvertSmoke();break;case 'manual-request-prepare':manualRequestPrepare();break;case 'manual-request-smoke':manualRequestSmoke();break;case 'request-link-prepare':requestLinkPrepare();break;case 'request-link-smoke':requestLinkSmoke();break;case 'initial-order-prepare':initialOrderPrepare();break;case 'initial-order-smoke':initialOrderSmoke();break;case 'offer-edit-prepare':offerEditPrepare();break;case 'offer-edit-smoke':offerEditSmoke();break;case 'offer-history-prepare':offerHistoryPrepare();break;case 'suggestions-prepare':suggestionsPrepare();break;case 'suggestions-smoke':suggestionsSmoke();break;case 'pos-preview-prepare':posPreviewPrepare();break;case 'pos-preview-smoke':posPreviewSmoke();break;case 'pos-trial-prepare':posTrialPrepare();break;case 'pos-trial-smoke':posTrialSmoke();break;case 'standard-trial-prepare':standardTrialPrepare();break;case 'standard-trial-smoke':standardTrialSmoke();break;case 'trial-rounding-prepare':trialRoundingPrepare();break;case 'trial-rounding-smoke':trialRoundingSmoke();break;case 'sales-history-prepare':salesHistoryPrepare();break;case 'sales-history-smoke':salesHistorySmoke();break;case 'fiscal-draft-prepare':fiscalDraftPrepare();break;case 'fiscal-draft-smoke':fiscalDraftSmoke();break;case 'fiscal-store-prepare':fiscalStorePrepare();break;case 'fiscal-store-smoke':fiscalStoreSmoke();break;case 'fiscal-audit-prepare':fiscalAuditPrepare();break;case 'fiscal-audit-smoke':fiscalAuditSmoke();break;case 'finance-overview-prepare':financeOverviewPrepare();break;case 'finance-overview-smoke':financeOverviewSmoke();break;case 'cash-shift-prepare':cashShiftPrepare();break;case 'cash-shift-smoke':cashShiftSmoke();break;case 'cash-entries-prepare':cashEntriesPrepare();break;case 'cash-entries-smoke':cashEntriesSmoke();break;case 'cash-closing-prepare':cashClosingPrepare();break;case 'cash-closing-smoke':cashClosingSmoke();break;case 'debt-accounts-prepare':debtAccountsPrepare();break;case 'debt-accounts-smoke':debtAccountsSmoke();break;case 'debt-trial-prepare':debtTrialPrepare();break;case 'debt-trial-smoke':debtTrialSmoke();break;case 'debt-trial-history-prepare':debtTrialHistoryPrepare();break;case 'debt-trial-history-smoke':debtTrialHistorySmoke();break;case 'debt-trial-cash-prepare':debtTrialCashPrepare();break;case 'debt-trial-cash-smoke':debtTrialCashSmoke();break;case 'debt-trial-cash-link-prepare':debtTrialCashLinkPrepare();break;case 'backup-create':backupCreate();break;case 'backup-daily':backupCreate(true);break;case 'backup-scheduled':backupCreate(true);break;case 'backup-verify':backupVerify();break;case 'backup-restore-check':backupRestoreCheck();break;case 'backup-key-create':backupKeyCreate();break;case 'backup-export-encrypted':backupProtected('export');break;case 'backup-import-encrypted':backupProtected('import');break;case 'backup-verify-encrypted':backupProtected('verify');break;case 'backup-retention-report':backupProtected('retention');break;case 'backup-protection-ci':backupProtectionCi();break;case 'update-trust-key':updateTrust();break;case 'update-check':updateCandidate();break;case 'update-stage':updateCandidate(true);break;case 'update-activate':updateActivateCommand();break;case 'update-rollback':updateRollbackCommand();break;case 'update-status':updateStatusCommand();break;case 'sales-ci-record':salesCiRecord();break;default:throw new Error('Comando de piloto no reconocido.');}
}
main().catch(e=>{console.error(e.message);process.exitCode=1;});
