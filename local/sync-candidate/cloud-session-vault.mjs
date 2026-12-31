// Candidate Windows account connection. Only a trusted machine process
// sees refresh material; neither the browser nor the cloud gateway receives
// a refresh token, a local password or a service-role key.
import {lstat,readFile,writeFile,rename,unlink} from 'node:fs/promises';
import {join,resolve} from 'node:path';
import {randomUUID} from 'node:crypto';
import {protectWindowsDeviceKey,unprotectWindowsDeviceKey} from './device-key-store.mjs';
const format='farmi-sync-protected-cloud-session-v1',testingAuth='https://euqvcpoicbyzdhemzlwu.supabase.co';
const uuid=x=>typeof x==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(x);
const token=(x,max)=>typeof x==='string'&&x.length>=1&&x.length<=max&&/^[A-Za-z0-9._~-]+$/.test(x);
const ensure=(ok,msg)=>{if(!ok)throw Error(msg)};
export async function createCloudSessionVault({directory,device,authOrigin,signIn,refresh,protect=protectWindowsDeviceKey,unprotect=unprotectWindowsDeviceKey,clock=Date.now}){
 const dir=resolve(directory),st=await lstat(dir),url=new URL(authOrigin);
 ensure(st.isDirectory()&&!st.isSymbolicLink()&&uuid(device)&&url.protocol==='https:'&&url.origin===authOrigin&&typeof signIn==='function'&&typeof refresh==='function','Invalid cloud session configuration');
 const cache=new Map(),locks=new Map();
 function file(actor){ensure(uuid(actor),'Invalid cloud actor');return join(dir,'cloud-session-'+actor+'.json')}
 async function serial(actor,fn){
  file(actor);const before=locks.get(actor)??Promise.resolve();let release;const current=new Promise(r=>release=r);locks.set(actor,current);
  await before;try{return await fn()}finally{release();if(locks.get(actor)===current)locks.delete(actor)}
 }
 async function stat(path){
  try{const s=await lstat(path);ensure(s.isFile()&&!s.isSymbolicLink()&&s.size>0&&s.size<16000,'Invalid protected session file');return s;}
  catch(e){if(e.code==='ENOENT')return null;throw e}
 }
 async function persist(actor,session){
  ensure(session?.actor===actor,'Cloud account does not match local actor');
  ensure(token(session.accessToken,8192)&&token(session.refreshToken,2048)&&Number.isSafeInteger(session.expiresAt)&&session.expiresAt>clock(),'Cloud session not valid');
  const raw=Buffer.from(JSON.stringify({format,actor,device,authOrigin,refreshToken:session.refreshToken}),'utf8');let encrypted;
  try{encrypted=await protect(raw);ensure(Buffer.isBuffer(encrypted)&&encrypted.length>0&&encrypted.length<=8192&&!encrypted.equals(raw),'Session material was not protected')}
  finally{raw.fill(0)}
  const path=file(actor),temporary=path+'.'+randomUUID()+'.tmp';
  await stat(path);
  try{
   await writeFile(temporary,JSON.stringify({format,encrypted:encrypted.toString('base64')})+'\n',{flag:'wx',mode:0o600});
   await rename(temporary,path);
  }catch(e){await unlink(temporary).catch(()=>{});throw e}
  cache.set(actor,{accessToken:session.accessToken,expiresAt:session.expiresAt});
  return session.accessToken;
 }
 async function read(actor){
  const path=file(actor);if(!await stat(path))return null;
  const record=JSON.parse(await readFile(path,'utf8'));
  ensure(record?.format===format&&Object.keys(record).length===2&&typeof record.encrypted==='string'&&/^[A-Za-z0-9+/]+={0,2}$/.test(record.encrypted),'Invalid protected session record');
  const cipher=Buffer.from(record.encrypted,'base64');ensure(cipher.length<=8192&&cipher.toString('base64')===record.encrypted,'Invalid protected session encoding');
  const raw=await unprotect(cipher);let parsed;
  try{ensure(Buffer.isBuffer(raw)&&raw.length<=8192,'Invalid session material');parsed=JSON.parse(raw.toString('utf8'));}
  finally{raw.fill(0)}
  ensure(parsed?.format===format&&parsed.actor===actor&&parsed.device===device&&parsed.authOrigin===authOrigin&&token(parsed.refreshToken,2048),'Cloud session binding mismatch');
  return parsed.refreshToken;
 }
 return {
  authenticate:(actor,email,password)=>serial(actor,async()=>{
   ensure(typeof email==='string'&&email.length>=3&&email.length<=320&&typeof password==='string'&&password.length>=1&&password.length<=2048,'Invalid cloud authentication input');
   const session=await signIn({email,password});await persist(actor,session);return true;
  }),
  // UI status must not refresh over the network or block an offline sale.
  hasSession:async actor=>{try{return await read(actor)!==null}catch{return false}},
  getAccessToken:actor=>serial(actor,async()=>{
   const cached=cache.get(actor);if(cached&&cached.expiresAt>clock()+60000)return cached.accessToken;
   cache.delete(actor);const refreshToken=await read(actor);if(refreshToken===null)return null;
   const session=await refresh(refreshToken);return persist(actor,session);
  }),
  disconnect:actor=>serial(actor,async()=>{cache.delete(actor);const path=file(actor);if(await stat(path))await unlink(path);return true;})
 };
}

// Only this exact Testing Auth origin may receive credentials in the real
// candidate. The published/anon key is not a server key; reject redirects
// and unexpected origins even if a library or configuration changes.
export async function openTestingCloudSessionVault({directory,device,authOrigin,publicKey:publishedKey}){
 ensure(authOrigin===testingAuth,'Unexpected cloud Auth project');
 const {publicKey}=await import('../local-lib.mjs'),key=publicKey(publishedKey);
 const {createClient}=await import('@supabase/supabase-js');
 const checkedFetch=(input,init)=>{
  const url=new URL(typeof input==='string'||input instanceof URL?input:input.url);
  ensure(url.origin===testingAuth&&!url.username&&!url.password,'Unexpected cloud Auth destination');
  return fetch(input,{...init,redirect:'error',cache:'no-store',credentials:'omit'});
 };
 function client(){return createClient(testingAuth,key,{auth:{persistSession:false,autoRefreshToken:false,detectSessionInUrl:false},global:{fetch:checkedFetch}})}
 async function verify(c,result){
  ensure(!result.error&&result.data?.session,'Cloud authentication not confirmed');
  const s=result.data.session,verified=await c.auth.getUser(s.access_token);
  ensure(!verified.error&&uuid(verified.data?.user?.id)&&verified.data.user.id===s.user?.id,'Cloud account not verified');
  return {actor:verified.data.user.id,accessToken:s.access_token,refreshToken:s.refresh_token,expiresAt:s.expires_at*1000};
 }
 return createCloudSessionVault({directory,device,authOrigin,
  signIn:async({email,password})=>{const c=client();return verify(c,await c.auth.signInWithPassword({email,password}))},
  refresh:async refreshToken=>{const c=client();return verify(c,await c.auth.refreshSession({refresh_token:refreshToken}))}
 });
}
