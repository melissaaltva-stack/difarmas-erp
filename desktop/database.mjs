import {existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync, renameSync, unlinkSync, realpathSync} from 'node:fs';
import {join,dirname} from 'node:path';
import {fileURLToPath} from 'node:url';
import {spawnSync} from 'node:child_process';
import {createHash, createHmac, createCipheriv, createDecipheriv, randomBytes} from 'node:crypto';
import {createServer} from 'node:net';
import pg from 'pg';

export const root = dirname(fileURLToPath(import.meta.url));
const bin = join(root,'pgsql','bin');
const env = Object.fromEntries(Object.entries(process.env).filter(([key])=> !/^(PG|DATABASE_URL|SUPABASE|NODE_OPTIONS)/i.test(key)));
const derive = (master,kind) => createHmac('sha256',master).update('Farmi Desktop v1 '+kind).digest();
const read = path=>readFileSync(path,'utf8').replace(/\r\n/g,'\n');
const backupPattern = /^Farmi-[0-9T-]+-[a-f0-9]{8}\.farmi$/;
const magic = Buffer.from('FARMI03');
const maxBytes = 512*1024*1024;

function execute(name,args,options={}) {
 const r=spawnSync(join(bin,name+'.exe'),args,{env,windowsHide:true,timeout:120000,maxBuffer:maxBytes,...options});
 if (r.error || r.status!==0) {
  const detail=String(r.stderr||'').split('\n').find(line=>/error|fatal/i.test(line))||'';
  throw new Error(name+' ('+(r.error?.code||r.status)+') '+detail.slice(0,200));
 }
 return r.stdout;
}

function freePort() {
 return new Promise((resolve,reject)=>{
  const socket=createServer();
  socket.once('error',reject);
  socket.listen(0,'127.0.0.1',()=>{const port=socket.address().port;socket.close(()=>resolve(port));});
 });
}

async function initialize(admin, appPassword) {
 const files=readdirSync(join(root,'sql')).filter(f=>f.endsWith('.sql')).sort();
 if(files.length!==43) throw new Error('Plan de datos incompleto');
 const scripts=[read(join(root,'bootstrap.sql')),...files.map(f=>read(join(root,'sql',f)))];
 const digest=createHash('sha256').update(scripts.join('\0')).digest('hex');
 const c=await admin.connect();
 try {
  await c.query('begin');
  await c.query('select pg_advisory_xact_lock(44781211)');
  if((await c.query("select to_regclass('auth.desktop_schema') as value")).rows[0].value){
   const previous=await c.query('select * from auth.desktop_schema');
   if(previous.rowCount!==1||previous.rows[0].fingerprint!==digest)throw new Error('Esquema distinto. Se requiere una migración compatible.');
  } else {
   if((await c.query("select to_regclass('public.erp_state') as value")).rows[0].value) throw new Error('Base ajena al piloto');
   for(const [i,sql] of scripts.entries()){
    // The generated invoice registry is wrapped by the outer transaction here.
    const body=files[i-1]?.endsWith('_global_invoice_registry.sql') ? sql.replace(/^BEGIN;\s*/i,'').replace(/COMMIT;\s*$/i,'') : sql;
    try { await c.query(body); } catch(e){throw new Error('SQL '+i+' '+e.code+' '+e.message);}
   }
   // appPassword is a hex-encoded HMAC, never input from the renderer.
   if(!/^[0-9a-f]{64}$/.test(appPassword))throw new Error('Clave de servicio inválida');
   await c.query("alter role farmi_gateway password '"+appPassword+"'");
   await c.query('insert into auth.desktop_schema values(1,$1)',[digest]);
  }
  await c.query('commit');
 } catch(e){await c.query('rollback');throw e;} finally {c.release();}
 return digest;
}

export async function openDatabase(home,master) {
 const data=join(home,'postgres17'), copies=join(home,'Respaldos');
 const dbKey=derive(master,'owner').toString('hex'), appKey=derive(master,'gateway').toString('hex');
 const backupKey=derive(master,'backup');
 mkdirSync(copies,{recursive:true});
 if(!existsSync(data)){
  const pending=join(home,'nuevo-'+randomBytes(6).toString('hex'));
  const pw=pending+'.pass';
  writeFileSync(pw,dbKey+'\n',{flag:'wx',mode:0o600});
  try{
   execute('initdb',['-D',pending,'-U','farmi_owner','--encoding=UTF8','--locale=C','--auth=scram-sha-256','--pwfile='+pw]);
  }finally{unlinkSync(pw);}
  renameSync(pending,data);
 }
 if(read(join(data,'PG_VERSION')).trim()!=='17') throw new Error('Versión de PostgreSQL incompatible');
 const running=spawnSync(join(bin,'pg_ctl.exe'),['status','-D',data],{env,windowsHide:true}).status===0;
 const port=running?Number(read(join(data,'postmaster.pid')).split('\n')[3]):await freePort();
 if(!Number.isInteger(port)||port<1024||port>65535)throw new Error('Puerto local no válido');
 const opts={host:'127.0.0.1',port,database:'postgres',connectionTimeoutMillis:10000,application_name:'Farmi'};
 const owner={...opts,user:'farmi_owner',password:dbKey};
 const admin=new pg.Pool({...owner,max:3});
 const db=new pg.Pool({...opts,user:'farmi_gateway',password:appKey,max:6});
 const dbEnv={...env,PGHOST:opts.host,PGPORT:String(port),PGUSER:owner.user,PGPASSWORD:dbKey,PGDATABASE:opts.database};
 const stop=()=>execute('pg_ctl',['stop','-D',data,'-m','fast','-w','-t','60']);
 let started=false;
 try {
  if(!running){
   execute('pg_ctl',['start','-D',data,'-l',join(home,'postgres.log'),'-o','-h 127.0.0.1 -p '+port+' -c timezone=America/Tegucigalpa -c max_connections=30 -c shared_buffers=32MB','-w','-t','90'],{stdio:'ignore'});
   started=true;
  }
  if(realpathSync((await admin.query('show data_directory')).rows[0].data_directory)!==realpathSync(data))throw new Error('Ruta de base no válida');
  const fingerprint=await initialize(admin,appKey);
  await db.query('select 1');
  const list=()=>readdirSync(copies).filter(name=>backupPattern.test(name)).sort().reverse();
  function backup() {
   const body=execute('pg_dump',['--format=custom','--no-password','--dbname=postgres'],{env:dbEnv});
   if(body.subarray(0,5).toString()!=='PGDMP')throw new Error('Copia incompleta');
   const iv=randomBytes(12),aes=createCipheriv('aes-256-gcm',backupKey,iv);
   aes.setAAD(magic);
   const encrypted=Buffer.concat([aes.update(body),aes.final()]);
   const name='Farmi-'+new Date().toISOString().replace(/[:.Z]/g,'-')+randomBytes(4).toString('hex')+'.farmi';
   const path=join(copies,name);
   writeFileSync(path+'.tmp',Buffer.concat([magic,iv,aes.getAuthTag(),encrypted]),{flag:'wx',flush:true});
   renameSync(path+'.tmp',path);
   return name;
  }
  async function verify(name) {
   if(typeof name!=='string'||!list().includes(name))throw new Error('Copia no disponible');
   const bytes=readFileSync(join(copies,name));
   if(!bytes.subarray(0,7).equals(magic))throw new Error('Formato de copia incorrecto');
   const decode=createDecipheriv('aes-256-gcm',backupKey,bytes.subarray(7,19));
   decode.setAuthTag(bytes.subarray(19,35));decode.setAAD(magic);
   const body=Buffer.concat([decode.update(bytes.subarray(35)),decode.final()]);
   const tmp='verificar_'+randomBytes(10).toString('hex');
   await admin.query('create database '+tmp+' template template0');
   const restored=new pg.Client({...owner,database:tmp});
   try{
    execute('pg_restore',['--no-password','--exit-on-error','--single-transaction','--dbname='+tmp],{env:dbEnv,input:body});
    await restored.connect();
    const {rows:[stats]}=await restored.query(`select
     (select fingerprint from auth.desktop_schema) as fingerprint,
     (select count(*)::int from auth.users) as accounts,
     (select count(*)::int from public.erp_state) as records,
     (select jsonb_array_length(state->'products') from private.farmi_shared_inventory where singleton) as products`);
    if(stats.fingerprint!==fingerprint||stats.products==null||stats.accounts<1)throw new Error('Copia incompleta');
    return stats;
   } finally {
    await restored.end().catch(()=>{});
    await admin.query('drop database '+tmp+' with (force)');
   }
  }
  return {admin,db,list,backup,verify,async close(){await db.end();await admin.end();stop();}};
 }catch(e){await db.end();await admin.end();if(started)stop();throw e;}
}
