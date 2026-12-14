// Loopback pilot. No linked-project, reset, remote or deploy commands.
import { spawnSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { dirname,join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { prepare,assertLocalApi,publicKey,localChildEnv,checkDockerEndpoint } from '../local/local-lib.mjs';
const root=dirname(dirname(fileURLToPath(import.meta.url))),command=process.argv[2]||'status',env=localChildEnv(),dir=()=>prepare(root);
function localDocker(){
 if(env.DOCKER_HOST)checkDockerEndpoint(env.DOCKER_HOST);
 const result=spawnSync('docker',['context','inspect','--format','{{.Endpoints.docker.Host}}'],{env,encoding:'utf8',timeout:15000});
 if(result.error||result.status!==0)throw new Error('No se pudo verificar Docker. Abre Docker Desktop y revisa el contexto local.');
 checkDockerEndpoint(result.stdout.trim());
}
function cli(args,capture=false){
 localDocker();
 const result=spawnSync('supabase',args,{cwd:dir(),env,encoding:'utf8',maxBuffer:16*1024*1024,stdio:capture?['ignore','pipe','pipe']:'inherit'});
 if(result.error?.code==='ENOENT') throw new Error('Falta Supabase CLI en el PATH. Instala la version 2.122.1 y vuelve a abrir esta ventana.');
 if(result.error||result.status!==0){
  const sqlState = /SQLSTATE ([A-Z0-9]{5})/.exec(result.stderr||'')?.[1];
  if(sqlState)throw new Error('Fallo de migracion local SQLSTATE '+sqlState+'. Conserva la carpeta y los volumenes de Docker.');
  throw new Error('Fallo Supabase CLI. Revisa Docker Desktop, los puertos y la conexion para descargar las imagenes iniciales.');
 }
 return result.stdout;
}
function status(){
 const data=JSON.parse(cli(['status','-o','json'],true));
 return {api:assertLocalApi(data.API_URL??data.api_url),key:publicKey(data.PUBLISHABLE_KEY??data.ANON_KEY??data.anon_key),admin:data.SECRET_KEY??data.SERVICE_ROLE_KEY??data.service_role_key};
}
function node(args,childEnv){
 const result=spawnSync(process.execPath,args,{cwd:root,env:childEnv,stdio:'inherit'});
 if(result.error||result.status!==0)throw new Error('Fallo al ejecutar Farmi Local');
}
async function run(){
 switch(command){
 case 'upgrade-plan':
  prepare(root,{upgradeV1:true});
  console.log('Plan local v2 verificado. No se ha ejecutado SQL ni se han modificado datos.');
  break;
 case 'prepare':dir();console.log('Plan local preparado; no se ha iniciado ninguna base.');break;
 case 'status':status();console.log('API local disponible; no se muestran claves.');break;
 case 'stop':cli(['stop']);console.log('Servicios detenidos; se conservan los datos.');break;
 case 'start':{
  console.log('Farmi Local PILOTO: solo datos ficticios. Aisla el equipo de redes no confiables antes de iniciar.');
  cli(['start'],true);const s=status();
  const childEnv={...env,VITE_SUPABASE_URL:s.api,VITE_SUPABASE_PUBLISHABLE_KEY:s.key,VITE_FARMI_SHARED_INVENTORY:'true',VITE_FARMI_CLOUD_WORKSPACES:'true'};
  node([join(root,'node_modules','typescript','bin','tsc'),'-b'],childEnv);
  node([join(root,'node_modules','vite','bin','vite.js'),'build'],childEnv);
  console.log('Abre http://127.0.0.1:4175. Manten esta ventana abierta. Solo piloto; no CAI.');
  node([join(root,'node_modules','vite','bin','vite.js'),'preview','--host','127.0.0.1','--port','4175','--strictPort'],childEnv);break;
 }
 case 'admin':{
  const username=process.argv[3]||'admin-local';
  if(!/^[a-z0-9][a-z0-9-]{2,30}$/.test(username))throw new Error('Nombre de usuario local invalido');
  const s=status();if(typeof s.admin!=='string'||!s.admin)throw new Error('No se pudo obtener credencial administrativa local');
  const {createClient}=await import('@supabase/supabase-js');
  const client=createClient(s.api,s.admin,{auth:{persistSession:false,autoRefreshToken:false,detectSessionInUrl:false}});
  const password='Fl!'+randomBytes(18).toString('base64url')+'9';
  const {error}=await client.auth.admin.createUser({email:username+'@users.farmi.invalid',password,email_confirm:true,app_metadata:{farmi_active:true,farmi_role:'Administrador'},user_metadata:{name:'Administrador local'}});
  if(error)throw new Error('No se creo la cuenta; si ya existe no se sobrescribe.');
  console.log('Cuenta local creada. Usuario: '+username+'\nContrasena generada: '+password+'\nGuardala de forma segura; no la compartas.');break;
 }
 default:throw new Error('Usa prepare, upgrade-plan, start, status, admin o stop');
 }
}
run().catch(error=>{console.error(error.message);process.exitCode=1;});
