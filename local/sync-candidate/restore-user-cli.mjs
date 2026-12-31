// Candidate command for a separate initial-copy profile only. It cannot
// activate bidirectional synchronization or modify the 4180 installation.
import {createInterface} from 'node:readline/promises';
import {readBoundedJson,readPrivatePhrase} from './inspect-transfer-cli.mjs';
import {inspectRestoreReadiness} from './bootstrap-verify.mjs';
import {prepareIsolatedRestoreTarget,importTransferIntoFreshProfile} from './restore-orchestrator.mjs';
async function main(){
 const [mode,copyPath,receiptPath,...extra]=process.argv.slice(2),root=process.cwd();
 if(mode==='prepare'&&!copyPath&&!receiptPath&&!extra.length){
  await prepareIsolatedRestoreTarget(root);
  console.log('Perfil separado preparado y red local verificada. No se importaron datos.');
  return;
 }
 if(mode!=='import'||!copyPath||!receiptPath||extra.length)throw Error('Uso: npm run local:sync:import -- <copia cifrada> <comprobante>');
 const file=await readBoundedJson(copyPath,180*1024*1024),receipt=await readBoundedJson(receiptPath,4096),phrase=await readPrivatePhrase();
 const readiness=await inspectRestoreReadiness(file,phrase,receipt);
 console.log(JSON.stringify({productos:readiness.counts.products,correlativos:readiness.counts.invoices,turnos:readiness.counts.cashShifts,cuentas:readiness.identityCount},null,2));
 const rl=createInterface({input:process.stdin,output:process.stderr});
 let consent;try{consent=await rl.question('Se restaurará únicamente el perfil nuevo y separado. Escribe RESTAURAR para continuar: ');}finally{rl.close()}
 if(consent!=='RESTAURAR'){console.log('Operación cancelada. No se restauró ninguna base.');return;}
 const result=await importTransferIntoFreshProfile({root,file,receipt,phrase,confirm:true});
 console.log('RESTAURACIÓN COMPROBADA EN EL PERFIL SEPARADO DE SOLO LECTURA. La sincronización todavía no está activa.');
 console.log('Credenciales nuevas del perfil separado (guárdalas en privado; no las compartas en el chat):');
 for(const c of result.credentials)console.log(c.username+' : '+c.password);
 console.log('Este perfil bloquea facturación y cambios de negocio hasta activar la sincronización.');
}
try{await main();}catch(e){
 // The orchestrator produces only sanitized user-facing errors; never log
 // stack traces, SQL error details, source records or API keys.
 console.error('No se completó la operación del perfil separado. No se modificó la instalación original. Revisa el estado antes de repetir.');process.exitCode=1;
}
