// Hosted Windows synthetic cluster only. Verify restart of the existing installation.
import assert from 'node:assert/strict';
import {spawn,spawnSync} from 'node:child_process';
import {setTimeout as delay} from 'node:timers/promises';
if(process.platform!=='win32'||process.env.GITHUB_ACTIONS!=='true'||process.env.RUNNER_ENVIRONMENT!=='github-hosted')throw Error('CI sintética Windows requerida.');
const cmd=(...args)=>spawnSync(process.execPath,['native/launcher.mjs',...args],{encoding:'utf8',timeout:120000,windowsHide:true});
assert.notEqual(cmd('desktop-prepare').status,0,'Existing installation must not be reinitialized');
assert.equal(cmd('stop').status,0);
const child=spawn(process.execPath,['native/launcher.mjs','desktop-run'],{stdio:['pipe','pipe','ignore'],windowsHide:true});
let output='';
child.stdout.on('data',chunk=>{output=(output+chunk.toString('utf8')).slice(-16000);});
try{
 for(let i=0;i<240&&!output.split(/\r?\n/).includes('FARMI_DESKTOP_READY');i++){if(child.exitCode!==null||child.signalCode!==null)break;await delay(250);}
 assert.ok(output.split(/\r?\n/).includes('FARMI_DESKTOP_READY'),'Desktop service did not signal readiness');
 assert.equal((await fetch('http://127.0.0.1:56433/health',{signal:AbortSignal.timeout(5000)})).status,200);
 const res=await fetch('http://127.0.0.1:56433/',{signal:AbortSignal.timeout(5000)});assert.equal(res.status,200);assert.match(await res.text(),/Farmi Native/);
}finally{
 if(child.exitCode===null&&child.signalCode===null)child.stdin.end('FARMI_DESKTOP_STOP\n');
 for(let i=0;i<200&&child.exitCode===null&&child.signalCode===null;i++)await delay(100);
 if(child.exitCode===null&&child.signalCode===null){child.kill();throw Error('Graceful HTTP shutdown did not complete');}
 assert.equal(child.exitCode,0,'Graceful shutdown failed');
}
assert.equal(cmd('status').status,0);assert.match(cmd('status').stdout,/PostgreSQL 17 local/);
console.log('Desktop: existing database starts, service readiness verified; closing HTTP preserves PostgreSQL.');
