// Explicit offline publishing. Do not copy private keys into Git or release artifacts.
import {resolve,dirname,join,isAbsolute} from 'node:path';
import {fileURLToPath} from 'node:url';
import {buildUpdatePackage,readPublisherKey,publisherSourcePlan} from './update-publisher.mjs';
try{
 const [baseRepo,candidateRepo,outputParent,keyFile,expectedFingerprint,from,release,version]=process.argv.slice(2);
 if(process.argv.length!==10||![baseRepo,candidateRepo,outputParent,keyFile].every(x=>typeof x==='string'&&isAbsolute(x)))throw Error('Uso: node native/update-publish.mjs BASE_REPO CANDIDATE_REPO DESTINO CLAVE_PRIVADA HUELLA_PUBLICA FROM RELEASE VERSION');
 const repository=dirname(dirname(fileURLToPath(import.meta.url)));
 const plan=publisherSourcePlan(baseRepo,candidateRepo);
 // Both checkouts and publisher source must remain free of private signing keys.
 const privateKey=readPublisherKey({file:keyFile,repository,outputParent});
 readPublisherKey({file:keyFile,repository:baseRepo,outputParent});
 readPublisherKey({file:keyFile,repository:candidateRepo,outputParent});
 const result=buildUpdatePackage({baseUi:join(baseRepo,'native','ui'),candidateUi:join(candidateRepo,'native','ui'),outputParent,privateKey,expectedFingerprint,plan,fromRelease:Number(from),release:Number(release),version});
 console.log(JSON.stringify(result,null,2));
}catch(error){console.error(error.message);process.exitCode=1;}
