// Test against a disposable copy of the actual built/extracted Windows package.
import assert from 'node:assert/strict';
import {mkdtempSync,readFileSync,writeFileSync,rmSync} from 'node:fs';
import {join,isAbsolute} from 'node:path';
import {copyPackage,verifyPackage,createPackageManifest,describeFile,MANIFEST} from '../package-lib.mjs';
if(process.env.GITHUB_ACTIONS!=='true'||process.env.RUNNER_ENVIRONMENT!=='github-hosted'||process.platform!=='win32')throw Error('CI sintética Windows requerida.');
const source=process.argv[2],temp=process.env.RUNNER_TEMP;
if(process.argv.length!==3||!source||!temp||![source,temp].every(isAbsolute))throw Error('Rutas CI requeridas.');
const root=mkdtempSync(join(temp,'farmi-package-audit-'));
try{
 const expected=copyPackage(source,root);
 const mf=join(root,MANIFEST),original=readFileSync(mf);
 // Even a manifest regenerated to include an extra file cannot authorize it.
 const extra='unexpected-config.txt';writeFileSync(join(root,extra),'synthetic marker');
 const changed={...expected,files:[...expected.files,describeFile(root,extra)]};
 writeFileSync(mf,JSON.stringify(changed));assert.throws(()=>verifyPackage(root),/no autorizados/);
 rmSync(mf);assert.throws(()=>createPackageManifest(root),/no autorizados/);
 rmSync(join(root,extra));writeFileSync(mf,original);
 // Reject altered metadata independently of actual file hashes.
 writeFileSync(mf,JSON.stringify({...expected,unexpected:true}));assert.throws(()=>verifyPackage(root),/Metadatos/);
 writeFileSync(mf,original);assert.deepEqual(verifyPackage(root),expected);
 // A modified runtime config with matching hashes still cannot downgrade .NET.
 const configPath='Farmi.runtimeconfig.json',configFile=join(root,configPath),originalConfig=readFileSync(configFile);
 const cfg=JSON.parse(originalConfig.toString('utf8'));cfg.runtimeOptions.tfm='net8.0';
 writeFileSync(configFile,JSON.stringify(cfg));
 writeFileSync(mf,JSON.stringify({...expected,files:expected.files.map(f=>f.path===configPath?describeFile(root,configPath):f)}));
 assert.throws(()=>verifyPackage(root),/requiere .NET 10/);
 writeFileSync(configFile,originalConfig);writeFileSync(mf,original);assert.deepEqual(verifyPackage(root),expected);
 console.log('Package audit: unauthorized extra file, altered manifest and unsupported .NET target rejected.');
}finally{rmSync(root,{recursive:true,force:true});}
