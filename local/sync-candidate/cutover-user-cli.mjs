// Explicit Windows-only commands. No production deployment, source freeze,
// mass update or secrets in arguments. Installation only in held profile.
import {createInterface} from 'node:readline/promises';
import {readBoundedJson,readPrivatePhrase} from './inspect-transfer-cli.mjs';
import {windowsDeviceDirectory} from './device-key-store.mjs';
import {validateInstallTrust,prepareMachineTrust,loadMachineTrust,storeActiveReceipt} from './cutover-machine-config.mjs';
import {openTestingCloudSessionVault} from './cloud-session-vault.mjs';
import {createGatewayClient} from './gateway-client.mjs';
import {openCutoverLocalInstaller} from './cutover-local-install.mjs';
import {activateRestoredProfile,validTransferReceipt} from './cutover-local-coordinator.mjs';
const ensure=(ok,m)=>{if(!ok)throw Error(m)};
async function answer(prompt){const rl=createInterface({input:process.stdin,output:process.stderr});try{return (await rl.question(prompt)).trim();}finally{rl.close()}}
async function login(config,vault){
 try{const token=await vault.getAccessToken(config.admin);if(token)return token;}catch{}
 const email=await answer('Correo de administrador de Farmi Testing: '),password=await readPrivatePhrase('Contraseña de Farmi Testing (no se muestra): ');
 await vault.authenticate(config.admin,email,password);const token=await vault.getAccessToken(config.admin);ensure(token,'No se confirmó la cuenta Testing');return token;
}
async function main(){
 ensure(process.platform==='win32'&&process.stdin.isTTY,'Usa esta consola privada de Windows');
 const [mode,path,...extra]=process.argv.slice(2),directory=windowsDeviceDirectory();
 ensure(['pair','activate'].includes(mode)&&path&&!extra.length,'Uso: local:sync:pair o local:sync:activate con archivo');
 let config,receipt;
 if(mode==='pair'){
  const bundle=await readBoundedJson(path,12000),checked=validateInstallTrust(bundle);
  console.log('Origen autorizado: '+checked.trust.cloudOrigin+'\nHuella de la nube: '+checked.trust.cloudFingerprint);
  ensure(await answer('Comprueba que coincida con la huella entregada por el administrador. Escribe VINCULAR: ')==='VINCULAR','Cancelado');
  config=await prepareMachineTrust(directory,bundle);
 }else{
  receipt=await readBoundedJson(path,4096);ensure(validTransferReceipt(receipt),'Comprobante inválido');
  config=await loadMachineTrust(directory);ensure(receipt.actorId===config.admin,'Comprobante no corresponde');
  ensure(await answer('Activar solo el perfil separado y la copia firmada. El administrador ya debe haber autorizado la ventana de activación. Escribe ACTIVAR: ')==='ACTIVAR','Cancelado');
 }
 const cloud=createGatewayClient({origin:config.trust.cloudOrigin,issuer:'farmi-testing-sync',device:config.identity.device,devicePrivateKey:config.identity.privateKey,cloudPublicKey:config.trust.cloudPublicKey,cloudFingerprint:config.trust.cloudFingerprint});
 const vault=await openTestingCloudSessionVault({directory,device:config.identity.device,authOrigin:config.auth.authOrigin,publicKey:config.auth.publicKey});
 const token=await login(config,vault);
 if(mode==='pair'){
  if(!await cloud.cutoverPairStatus(token))await cloud.pairDevice(config.admin,token);
  ensure(await cloud.cutoverPairStatus(token),'Registro de equipo no confirmado');
  console.log(JSON.stringify({equipo:config.identity.device,huella:config.identity.fingerprint,vinculado:true},null,2));
  console.log('Vinculación confirmada. No se han copiado datos ni habilitado ventas locales.');return;
 }
 const result=await activateRestoredProfile({cloud,admin:config.admin,receipt,accessToken:token,devicePublicSpkiHex:config.identity.publicKey.export({type:'spki',format:'der'}).toString('hex'),openLocal:m=>openCutoverLocalInstaller(process.cwd(),m)});
 ensure(result.active,'Activación no confirmada');await storeActiveReceipt(directory,config,result.manifest);console.log('Activación segura confirmada por ambas bases. El perfil original se conserva.');
}
try{await main()}catch{console.error('Operación no confirmada. Conserva el respaldo y el perfil separado, sin borrar ni reiniciar la base. Si la activación se interrumpió, repite con el mismo comprobante después de confirmar la conexión.');process.exitCode=1;}
