import { createHash, randomUUID } from 'node:crypto';
import { mkdirSync, readFileSync, readdirSync, existsSync, writeFileSync, realpathSync, renameSync, lstatSync } from 'node:fs';
import { join, resolve, relative, isAbsolute, sep } from 'node:path';
export const LOCAL_API = 'http://127.0.0.1:55421';
export function assertLocalApi(raw) {
 const u = new URL(raw);
 if (!['localhost','127.0.0.1'].includes(u.hostname) || u.protocol!=='http:' || u.port!=='55421' || u.pathname!=='/' || u.username || u.password || u.search || u.hash) throw new Error('API ajena al piloto local');
 return LOCAL_API;
}
export function publicKey(key) {
 if (typeof key!=='string') throw new Error('Falta clave publica local');
 if (key.startsWith('sb_publishable_')) return key;
 try { if (JSON.parse(Buffer.from(key.split('.')[1],'base64url').toString('utf8')).role==='anon') return key; } catch {}
 throw new Error('Clave no publica: inicio bloqueado');
}
export function localChildEnv(source=process.env) {
 return Object.fromEntries(Object.entries(source).filter(([k])=>!/^(SUPABASE|VITE|POSTGRES|PG|DATABASE_URL|VERCEL)/i.test(k)));
}
const sha=bytes=>createHash('sha256').update(bytes).digest('hex');
function safeSource(root,path) {
 if(typeof path!=='string'||isAbsolute(path)||path.split(/[\\/]/).includes('..')||!/^(supabase\/(migrations|operations|tests)|local\/sql)\/[a-zA-Z0-9_]+\.sql$/.test(path))throw new Error('Ruta SQL no autorizada');
 const abs=realpathSync(resolve(root,path)),rel=relative(realpathSync(root),abs);
 if(rel.startsWith('..'+sep)||isAbsolute(rel))throw new Error('Ruta SQL fuera del repositorio');
 return readFileSync(abs);
}
// Supabase CLI can execute each statement separately. The registry must
// hold its ERP lock through the backfill and trigger creation in one transaction.
const registry = 'supabase/migrations/20261201000400_global_invoice_registry.sql';
function pilotSql(root, path) {
 const raw = safeSource(root, path);
 if (path !== registry) return raw;
 return Buffer.concat([Buffer.from('BEGIN;\n'), raw, Buffer.from('\nCOMMIT;\n')]);
}
function manifestFor(version, config, files) {
 const entries = files.map(({name,data}) => ({name,sha256:sha(data)}));
 return JSON.stringify({version,config:sha(config),files:entries},null,2)+'\n';
}
function replaceGenerated(path, data) {
 const temp = path + '.' + randomUUID() + '.tmp';
 writeFileSync(temp, data, {flag:'wx'});
 renameSync(temp, path);
}
function assertPlain(path, isDir = false) {
 const stat = lstatSync(path);
 if (stat.isSymbolicLink() || !(isDir ? stat.isDirectory() : stat.isFile())) {
  throw new Error('El plan no admite enlaces ni archivos especiales');
 }
}
export function prepare(root, {upgradeV1=false}={}) {
 const plan=JSON.parse(readFileSync(join(root,'local','migration-plan.json'),'utf8'));
 if(!Array.isArray(plan.files)||new Set(plan.files).size!==plan.files.length)throw new Error('Plan duplicado o invalido');
 const dir=join(root,'.farmi-local'),sup=join(dir,'supabase'),migrations=join(sup,'migrations');
 const config=readFileSync(join(root,'local','config.toml'));
 const files=plan.files.map((p,i)=>({name:'20261214'+String(i+1).padStart(6,'0')+'_'+p.split('/').pop().replace(/^\d+_/,''),data:pilotSql(root,p)}));
 const manifest=manifestFor(plan.version, config, files);
 const marker=join(dir,'manifest.json');
 const configFile=join(sup,'config.toml');
 if(!existsSync(dir)){
  if (upgradeV1) throw new Error('No hay plan anterior. Usa npm run local:prepare');
  mkdirSync(migrations,{recursive:true});
  writeFileSync(configFile,config,{flag:'wx'});
  for(const x of files)writeFileSync(join(migrations,x.name),x.data,{flag:'wx'});
  writeFileSync(marker,manifest,{flag:'wx'});
  return dir;
 }
 for (const path of [dir,sup,migrations]) assertPlain(path,true);
 for (const path of [marker,configFile]) assertPlain(path);
 const previous=readFileSync(marker,'utf8');
 const extras=['config.jsonc','config.json','.temp/project-ref','.env'];
 if(extras.some(x=>existsSync(join(sup,x))) || existsSync(join(dir,'.env'))) {
  throw new Error('Configuracion local diferente o enlazada. No se modifica.');
 }
 const changed = 'Migraciones locales alteradas; inicio bloqueado';
 if(JSON.stringify(readdirSync(migrations).sort())!==JSON.stringify(files.map(x=>x.name).sort()))throw new Error(changed);
 const index=plan.files.indexOf(registry);
 // L01 disabled the entire email provider. Self-registration remains off
 // under [auth] in both versions. Preserve the checkout's LF/CRLF convention.
 const priorConfig=Buffer.from(config.toString('utf8').replace(/(\[auth\.email\]\r?\nenable_signup = )true/, '$1false'));
 const installed=readFileSync(configFile);
 let oldRegistry;
 if(previous!==manifest){
  if(plan.version===2 && index>=0){
   const legacy = files.slice();
   oldRegistry=safeSource(root,registry);
   legacy[index]={...files[index],data:oldRegistry};
   if(previous!==manifestFor(1, priorConfig, legacy) && previous!==manifestFor(2, priorConfig, files))oldRegistry=undefined;
  }
  if(!oldRegistry)throw new Error('Plan previo diferente. Requiere actualizacion revisada.');
  if(!upgradeV1)throw new Error('Plan L01 detectado. Con servicios detenidos ejecuta npm run local:upgrade-plan');
 }
 if(!installed.equals(config) && !(oldRegistry && installed.equals(priorConfig)))throw new Error('Configuracion local alterada. No se modifica.');
 for (const [i,file] of files.entries()) {
  const path=join(migrations,file.name);
  assertPlain(path);
  const contents=readFileSync(path);
  if(contents.equals(file.data))continue;
  if(i!==index || !oldRegistry || !contents.equals(oldRegistry))throw new Error(changed);
 }
 // Only the known generated SQL, Auth setting and manifest may change. If interrupted
 // between replacements, rerunning also accepts the already wrapped SQL.
 if(oldRegistry){
  replaceGenerated(join(migrations, files[index].name), files[index].data);
  if(!installed.equals(config))replaceGenerated(configFile,config);
  replaceGenerated(marker,manifest);
 }
 return dir;
}

// Docker Desktop exposes the Linux engine through a local pipe on Windows.
// Reject network contexts before Supabase starts or stops any container.
export function checkDockerEndpoint(host) {
 if (typeof host !== 'string' || !/^(?:unix:\/\/\/[^\r\n]+|npipe:\/\/\/\/\.\/pipe\/[a-z0-9_.-]+)$/i.test(host)) {
  throw new Error('Selecciona Docker Desktop local. El piloto no permite conexiones a un servidor Docker remoto.');
 }
}
