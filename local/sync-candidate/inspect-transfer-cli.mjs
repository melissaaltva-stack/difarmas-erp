// Candidate: offline inspection only. No Docker, no database access, no
// plaintext export file, no phrase in argument list or shell history.
import {open} from 'node:fs/promises';
import {emitKeypressEvents} from 'node:readline';
import {pathToFileURL} from 'node:url';
import {inspectRestoreReadiness} from './bootstrap-verify.mjs';
export async function readBoundedJson(path,max){
 const h=await open(path,'r');
 try{
  const st=await h.stat();
  if(!st.isFile()||st.size<1||st.size>max)throw Error('Archivo fuera del límite permitido');
  // Bound the allocated buffer even if another process grows the file.
  const buf=Buffer.alloc(st.size);
  let offset=0;
  try{
   while(offset<buf.length){const {bytesRead}=await h.read(buf,offset,buf.length-offset,offset);if(!bytesRead)throw Error('Archivo incompleto');offset+=bytesRead;}
   const extra=Buffer.alloc(1);if((await h.read(extra,0,1,offset)).bytesRead!==0)throw Error('El archivo cambió durante la lectura');
   return JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(buf));
  }finally{buf.fill(0)}
 }finally{await h.close()}
}
export function readPrivatePhrase(prompt='Frase de cifrado (no se muestra): '){
 return new Promise((resolve,reject)=>{
  const input=process.stdin,output=process.stderr;
  if(!input.isTTY||typeof input.setRawMode!=='function'){reject(Error('Usa una consola interactiva privada'));return;}
  let chars=[],previous=!!input.isRaw;
  emitKeypressEvents(input);
  function finish(error){
   input.removeListener('keypress',keypress);input.setRawMode(previous);input.pause();output.write('\n');
   const phrase=chars.join('');chars=[];
   if(error)reject(error);else resolve(phrase);
  }
  function keypress(str,key={}){
   if(key.ctrl&&key.name==='c'){finish(Error('Operación cancelada'));return;}
   if(key.name==='return'||key.name==='enter'){finish();return;}
   if(key.name==='backspace'){chars.pop();return;}
   if(!key.ctrl&&!key.meta&&typeof str==='string'&&!/[\x00-\x1f\x7f]/.test(str)&&chars.length<1024)for(const c of str)if(chars.length<1024)chars.push(c);
  }
  output.write(prompt);input.setRawMode(true);input.resume();input.on('keypress',keypress);
 });
}
async function main(){
 const [copyPath,receiptPath,...extra]=process.argv.slice(2);
 if(!copyPath||!receiptPath||extra.length)throw Error('Uso: npm run local:sync:inspect -- <archivo cifrado> <comprobante>');
 const copy=await readBoundedJson(copyPath,180*1024*1024),receipt=await readBoundedJson(receiptPath,4096);
 const phrase=await readPrivatePhrase();
 const result=await inspectRestoreReadiness(copy,phrase,receipt);
 console.log('Copia verificada para restauración separada. No se restauró ni se sincronizó ninguna base.');
 console.log(JSON.stringify({productos:result.counts.products,correlativos:result.counts.invoices,turnos:result.counts.cashShifts,cuentas:result.identityCount,cuentasActivas:result.activeErpAccounts,checksum:result.checksum},null,2));
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
 try{await main();}catch{console.error('No se confirmó la copia inicial. Revisa los archivos, frase y comprobante independiente. No se modificó ninguna base.');process.exitCode=1;}
}
