// Farmi Testing isolated local clone. Never link to or modify a hosted project.
import {createHash} from 'node:crypto';
import {mkdirSync,readFileSync,readdirSync,existsSync,writeFileSync,realpathSync,lstatSync} from 'node:fs';
import {join,resolve,relative,isAbsolute,sep} from 'node:path';
export const LOCAL_API='http://127.0.0.1:57421';
export const LOCAL_WEB='http://127.0.0.1:4180';
export function assertLocalApi(raw){
 const u=new URL(raw);
 if(!['localhost','127.0.0.1'].includes(u.hostname)||u.protocol!=='http:'||u.port!=='57421'||u.pathname!=='/'||u.username||u.password||u.search||u.hash)throw Error('API ajena al entorno Docker local.');
 return LOCAL_API;
}
export function publicKey(key){
 if(typeof key!=='string')throw Error('Clave local ausente.');
 if(key.startsWith('sb_publishable_'))return key;
 try{if(JSON.parse(Buffer.from(key.split('.')[1],'base64url').toString('utf8')).role==='anon')return key;}catch{}
 throw Error('Clave no pública: inicio bloqueado.');
}
export function localChildEnv(source=process.env){
 return Object.fromEntries(Object.entries(source).filter(([k])=>!/^(SUPABASE|VITE|POSTGRES|PG|DATABASE_URL|VERCEL|OPENAI|RESEND|QZ_|FARMI_)/i.test(k)));
}
export function checkDockerEndpoint(host){
 if(typeof host!=='string'||!/^(?:unix:\/\/\/[^\r\n]+|npipe:\/\/\/\/\.\/pipe\/[a-z0-9_.-]+)$/i.test(host))throw Error('Selecciona Docker Desktop local; no se admite un motor remoto.');
}
const sha=b=>createHash('sha256').update(b).digest('hex');
function plain(p,isDir=false){const stat=lstatSync(p);if(stat.isSymbolicLink()||!(isDir?stat.isDirectory():stat.isFile()))throw Error('El plan no admite enlaces ni archivos especiales.');}
function safeSource(root,p){
 if(typeof p!=='string'||isAbsolute(p)||p.split(/[\\/]/).includes('..')||! /^(supabase\/(migrations|operations|tests)|local\/(sql|schema-live))\/[a-zA-Z0-9_]+\.sql$/.test(p))throw Error('Ruta de migración no autorizada.');
 const abs=resolve(root,p);plain(abs);const rel=relative(realpathSync(root),realpathSync(abs));if(rel.startsWith('..'+sep)||isAbsolute(rel))throw Error('Migración fuera del proyecto.');
 return readFileSync(abs);
}
export function prepare(root){return prepareProfile(root,false)}
// Candidate only: generate a second immutable Docker profile, never start or restore it.
export function prepareRestoreProfile(root){return prepareProfile(root,true)}
function prepareProfile(root,restore){
 const plan=JSON.parse(readFileSync(join(root,'local','migration-plan.json'),'utf8'));
 if(plan.version!==1||!Array.isArray(plan.files)||new Set(plan.files).size!==plan.files.length)throw Error('Plan local inválido.');
 let config=readFileSync(join(root,'local','config.toml'));
 if(!config.toString().includes('project_id = "farmi-testing-local-completo-v1"')||!config.toString().includes('port = 57421'))throw Error('Configuración no corresponde a este proyecto local.');
 if(restore){
  // Do not accept caller-supplied project identifiers or ports. Only the exact
  // existing local config can be transformed into this separate restore profile.
  let cfg=config.toString('utf8');
  const replacements=[
   ['project_id = "farmi-testing-local-completo-v1"','project_id = "farmi-testing-restore-isolated-v1"'],
   ...[57420,57421,57422,57423,57424].map(p=>['port = '+p,'port = '+(p-42000)]),
   ['site_url = "http://127.0.0.1:4180"','site_url = "http://127.0.0.1:4181"'],
   ['additional_redirect_urls = ["http://127.0.0.1:4180"]','additional_redirect_urls = ["http://127.0.0.1:4181"]']
  ];
  for(const [old,next] of replacements){if(cfg.split(old).length!==2)throw Error('Configuración de restauración no reconocida.');cfg=cfg.replace(old,next);}
  if(/5742[0-4]|farmi-testing-local-completo-v1|127\.0\.0\.1:4180/.test(cfg))throw Error('Configuración de restauración no aislada.');
  config=Buffer.from(cfg,'utf8');
 }
 const files=plan.files.map((p,i)=>{
  let data=safeSource(root,p);
  // Supabase CLI executes migration statements separately. These schema
  // migrations take a top-level table lock covering backfill and trigger setup.
  // Keep the original SQL exact and preserve that lock until the final statement.
  if(/(?:global_invoice_registry|inventory_movement_row_projection|sales_history_row_projection|purchase_and_cost_history_row_projections|financial_history_row_projection|accounting_history_row_projection|testing_history_optimization)\.sql$/.test(p))data=Buffer.concat([Buffer.from('BEGIN;\n'),data,Buffer.from('\nCOMMIT;\n')]);
  const stamp=new Date(Date.UTC(2026,11,31,0,0,i+1)).toISOString().replace(/[^0-9]/g,'').slice(0,14);
  return {name:stamp+'_'+p.split('/').pop().replace(/^\d+_/,''),data};
 });
 const dir=join(root,restore?'.farmi-local-restore-v1':'.farmi-local-completo'),sup=join(dir,'supabase'),migrations=join(sup,'migrations'),marker=join(dir,'manifest.json'),cfg=join(sup,'config.toml');
 const manifest=JSON.stringify({version:plan.version,testingCommit:plan.testingCommit??null,config:sha(config),files:files.map(x=>({name:x.name,sha256:sha(x.data)}))},null,2)+'\n';
 if(!existsSync(dir)){
  mkdirSync(migrations,{recursive:true});writeFileSync(cfg,config,{flag:'wx'});
  for(const f of files)writeFileSync(join(migrations,f.name),f.data,{flag:'wx'});
  writeFileSync(marker,manifest,{flag:'wx'});return dir;
 }
 for(const d of [dir,sup,migrations])plain(d,true);for(const f of [marker,cfg])plain(f);
 if(['.temp/project-ref','.env','config.json','config.jsonc'].some(p=>existsSync(join(sup,p)))||existsSync(join(dir,'.env')))throw Error('Proyecto enlazado o entorno alterado; inicio bloqueado.');
 if(readFileSync(marker,'utf8')!==manifest||!readFileSync(cfg).equals(config))throw Error('Configuración alterada; no se sobrescribe.');
 if(JSON.stringify(readdirSync(migrations).sort())!==JSON.stringify(files.map(x=>x.name).sort()))throw Error('Migraciones alteradas; no se sobrescriben.');
 for(const f of files){const p=join(migrations,f.name);plain(p);if(!readFileSync(p).equals(f.data))throw Error('Migraciones alteradas; inicio bloqueado.');}
 return dir;
}
export function localFrontendEnv(api,key,env=localChildEnv()){
 return {...env,VITE_FARMI_LOCAL:'true',VITE_SUPABASE_URL:assertLocalApi(api),VITE_SUPABASE_PUBLISHABLE_KEY:publicKey(key),VITE_FARMI_SHARED_INVENTORY:'true',VITE_FARMI_CLOUD_WORKSPACES:'true',VITE_FARMI_CASH_SHIFTS:'true',VITE_FARMI_INVENTORY_LOSSES:'true',VITE_FARMI_LOSSES_SIMULATION:'false',VITE_FARMI_ADDITIONAL_PRICING:'1',VITE_FARMI_SELECTIVE_READ:'true',VITE_FARMI_INCREMENTAL_PURCHASE:'true',VITE_FARMI_VERIFIED_BACKUPS:'true',VITE_FARMI_CURRENT_BACKUP_EXPORT:'true'};
}
