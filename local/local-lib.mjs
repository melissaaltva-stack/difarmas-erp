import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, readdirSync, existsSync, writeFileSync, realpathSync } from 'node:fs';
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
function pilotSql(root, path) {
 const raw = safeSource(root, path);
 if (path !== 'supabase/migrations/20261201000400_global_invoice_registry.sql') return raw;
 return Buffer.concat([Buffer.from('BEGIN;\n'), raw, Buffer.from('\nCOMMIT;\n')]);
}
export function prepare(root) {
 const plan=JSON.parse(readFileSync(join(root,'local','migration-plan.json'),'utf8'));
 if(!Array.isArray(plan.files)||new Set(plan.files).size!==plan.files.length)throw new Error('Plan duplicado o invalido');
 const dir=join(root,'.farmi-local'),sup=join(dir,'supabase'),migrations=join(sup,'migrations');
 const config=readFileSync(join(root,'local','config.toml'));
 const files=plan.files.map((p,i)=>({name:'20261214'+String(i+1).padStart(6,'0')+'_'+p.split('/').pop().replace(/^\d+_/,''),data:pilotSql(root,p)}));
 const manifest=JSON.stringify({version:plan.version,config:sha(config),files:files.map(x=>({name:x.name,sha256:sha(x.data)}))},null,2)+'\n';
 const marker=join(dir,'manifest.json');
 if(existsSync(dir)){
  if(!existsSync(marker)||readFileSync(marker,'utf8')!==manifest||!existsSync(join(sup,'config.toml'))||sha(readFileSync(join(sup,'config.toml')))!==sha(config)||existsSync(join(sup,'config.jsonc'))||existsSync(join(sup,'config.json'))||existsSync(join(sup,'.temp','project-ref'))||existsSync(join(sup,'.env'))||existsSync(join(dir,'.env')))throw new Error('Instalacion previa diferente o enlazada: no se modifica. Requiere actualizacion revisada.');
  if(JSON.stringify(readdirSync(migrations).sort())!==JSON.stringify(files.map(x=>x.name).sort())||files.some(x=>sha(readFileSync(join(migrations,x.name)))!==sha(x.data)))throw new Error('Migraciones locales alteradas; inicio bloqueado');
  return dir;
 }
 mkdirSync(migrations,{recursive:true});writeFileSync(join(sup,'config.toml'),config,{flag:'wx'});
 for(const x of files)writeFileSync(join(migrations,x.name),x.data,{flag:'wx'});
 writeFileSync(marker,manifest,{flag:'wx'});return dir;
}
