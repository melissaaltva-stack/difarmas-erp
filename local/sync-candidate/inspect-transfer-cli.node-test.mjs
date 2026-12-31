import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,writeFile,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {readBoundedJson} from './inspect-transfer-cli.mjs';
test('bounded local JSON input refuses missing, oversized and malformed transfer files',async()=>{
 const dir=await mkdtemp(join(tmpdir(),'farmi-candidate-inspect-'));
 try{
  const p=join(dir,'fixture.json');await writeFile(p,'{"synthetic":true}');
  assert.deepEqual(await readBoundedJson(p,1024),{synthetic:true});
  await assert.rejects(readBoundedJson(p,5),/límite/i);
  await writeFile(p,'not-json');await assert.rejects(readBoundedJson(p,1024));
  await assert.rejects(readBoundedJson(dir,1024));
 }finally{await rm(dir,{recursive:true,force:true})}
});
