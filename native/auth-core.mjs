// Trusted process only. Never bundle into the renderer.
import { randomBytes, scrypt, timingSafeEqual, createHash } from 'node:crypto';
import { promisify } from 'node:util';
const derive=promisify(scrypt);
const opts={N:32768,r:8,p:3,maxmem:64*1024*1024};
const format=/^scrypt-v1\$([a-f0-9]{32})\$([a-f0-9]{128})$/;
function validPassword(password){
 return typeof password==='string'&&[...password].length>=12&&Buffer.byteLength(password,'utf8')<=128&&!password.includes('\0');
}
export async function hashPassword(password){
 if(!validPassword(password))throw new Error('Contraseña: mínimo 12 caracteres y máximo 128 bytes.');
 const salt=randomBytes(16),key=await derive(password,salt,64,opts);
 return 'scrypt-v1$'+salt.toString('hex')+'$'+key.toString('hex');
}
export async function verifyPassword(password,encoded){
 if(!validPassword(password))return false;
 // Unknown accounts still perform a KDF. This is not a network rate limiter.
 const match=typeof encoded==='string'?format.exec(encoded):null;
 const salt=Buffer.from(match?.[1]??'00000000000000000000000000000000','hex');
 const actual=await derive(password,salt,64,opts);
 const expected=Buffer.from(match?.[2]??'0'.repeat(128),'hex');
 return timingSafeEqual(actual,expected)&&Boolean(match);
}
export function normalizeUsername(value){
 if(typeof value!=='string')throw new Error('Usuario inválido');
 const name=value.trim().toLowerCase();
 if(!/^[a-z0-9][a-z0-9-]{2,30}$/.test(name))throw new Error('Usuario inválido');
 return name+'@users.farmi.invalid';
}
export function tokenDigest(token){
 if(typeof token!=='string'||!/^[a-f0-9]{64}$/.test(token))throw new Error('Sesión inválida');
 return createHash('sha256').update(token,'utf8').digest('hex');
}
export function newSession(){
 const token=randomBytes(32).toString('hex');
 return {token,digest:tokenDigest(token)};
}
