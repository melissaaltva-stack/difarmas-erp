// HTTP adapter for the existing Vercel-style Farmi admin handler. Local only.
import {createServer} from 'node:http';
import {createReadStream,existsSync,lstatSync,realpathSync} from 'node:fs';
import {join,resolve,relative,isAbsolute,extname,sep} from 'node:path';
const mime={'.html':'text/html; charset=utf-8','.js':'text/javascript; charset=utf-8','.mjs':'text/javascript; charset=utf-8','.css':'text/css; charset=utf-8','.json':'application/json; charset=utf-8','.svg':'image/svg+xml','.png':'image/png','.webp':'image/webp','.jpg':'image/jpeg','.jpeg':'image/jpeg','.ico':'image/x-icon','.woff':'font/woff','.woff2':'font/woff2','.map':'application/json'};
const originalCsp="default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob: http://127.0.0.1:57421; font-src 'self' data:; connect-src 'self' http://127.0.0.1:57421 ws://127.0.0.1:57421 wss://localhost:8181 ws://localhost:8182 wss://127.0.0.1:8181 ws://127.0.0.1:8182; object-src 'none'; base-uri 'self'; frame-ancestors 'none'; frame-src 'self' blob: data:; worker-src 'self' blob:; form-action 'self'";
function send(res,status,body){if(res.headersSent)return;res.statusCode=status;res.setHeader('Content-Type','application/json; charset=utf-8');res.end(JSON.stringify(body));}
async function parseBody(req){
 const parts=[];let size=0;
 for await(const chunk of req){size+=chunk.length;if(size>1024*1024)throw Object.assign(Error('Solicitud demasiado grande.'),{status:413});parts.push(chunk);}
 if(!size)return undefined;
 try{return JSON.parse(Buffer.concat(parts).toString('utf8'));}catch{throw Object.assign(Error('JSON inválido.'),{status:400});}
}
export function createLocalServer({staticRoot,handlers={},snapshotPreview=false,syncCandidate=false}){
 const root=realpathSync(staticRoot);
 if((syncCandidate&&snapshotPreview)||(!syncCandidate&&Object.hasOwn(handlers,'farmi-sync-local-candidate'))||(syncCandidate&&(Object.keys(handlers).length!==1||typeof handlers['farmi-sync-local-candidate']!=='function')))throw Error('Ruta de sincronización candidata no autorizada.');
 if(snapshotPreview&&Object.keys(handlers).length)throw Error('La vista de copia local no admite rutas administrativas.');
 const csp=snapshotPreview?originalCsp.replaceAll('57421','15421').replace(' wss://localhost:8181 ws://localhost:8182 wss://127.0.0.1:8181 ws://127.0.0.1:8182',''):syncCandidate?originalCsp.replaceAll('57421','15421'):originalCsp;
 return createServer(async(req,res)=>{
  const port=req.socket.localPort,allowedHosts=['127.0.0.1:'+port,'localhost:'+port];
  res.setHeader('Content-Security-Policy',csp);res.setHeader('X-Content-Type-Options','nosniff');res.setHeader('Referrer-Policy','no-referrer');res.setHeader('Cache-Control','no-store');
  if(!allowedHosts.includes(req.headers.host))return send(res,403,{error:'Solo se permite Farmi local.'});
  if(req.headers.origin&&!allowedHosts.map(h=>'http://'+h).includes(req.headers.origin))return send(res,403,{error:'Origen no autorizado.'});
  try{
   const url=new URL(req.url,'http://'+req.headers.host),route=url.pathname;
   if(url.origin!=='http://'+req.headers.host)return send(res,403,{error:'Solo Farmi local.'});
   if(route.startsWith('/api/')){
    const name=route.slice(5);
    if(name==='invoice-email'&&req.method==='GET')return send(res,200,{configured:false});
    if(['invoice-email','farmi-doctor','pharmacy-assistant','qz-certificate','qz-sign','store-catalog'].includes(name)&&!Object.hasOwn(handlers,name))return send(res,503,{error:'Integración externa no configurada en Farmi Local.'});
    if(!Object.hasOwn(handlers,name))return send(res,404,{error:'Ruta no disponible.'});
    if(!['GET','POST'].includes(req.method))return send(res,405,{error:'Método no permitido.'});
    const body=await parseBody(req);let status=200;
    const response={status(n){status=n;return response;},setHeader(n,v){res.setHeader(n,v);},json(value){send(res,status,value);}};
    await handlers[name]({method:req.method,headers:req.headers,body},response);
    if(!res.writableEnded)send(res,500,{error:'No hay respuesta del servidor local.'});
    return;
   }
   if(!['GET','HEAD'].includes(req.method))return send(res,405,{error:'Método no permitido.'});
   const decoded=decodeURIComponent(route);if(decoded.includes('\\')||decoded.includes('\0'))return send(res,400,{error:'Ruta inválida.'});
   let file=resolve(root,'.'+decoded);const rel=relative(root,file);
   if(rel.startsWith('..'+sep)||isAbsolute(rel))return send(res,403,{error:'Ruta inválida.'});
   if(!existsSync(file)||lstatSync(file).isDirectory()){if(extname(decoded))return send(res,404,{error:'Archivo no encontrado.'});file=join(root,'index.html');}
   const real=realpathSync(file),r=relative(root,real);if(r.startsWith('..'+sep)||isAbsolute(r)||!lstatSync(file).isFile()||lstatSync(file).isSymbolicLink())return send(res,403,{error:'Archivo no permitido.'});
   res.setHeader('Content-Type',mime[extname(file)]||'application/octet-stream');
   if(req.method==='HEAD')return res.end();createReadStream(file).on('error',()=>res.destroy()).pipe(res);
  }catch(e){send(res,e.status||500,{error:e.status?e.message:'No se pudo completar la operación local.'});}
 });
}
