// Synthetic replay only. No network access and no real credentials or records.
import {readFile} from 'node:fs/promises';
import {dirname,join} from 'node:path';
import {fileURLToPath} from 'node:url';
const root=dirname(dirname(dirname(fileURLToPath(import.meta.url))));
const syntheticDatabases=new WeakSet();
export function isSyntheticDb(db){return syntheticDatabases.has(db)}
export async function replaySchema(){
 const mod=process.env.FARMI_PGLITE_MODULE||'@electric-sql/pglite';
 const {PGlite}=await import(mod);
 const {pgcrypto}=await import(process.env.FARMI_PGLITE_CRYPTO_MODULE||'@electric-sql/pglite/contrib/pgcrypto');
 const db=new PGlite({extensions:{pgcrypto}});
 try{
  await db.exec(await readFile(join(root,'supabase/tests/bootstrap_test_database.sql'),'utf8'));
  await db.exec(`alter table auth.users add column raw_user_meta_data jsonb default '{}'::jsonb,add column encrypted_password text,add column email_confirmed_at timestamptz,add column deleted_at timestamptz,add column is_anonymous boolean not null default false;
  create schema extensions;create extension pgcrypto with schema extensions;
  create schema cron;create table cron.job(jobid bigint generated always as identity primary key,jobname text,active boolean default true);
  create table cron.job_run_details(jobid bigint,status text,start_time timestamptz);
  create function cron.schedule(text,text,text) returns bigint language sql as $$insert into cron.job(jobname) values($1) returning jobid$$;`);
  const plan=JSON.parse(await readFile(join(root,'local/migration-plan.json'),'utf8'));
  for(const path of plan.files){
   let sql=await readFile(join(root,path),'utf8');
   // pg_cron is a scheduling extension unavailable in WASM. Stub only the
   // disposable fixture; the authentic migration text is not changed on disk.
   if(path.endsWith('farmi_private_logical_backups.sql'))sql=sql.replace(/create extension if not exists pg_cron;/i,'');
   try{await db.exec(sql)}catch(e){throw Error('Synthetic migration failed: '+path+' · '+e.message,{cause:e})}
  }
  syntheticDatabases.add(db);return db;
 }catch(e){await db.close();throw e}
}
