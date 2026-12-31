// Standalone Docker profile for the exact Farmi Testing UI. Isolated ports and
// schema; no cloud credentials, link, db push/reset, or destructive stop.
import {spawnSync} from 'node:child_process';
import {randomBytes} from 'node:crypto';
import {dirname,join} from 'node:path';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {existsSync,readFileSync,writeFileSync} from 'node:fs';
import {prepare,prepareRestoreProfile,assertLocalApi,publicKey,localChildEnv,checkDockerEndpoint,localFrontendEnv,LOCAL_WEB} from '../local/local-lib.mjs';
const root=dirname(dirname(fileURLToPath(import.meta.url))),env=localChildEnv(),command=process.argv[2]||'status';
function docker(){
 if(env.DOCKER_HOST)checkDockerEndpoint(env.DOCKER_HOST);
 const r=spawnSync('docker',['context','inspect','--format','{{.Endpoints.docker.Host}}'],{env,encoding:'utf8',timeout:15000});
 if(r.error||r.status!==0)throw Error('Docker Desktop no está disponible. Ábrelo y espera a que inicie.');
 checkDockerEndpoint(r.stdout.trim());
}
function cli(args,capture=true){
 docker();
 const r=spawnSync('supabase',args,{cwd:prepare(root),env,encoding:'utf8',maxBuffer:16*1024*1024,stdio:capture?['ignore','pipe','pipe']:'inherit',timeout:600000});
 if(r.error?.code==='ENOENT')throw Error('Falta Supabase CLI 2.122.1 en el PATH.');
 if(r.error||r.status!==0){const err=(r.stderr||'')+'\n'+(r.stdout||'');const sqlState=/SQLSTATE ([A-Z0-9]{5})/.exec(err)?.[1];throw Error('Supabase local no concluyó'+(sqlState?' · SQLSTATE '+sqlState:'')+'. No se borran volúmenes.');}
 return r.stdout;
}
function status(){
 const d=JSON.parse(cli(['status','-o','json']));
 const api=assertLocalApi(d.API_URL??d.api_url),key=publicKey(d.PUBLISHABLE_KEY??d.ANON_KEY??d.anon_key);
 const admin=d.SECRET_KEY??d.SERVICE_ROLE_KEY??d.service_role_key;
 if(typeof admin!=='string'||!admin)throw Error('Credencial administrativa local ausente.');
 return {api,key,admin};
}
function node(args,childEnv){
 const r=spawnSync(process.execPath,args,{cwd:root,env:childEnv,stdio:'inherit'});
 if(r.error||r.status!==0)throw Error('No concluyó Farmi Local.');
}
async function main(){
 if(!['prepare','prepare-restore','status','stop','start','admin','build','serve'].includes(command))throw Error('Comando no permitido.');
 if(command==='prepare-restore'){prepareRestoreProfile(root);console.log('Perfil de restauración separado preparado con 116 migraciones. No se inició Docker ni se importaron datos.');return;}
 if(command==='prepare'){prepare(root);console.log('Plan de 116 migraciones verificado. No se ha iniciado ninguna base.');return;}
 if(command==='stop'){cli(['stop'],false);console.log('Servicios locales detenidos; los datos permanecen.');return;}
 if(command==='status'){status();console.log('Farmi Testing Local: API Docker disponible, sin claves mostradas.');return;}
 if(command==='admin'){
  const username=process.argv[3]||'admin-local';
  if(!/^[a-z0-9][a-z0-9-]{2,30}$/.test(username))throw Error('Nombre local no válido.');
  const s=status(),{createClient}=await import('@supabase/supabase-js');
  const password='Fl!'+randomBytes(18).toString('base64url')+'9';
  const db=createClient(s.api,s.admin,{auth:{persistSession:false,autoRefreshToken:false,detectSessionInUrl:false}});
  const {error}=await db.auth.admin.createUser({email:username+'@users.farmi.invalid',password,email_confirm:true,app_metadata:{farmi_role:'Administrador',farmi_active:true,farmi_permissions:['dashboard','ventas','inventario','facturacion_estandar','compras','clientes','cotizaciones','proveedores','finanzas','cuentas_cobrar','cuentas_pagar','reportes','configuracion','rrhh','redes_sociales','asistente_ia']},user_metadata:{name:'Administrador local'}});
  if(error)throw Error('No se creó la cuenta. Si ya existe, no se modifica.');
  console.log('Cuenta local creada: '+username+'\nContraseña generada: '+password+'\nGuárdala en privado; no la compartas.');return;
 }
 if(command==='start'){console.log('Iniciando Farmi Testing Local. Instalación inicial de ensayo: solo datos ficticios.');cli(['start']);}
 const s=status(),webEnv=localFrontendEnv(s.api,s.key,env);
 if(command!=='serve'){
  node([join(root,'node_modules','typescript','bin','tsc'),'-b'],webEnv);
  node([join(root,'node_modules','vite','bin','vite.js'),'build'],webEnv);
 }
 if(command==='build'){console.log('Interfaz exacta de Testing compilada contra Docker local.');return;}
 // Never pass the service role to the Vite build or browser.
 if(!existsSync(join(root,'dist','index.html')))throw Error('Compila primero la interfaz.');
 const ts=await import('typescript');
 const source=readFileSync(join(root,'api','admin-users.ts'),'utf8');
 const output=ts.default.transpileModule(source,{compilerOptions:{module:ts.default.ModuleKind.ESNext,target:ts.default.ScriptTarget.ES2022}}).outputText;
 const target=join(prepare(root),'admin-handler.mjs');writeFileSync(target,output);
 for(const k of Object.keys(process.env))if(!(k in env))delete process.env[k];
 process.env.SUPABASE_URL=s.api;process.env.SUPABASE_SERVICE_ROLE_KEY=s.admin;
 process.env.VITE_SUPABASE_URL=s.api;process.env.VITE_SUPABASE_PUBLISHABLE_KEY=s.key;
 const admin=(await import(pathToFileURL(target).href)).default;
 const {createLocalServer}=await import('../local/http-server.mjs');
 const server=createLocalServer({staticRoot:join(root,'dist'),handlers:{'admin-users':admin}});
 server.on('error',()=>{console.error('El puerto web 4180 no está disponible.');process.exitCode=1;});
 server.listen(4180,'127.0.0.1',()=>console.log('Abre '+LOCAL_WEB+' · Farmi Testing Local. Mantén esta ventana abierta.'));
}
main().catch(e=>{console.error(e.message);process.exitCode=1;});
