import {randomBytes, scrypt, timingSafeEqual, createHmac} from 'node:crypto';
import {promisify} from 'node:util';
const derive=promisify(scrypt);
const roles=new Set(['Administrador','Supervisor','Ventas','Compras','Finanzas','Solo lectura','RRHH']);
const usernamePattern=/^[a-z0-9][a-z0-9._-]{2,29}$/;
const suffix='@users.farmi.invalid';
const token=()=>randomBytes(32).toString('base64url');
export function requireThat(ok,message='Acceso denegado',status=403,code='42501'){
 if(!ok)throw Object.assign(new Error(message),{status,code});
}
const passwordKey=(password,salt)=>derive(password,salt,32,{N:65536,r:8,p:1,maxmem:96*1024*1024});
async function hash(password){
 requireThat(typeof password==='string'&&password.trim().length>=12&&password.length<=256,'Usa de 12 a 256 caracteres.',400);
 const salt=token();
 return salt+':'+(await passwordKey(password,salt)).toString('hex');
}
function metadata({role,permissions,active}){
 requireThat(roles.has(role)&&Array.isArray(permissions)&&permissions.length<=45&&permissions.every(s=>typeof s==='string'&&/^[a-z_0-9]{1,40}$/.test(s))&&typeof active==='boolean','Revisa rol y permisos.',400);
 return {farmi_role:role,farmi_active:active,farmi_permissions:[...new Set(permissions)]};
}
function view(row){
 const m=row.raw_app_meta_data;
 return {id:row.id,email:row.email,username:row.email.split('@')[0],name:row.display_name,
  active:m.farmi_active,role:m.farmi_role,permissions:m.farmi_permissions,isAdmin:m.farmi_role==='Administrador',
  emailConfirmed:true,createdAt:row.created_at,lastSignInAt:row.last_sign_in_at};
}
function profile(row){
 return {id:row.id,email:row.email,role:'authenticated',aud:'authenticated',app_metadata:row.raw_app_meta_data,
  user_metadata:{name:row.display_name},created_at:row.created_at,last_sign_in_at:row.last_sign_in_at};
}
const fields='id,email,display_name,created_at,last_sign_in_at,generation,raw_app_meta_data';
const encode=value=>Buffer.from(JSON.stringify(value)).toString('base64url');

export function accounts(pool){
 const sessions=new Map(), secret=randomBytes(32);
 let attempts=[];
 async function initial(){return !(await pool.query('select 1 from auth.users limit 1')).rowCount;}
 async function create(input,first=false) {
  const username=String(input.username||'').trim().toLowerCase();
  const name=String(input.name||'').trim();
  requireThat(usernamePattern.test(username)&&name&&name.length<=160,'Nombre de cuenta inválido.',400);
  const password=await hash(input.password);
  const meta=metadata({...input,active:true});
  const c=await pool.connect();
  try {
   await c.query('begin');
   await c.query('lock table auth.users in share row exclusive mode');
   if(first)requireThat(!(await c.query('select 1 from auth.users limit 1')).rowCount,'La configuración inicial ya terminó.',409);
   const result=await c.query('insert into auth.users(email,display_name,password_hash,raw_app_meta_data) values($1,$2,$3,$4) returning '+fields,[username+suffix,name,password,meta]);
   await c.query('commit');
   return view(result.rows[0]);
  }catch(e){await c.query('rollback');throw e;}finally{c.release();}
 }
 async function setup(password){
  requireThat(await initial(),'La instalación ya está configurada.',409);
  await create({username:'admin-local',name:'Administrador local',role:'Administrador',permissions:[],password},true);
  return {ready:true};
 }
 async function login({email,password}){
  const now=Date.now();
  attempts=attempts.filter(t=>t>now-60000);
  requireThat(attempts.length<8,'Espera un minuto antes de volver a intentar.',429);
  attempts.push(now);
  requireThat(typeof email==='string'&&typeof password==='string'&&password.length<=256,'Datos incompletos.',400);
  const row=(await pool.query('select '+fields+',password_hash from auth.users where email=$1',[email.trim().toLowerCase()])).rows[0];
  const [salt,stored]=row?.password_hash.split(':')||[token(),'0'.repeat(64)];
  const ok=timingSafeEqual(await passwordKey(password,salt),Buffer.from(stored,'hex'));
  requireThat(ok&&row?.raw_app_meta_data.farmi_active===true,'Usuario o contraseña incorrectos, o cuenta inactiva.',400,'invalid_credentials');
  await pool.query('update auth.users set last_sign_in_at=now() where id=$1',[row.id]);
  const ttl=12*3600, exp=Math.floor(Date.now()/1000)+ttl;
  const body=encode({alg:'HS256',typ:'JWT'})+'.'+encode({sub:row.id,role:'authenticated',exp,jti:token(),app_metadata:row.raw_app_meta_data});
  const key=body+'.'+createHmac('sha256',secret).update(body).digest('base64url');
  for(const [k,s] of sessions)if(s.exp*1000<Date.now())sessions.delete(k);
  sessions.set(key,{id:row.id,generation:row.generation,exp});
  return {access_token:key,refresh_token:token(),expires_in:ttl,expires_at:exp,token_type:'bearer',user:profile(row)};
 }
 async function current(key){
  const session=sessions.get(key);
  requireThat(session&&session.exp*1000>Date.now(),'Vuelve a iniciar sesión.',401,'session_not_found');
  const row=(await pool.query('select '+fields+' from auth.users where id=$1 and generation=$2',[session.id,session.generation])).rows[0];
  requireThat(row?.raw_app_meta_data.farmi_active===true,'Acceso revocado. Vuelve a entrar.',401,'session_not_found');
  return profile(row);
 }
 async function manage(user,input,key){
  const isAdmin=user.app_metadata.farmi_role==='Administrador';
  if(input.action==='status')return {isAdmin,canBootstrap:false};
  requireThat(isAdmin);
  if(input.action==='list')return {users:(await pool.query('select '+fields+' from auth.users order by display_name')).rows.map(view)};
  if(input.action==='create-username')return {user:await create(input)};
  const id=input.userId;
  requireThat(typeof id==='string'&&['reset-password','update'].includes(input.action),'Acción no disponible en el escritorio.',400);
  let result;
  if(input.action==='reset-password'){
   result=await pool.query('update auth.users set password_hash=$1,generation=generation+1 where id=$2 returning '+fields,[await hash(input.password),id]);
   if(user.id===id&&result.rowCount)sessions.get(key).generation=result.rows[0].generation;
  }else {
   requireThat(id.toLowerCase()!==user.id,'No puedes quitarte tu propio acceso.');
   result=await pool.query('update auth.users set raw_app_meta_data=$1,generation=generation+1 where id=$2 returning '+fields,[metadata(input),id]);
  }
  requireThat(result.rowCount===1,'Cuenta no encontrada.',404);
  return {user:view(result.rows[0])};
 }
 return {initial,setup,login,current,manage,logout:key=>sessions.delete(key)};
}
