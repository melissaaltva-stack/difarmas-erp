import {openDatabase} from './database.mjs';
import {mkdtempSync,readFileSync,writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {randomBytes} from 'node:crypto';
import assert from 'node:assert/strict';
if(process.env.RUNNER_ENVIRONMENT!=='github-hosted')throw new Error('Solo CI aislada');
const home=mkdtempSync(join(process.env.RUNNER_TEMP,'Prueba Farmi ')), master=randomBytes(32);
const db=await openDatabase(home,master);
try{
 await db.admin.query("insert into auth.users(email,display_name,password_hash,raw_app_meta_data) values('qa@example.invalid','Prueba','invalid','{}')");
 const file=db.backup();
 const report=await db.verify(file);
 assert.equal(report.accounts,1);
 assert.equal(report.products,0);
 const path=join(home,'Respaldos',file);
 const bytes=readFileSync(path);
 bytes[bytes.length-1]^=1;
 writeFileSync(path,bytes);
 await assert.rejects(()=>db.verify(file));
 console.log('OK encrypted backup and independent restore, corrupted backup rejected');
}finally{await db.close();}
const db2=await openDatabase(home,master);
try{
 assert.equal((await db2.admin.query('select count(*)::int as n from auth.users')).rows[0].n,1);
 console.log('OK native PostgreSQL restart and schema verification');
}finally{await db2.close();}
