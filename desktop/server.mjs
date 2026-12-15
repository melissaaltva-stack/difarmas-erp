import {createServer} from 'node:http';
import {createInterface} from 'node:readline';
import {join,extname} from 'node:path';
import {readFileSync,statSync,createReadStream,writeFileSync,existsSync,unlinkSync} from 'node:fs';
import {randomBytes} from 'node:crypto';
import {openDatabase,root} from './database.mjs';
import {accounts,requireThat} from './accounts.mjs';
import {dataService} from './erp.mjs';

const home=process.argv[2];
const host='127.0.0.1:4176',base='http://'+host;
const launch=randomBytes(32).toString('hex');
const types={'.html':'text/html; charset=utf-8','.css':'text/css','.js':'application/javascript','.svg':'image/svg+xml','.png':'image/png','.jpg':'image/jpeg','.ico':'image/x-icon','.webmanifest':'application/manifest+json','.woff2':'font/woff2','.woff':'font/woff','.ttf':'font/ttf','.webp':'image/webp','.gif':'image/gif'};
let database,server,timer,changed=false,backupFailed=false,closing=false;
const input=createInterface({input:process.stdin,terminal:false});
const updates=join(home,'actualizaciones.activas');

function backup(){
 try{
  const name=database.backup();
  changed=false; backupFailed=false;
  return name;
 }catch(e){backupFailed=true;throw e;}
}
function autoBackup(){if(changed)try{backup();}catch{console.error('No se completó el respaldo automático.');}}
async function shutdown(){
 if(closing)return;
 closing=true;
 clearInterval(timer);
 if(server?.listening)await new Promise(ok=>server.close(ok));
 if(database){
  autoBackup();
  await database.close();
 }
 process.exit(backupFailed?2:0);
}
async function payload(req){
 const chunks=[];let size=0;
 for await(const chunk of req){size+=chunk.length;requireThat(size<=26_000_000,'Solicitud demasiado grande.',413);chunks.push(chunk);}
 const result=size?JSON.parse(Buffer.concat(chunks).toString('utf8')):{};
 requireThat(result&&typeof result==='object'&&!Array.isArray(result),'Datos inválidos.',400);
 return result;
}
function serveFile(res,path){
 const name=path==='/'?'index.html':path.slice(1);
 const type=types[extname(name).toLowerCase()];
 requireThat(type&&/^[a-zA-Z0-9_./-]+$/.test(name)&&!name.includes('..'),'No disponible',404);
 const file=join(root,'dist',name);
 requireThat(existsSync(file)&&statSync(file).isFile(),'No disponible',404);
 res.setHeader('Content-Type',type);
 createReadStream(file).on('error',()=>res.destroy()).pipe(res);
}
async function start(master){
 database=await openDatabase(home,master);
 const auth=accounts(database.admin),data=await dataService(database);
 if(!(await auth.initial())&&!database.list().length)changed=true;
 autoBackup();
 timer=setInterval(autoBackup,60*60*1000);
 async function api(req,url){
  const path=url.pathname,post=req.method==='POST';
  const key=req.headers.authorization?.replace(/^Bearer /,'');
  const body=await payload(req);
  if(path==='/desktop/setup'){
   requireThat(req.headers['x-farmi-launch']===launch);
   if(req.method==='GET')return {initial:await auth.initial()};
   requireThat(post);
   const result=await auth.setup(body.password);changed=true;autoBackup();return result;
  }
  if(path==='/auth/v1/token'&&post){
   requireThat(req.headers['x-farmi-launch']===launch&&url.searchParams.get('grant_type')==='password','Vuelve a abrir Farmi para iniciar sesión.',401);
   return auth.login(body);
  }
  if(path==='/auth/v1/logout'&&post){auth.logout(key);return {};}
  const user=await auth.current(key);
  if(path==='/auth/v1/user'&&req.method==='GET')return user;
  if(path==='/api/admin-users'&&post){
   const result=await auth.manage(user,body,key);
   if(!['status','list'].includes(body.action))changed=true;
   return result;
  }
  if(path==='/desktop/maintenance'&&post){
   requireThat(user.app_metadata.farmi_role==='Administrador');
   if(body.action==='backup')backup();
   if(body.action==='verify')return database.verify(body.name);
   if(body.action==='updates'){
    if(body.enabled===true)writeFileSync(updates,'1');
    else if(existsSync(updates))unlinkSync(updates);
   }
   return {copies:database.list(),error:backupFailed,updates:existsSync(updates)};
  }
  if(path.startsWith('/rest/v1/')){
   const result=await data(req,url,body,user);
   if(req.method!=='GET'&&!path.endsWith('/farmi_shared_inventory_read'))changed=true;
   return result;
  }
  requireThat(false,'Función no disponible en el escritorio.',404);
 }
 server=createServer(async(req,res)=>{
  const json=(status,body)=>{res.writeHead(status,{'Content-Type':'application/json; charset=utf-8'});res.end(JSON.stringify(body??null));};
  res.setHeader('Cache-Control','no-store');
  res.setHeader('Content-Security-Policy',"default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; font-src 'self' data:; worker-src 'self' blob:; frame-src 'self' blob:; connect-src 'self'; frame-ancestors 'self'; object-src 'none'; base-uri 'none'; form-action 'self'");
  res.setHeader('Referrer-Policy','no-referrer');
  res.setHeader('X-Content-Type-Options','nosniff');
  try{
   requireThat(req.headers.host===host && (!req.headers.origin||req.headers.origin===base));
   requireThat(!req.headers['sec-fetch-site']||['same-origin','none'].includes(req.headers['sec-fetch-site']));
   const url=new URL(req.url,base);
   requireThat(url.origin===base);
   if(url.pathname==='/desktop/health'&&req.method==='GET')return json(200,{application:'Farmi Desktop'});
   if(req.method==='GET'&&!/^\/(api|auth|desktop|rest)\//.test(url.pathname))return serveFile(res,url.pathname);
   if(!['GET','HEAD'].includes(req.method))requireThat(req.headers.origin===base);
   json(200,await api(req,url));
  }catch(e){
   const status=e.status||({23505:409,40001:409,42501:403,23514:400,'22P02':400,22023:400,P0001:400}[e.code]||500);
   const message=e.status?e.message:e.code==='23505'?'El registro ya existe.':e.code==='40001'?'Los datos cambiaron. Recarga antes de guardar.':e.code==='42501'?'Operación no autorizada.':e.code==='P0001'?e.message:'No se completó la operación local.';
   json(status,{message,error:message,error_description:message,code:e.code||'desktop_error'});
  }
 });
 await new Promise((ok,fail)=>server.once('error',fail).listen(4176,'127.0.0.1',ok));
 process.stdout.write('READY '+base+'/#inicio='+launch+'\n');
 if(input.closed)await shutdown();
}
function fatal(e){
 console.error(String(e.message||'Error de arranque').slice(0,400));
 if(database&&!closing)shutdown().catch(()=>process.exit(1));else process.exit(1);
}
let started;
input.on('line',line=>{
 if(!started){
  if(!/^[a-f0-9]{64}$/.test(line))process.exit(1);
  started=start(Buffer.from(line,'hex'));started.catch(fatal);
 }else if(line==='STOP')started.then(shutdown).catch(fatal);
});
input.on('close',()=>{if(started)started.then(shutdown).catch(fatal);else process.exit(1);});
