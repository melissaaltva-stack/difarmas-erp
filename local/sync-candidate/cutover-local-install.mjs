// Windows-only installer for the restored, held 15421 profile. It accepts
// no caller-provided Docker name, DB port, service key or SQL. No reset/drop
// of existing installations. A failed install is rolled back as one unit.
import {readFile,lstat} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {join} from 'node:path';
import {spawnSync} from 'node:child_process';
import {connect} from 'node:net';
import {setTimeout as delay} from 'node:timers/promises';
import {createClient} from '@supabase/supabase-js';
import {prepareRestoreProfile,localChildEnv} from '../local-lib.mjs';
import {auditRestoreNetwork,RESTORE_PROJECT} from './restore-network.mjs';
const files=Object.freeze(['bootstrap-admin-api.sql','protocol.sql','write-gate.sql','transport.sql','mirror.sql','device-registry.sql','gateway-service.sql','gateway-mirror.sql','worker-local.sql','gateway-handoff.sql','worker-grants.sql','gateway-revisions.sql','external-intake.sql','cutover.sql']);
const ensure=(v,m)=>{if(!v)throw Error(m)},hash=v=>createHash('sha256').update(v).digest('hex');
export async function buildLocalCutoverInstall(){
 const parts=await Promise.all(files.map(f=>readFile(new URL('./'+f,import.meta.url),'utf8')));
 const fingerprint=hash(JSON.stringify(files.map((path,i)=>({path,sha256:hash(parts[i])}))));
 const guard=`DO $install$ BEGIN
  IF to_regclass('farmi_restore_target_v1.marker') IS NULL OR to_regprocedure('farmi_restore_target_v1.snapshot_is_held()') IS NULL OR to_regprocedure('private.farmi_local_no_cai()') IS NULL
  THEN RAISE EXCEPTION 'Exact held local restore profile required';END IF;
  IF NOT EXISTS(SELECT 1 FROM farmi_restore_target_v1.marker WHERE singleton AND restored_checksum IS NOT NULL AND profile='farmi-testing-restore-isolated-v1')
   OR NOT farmi_restore_target_v1.snapshot_is_held()
   OR (SELECT count(*) FROM pg_trigger WHERE tgname='farmi_initial_snapshot_hold' AND tgenabled='O')<>36
   OR (SELECT count(*) FROM pg_trigger WHERE tgrelid='auth.users'::regclass AND tgname IN ('farmi_initial_identity_hold','farmi_initial_identity_truncate_hold') AND tgenabled='O')<>2
   THEN RAISE EXCEPTION 'Restore hold or checksum missing';END IF;
  IF EXISTS(SELECT 1 FROM pg_namespace WHERE nspname IN ('sync_candidate','sync_gate_candidate','sync_transport_candidate','sync_identity_candidate','sync_worker_candidate','sync_handoff_candidate','sync_external_candidate','sync_cutover_candidate'))
   OR to_regclass('sync_bootstrap_candidate.export_audit') IS NOT NULL
   THEN RAISE EXCEPTION 'Partial or different candidate already installed';END IF;
 END $install$;`;
 const receipt=`CREATE TABLE sync_cutover_candidate.install_receipt(singleton boolean PRIMARY KEY CHECK(singleton),fingerprint text NOT NULL CHECK(fingerprint~'^[a-f0-9]{64}$'));
 ALTER TABLE sync_cutover_candidate.install_receipt ENABLE ROW LEVEL SECURITY;
 REVOKE ALL ON sync_cutover_candidate.install_receipt FROM PUBLIC,anon,authenticated,service_role;
 INSERT INTO sync_cutover_candidate.install_receipt VALUES(true,'${fingerprint}');`;
 return {fingerprint,sql:['BEGIN;',"SET LOCAL lock_timeout='10s';","SET LOCAL statement_timeout='180s';",guard,...parts,receipt,"NOTIFY pgrst, 'reload schema';",'COMMIT;'].join('\n')};
}
function run(command,args,{cwd,input,timeout=60000}={}){
 const r=spawnSync(command,args,{cwd,input,env:localChildEnv(),encoding:'utf8',timeout,windowsHide:true,maxBuffer:4*1024*1024});
 ensure(r.status===0,'El perfil separado no confirmó la operación. No se modifica la instalación original.');return r.stdout.trim();
}
function sql(input){return run('docker',['exec','-i','supabase_db_'+RESTORE_PROJECT,'psql','-X','-qAt','-v','ON_ERROR_STOP=1','-v','VERBOSITY=sqlstate','-U','postgres','-d','postgres','-f','-'],{input,timeout:240000});}
async function verifiedProfile(root){
 ensure(process.platform==='win32','La activación local solo se admite en Windows con DPAPI.');
 const marker=await lstat(join(root,'.farmi-local-restore-v1','manifest.json'));ensure(marker.isFile()&&!marker.isSymbolicLink(),'Perfil de restauración separado no encontrado');
 const cwd=prepareRestoreProfile(root);const network=await auditRestoreNetwork();ensure(network.verified===true,'Red dedicada no confirmada');return cwd;
}
export function localOnlyFetch(input,init){
 const u=new URL(typeof input==='string'||input instanceof URL?input:input.url);
 ensure(u.origin==='http://127.0.0.1:15421'&&!u.username&&!u.password,'Destino local inesperado');
 return fetch(input,{...init,redirect:'error',cache:'no-store',credentials:'omit'});
}
function serviceFor(cwd){
 const info=JSON.parse(run('supabase',['status','-o','json'],{cwd})),url=new URL(info.API_URL??info.api_url);
 ensure(url.protocol==='http:'&&['localhost','127.0.0.1'].includes(url.hostname)&&url.port==='15421'&&url.pathname==='/'&&!url.username&&!url.password&&!url.search&&!url.hash,'API distinta del perfil restaurado');
 const key=info.SECRET_KEY??info.SERVICE_ROLE_KEY??info.service_role_key;
 ensure(typeof key==='string'&&key.length>20,'No se confirmó acceso administrativo local');
 const client=createClient('http://127.0.0.1:15421',key,{auth:{persistSession:false,autoRefreshToken:false,detectSessionInUrl:false},global:{fetch:localOnlyFetch}});
 return async function rpc(name,args={}){const r=await client.rpc(name,args);if(r.error)throw Error('No se confirmó la transacción local');return r.data;};
}
async function uiStopped(){
 return new Promise(resolve=>{const c=connect({host:'127.0.0.1',port:4181});let done=false;
  function finish(absent){if(done)return;done=true;c.destroy();resolve(absent);}
  c.setTimeout(1000);c.once('connect',()=>finish(false));c.once('timeout',()=>finish(false));c.once('error',e=>finish(e.code==='ECONNREFUSED'));
 });
}
export async function openCutoverLocalInstaller(root,manifest){
 ensure(await uiStopped(),'Cierra primero la ventana de servidor de consulta del puerto 4181.');
 const cwd=await verifiedProfile(root);const plan=await buildLocalCutoverInstall();
 ensure(typeof manifest?.checksum==='string'&&/^[a-f0-9]{64}$/.test(manifest.checksum),'Comprobante de restauración inválido');
 const stored=sql("SELECT restored_checksum FROM farmi_restore_target_v1.marker WHERE singleton AND profile='farmi-testing-restore-isolated-v1';");
 ensure(stored===manifest.checksum,'La base restaurada no corresponde al comprobante firmado.');
 const installed=sql("SELECT to_regclass('sync_cutover_candidate.install_receipt') IS NOT NULL;")==='t';
 if(!installed)sql(plan.sql);
 ensure(sql("SELECT fingerprint FROM sync_cutover_candidate.install_receipt WHERE singleton;")===plan.fingerprint,'Versión de activación local diferente; no se sobrescribe.');
 const rpc=serviceFor(cwd);let confirmed=false;
 for(let i=0;i<30;i++){try{const s=await rpc('farmi_sync_cutover_local_state_candidate');if(['held','prepared','active'].includes(s?.phase)){confirmed=true;break}}catch{}await delay(500);}
 ensure(confirmed,'No se confirmó el estado del candidato local');
 return rpc;
}
