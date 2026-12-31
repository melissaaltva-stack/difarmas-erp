import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {restoreSnapshotPsqlInput} from './restore-input.mjs';
const actor='11111111-1111-4111-8111-111111111111';
const sha=x=>createHash('sha256').update(x).digest('hex');
test('restore uses bounded COPY data rather than source text in executable SQL',()=>{
 const body=JSON.stringify({customer:'Synthetic confidential row',text:"'); DROP TABLE private.farmi_shared_inventory; --\\.\n",image:'z'.repeat(110000)});
 const input=restoreSnapshotPsqlInput(body,sha(body),actor);
 assert.ok(input.includes('COPY pg_temp.farmi_sync_restore_input(part,chunk) FROM STDIN;'));
 assert.ok(!input.includes('Synthetic confidential row'));
 assert.ok(!input.includes('DROP TABLE'));
 const lines=input.split('\n'),start=lines.findIndex(x=>x.startsWith('COPY '))+1,end=lines.indexOf('\\.');
 const pieces=lines.slice(start,end).map((x,i)=>{const [n,b64]=x.split('\t');assert.equal(Number(n),i+1);assert.ok(b64.length<=32768);return b64});
 assert.equal(Buffer.from(pieces.join(''),'base64').toString('utf8'),body);
 assert.ok(input.endsWith('COMMIT;\n'));
});
test('incorrect checksum and SQL-like actor identifiers are refused before transport',()=>{
 assert.throws(()=>restoreSnapshotPsqlInput('source','0'.repeat(64),actor),/checksum/i);
 assert.throws(()=>restoreSnapshotPsqlInput('source',sha('source'),"'; DROP TABLE auth.users;--"),/invalid/i);
});
