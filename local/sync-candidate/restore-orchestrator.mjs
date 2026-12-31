// Candidate local restore orchestrator. No hosted API, no modification of
// the original Farmi Local stack, and no synchronization activation.
// Only an explicitly prepared, loopback-only restore profile is accepted.
import {spawnSync} from 'node:child_process';
import {readFile} from 'node:fs/promises';
import {randomBytes} from 'node:crypto';
import {createClient} from '@supabase/supabase-js';
import {prepareRestoreProfile,localChildEnv,publicKey} from '../local-lib.mjs';
import {auditRestoreNetwork,assertLocalDockerEngine,RESTORE_PROJECT,RESTORE_NETWORK} from './restore-network.mjs';
import {tableClasses} from './bootstrap-coverage.mjs';
import {withVerifiedRestore} from './bootstrap-verify.mjs';
import {restoreSnapshotPsqlInput} from './restore-input.mjs';
const container='supabase_db_'+RESTORE_PROJECT;
const api='http://127.0.0.1:15421';
const readSql=n=>readFile(new URL(n,import.meta.url),'utf8');
const authOptions={auth:{persistSession:false,autoRefreshToken:false,detectSessionInUrl:false}};
function ensure(ok,message){if(!ok)throw Error(message)}
function run(command,args,{cwd,input,timeout=60000,allowFailure=false}={}){
 const r=spawnSync(command,args,{cwd,input,env:localChildEnv(),encoding:'utf8',timeout,windowsHide:true,maxBuffer:4*1024*1024});
 if(!allowFailure&&r.status!==0)throw Error('La operación del perfil independiente no concluyó.');
 return r;
}
function sql(input){
 const r=run('docker',['exec','-i',container,'psql','-X','-qAt','-v','ON_ERROR_STOP=1','-v','VERBOSITY=sqlstate','-U','postgres','-d','postgres','-f','-'],{input,timeout:240000,allowFailure:true});
 if(r.status!==0){const state=/ERROR:\s+([0-9A-Z]{5})\b/.exec(r.stderr??'')?.[1];throw Error('SQL del perfil separado no concluyó'+(state?' · SQLSTATE '+state:''));}
 return r.stdout.trim();
}
function readMarker(){
 return JSON.parse(sql("SELECT coalesce(jsonb_agg(to_jsonb(m)), '[]'::jsonb) FROM farmi_restore_target_v1.marker m;"));
}
function readTarget(){
 const counts=tableClasses.authoritative.map(t=>"'"+t+"',(SELECT count(*) FROM "+t+")").join(',');
 return JSON.parse(sql(`BEGIN READ ONLY; SELECT jsonb_build_object(
 'counts',jsonb_build_object(${counts}),
 'users',(SELECT count(*) FROM auth.users),
 'marker',to_regclass('farmi_restore_target_v1.marker') IS NOT NULL,
 'exportSchema',to_regnamespace('sync_bootstrap_candidate') IS NOT NULL,
 'businessHolds',(SELECT count(*) FROM pg_trigger WHERE tgname='farmi_initial_snapshot_hold' AND NOT tgisinternal AND tgenabled='O'),
 'identityHolds',(SELECT count(*) FROM pg_trigger WHERE tgname IN ('farmi_initial_identity_hold','farmi_initial_identity_truncate_hold') AND tgrelid='auth.users'::regclass AND tgenabled='O'),
 'localFiscalGuard',to_regprocedure('private.farmi_local_no_cai()') IS NOT NULL,
 'blankInventory',EXISTS(SELECT 1 FROM private.farmi_shared_inventory WHERE singleton AND state->'products'='[]'::jsonb AND state->'inventoryMovements'='[]'::jsonb),
 'blankBranch',EXISTS(SELECT 1 FROM private.farmi_branch_directory WHERE principal AND code='PRINCIPAL' AND name='DIFARMÁS' AND location='' AND updated_by IS NULL),
 'cashEnabled',EXISTS(SELECT 1 FROM private.farmi_cash_shift_control WHERE singleton AND enabled),
 'storeOff',EXISTS(SELECT 1 FROM private.farmi_store_settings WHERE singleton AND NOT enabled AND NOT wholesale_enabled AND NOT requests_enabled) AND NOT EXISTS(SELECT 1 FROM private.farmi_web_payment_methods WHERE enabled)
 ); COMMIT;`));
}
export function verifyBlankRestoreTarget(t,checksum,marker){
 ensure(t&&t.localFiscalGuard&&t.blankInventory&&t.blankBranch&&t.cashEnabled&&t.storeOff,'El destino no es un perfil local nuevo y protegido.');
 for(const name of tableClasses.authoritative)ensure(t.counts?.[name]===(['private.farmi_shared_inventory','private.farmi_branch_directory'].includes(name)?1:0),'El destino contiene registros; no se sobrescribirá.');
 ensure(Number.isSafeInteger(t.users)&&t.users>=0,'No se confirmó la identidad del destino.');
 if(!t.marker){
  ensure(!t.exportSchema&&t.users===0&&t.businessHolds===0&&t.identityHolds===0,'El perfil ya tiene cuentas o preparación previa; no se sobrescribirá.');
  return {resume:false};
 }
 ensure(t.exportSchema&&t.businessHolds===tableClasses.authoritative.length+tableClasses.derived.length+tableClasses.localPolicy.length&&t.identityHolds===2&&Array.isArray(marker)&&marker.length===1&&marker[0].singleton===true&&marker[0].profile===RESTORE_PROJECT&&marker[0].prepared_checksum===checksum&&marker[0].restored_checksum===null,'No se puede reutilizar este perfil con otra copia o una restauración completa.');
 return {resume:true};
}
function readClient(cwd){
 const info=JSON.parse(run('supabase',['status','-o','json'],{cwd}).stdout);
 const url=new URL(info.API_URL??info.api_url);
 ensure(['127.0.0.1','localhost'].includes(url.hostname)&&url.port==='15421'&&url.protocol==='http:'&&url.pathname==='/'&&!url.username&&!url.password&&!url.search&&!url.hash,'API distinta del perfil de restauración.');
 const secret=info.SECRET_KEY??info.SERVICE_ROLE_KEY??info.service_role_key;
 ensure(typeof secret==='string'&&secret.length>20,'No se obtuvo la clave administrativa local.');
 return {admin:createClient(api,secret,authOptions),publishable:publicKey(info.PUBLISHABLE_KEY??info.ANON_KEY??info.anon_key)};
}
function equal(a,b){return JSON.stringify(a??null)===JSON.stringify(b??null)}
function sameIdentity(u,expected){
 return u?.id===expected.id&&String(u.email??'').toLowerCase()===expected.email.toLowerCase()
 &&['farmi_role','farmi_active','farmi_permissions','farmi_pos_edit_product'].every(k=>equal(u.app_metadata?.[k],expected.app_metadata[k]))
 &&['username','full_name'].every(k=>equal(u.user_metadata?.[k],expected.user_metadata[k]));
}
async function listUsers(admin,expectedCount){
 const users=[];
 for(let page=1;page<=11;page++){
  const r=await admin.auth.admin.listUsers({page,perPage:1000});
  ensure(!r.error&&Array.isArray(r.data?.users),'No se pudieron verificar las cuentas locales.');
  users.push(...r.data.users);
  if(users.length>=expectedCount||r.data.users.length===0)break;
 }
 ensure(users.length===expectedCount&&new Set(users.map(u=>u.id)).size===users.length,'La lista de cuentas locales no coincide.');
 return users;
}
export async function prepareIsolatedRestoreTarget(root){
 assertLocalDockerEngine();const cwd=prepareRestoreProfile(root);
 const names=run('docker',['network','ls','--filter','name=^'+RESTORE_NETWORK+'$','--format','{{.Name}}']).stdout.trim();
 if(!names)run('docker',['network','create','--driver','bridge','--opt','com.docker.network.bridge.host_binding_ipv4=127.0.0.1',RESTORE_NETWORK]);
 else ensure(names===RESTORE_NETWORK,'Red Docker ambigua.');
 const [network]=JSON.parse(run('docker',['network','inspect',RESTORE_NETWORK]).stdout);
 ensure(network.Name===RESTORE_NETWORK&&network.Driver==='bridge'&&network.Options?.['com.docker.network.bridge.host_binding_ipv4']==='127.0.0.1','La red dedicada no está limitada a esta computadora.');
 if(Object.keys(network.Containers??{}).length>0){await auditRestoreNetwork();return {ready:true,existing:true};}
 const volumes=run('docker',['volume','ls','--format','{{.Name}}']).stdout.split(/\r?\n/);
 ensure(!volumes.some(n=>n.endsWith('_'+RESTORE_PROJECT)),'Ya existen volúmenes del perfil separado. No se abrirán ni borrarán automáticamente.');
 try{
  // Suppress CLI output: it can contain generated local service credentials.
  run('supabase',['start','--network-id',RESTORE_NETWORK],{cwd,timeout:600000});
  await auditRestoreNetwork();
 }catch{
  // Stop only this dedicated profile if loopback cannot be confirmed; never delete volumes.
  run('supabase',['stop'],{cwd,timeout:120000,allowFailure:true});
  throw Error('No se confirmó la red privada del perfil separado; no se importaron datos.');
 }
 return {ready:true,existing:false};
}
export async function importTransferIntoFreshProfile({root,file,receipt,phrase,confirm}){
 ensure(confirm===true,'Confirma expresamente la restauración al perfil nuevo.');
 const cwd=prepareRestoreProfile(root);
 await auditRestoreNetwork();
 return withVerifiedRestore(file,phrase,receipt,async checked=>{
  const {envelope,identities,assessment}=checked,checksum=envelope.checksum;
  const administrators=identities.filter(a=>a.app_metadata.farmi_role==='Administrador'&&a.app_metadata.farmi_active);
  ensure(administrators.length===1,'Selecciona un administrador responsable antes de restaurar.');
  const target=readTarget(),marker=target.marker?readMarker():null;
  const {resume}=verifyBlankRestoreTarget(target,checksum,marker);
  const {admin}=readClient(cwd);
  const expected=new Map(identities.map(a=>[a.id,a]));
  const current=await listUsers(admin,target.users);
  ensure(current.every(u=>expected.has(u.id)&&sameIdentity(u,expected.get(u.id))),'Existen cuentas que no corresponden a esta copia; no se modificarán.');
  if(!resume){
   ensure(current.length===0,'El perfil no está vacío.');
   const setup=['BEGIN;',await readSql('./bootstrap-restore-marker.sql'),await readSql('./bootstrap-export.sql'),await readSql('./bootstrap-restore.sql'),await readSql('./bootstrap-restore-hold.sql'),"UPDATE farmi_restore_target_v1.marker SET prepared_checksum='"+checksum+"' WHERE singleton;",'COMMIT;'].join('\n');
   sql(setup);
  }
  const existing=new Set(current.map(u=>u.id)),credentials=[];
  for(const a of identities){
   const password='Fl!'+randomBytes(24).toString('base64url')+'9';
   const r=existing.has(a.id)?await admin.auth.admin.updateUserById(a.id,{password}):await admin.auth.admin.createUser({...a,password});
   ensure(!r.error&&sameIdentity(r.data?.user,a),'No se completó la provisión de cuentas del perfil separado.');
   if(a.app_metadata.farmi_active)credentials.push({id:a.id,username:a.user_metadata.username??a.email,password});
  }
  ensure((await listUsers(admin,identities.length)).every(u=>expected.has(u.id)&&sameIdentity(u,expected.get(u.id))),'No se verificaron todas las cuentas locales.');
  await auditRestoreNetwork();
  const actor=administrators[0].id;
  try{
   const result=JSON.parse(sql(restoreSnapshotPsqlInput(envelope.payloadText,checksum,actor)));
   ensure(result.restored&&result.checksum===checksum,'No se confirmó la restauración.');
  }catch{
   // If the client lost its reply after COMMIT, consult the one-time marker;
   // do not retry an ambiguous transaction or regenerate credentials.
   const rows=readMarker();
   ensure(rows.length===1&&rows[0].restored_checksum===checksum,'La restauración no concluyó; el perfil independiente no debe usarse.');
  }
  const rows=readMarker();
  ensure(rows.length===1&&rows[0].restored_checksum===checksum&&rows[0].prepared_checksum===checksum,'No se confirmó el marcador final.');
  try{await auditRestoreNetwork();}catch{
   run('supabase',['stop'],{cwd,timeout:120000,allowFailure:true});
   throw Error('Perfil restaurado, pero la red privada no se confirmó. Se solicitó detenerlo; no lo abras hasta revisarlo.');
  }
  return {restored:true,snapshotReadOnly:true,syncActivated:false,checksum,counts:assessment.counts,credentials};
 });
}

// Metadata-only status for a read-only copy. No service key or business
// content is returned to a frontend process.
export async function verifyHeldRestoreProfile(root){
 const cwd=prepareRestoreProfile(root);await auditRestoreNetwork();
 const target=readTarget(),rows=target.marker?readMarker():[];
 ensure(rows.length===1&&rows[0].profile===RESTORE_PROJECT&&typeof rows[0].restored_checksum==='string'&&/^[0-9a-f]{64}$/.test(rows[0].restored_checksum)&&rows[0].prepared_checksum===rows[0].restored_checksum&&target.businessHolds===tableClasses.authoritative.length+tableClasses.derived.length+tableClasses.localPolicy.length&&target.identityHolds===2&&target.storeOff&&target.localFiscalGuard,'No se confirmó una copia inicial de solo lectura.');
 return {cwd,checksum:rows[0].restored_checksum};
}
