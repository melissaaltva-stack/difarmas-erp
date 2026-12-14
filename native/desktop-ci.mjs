// Hosted Windows synthetic cluster only. Verify restart of the existing installation.
import assert from 'node:assert/strict';
import {spawn,spawnSync} from 'node:child_process';
import {createServer} from 'node:net';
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


// An unrelated listening process must not be used or replaced by Farmi.
const occupied=createServer(socket=>socket.end('synthetic unrelated listener'));
await new Promise((ok,fail)=>{occupied.once('error',fail);occupied.listen(56433,'127.0.0.1',ok);});
let blocked=null;
try{
 blocked=spawn(process.execPath,['native/launcher.mjs','desktop-run'],{stdio:['pipe','pipe','ignore'],windowsHide:true});
 let output='';blocked.stdout.on('data',chunk=>{output=(output+chunk.toString('utf8')).slice(-16000);});
 for(let i=0;i<360&&blocked.exitCode===null&&blocked.signalCode===null;i++)await delay(250);
 assert.ok(blocked.exitCode!==null&&blocked.exitCode!==0,'Occupied port did not fail closed');
 assert.ok(!output.split(/\r?\n/).includes('FARMI_DESKTOP_READY'),'False readiness on occupied port');
 assert.ok(occupied.listening,'Unrelated listener was stopped');
}finally{
 if(blocked&&blocked.exitCode===null&&blocked.signalCode===null)blocked.kill();
 await new Promise(ok=>occupied.close(ok));
}
assert.equal(cmd('status').status,0,'Database unavailable after port collision');
console.log('Desktop: occupied HTTP port rejected without replacing the listener.');
